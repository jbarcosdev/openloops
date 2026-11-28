# Configuration

`openloops` reads its configuration from environment variables, through `nanosaas`. Call `configure({ appName: 'openloops' })` once when your process starts (the package never calls it for you): `appName` gives the prefix of the variables below (`OPENLOOPS_`), the default database and the issuer of the tokens. Nothing loads `.env` for you. Copy `.env.example` and fill in what you use.

| Variable | Required | What it is for |
| --- | --- | --- |
| `OPENLOOPS_DB_URI` | yes | MongoDB connection string. |
| `OPENLOOPS_DB_NAME` | no | Database name. Defaults to `openloops`. |
| `OPENLOOPS_MONGO_MAX_POOL_SIZE` | no | Most connections each process keeps open to MongoDB. Defaults to `3`, which suits serverless functions, where every instance handles one request at a time. Raise it for a long-running server. |
| `OPENLOOPS_ENCRYPTION_KEY_V<N>` | only if you use `ENC:v2:` values | Master key of version `N` of the [encrypted values](#encrypted-values), random and 32 characters or more. |
| `ANTHROPIC_API_KEY` | for the default model | API key of the default provider, `anthropic`. |
| `OPENAI_API_KEY`, `GEMINI_API_KEY` | for those providers | API keys of the other providers you choose per chat. |
| `JWT_SECRET` | for `login` and for event automations | Secret that signs the tokens of the sessions, of the reset of a password and of [event automations](automations.md#the-token). See [authentication](authentication.md). |
| `SERPER_API_KEY` | for `webSearchTool` | See [tools](tools.md#built-in-tools). |
| `SLACK_BOT_TOKEN` | for `sendSlackMessageTool` | See [tools](tools.md#built-in-tools). |
| `AUTOMATIONS_POLL_INTERVAL_MS` | no | How often the runner of [automations](automations.md) checks what is due, in milliseconds. Defaults to `60000`. |
| `AUTOMATIONS_LEASE_MS` | no | How long an automation stays locked while it runs, in milliseconds. Defaults to `600000`. |
| `AUTOMATIONS_MAX_QUEUED_RUNS` | no | How many events of one automation can wait to run. The next ones are recorded as skipped. Defaults to `10`. Read by the endpoint that receives the events. |
| `LLM_FALLBACK_PROVIDER`, `LLM_FALLBACK_MODEL` | no | The model to use when nothing else chooses one, for the whole deployment. Set both or neither. See [Which model a chat uses](#which-model-a-chat-uses). |
| `LLM_CALL_TIMEOUT_MS` | no | Longest time to wait for one attempt of a model call, in milliseconds. Defaults to `60000`, and calls with the `high` thinking effort get twice as much. See [Timeouts](#timeouts). |
| `MCP_TOOL_TIMEOUT_MS` | no | Longest time to wait for a tool of an MCP server, in milliseconds. Defaults to `60000`. See [Timeouts](#timeouts). |
| `SENTRY_DSN` | no | **Deprecated.** Errors are reported to Sentry when set and no reporter is registered, unless `IS_LOCAL` is `true` or `NODE_ENV` is `development`. It needs `@sentry/node` installed in your project. Use [`setErrorReporter`](error-reporting.md) instead. |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | no | Traces every LLM call in Langfuse when all three are set. |
| `IS_LOCAL`, `NODE_ENV` | no | Local development switches. With `IS_LOCAL` set to `true`, or `NODE_ENV` set to `development`, the logger prints colored logs if `pino-pretty` is installed in your project (it is a dev dependency of this package, so install it yourself: `yarn add -D pino-pretty`), and plain JSON otherwise. |

## Encrypted values

Any value can be stored encrypted, as `ENC:v2:<key id>:<data>`. It is decrypted when it is read, with the master key named by its key id (`OPENLOOPS_ENCRYPTION_KEY_V<N>`), and only where it was made: the name of the variable and, in a multi tenant runtime, the id of the tenant are part of what authenticates it. Rotate a key by encrypting new values with the next version and keeping the old key until nothing uses it.

```ts
import { encryptConfigValue, generateEncryptionKey } from 'nanosaas/common'

generateEncryptionKey()
encryptConfigValue('ANTHROPIC_API_KEY', 'sk-ant-...')
encryptConfigValue('ANTHROPIC_API_KEY', 'sk-ant-...', { tenantId: String(agent._id) })
```

The earlier format (`ENC:` and `ENC:v1:`) is not read. Migrate once with `reencrypt` of `nanosaas/common`, giving it the function that decrypts the old values. See the documentation of `nanosaas` about encryption.

## One process, several agents

By default the configuration is read from the environment, which is one configuration per process. To serve several agents from the same process, for example one function that runs every agent of a platform, run each request with its own configuration:

```ts
import { runWithTenant } from 'nanosaas/common'

await runWithTenant(String(agent._id), configsOfThisAgent, () => handleRequest(event))
```

`configsOfThisAgent` is an object with the same names as the variables of this page (`OPENLOOPS_DB_URI`, `OPENLOOPS_DB_NAME`, `JWT_SECRET`, `ANTHROPIC_API_KEY`...), and its values can be encrypted. Everything that runs inside the callback, including what it awaits, reads those values and never the environment, so a name that is missing from the object is empty and does not fall back to the environment. Outside of `runWithTenant` nothing changes.

Each agent can use its own database, even in its own cluster: the repositories resolve the database name and the connection on every call, and the connections are shared by connection string. The API key of the provider is sent with each model call, so two agents never use each other's key. See the example [run-agent-multi-tenant](../examples/run-agent/run-agent-multi-tenant.ts).

Pass the configuration of a request to `runWithTenant` before creating the `Agent` and before resolving the user, and do not keep the result of `secretManager.get` between requests.

## Which model a chat uses

Every time an agent runs, the model is the first one of this list that exists:

1. **The model sent in that run** (`modelProvider` and `modelName`, always together). It is saved in the chat as the last one used.
2. **The model saved in the chat.** If a run does not send one, the chat keeps using the last one that was sent, even if the user changed it between runs.
3. **The default model of the user** (`preferences.defaultModel`, see [users](users.md#default-model)). It is used when the chat has no model yet, and it is saved in the chat.
4. **The `fallbackModel` of the agent** (`new Agent({ fallbackModel: { provider, model } })`).
5. **The fallback of the backend**: the variables `LLM_FALLBACK_PROVIDER` and `LLM_FALLBACK_MODEL`, which must be set together.
6. **The fallback of the client**: `anthropic` with `claude-haiku-5-5`.

The model that is chosen is always saved in the chat, so changing the preference of a user or a fallback only affects the chats that start afterwards. Calls that are not made by an agent, such as the `call_ai` tool, use the default model of the user, then the fallback of the backend, then the one of the client.

### The fallback of the client

The last fallback is `anthropic` with `claude-haiku-5-5`, so `ANTHROPIC_API_KEY` is the only model key you need to start.

It was chosen with the project's own evals (the `evals/` folder of the repository, results of 2026-10-12), in the default `plain_chat` mode and next to `gpt-6-luna`, `gpt-4o-mini` and `gemini-2.5-flash`. The skill rows use the real prompt of the reasoning engine:

| | `claude-haiku-5-5` | Others in the same evals |
| --- | --- | --- |
| Accuracy of the reasoning engine skill | 20 of 20 runs, in two executions | 20 of 20 for `gpt-6-luna`, 10 of 10 for `gpt-4o-mini` (one execution), 17 of 20 for `gemini-2.5-flash` |
| Accuracy on the 10 case model suite | 30 of 30 runs | 30 of 30 for `gpt-6-luna`, 27 of 30 for `gpt-4o-mini` |
| Prompt tokens read from the cache | 70% to 71% | 53% to 55% for `gpt-6-luna`, 62% for `gpt-4o-mini`, 44% to 73% for `gemini-2.5-flash` |
| Price per million tokens | $0.10 input, $0.50 output, $0.01 cached input | $0.10 and $0.50 for `gpt-6-luna`, $0.15 and $0.60 for `gpt-4o-mini` |

It is in the low price tier, it makes the most of the prompt cache, which matters because the prompt of an agent is large and repeats in every cycle, and it was among the most accurate. These are small samples (10 runs per setup in the skill evals, 3 repetitions per case in the model suite) and results change as providers update their models, so run the evals again before relying on the numbers for another prompt or model.

## Timeouts

A model call that never answers would block the whole run, so every attempt has a time limit:

- **Model calls.** An attempt that does not answer within `LLM_CALL_TIMEOUT_MS` (60 seconds by default) is cancelled and the same call is made again, up to 3 attempts in total. A call with the `high` thinking effort, which thinks for longer, gets twice that time. When all of them time out, the run fails with the error code `LLM_TIMEOUT` and a message for the user, and the chat is left as `failed` so the user can send the message again. Waiting for a provider that asks to slow down is a separate mechanism and is not affected.
- **Tools of MCP servers.** A tool that does not answer within `MCP_TOOL_TIMEOUT_MS` (60 seconds by default) fails. The time starts again every time the server reports progress, so a long tool that is alive is not cut off. A tool call is never repeated automatically, because it may have changed something. The model is told that the result is unknown and that it must check before repeating it.
- **Langfuse.** Sending the trace of a call to Langfuse waits at most 5 seconds. If it takes longer or fails, the run continues without it.

A value that is not a positive whole number is ignored and the default is used.

## Choosing the model

Choose the model of a chat when you run it:

```typescript
await agent.run({
    input: { message: 'hi' },
    options: { modelProvider: 'anthropic', modelName: 'claude-haiku-5-5' },
    actor,
})
```

The provider and the model go together: sending only one of them is an error. The choice is saved in the chat and used for its next runs until you send another one. Set the API key variable that the provider expects.

The model call goes through a single client that retries, cancels and repeats an attempt that does not answer in time, waits when the provider asks to slow down, drops a temperature setting the model rejects and turns provider errors into messages that are safe to show to the user.

## Indexes

The collections of the package are queried by owner, chat, task and date, so they need indexes. Without them every query reads the whole collection. Create them once per deployment, and again after upgrading the package, with the helper that lists them all:

```ts
import { MongoClient } from 'mongodb'
import { ensureIndexes } from 'openloops/db'

const client = new MongoClient(process.env.OPENLOOPS_DB_URI as string)
await client.connect()
console.log(await ensureIndexes(client.db(process.env.OPENLOOPS_DB_NAME || 'openloops')))
await client.close()
```

It covers `llm_calls`, `chats`, `agent_tasks`, `agent_actions`, `agent_traces`, `workspace_items`, `mcp_servers`, `automations` and `automation_runs`. It is safe to run again: an index that already exists is left as it is. Collections of your own application are not included.

## Reporting errors

The package does not choose a tool to report errors: you declare one function, once, and it receives the errors that the package catches. Read [reporting errors](error-reporting.md).

## What is recorded

- Every LLM call, with its response, tokens and cost. See [usage](usage.md).
- A trace for every node and skill of a run, with the reasoning of the model. They are stored per chat for debugging and audit.
- The full ledger of actions of every task, with arguments, results and errors.
