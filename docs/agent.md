# The `Agent`

`Agent` is the entry point of the [harness](harness.md), and it drives an `AgentLoop`. It owns everything a loop shouldn't have to think about: loading and saving the chat, dispatching to the right node, running guardrails, resolving tools (native and MCP), asking for confirmation, handling interruption requests, and tracking usage.

```typescript
import { Agent } from 'openloops/core'
import { AgiLoop } from 'openloops/loops'
```

## Creating an agent

```typescript
const agent = new Agent({
    loop: new AgiLoop(),
    tools: [],
    guards: [],
    identity: {
        name: 'Ava',
        gender: 'Female',
        role: 'Personal assistant and daily companion',
    },
    maxInputLength: 100_000,
    strictMode: false,
})
```

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `loop` | yes | none | An instance of a class extending `AgentLoop`. Use `AgiLoop` unless you wrote your own. See [loops](loops.md). |
| `forks` | no | off | Adds the tools that start parallel agents for the elements of a job: `{ maxPerGroup?, maxDepth?, onStarted? }`. See [forks](forks.md). |
| `tools` | no | `[]` | Extra native `Tool` instances. See [tools](tools.md). |
| `guards` | no | `[]` | Input guards that run before the model sees a message. See [guardrails](guardrails.md). |
| `identity` | no | none | Name, gender and role injected into every skill. |
| `productInfo` | no | none | Name, company and a short description of the product the agent serves, injected into every skill. |
| `maxInputLength` | no | `100000` | Longest message accepted, in characters. Longer messages are blocked by a built-in guard. |
| `maxIterations` | no | none | Limit of loop iterations in one run. Without it a run goes on while the loop does: `AgiLoop` stops by itself when a task makes no progress, and the spend is limited by your [quotas](quotas.md). Set it for a loop of your own, whose node could spin without calling the model. When reached, the run fails with `AGENT_MAX_ITERATIONS_REACHED`. |
| `runLeaseMs` | no | 60000 | How long a chat stays reserved for a run that stops renewing it, in milliseconds (see [one run per chat](#one-run-per-chat)). A run renews it every third of this time. It is a choice, not a measurement: short, so that a person who retries after a crash waits a minute at most, and long enough to bridge a slow write to the database. An integer of at least 3. |
| `stopOnUsageLimit` | no | `true` | The spend of a [`usageLimit`](#usage-limit) and of [`spendingQuotas`](quotas.md#in-a-run) is checked again before each loop iteration, and the run stops when the limit or a quota is reached. When `false`, it is checked only before the run starts. |
| `fallbackModel` | no | none | `{ provider, model }` used when neither the run, the chat nor the user chose a model. See [configuration](configuration.md#which-model-a-chat-uses). |
| `imageModel` | no | the model of the run | `{ provider, model }` that reads the [images](attachments.md#images) a user attaches. |
| `files` | no | none | Where the originals of the attached files are kept, for how long, the address of your viewer and the limits of the uploads. See [files](files.md#reference). Without it they are not stored. |
| `attachments` | no | see [attachments](attachments.md#limits) | Limits of what a message can carry: number of attachments, size of a document and of an image, and characters of text. |
| `taskContext` | no | see [harness](harness.md#the-turns-of-a-task) | `{ maxPromptTokens, keepRecentTurns }`: when the prompt of a long task goes over the limit, its older turns are reduced to one line per action. |
| `transformModelRequest` | no | none | Changes the body of each request to the model before it leaves, to add parameters of your provider. See [changing model requests](model-requests.md). |
| `strictMode` | no | `false` | When `true`, the user is always asked before the agent uses an MCP server whose tools changed after being approved. See [MCP servers](mcp-servers.md#how-the-agent-uses-the-servers). |

An `Agent` instance holds the state of the run it is executing, so run one conversation at a time per instance and create another instance for concurrent runs.

### One run per chat

A chat has one run at a time, whatever the instance or the process. A run reserves its chat when it starts, renews the reservation while it goes on (every third of `runLeaseMs`) and releases it when it ends, fails or is blocked. A message sent to a chat that another run is using does not start a run and is not saved: the result is `{ error, errorCode: 'AGENT_CHAT_BUSY' }` with no `data`, so show it to the person and let them send it again when the chat is free (`data.state.status` of the chat tells it, see the [integration guide](integration-guide.md)). A run that dies leaves the chat reserved only until its lease ends, so a chat does not stay in `processing` for ever for the other runs: the next message after `runLeaseMs` takes it. If a run stops renewing for longer than the lease (a process that was frozen) and another run takes the chat, the first one stops at its next step without saving anything and returns `errorCode: 'AGENT_CHAT_LOCK_LOST'`. The reservation is the `runLock` field of the stored chat, which is not part of `Chat`: do not send it to your client.

## Running a turn

```typescript
const result = await agent.run({
    input: {
        message: 'hi, how are you?',
        chatId: undefined,
    },
    options: {
        notifyOnCompletion: true,
        modelProvider: 'anthropic',
        modelName: 'claude-haiku-5-5',
    },
    actor,
    requestContext,
})
```

Omit `chatId` to start a brand-new chat. Pass an existing `chatId` to continue a conversation: `openloops` loads it, appends the new message, and resumes the loop exactly where it left off, including mid-confirmation or mid-question.

`options` are stored in the chat settings, so they stick for the following turns of that chat:

| Option | What it does |
| --- | --- |
| `modelProvider`, `modelName` | Model for this run, always together. It is saved in the chat and used by the next runs that do not send one. Without it, the model comes from the chat, the preference of the user and the fallbacks. See [configuration](configuration.md#which-model-a-chat-uses). |
| `thinkingEffort` | `low`, `medium` or `high`: how much the reasoning engine thinks before each response. Any other value makes the run fail before calling the model. It is saved in the chat only when you send it, and the next runs that do not send one reuse it. Without it, the reasoning engine uses `medium`. `high` is slower, so its model calls get twice the time limit (see [Timeouts](configuration.md#timeouts)). It does not change the fast responder, which always uses `low`. |
| `loopName` | Name of the loop driving the chat. Set automatically from the loop. |
| `executionMode` | `interactive` (default) or `autonomous`. See [Autonomous mode](#autonomous-mode). |
| `notifyOnCompletion` | Exposed as `agent.notifyOnCompletion` so a post execution hook can notify the user. |
| `isPrivateSession` | Stored in the chat settings for your application to use. |

`input.attachments` is optional. It carries up to `attachments.maxAttachments` (10 by default) files or images of the message, each with a `name` and its `data` or `text`, or the `fileId` of a [stored file](files.md). See [attachments](attachments.md).

`requestContext` is optional. It carries device, location and locale, which skills use to answer in the right time zone and language.

`trustedMcps` is optional. It gives the [MCP servers of this run](mcp-servers.md#trusted-mcps-of-a-run), already built with their headers, that the agent trusts without asking. They are never saved, so give them again in every run. `connectorTokens` and `appContext` give the [session of the user](connectors.md#the-session-of-the-user) in your product and where they are in it. `organizationId` is optional too: it is the organization in which the chat is held, and the one whose [connectors](connectors.md) the person may use. A new chat is created in it and keeps it for good (see [the organization of a chat](chats.md#the-organization-of-a-chat)); without it the agent uses the active organization of the `actor` and, failing that, the first organization of the person. The groups of the person in it decide which servers they see.

## Limits of a run

`runLimit` stops one run by what it spends or by the time it has. It is for what the other limits cannot know: the budget you give to one job, or the time that is left in a function that dies at a fixed moment (Lambda). It has no default, you decide both values.

```typescript
const result = await agent.run({
    input: { message: 'Register the invoices of March' },
    actor,
    runLimit: {
        maxCostUsd: 2,
        deadline: new Date(Date.now() + context.getRemainingTimeInMillis() - 30_000),
    },
})

if (result.runLimit) result.runLimit.reason
```

- `maxCostUsd` is the cost, in US dollars, of the model calls of this run (all the skills, as the providers charge them). It does not count what earlier runs of the chat spent: for that, use a [usage limit or a spending quota](quotas.md).
- `deadline` is a `Date`. Leave margin for the node that is running when it passes: a call to the model is not interrupted, so the run stops when that node ends.

The limits are checked between the iterations of the loop, never before the first one, so a run always does one step. When one is reached the chat is marked as `failed`, `data.state.lastError.code` is `AGENT_RUN_COST_LIMIT_REACHED` or `AGENT_RUN_DEADLINE_REACHED` (not retryable), the task is failed with everything it did saved, and the result carries `runLimit: { reason, spentUsd }` (`reason` is `RunLimitReason.COST` or `RunLimitReason.DEADLINE`). The model gets no last turn, because the limit is usually about not having time or money left. To go on, send a new message such as `continue`: the chat links the new task with the one that stopped, and it can read what was done. A value that is not valid (`maxCostUsd` not greater than 0, a `deadline` that is not a valid `Date`) fails the run before it starts.

## Usage limit

Pass `usageLimit` in the run to cap what a user can spend, in US dollars, in a period. For quotas stored in the database, in any currency and for plans, groups or organizations, use [spending quotas](quotas.md):

```typescript
const result = await agent.run({
    input: { message: 'hi' },
    actor,
    usageLimit: { maxCostUsd: 1, period: 'month' },
})
```

`period` is required and can be `day`, `week` (Monday to Sunday) or `month`. The period is calculated in the time zone of the user (UTC when it has none) and the spend is the cost of all the model calls of that user in it, from any chat and of any kind. The limit itself belongs to your application: `openloops` only checks it.

Before the run starts, if the spend is equal to or greater than `maxCostUsd`, the run does not start: no guard, no model call and no loop run. When the run continues an existing chat (`chatId`), the message of the user is saved in it with no answer, the status of the chat does not change, and the chat is returned in `data`. A chat with no messages takes that message as its title. With no `chatId`, or with one that does not exist, nothing is saved and `data` is `undefined`. The result carries the details:

```typescript
result.data
result.error
result.errorCode
result.usageLimit
```

`errorCode` is `USAGE_LIMIT_REACHED` and `usageLimit` is `{ used, limit, period }`. This is an expected rejection, so it is not sent to the [error reporter](error-reporting.md). The message that was saved is part of the history of the chat, so when the limit is lifted the next run reads it and the user can just say `continue`.

A run that starts under the limit finishes even if it goes over it, so the last run of a period can spend a little more than `maxCostUsd`. The spend is also checked before each later iteration of the loop, so a long task stops when the limit is reached in the middle of it. The chat is then marked as `failed` with `USAGE_LIMIT_REACHED` (not retryable) in `data.state.lastError`, and the result carries the same `errorCode` and `usageLimit`. That costs one query per iteration: create the agent with `stopOnUsageLimit: false` to check only before the run.

A common setup is one limit per plan, chosen by your application and passed in every run:

```typescript
const limits = {
    free: { maxCostUsd: 0.1, period: 'month' },
    paid: { maxCostUsd: 1, period: 'month' },
} as const

const result = await agent.run({
    input,
    actor,
    usageLimit: limits[userPays ? 'paid' : 'free'],
})

if (result.errorCode === 'USAGE_LIMIT_REACHED') {
    const { used, limit, period } = result.usageLimit!
}
```

The spend is the one that [usage tracking](usage.md) reports, so `getLLMUsageStats` shows the same figure that the limit compares. Examples: [limit by plan](../examples/run-agent/run-agent-with-usage-limit.ts) and [stopping in the middle of a run](../examples/run-agent/run-agent-with-usage-limit-stop.ts).

## Autonomous mode

An autonomous run is one where nobody is in the chat while the agent works, for example a scheduled task. Pass the mode in the run:

```typescript
await agent.run({
    input: { message: 'Every morning, summarize my open tickets' },
    options: { executionMode: 'autonomous' },
    actor,
})
```

`actor` is still required: it owns the chat and the MCP servers. What changes while a run is autonomous:

- The model is told that nobody is present, so it plans the whole task and writes a complete final answer.
- Questions the model sends with `harness_ask_user` are answered by an automatic evaluator, a skill that only knows the context of the task. The model receives the answer marked as automatic and is told to use its judgment. The evaluator never grants permissions and says it cannot decide when the context does not settle the question. At most 3 questions per task are answered this way.
- Whatever needs the user (a destructive tool, an MCP server that was not approved or that changed in a way that needs review, a question the evaluator cannot answer) pauses the run. The chat stays in `awaiting_user_confirmation` or `awaiting_user_input` with the question as its last message. The user opens the chat and answers, and the task continues where it stopped.
- Small changes in an approved MCP server are still approved by the review skill, as in an interactive run. A server used for the first time, or any change with `strictMode: true`, always pauses the run.

The mode is saved in `chat.settings.executionMode` when the chat is created and is not changed later. Each run takes its mode only from its own `executionMode` option and is interactive when it is not given, so a user who continues an autonomous chat by hand is working interactively and the chat is still listed as autonomous. See [chats](chats.md#listing-a-users-chats).

- The first step of the loop, the one that answers conversation directly, is skipped: the task goes straight to the reasoning engine.
- Each question of the model and its automatic answer are saved in the chat history so the user can see them later, marked with `source` and excluded from the context of the model.

Only `AgiLoop` supports autonomous mode.

To run an agent on a schedule, see [automations](automations.md).

## The result

`agent.run` does not throw for failures inside the run. It returns:

```typescript
const { data, error } = await agent.run({ input, actor })

data?.lastAnswer
data?.messages
data?.tasks
data?.state?.status
```

- `data` is the `Chat` after the turn, or `undefined` if the chat could not even be created.
- `error` is a message you can show to the user, present only when the run failed. The chat is marked as `failed` and saved.
- `errorCode` and `usageLimit` are present only when the run was stopped by a [usage limit](#usage-limit).
- `runLimit` is present only when the run was stopped by a [limit of the run](#limits-of-a-run).

`data.state.status` tells you where the conversation is:

| Status | Meaning |
| --- | --- |
| `idle` | The task finished and the agent is ready for a new request. |
| `processing` | A run is in progress. |
| `awaiting_user_input` | The agent asked a question. Send the answer as the next message. |
| `awaiting_user_confirmation` | The agent asked the user to approve an action. Send the answer as the next message. |
| `failed` | The run failed. `data.state.lastError` has the code and message. |

## Confirmations

When the loop is about to run a tool that is destructive, or a tool from an MCP server the user has not approved yet, the agent stops, asks the user in the chat and leaves the status as `awaiting_user_confirmation`. The user's next message is read by the `confirmation_gate` skill:

- A yes runs the pending actions. For an MCP server, the harness records the approval on behalf of the user.
- A no cancels the task. For an MCP server, it is blocked.
- An unclear answer makes the agent ask again.

You do not implement any of this. See [harness](harness.md#approvals).

## Identity

Pass `identity` once when constructing the `Agent` and it is injected into every skill's context. This is how you reskin an agent (name, personality framing) without touching a single line of loop or skill code.

Keep `role` short: what the agent is, like "AI personal finance assistant".

## Product info

```typescript
const agent = new Agent({
    loop: new AgiLoop(),
    identity: { name: 'Ava', gender: 'Female', role: 'AI personal finance assistant' },
    productInfo: {
        name: 'YNAB',
        company: 'You Need A Budget, LLC',
        about: 'Personal finance app that tracks income and expenses and imports receipts from email.',
    },
})
```

`productInfo` tells the agent which product it serves: `name`, `company` and `about` (one or two sentences on what the product is and which data or actions it manages). All of them are optional and it is injected into the context of the skills next to the identity. The fast responder has no tools, so it uses `about` to decide what it answers on its own (greetings and general knowledge) and what it hands to the reasoning engine (anything about the product, the agent or the data of the user). Keep it short because it travels in every call, and leave the details (features, plans, links) to your tools.

## Tools

```typescript
agent.addTool(myCustomTool)
agent.tools
```

Tools you add are available for the whole run, next to the tools of the user's MCP servers. `agent.tools` also includes the MCP tools that have been loaded so far in the current run. See [tools](tools.md) and [MCP servers](mcp-servers.md).

## MCP servers

You never call anything MCP-related on `Agent`. At the start of a turn the agent looks up the user's registered servers and shows them to the model as an index (name, description, state). It connects to a server only when the model asks for its tools, checks that its manifest is the one the user approved, and disconnects every session at the end of the turn, including when the turn fails.

```typescript
agent.mcps
```

`agent.mcps` is the list of `McpServer` entities known during the current turn. See [MCP servers](mcp-servers.md).

## Guardrails

```typescript
import { inputGuards } from 'openloops/guardrails'

agent.addGuard(inputGuards.blockCard)
```

Guards run on the user message before any model call. See [guardrails](guardrails.md).

## Hooks

```typescript
agent.addHook('pre_execution', () => {
    // runs once, right before the loop starts
})

agent.addHook('post_execution', async () => {
    if (agent.notifyOnCompletion) {
        // send a push notification, etc.
    }
})
```

Hooks do not run when a guard blocks the message, because the loop never starts.

## Activity updates

```typescript
const stop = agent.onActivity(activity => {
    stream.write(`event: activity\ndata: ${JSON.stringify({ activity })}\n\n`)
})

await agent.run({ input: { chatId, message }, actor })

stop()
```

The listener receives every change of the activity of the run while it is in progress. It gets no start or end marker: the run is over when `agent.run()` resolves. This is the only place where the activity is available: it is not saved with the chat. It does not receive a value that repeats the previous one. With `AgiLoop` the value is a short sentence written by the model in the language of the conversation, such as `Searching your flight expenses for August`, shown from the answer that asked for the actions until the next answer. When the model gives none, the listener hears nothing and the client keeps what it shows. See [loops](loops.md#agiloop).

- The listener belongs to that `Agent` instance and to the chat of its current run. Nothing is shared between instances, so concurrent runs in the same process, even of different users, never hear each other. As always, create one `Agent` per run and do not share it between concurrent requests.
- It is called synchronously from the loop, so keep it fast and do not await inside it. An error thrown by a listener is logged and ignored, the run goes on and the other listeners still run.
- `onActivity` returns a function that removes the listener.
- The activity is not saved, so it does not cost a write: the chat is saved only when something else changes, such as a message, the status or the task, and when the run ends.
- Past values are not replayed. If a client connects late or loses its connection, read the chat and use its `state.status`.

## Stopping a running turn

```typescript
await Agent.interruptExecution(chatId, actor)
```

Call it from a separate request while `agent.run()` is still executing, for example when the user presses stop. The running loop checks for the request before every node and stops cleanly. The next message in that chat starts again from the initial node of the loop.

`agent.stopAgent()` stops the loop of the same instance from your own code.

## What gets stored

For every chat, `openloops` persists the chat and its messages, the tasks, every action (tool call) with its result, the traces of each node and skill, and the workspace items that hold large tool outputs and notes. Every LLM call is recorded with its cost, see [usage](usage.md).

## Error handling

If a turn fails for any reason, `Agent` marks the chat as failed, saves it, closes any open MCP session and returns the error in `result.error`. LLM failures such as rate limits, exhausted quota or a model that does not answer in time (`LLM_TIMEOUT`) carry a user-facing message and a retryable flag in `data.state.lastError`, together with a code that says what failed:

| Code | Meaning | Retryable |
| --- | --- | --- |
| `LLM_RATE_LIMITED` | Too many requests. | yes |
| `LLM_QUOTA_EXCEEDED` | The quota of the provider is exhausted. | no |
| `LLM_UNAVAILABLE` | The provider is unavailable or overloaded. | yes |
| `LLM_TIMEOUT` | The model did not answer in time. | yes |
| `LLM_UNSUPPORTED_PARAMETER` | The model rejects a request setting. | yes |
| `LLM_AUTH_FAILED` | The provider rejected the credentials. | no |
| `LLM_CONTEXT_TOO_LONG` | The conversation does not fit in the context of the model. | no |
| `LLM_CONTENT_FILTERED` | The provider blocked the request or the answer. | no |
| `LLM_INCOMPLETE_RESPONSE` | The model stopped before it finished. | yes |
| `LLM_FAILED` | Anything else. | yes |

The provider tells these apart with free text, so a message that does not match any of them ends in `LLM_FAILED`.

A failed run is also handed to the error reporter you registered, with the `code`, the `chatId` and the `userId`. See [reporting errors](error-reporting.md).
