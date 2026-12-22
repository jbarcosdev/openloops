# Integration guide

This page is for whoever builds the backend that uses `openloops`, a person or a coding agent. It tells you what to write. The other pages explain each piece in detail, and the [index](README.md) lists them.

## What the package is, and what it is not

`openloops` is a harness for agents, and it gives you a set of use cases that read and write MongoDB. It does **not** include an HTTP server, routes, controllers, sessions or authorization. Your backend owns those, and calls `openloops` from its own handlers.

Requirements: Node 24 or newer and a MongoDB database. Install it with `npm install openloops nanosaas` or `yarn add openloops nanosaas` (`nanosaas` is a peer dependency, at the exact version that `openloops` asks for), call `configure({ appName: 'openloops' })` once when your process starts, set the environment variables of [configuration](configuration.md), and import from the subpaths (`openloops/core`, `openloops/mcps`, and so on). Users, login and tokens come from `nanosaas` (see [authentication](authentication.md)).

## Tell your coding agent where this is

A coding agent only finds this documentation if something points it here. Add this to the `CLAUDE.md` or `AGENTS.md` of your backend, once:

```
This project uses the `openloops` package. Before writing code that uses it, read
`node_modules/openloops/docs/integration-guide.md`. Its full documentation is in
`node_modules/openloops/docs` and its examples are in `node_modules/openloops/examples`.
The package has no controllers: the authorization of every endpoint is the responsibility of this backend.
```

## The rule that matters most: always pass the user

The use cases check who owns every record, in the repository, with the `actor` you pass. Read [authorization](authorization.md) once.

- A record that is not the user's is answered as if it did not exist: a 404 `HttpError` from the functions that update or delete, and `null` from the getters, `getChatById` included.
- A call without `actor` fails with 401. Your endpoint is still the one that authenticates the request and builds the `actor` from the token.
- An administrator acts on the records of other users only with `scope: Scope.asAdmin(actor)`, and a worker or a webhook with `Scope.system('reason')`. Never build a scope from a value that comes from a request.

## Which endpoint calls what

| Your endpoint | `openloops` call |
| --- | --- |
| Send a message, with or without files | `new Agent({ loop, tools, guards }).run({ input: { message, chatId?, attachments? }, actor })` |
| Stop a running message | `Agent.interruptExecution(chatId, actor)` |
| List, read, delete chats | `listChatsByUser` (with `executionMode` to separate interactive from autonomous, `search` for the title and the messages, and `select` for a light history list), `getChatById`, `updateChat` to rename a chat with `title`, `deleteChat` |
| Poll the state of a chat | `getChatById({ id, select: { state: 1 } })`, or `getChatChanges({ id, after })` to also get only the new messages |
| Forks of a chat | `listForks`, `countForks`, `answerForks`, `cancelForks` (`openloops/forks`), and a worker with `createForkRunner(...).start()`. See [forks](forks.md) |
| Manage MCP servers | `createMcpServer`, `listMcpServersByUser`, `getMcpServerById`, `updateMcpServer`, `deleteMcpServer`, `verifyMcpServerConnection` |
| Approve or block an MCP server from a screen | `decideMcpServerTrust` |
| Usage of a chat or of an answer | `getLLMUsageByChat`, `getLLMUsageByMessage` |
| Usage statistics of a user | `getLLMUsageStats` |
| Create the schedule or the event trigger of an agent | `createAutomation`, `updateAutomation`, `listAutomationsByUser`, `getAutomationById`, `deleteAutomation`, `previewAutomationRuns` |
| Receive an event from another system | `receiveAutomationEvent`, public endpoint, authenticated only by the token of the automation |
| Tokens of an event automation | `issueAutomationEventToken`, `revokeAutomationEventToken`, `rotateAutomationEventTokens` |
| History of runs | `listAutomationRunsByAutomation`, `listAutomationRunsByUser` |
| "Run now" | `runner.runNow({ automationId, actor })` |
| Sign in, sessions, users | `login`, `refreshSession`, `logout`, `issuePasswordResetToken`, `resetPassword`, `changePassword`, `createUser`, `getUserById`, `updateUser`, `deleteUser` |

## Running the agent for a message

```typescript
import { Agent } from 'openloops/core'
import { AgiLoop } from 'openloops/loops'
import { Actor } from 'nanosaas/common'
import { inputGuards } from 'openloops/guardrails'

const actor = Actor.fromClaims({ userId: userIdFromYourAuth })

const agent = new Agent({
    loop: new AgiLoop(),
    tools: yourTools,
    guards: [inputGuards.blockCard],
})

const { data, error } = await agent.run({
    input: { message, chatId },
    actor,
})
```

- **Create an `Agent` for every run.** An instance keeps the state of the run it executes, so do not share one between requests that can overlap. Tools and guards are stateless and can be shared.
- **Choose the loop yourself.** There is no default. Use `AgiLoop`.
- **A chat runs one message at a time.** A message to a chat that is still running is refused with `errorCode` `AGENT_CHAT_BUSY` and not saved: keep it in the composer and let the person send it when the status stops being `processing`. See [one run per chat](agent.md#one-run-per-chat).
- **A run does not stream.** `agent.run` returns when the turn ends, which can take from seconds to minutes. Either give the request a long timeout, or start the run without waiting for it and let the client poll `getChatById` with `select: { state: 1 }` until the status stops being `processing`.
- **It does not throw for failures inside the run.** Read `error` and `data.state.status`. See [agent](agent.md#the-result).
- **Send the chat to your client with `data.toJSON()`**, after you have removed what the client must not see.

### Files and images

Your endpoint receives the upload and passes the bytes in `input.attachments` as `{ name, data }`. A message is always required.

- Limit the size and the number of files in your HTTP layer, before reading them: `openloops` takes by default up to 10 files, 20 MB per document and 3.75 MB per image, and you can change those with the [`attachments` option](attachments.md#limits).
- The originals are not stored unless the agent has a [file storage](files.md). With one, the message links each file with a `fileId`, and your endpoint can offer the download. Without one, keep the file in your own storage.
- Behind a Lambda, the file cannot go through your function when it is larger than the payload limit. Use a [direct upload](files.md#direct-upload-from-the-browser) and pass `{ fileId }` in the attachments.
- After the run, each user message keeps `attachments` with the `name`, the `format` and, when a file could not be read, the `error`. Show that error to the user.
- Phones often send HEIC photos, which are not read. Convert them to JPEG, and resize large photos, before the run.

See [attachments](attachments.md).

## What the client has to handle

Show `data.messages`, and look at `data.state.status`:

| Status | What your screen does |
| --- | --- |
| `idle` | Ready for a new message. |
| `processing` | A run is in progress. Show a loading state and offer to stop it. |
| `awaiting_user_input` | The agent asked a question. The answer is sent as a normal message in the same chat. |
| `awaiting_user_confirmation` | The agent needs an approval, for a destructive tool or for an MCP server. The question is the last message, and the answer is sent as a normal message in the same chat. |
| `failed` | Show `data.state.lastError.message` and let the user try again, unless `lastError.isRetryable` is `false`. `lastError.code` says what failed, see [error handling](agent.md#error-handling). |

Messages have a `source` (`user`, `model` or `harness`) and some have `excludeFromContext`. Messages with `source: 'harness'` are written by the system, for example a guardrail reply or an approval question, and you may want to style them differently. See [chats](chats.md).

## Reporting errors

Register one reporter when the process starts, before the first request, with `setErrorReporter` from `openloops/common`, and send what it receives to Sentry or to the tool you use. A failed run, a failed database call and the errors of the automations runner come to it. In a serverless deployment, import it at the top of each handler that uses `openloops`. Read [reporting errors](error-reporting.md).

## MCP servers

Your users register their own servers, and every server must be approved before the agent runs any of its tools. The approval normally happens in the chat. If you also want a screen, call `decideMcpServerTrust` with the hash of the manifest the user reviewed (`history[0].hash`). See [MCP servers](mcp-servers.md).

**Do not send `headers` or `history` of an MCP server to the client as they are.** `headers` hold credentials and `history` holds the full manifests. Mask the header values and send only what the screen needs, such as the name, `trust`, `status`, `lastError` and the hash of the latest manifest.

## Automations (scheduled and by event)

Three parts, as described in [automations](automations.md):

1. Endpoints that create and manage automations and read their runs, from the table above.
2. If you use event triggers, one public endpoint that calls `receiveAutomationEvent` with the token of the `Authorization` header. It answers 202 without running the agent, and it is the only call that does not need a `Actor`.
3. A worker process that you start once, with the options of the agent your automations should use:

```typescript
import { createAutomationRunner } from 'openloops/automations'

const runner = createAutomationRunner({
    agent: { tools: yourTools, guards: yourGuards },
    onRunFinished: async ({ automation, run }) => { /* notify the owner */ },
})

runner.start()
```

- It is safe to start the worker in several instances: a due automation or a queued event is taken by one of them.
- Stop it with `runner.stop()` when the process receives `SIGTERM`.
- Create the indexes with `ensureIndexes` from `openloops/db`, see [configuration](configuration.md#indexes). The ones of the automations are listed in [automations](automations.md#indexes).
- An automation that needs the user (a destructive tool, an unapproved server, a question) pauses its run, and the user answers in the chat of that run. Show those runs, which you can list with `listAutomationRunsByUser({ status: 'paused' })`.

## Security checklist

- Pass the `actor` of the request to every call, and build it from the verified token.
- Never take a `scope` from the body or the query of a request.
- Mask `headers` and `history` of MCP servers.
- Add input guards for what your product must never receive, such as card numbers.
- Mark your own destructive tools with `destructive: true`. The agent asks for confirmation before running them. Do not rely on a tool being treated as destructive by default, because it is not.
- Use `strictMode: true` in the agent when the tools of an MCP server must be reviewed by the user on every change.
- Keep API keys and the secrets of [configuration](configuration.md) out of the code. Values can be stored encrypted with the `ENC:` prefix. To serve several agents from one process, see [one process, several agents](configuration.md#one-process-several-agents).
- Set limits on how many automations and how often they run in your own layer, since `openloops` does not limit them yet.

## Common mistakes

- Sharing one `Agent` between concurrent requests.
- Sending the stored `runLock` of a chat to the client.
- Waiting for `agent.run` inside a request with a short timeout.
- Passing `chatId`, `automationId` or `mcpServerId` from the client without checking the owner.
- Treating `error` as an exception that is thrown. It is returned.
- Forgetting that a run in `awaiting_user_confirmation` is waiting for the next message of the user, and that the next message is the answer.
- Starting the automations worker without creating its indexes.
- Exposing the endpoint of events without logging the rejected ones, or sending the token in the URL instead of the `Authorization` header.
- Running the package on a real database without calling `ensureIndexes`.
