# The harness

An agent is three things: a **model** that thinks, a **harness** that gives it hands, memory and rules, and the **interface** you build on top, which is how your users talk to the agent plus its tools and MCP servers. `openloops` is the harness, and it ships a loop, the transmission that turns the model's decisions into steps. You can change the model or the interface and the harness stays the same.

The harness is everything between a loop and the outside world. A loop decides what to do. The harness makes sure it is done safely, remembers it and shows the result back to the model in a form it can use. You get all of this by using [`Agent`](agent.md) with any loop.

## The parts of the harness

| Part | What it does | Where it is explained |
| --- | --- | --- |
| **Transmission** | Takes the model to the outside world: the tools, found on demand and validated before they run. | [Tool pipeline](#tool-pipeline), [native tools](#native-tools), [tool discovery](#tool-discovery), [tools](tools.md), [MCP servers](mcp-servers.md) |
| **Brakes** | Stops the agent when it should stop: approvals, guardrails, timeouts and limits. | [Approvals](#approvals), [limits](#limits), [guardrails](guardrails.md), [timeouts](configuration.md#timeouts) |
| **Logbook** | Remembers and records: the workspace, the history of every task and the usage of every call. | [Workspace](#workspace), [observability](#observability), [chats](chats.md), [usage](usage.md) |
| **Steering** | Decides how the agent is driven: interactive or autonomous, scheduled, and with which model. | [Autonomous runs](#autonomous-runs), [language](#language), [the Agent](agent.md), [automations](automations.md) |

## Tool pipeline

Every action goes through the same pipeline before and after the tool runs:

| Step | What it does |
| --- | --- |
| Name resolution | Fixes a tool name written without its server prefix or with different case when there is only one match. |
| Approval | A destructive tool, or a tool of an MCP server the user has not approved, does not run until the user confirms. |
| References | Replaces `{{step_<ref>.output.<path>}}` and `{{context.<name>}}` placeholders in the arguments with real values. An unresolved reference fails the action with a clear message. |
| Validation | Checks the arguments against the tool's schema. |
| Grounding | Rejects identifiers (ids, uuids, hashes) that appear in the arguments but not in the user's messages nor in any previous result. Models invent ids, and this stops a made-up id from reaching a real system. The same check is applied to the final answer. |
| Duplicates | An identical call that already failed with a non transient error is blocked, so the model changes its approach instead of repeating it. |
| Execution | Runs the tool and records the output, the error and the timing. |
| Notes | Adds a short harness note to errors that say not found, validation failed or ambiguous match, telling the model what to do next. |
| Offloading | Large outputs are saved in the workspace and the model gets a stub it can read from. |

## Native tools

The model always has these tools, next to the ones you register:

| Tool | What it does |
| --- | --- |
| `harness_search_tools` | Finds tools by keyword. With `server` it lists the tools of one MCP server. |
| `harness_search_in_context` | Searches by words everything stored from the chats of the user (see below). |
| `harness_read_context` | Reads a workspace item. Supports a `path` into structured content, paging and `find` to search a large result or file without reading all of it (see below). |
| `harness_save_context` | Keeps a note in the task workspace. It can be referenced later as `{{context.<name>}}`. |
| `harness_ask_user` | Pauses the task to ask the user a question. The answer comes back as the result of the action. |
| `harness_respond` | Delivers the final answer and ends the task. |

When the agent has the `files` option it also has two local tools, `harness_list_files` and `harness_read_file`, to list the stored files of the user and to read one by its `file_id` (see [files](files.md)). They are not native: the harness keeps their large results in the workspace like any other tool.

## Workspace

Tool outputs can be huge. When an output is longer than a few thousand characters it is saved in the workspace of the task. In the next cycle the model sees only a stub with its name, an outline of its shape and a preview, and loads what it needs with `harness_read_context`. Outputs beyond a larger limit are never placed in the prompt at all. Notes the model saves with `harness_save_context` live in the same place.

Workspace items belong to a chat and a task, so they survive between runs of the same conversation.

## Tool discovery

`find` takes words, not an exact phrase. It splits the content by its format (JSON records, CSV and Markdown table rows with their header, paragraphs under their heading), ignores case, accents, separators and filler words (articles, prepositions, connectors and the like, in Spanish, English, French, Italian, Portuguese, Russian and Ukrainian), and returns the entries with any of the words, best first: rare words and the exact phrase weigh more. Each result carries its `path` or `offset`, and `missing` lists the words it does not have. A record over 600 characters comes as `partial`, with its matching fields. On a huge item the search stops at a limit and says so in `search_incomplete`. A page holds up to 20 entries or about 8,000 characters, and `page` asks for the next one. A plural also finds the singular (words ending in `s` or `es`), a Cyrillic word of five letters or more also finds its other endings, and text written without spaces (Chinese, Japanese, Thai) is searched by the words that `Intl.Segmenter` finds. Other languages match word by word with no rules of their own. It is a word search with no embeddings, so a synonym is only found when the model sends it.

### The history of a chat

The model gets the messages of the chat as they are while they fit. Over `triggerTokens`, the older ones are folded into one summary that is kept in `chat.summary`, and the newest `keepTokens` stay as they are. The messages themselves are never removed. It costs one more model call on the run that does it, and while it runs the activity (`agent.onActivity`) says that the conversation is being summarized, in the language of the chat.

```ts
new Agent({
    loop,
    compaction: {
        enabled: true,
        triggerTokens: 20_000,
        keepTokens: 8_000,
        model: { provider: 'openai', model: 'gpt-6-luna' },
    },
})
```

These are the defaults, except `model`, which by default is the model of the run. Tokens are estimated from the length of the text, not counted by the provider. With `enabled: false` the model gets only the last five messages, as before 0.32. The files shared in a chat are always listed for the model, however old their message is.

A custom loop reads `ctx.history`, `ctx.summary` and `ctx.files`.

### The turns of a task

A task that runs for a long time sends the model every turn it has had so far, so its prompt grows with each cycle. The harness reads how many tokens the provider counted for the last call (`promptTokens` in each turn of the task) and, when that number goes over the limit, it reduces all the turns older than the last `keepRecentTurns` to one line per action: the tool, its arguments (shortened to 500 characters), its status and a stub of its result. The reasoning and the states of those turns are dropped, except the latest state that is not empty, because every state is a complete rewrite of the one before. The full result stays in the workspace under the `workspace_ref` of the stub, even a small one, and the model loads it with `harness_read_context`. The turn where the cut was made (`trimmedUpTo`) is saved with the task, so the older part of the prompt does not change between calls until the next cut, and the prompt cache keeps working. It costs no model call, so there is no activity to show.

```ts
new Agent({
    loop,
    taskContext: {
        maxPromptTokens: 150_000,
        keepRecentTurns: 1,
    },
})
```

- `maxPromptTokens` has no default. Without it the limit is the context window of the model, minus the most it can write in one answer (`maxTokens`), minus the tokens of one result of the largest size that the harness shows in full (100,000 characters, about 25,000 tokens). That leaves room for the next turn to arrive in full and for the model to answer. Set it lower when a long prompt costs you more than it is worth. If the model is not in the registry of the provider library, nothing is trimmed until you set it. Several results of the maximum size in one turn can still go over the window, and the provider error is reported as always.
- `keepRecentTurns` is `1`: the model reads the results of its last turn in full and finds the rest in its state and in the workspace, as the prompt already told it for large results.

Tokens are the ones the provider counts in the last call, so the system prompt and the tools are included. The cut is made at the start of the turn after the one that went over the limit.

### Searching the context

`harness_search_in_context` searches the messages, attached files and saved notes of the chats of the user in the organization of the current chat, and the [memory](memory.md) of the user. It never searches the chats of another user or organization, deleted chats, messages left out of the context or what tools returned. It uses the same word search as `find`, and recent entries weigh a bit more. `harness_read_context` opens a file or note of another chat when given its `chat`.

```ts
new Agent({
    loop,
    contextSearch: {
        recencyWeight: 0.3,
        halfLifeDays: 30,
        maxChats: 200,
    },
})
```

These are the defaults. The search reads the `maxChats` most recently updated chats and at most 100 files and notes, in memory and with no indexes of its own, and says so to the model when something was left out.

When your agent has more than 15 local tools, the model gets a summary per source instead of the full catalog and finds tools with `harness_search_tools`. Tools found this way are declared from the next cycle on.

MCP tools are always discovered this way. The model sees an index of the user's servers and searches or lists them on demand. See [MCP servers](mcp-servers.md#how-the-agent-uses-the-servers).

## Approvals

Two things make an action wait for the user:

- The tool is destructive.
- The tool belongs to an MCP server that was never approved, or whose tools changed in a way that needs review.

The harness pauses the task, writes the question with a skill, stores the pending actions and leaves the chat as `awaiting_user_confirmation`. On the next message, a second skill reads the answer. When the user confirms, the pending actions run. When they decline, the task is cancelled. When the answer is unclear, the question is asked again.

Approving an MCP server through the chat records the decision on behalf of the user for that version of the server's manifest. If the server changes between the question and the answer, the approval is not applied and the user is asked again.

## Autonomous runs

When a run is autonomous (`executionMode: 'autonomous'`, see [agent](agent.md#autonomous-mode)) the harness stands in for the user in one place and refuses to in the rest:

- Questions the model asks with `harness_ask_user` go to a small evaluator skill. It sees the goal, the message that created the task, what the agent learned and its latest results. It answers only when that context settles the question and never grants permissions. Its answer reaches the model with a note that it is automatic, it is not stored as something the user said and it does not count as a source for identifiers, so an id it invents is still rejected by the grounding check.
- Approvals are never given automatically beyond what an interactive run already does. When something needs the user, the task is paused in the chat and resumes when the user answers.

## Language

The reasoning engine reports in every turn the language in which it talks to the user, and the harness keeps it in `chat.state.language`. It is what every skill receives as `detected_language`. The model keeps the language of the conversation, changes it only when the user explicitly asks for another one, and ignores the language of pasted text, documents and tool results. A value that is not a two letter code is discarded and the previous language stays.

## Limits

| Limit | Value |
| --- | --- |
| Loop iterations per run | `maxIterations`, no limit by default |
| Turns in a row without anything new (`AgiLoop`) | `warnAfterIdleTurns` 3 and `stopAfterIdleTurns` 6, see [loops](loops.md#a-task-that-makes-no-progress) |
| Automatic answers per autonomous task | 3 |
| Message length | `maxInputLength`, 100000 characters by default |

When a task hits a limit the agent answers with what it achieved and says what it could not do.

## Observability

Every node, skill and guard writes a trace with its reasoning. Every turn of a task records the model, mode, skill and loop versions, cost and number of blocks. Every action keeps its arguments, output and error. Together they answer why an agent did what it did.
