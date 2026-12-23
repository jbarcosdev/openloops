# Building an `AgentLoop`

An `AgentLoop` is the transmission of the harness. It decides how your agent thinks and acts: when it answers directly, when it uses tools, when it asks the user. `openloops` ships `AgiLoop`, which is the one to use for general agents and works out of the box, so most products never need to write a loop. This page is for the advanced case where you do.

```typescript
import { AgentLoop, AgentStatus, Harness, RunContext } from 'openloops/core'
import { AgiLoop } from 'openloops/loops'
```

## `AgiLoop`

`AgiLoop` is a reasoning loop. It answers directly when it can, and otherwise works in cycles of think, act and observe until it can give a final answer.

| Node | What it does |
| --- | --- |
| `fast_responder` | Initial node. Answers directly when no tools or memory are needed, and when it cannot, says in one sentence what the agent will do. It also writes the [title](chats.md#the-title) of a chat that has none. It is skipped in an autonomous run and when the message is the wake-up of a [fork](forks.md), which is data about the work in the background and always needs the reasoning engine. |
| `reasoning_engine` | Reads the situation or the results of the last actions, rewrites its working state, decides the next actions, reports the language of the conversation and says in one sentence what is happening until its next answer. |
| `action_engine` | Runs the actions the reasoning engine asked for, asks the user for confirmation when needed, delivers the final answer. |

The sentences of both nodes are what [`agent.onActivity`](agent.md#activity-updates) tells, written in the language of the conversation, so a client can show what the agent is doing. The loop never invents one: when a node leaves it out or writes something unusable (not a text, empty, `running`, `stopped`), the listener hears nothing and the last one the model gave stays, also when the answer of a turn is not valid and the model has to try again. The text is cleaned of markup and line breaks and cut at 80 characters, and each one is kept in the turn that produced it (`turns[].activity`) to audit what the user saw.

A task has no limit of turns or tool calls: it goes on for as long as it makes progress, and stops with an honest answer when it does not (see [a task that makes no progress](#a-task-that-makes-no-progress)). The loop also rejects final answers that cite identifiers that never appeared in a result or in the user's words, once for each identifier: if the model repeats an identifier it was already told about, the answer is delivered.

```typescript
const agent = new Agent({ loop: new AgiLoop() })
```

### A task that makes no progress

Before each turn the loop counts the turns in a row that brought nothing new. A turn brings something new when one of its calls completed with a result that the task did not have: another call, or the same call with a different result. These do not count: a call that failed, a call that repeats one that already gave the same result (so going back and forth between two calls brings nothing after the first round), a result that found nothing (an empty list, `found: false`), and a note that the model saves for itself. An answer of the user always counts.

- After `warnAfterIdleTurns` turns in a row the model gets a warning in `HARNESS.warning` that says why: every call failed, or repeated one that gave the same result. It can change its approach, use what it already has, or tell the user what is missing.
- After `stopAfterIdleTurns` the task stops: the model gets `HARNESS.stop_reason` and writes the explanation for the user in their language, its other actions are ignored, and the task is left as `failed`. The user can say `continue`, which starts a new task linked to the one that stopped.

```typescript
new AgiLoop({ warnAfterIdleTurns: 3, stopAfterIdleTurns: 6 })
```

Those are the defaults. They come from what was measured on 22 December 2026: in 259 tasks of a real assistant, a task that ended well had at most 3 turns in a row without anything new, and three models (`claude-haiku-5-5`, `gpt-6-luna` and `gemini-2.5-flash-lite`) that were given a search that always came back empty, a tool that always failed and a list whose next page was always the same, gave up on their own after at most 3. The warning goes at that edge. The stop is at twice that, so a model that is still exploring is not cut, and a loop costs at most six turns. It is a small sample: raise `stopAfterIdleTurns` if your tasks explore more, and `stopAfterIdleTurns` must be greater than `warnAfterIdleTurns`.

A result that always changes (a timestamp, a counter) counts as new, and so does one that has content and only varies in the words of the question. This check does not catch a task that goes on like that: what stops it is the [quota of spend](quotas.md#in-a-run) or the time that your host gives the run.

## The contract

```typescript
export class MyLoop extends AgentLoop {
    get initialNode () {
        return this.nodes.respond
    }

    get nodes () {
        return {
            respond: this.respond,
        }
    }

    get name () {
        return 'my-loop'
    }

    get version () {
        return '1.0.0'
    }

    get author () {
        return { name: 'You', email: 'you@example.com', website: 'https://example.com' }
    }

    private async respond (ctx: RunContext, harness: Harness): Promise<void> {
        harness.reply('Hello!')
        ctx.chat.state?.setStatus(AgentStatus.IDLE)
    }
}
```

- `nodes` is a getter, so it can reference node methods declared later in the class.
- `initialNode` is where a new task starts. Return a direct reference such as `this.nodes.respond` so a typo is caught by TypeScript.
- `name` is stored on the chat so `openloops` knows which loop drives it. Bump `version` every time the loop or its prompts change; it is recorded in the metadata of every turn.
- A node decides what runs next with `harness.setNextNode(...)`. The loop stops when a node leaves the status as `idle`, `failed`, `awaiting_user_input` or `awaiting_user_confirmation`.

Nodes are called with the loop as `this`, so private helpers work as usual.

## `RunContext`

The first argument of a node is everything it needs to read:

```typescript
ctx.currentMessage
ctx.actor
ctx.requestContext
ctx.identity
ctx.chat
ctx.task
ctx.chatOptions
ctx.tools
ctx.history
ctx.summary
ctx.files
ctx.memory
ctx.attachments
ctx.images
ctx.skillParams
ctx.baseParams
ctx.logger
```

- `ctx.chat` is the `Chat` entity: state, settings, messages and tasks.
- `ctx.task` is the active `AgentTask`, if one exists.
- `ctx.history`, `ctx.summary` and `ctx.files` are the recent messages, the summary of the older ones and the files of the chat.
- `ctx.attachments` are the files of the message. `ctx.images` are its images, only when all its files are images and the model accepts them. A node listed in the `imageNodes` getter of the loop runs while the images are still being read, so it gets `ctx.images` without `ctx.attachments`. Before any other node the harness waits for their text. Pass `images: ctx.images` to `Skill.run` to send them to the model.
- `ctx.memory` is what is kept about the user, or `undefined` when [memory](memory.md) is off.
- `ctx.skillParams` is what you spread into `Skill.run`. See [skills](skills.md).
- `ctx.baseParams` is what a `Tool` receives next to its arguments.

## `Harness`

The second argument is the services of the [harness](harness.md) that the loop can call:

| Member | What it does |
| --- | --- |
| `reply(content)` | Sends a message to the user. |
| `updateMemory(output, opts)` | Applies the `remember` of a model output. See [upgrading to 0.33](upgrading-to-0.33.md#custom-loops). |
| `executionMode` | `interactive` or `autonomous`, taken from the run. |
| `answerQuestion(question)` | In an autonomous run, answers a question of the model on behalf of the absent user and returns the answer, or `undefined` when it cannot. In an interactive run it always returns `undefined`, and the loop pauses and asks the user. |
| `setNextNode(node)` | Chooses the next node. `undefined` falls back to the initial node on the next message. |
| `toolCatalog()` | Returns the tools to declare to the model and the context that describes the rest. Handles discovery and MCP servers. |
| `searchTools(keywords, opts)` | Ranks the available tools by keyword. `opts.server` limits it to one MCP server. |
| `ensureTools()` | Loads the list of MCP servers and returns the tools known so far. |
| `runAction(action, opts)` | Runs an action through the tool pipeline. |
| `requiresApproval(action)` | Tells whether an action needs the user's confirmation before it can run. |
| `requestApproval(actions, { resumeAt })` | Asks the user to confirm and resumes at `resumeAt` once they answer. |
| `workspace` | Saves and reads notes and large outputs of the task. |

Always go through `runAction`. It applies validation, grounding checks, duplicate protection, output offloading and the approval rules described in [harness](harness.md#tool-pipeline). Do not call `tool.run` yourself.

## Tasks

A task is one thing the user asked the agent to do. A later "actually, search the web instead" starts a different task in the same chat.

```typescript
const task = ctx.task ?? ctx.chat.createTask(ctx.currentMessage)

ctx.chat.completeTask(task.id, 'summary')
ctx.chat.failTask(task.id)
ctx.chat.cancelTask(task.id)
ctx.chat.lastCompletedTask()
```

A task carries its ledger of actions (tool calls), the turns of the model, what the model learned and the schemas of the tools it has seen.

## Running skills

```typescript
const result = await mySkill.run({ ...ctx.skillParams, contextInjection: { goal: ctx.task?.goal } })
```

Every skill run is traced automatically. See [skills](skills.md).

## The shared skill

`openloops/loops` exports `fastResponder`, the skill that every loop can reuse as its first step: it answers general conversation directly, or says that it cannot and the loop continues with its reasoning.

The approvals and the answers of autonomous runs are written by skills that belong to the harness. They are internal, and you do not need to call them: `Agent` runs them for you when you use `harness.requestApproval` and `harness.answerQuestion`.
