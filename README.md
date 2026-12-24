# Openloops

**Build production-ready, multitenant AI agents for your SaaS in minutes, not days, weeks, or months.** · [openloopsai.co](https://openloopsai.co)

Openloops is an open source **harness** for building AI agents. An agent is three things: a **model** that thinks (the engine), a **harness** that gives it hands, memory and rules (the chassis), and the **interface** you build on top, with your tools and MCP servers (the body). Anthropic and OpenAI give you the engine. Openloops gives you the chassis, with the AGI loop, the tools and everything an agent needs in production. You build the body: a customer support agent, a financial auditor, a meeting copilot. Change the model, or the product, and the rest stays the same.

**Want to see it working?** [Try the live demo](https://openloopsai.co/#demo), a real agent running on Openloops, with nothing to install.

<p align="center">
  <img src="https://raw.githubusercontent.com/jbarcosdev/openloops/main/docs/assets/harness-car.svg" alt="A car made of an engine (the AI model), a chassis (Openloops) and a body (your interface). The body changes between a personal assistant, customer support, a meeting copilot and your own idea, while the engine and the chassis stay the same." width="560">
</p>

```typescript
import { Agent } from 'openloops/core'
import { Actor, Logger } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'
import { fetchUrlTool } from 'openloops/tools'

const logger = new Logger()
const actor = Actor.fromClaims({ userId })
const agent = new Agent({ loop: new AgiLoop() })

agent.addTool(fetchUrlTool) // reads web pages as text, it needs no key

const result = await agent.run({
    input: { message: 'what is the current price of Bitcoin?' },
    actor,
})

logger.info(result.data.lastAnswer, '[Demo] Result')
```

That's it. The agent is persisted, resumable, and scoped to that one user, with tool execution, guardrails, and observability already wired in. No message table to design, no state machine to debug by hand, no MCP adapter to write.

## What the harness gives your agent

A model alone only chats. The harness is what lets it act, safely, for many users:

| Part | What it does | In `openloops` |
| --- | --- | --- |
| **Transmission** | Takes the model to the outside world | Your tools and MCP servers, found on demand and validated before they run. See [tools](docs/tools.md) and [MCP servers](docs/mcp-servers.md) |
| **Brakes** | Stops the agent when it should stop | Confirmation of destructive tools, approval of MCP servers, input guardrails, timeouts and the detection of a task that makes no progress. See [guardrails](docs/guardrails.md) and [the harness](docs/harness.md) |
| **Logbook** | Remembers and records everything | Chats, tasks, every tool call, traces, and usage and cost per call. See [chats](docs/chats.md) and [usage](docs/usage.md) |
| **Steering** | Decides how the agent is driven | Interactive and autonomous runs, scheduled automations, stopping a run, and the model per chat and per user. See [the Agent](docs/agent.md), [automations](docs/automations.md) and [configuration](docs/configuration.md) |

## Why it is a good harness

Not adjectives, mechanisms that you can read in the code and in the tests:

- **It rejects what the model invents.** An identifier that is not in the messages of the user or in a previous result never reaches a real system, and the same check applies to the final answer.
- **It does not let the model loop.** An identical call that already completed or failed is blocked, so the agent changes its approach.
- **It keeps the prompt small.** Large tool outputs go to a workspace and the model reads them on demand.
- **It keeps the prompt stable**, so the provider's cache is used. With the default model, about 70% of the prompt tokens were read from the cache in the project's evals. See [configuration](docs/configuration.md#which-model-a-chat-uses).
- **Nobody changes what your agent does in silence.** An MCP server must be approved before its first tool runs, and a change in its tools is reviewed again.
- **A call that never answers does not block a run.** It is cancelled and repeated, and a tool call that may have changed something is never repeated by itself.
- **It is measured.** The `evals/` folder compares models, call modes and the prompts of the skills with the same cases.

## Building a backend with it

If you or your coding agent are going to build the backend that uses `openloops`, start with the [integration guide](docs/integration-guide.md). It lists which endpoint calls which use case, what authorization is left to you (the package has no HTTP layer), how to run agents and scheduled automations, and a security checklist. The whole documentation is also shipped inside the package, in `node_modules/openloops/docs`, with an index for tools in [`docs/llms.txt`](docs/llms.txt).

To make sure that your coding agent reads it in every session, add this to the `CLAUDE.md` or `AGENTS.md` of your backend:

```
This project uses the `openloops` package. Before writing code that uses it, read
`node_modules/openloops/docs/integration-guide.md`. Its full documentation is in
`node_modules/openloops/docs` and its examples are in `node_modules/openloops/examples`.
The package has no controllers: the authorization of every endpoint is the responsibility of this backend.
```

## Built for your SaaS, not for one person

If you've stood up [OpenClaw](https://github.com/openclaw/openclaw), [Hermes Agent](https://github.com/NousResearch/hermes-agent), or [ZeroClaw](https://github.com/zeroclaw-labs/zeroclaw), you already know how good a single, always-on personal agent can feel. You also know what happens the moment you try to make it serve every customer of a product: there's no clean boundary between "my agent" and "your agent." Conversations, memory, and connected tools were never designed to be scoped per user in the first place.

`openloops` starts from the opposite assumption. Every chat, every task, every piece of context, and every connected MCP server is scoped to a `actor` from the ground up, not bolted on later. Two users, same deployment, completely separate agents, with zero risk of one seeing the other's history or tools.

## If you've already tried LangGraph or CrewAI

You know the pattern: before you write a single line of what your agent actually *does*, you're declaring a graph, wiring a checkpointer, and figuring out how tool retries and error states are supposed to work. Weeks in, you have an agent that technically runs, and a mental model of *why* it does what it does that only lives in your head, because the framework itself is a black box the moment something goes wrong in production.

`openloops` gives you a ready-made chassis: you add your tools and your MCP servers, embed the agent in your app, and the rest is already there. Persistence and tracing aren't something you configure. See the full comparison further down.

## What you get out of the box

- **Multitenant by design.** Chat history, task state, and MCP server configuration are all scoped per user, so the same deployment safely serves every one of your customers.
- **Zero-boilerplate persistence.** Messages, tasks, and every tool call your agent makes are saved automatically to MongoDB, and a conversation resumes exactly where it stopped, including in the middle of a confirmation or a question. You never write a `save()` call.
- **Safe tool execution.** Arguments are validated against the tool's schema, destructive tools wait for the user's confirmation, identical failing calls are blocked, identifiers the model invented are rejected before they reach a real system, and large outputs are kept out of the prompt. LLM calls retry with backoff and wait out rate limits.
- **Native MCP support with a trust flow.** Connect any MCP server and its tools become regular tools. Each server must be approved by the user before its first tool runs, and a server that changes its tools is reviewed again, so a third party cannot quietly change what your agent does.
- **Files and images.** Users attach documents, spreadsheets, PDFs, photos and screenshots to a message, and the agent answers about them or acts with what they say. See [attachments](docs/attachments.md).
- **A file storage.** Give the agent a folder, S3 or R2 and it keeps the original of every file: uploaded once, linked to the message and read again in later messages and other chats. The browser can send the file straight to the bucket, which is what a Lambda behind API Gateway needs. Files expire after the days you choose, and the agent cites the file it used with a link to your viewer. It can list the stored files of the user and read them, a short one whole and a long one only in the passages that match some words, saying the page and the paragraph where it found what it quotes. Your screen of documents lists, shows and deletes them with the same use cases. Every limit has a documented default and can be changed. See [files](docs/files.md).
- **Memory.** The agent remembers each user's preferences, facts and reminders, per organization, and brings them up when they matter. It is on by default. See [memory](docs/memory.md).
- **Connectors.** MCP servers of your own solution, kept in a catalog by an administrator and shared with organizations, groups or people. Each person connects with their own account or key. See [connectors](docs/connectors.md).
- **Autonomous runs.** The same agent can work without a person in the chat, for scheduled tasks. Whatever needs the user pauses the run in the chat, and the user answers there to continue. See [autonomous mode](docs/agent.md#autonomous-mode).
- **Automations.** Tasks that the agent runs by itself, on a schedule (daily, weekly, monthly or once, in the timezone of the user) or when another system sends an event, with signed tokens that can be revoked and a queue per automation. A worker runs what is due, safely across several instances, and keeps a history of every run with its chat. See [automations](docs/automations.md).
- **Forks.** A conversation splits a job made of many independent elements (200 invoices, 10 topics) into agents that work in parallel, each in its own chat. The user confirms once, the parent is woken only when a fork asks something or when they all finish, and the owner is notified. See [forks](docs/forks.md).
- **Your provider's parameters.** Change the body of each request before it leaves, for example to identify the person or to use an access program your organization was approved for. See [changing model requests](docs/model-requests.md).
- **Guardrails.** Input guards block messages with card numbers, emails, code or anything you define, before the model sees them. See [guardrails](docs/guardrails.md).
- **Usage and cost tracking.** Every LLM call is recorded. Get the tokens and cost of a chat or an answer, and per-user statistics by model and by period. Cap what a user can spend in a day, a week or a month with `usageLimit`. Store quotas in any currency per plan, person, group or organization. See [usage](docs/usage.md), [usage limit](docs/agent.md#usage-limit) and [spending quotas](docs/quotas.md).
- **Identity from `nanosaas`.** Users, login and tokens come from `nanosaas`, a peer dependency, so you don't need a parallel system just to have an identity to hand the `Agent`.
- **Any LLM provider, including local ones.** Built on [`@earendil-works/pi-ai`](https://www.npmjs.com/package/@earendil-works/pi-ai), so OpenAI, Anthropic, Google, and self-hosted models (e.g. via Ollama) all work the same way, chosen per chat.
- **Observability without ceremony.** Every LLM call is stored with its usage and cost, and every node, skill and guard writes a trace you can read back. To see all of it without building anything, use Studio of AIRunr for free: add the connection string of your agent at [airunr.co](https://airunr.co) and analyze traces, runs and calls. Errors go to one function that you register, so you report them to Sentry or to whatever tool you use.

On the roadmap: **sub-agent orchestration**, where an agent launches and coordinates other agents to split up a problem. A guide will come with it.

## See how little code this actually takes

Adding a custom tool:

```typescript
import { Tool, BaseParams } from 'openloops/tools'

export const greetUserTool = new Tool({
    name: 'greet_user',
    description: 'Greet the user',
    destructive: false,
    parameters: {
        type: 'object',
        properties: { firstName: { type: 'string', description: 'First name of the user' } },
        required: ['firstName'],
    },
    handler: async (params: BaseParams & { firstName: string }) => {
        return { data: { greeting: `Hi ${params.firstName}` } }
    },
})

agent.addTool(greetUserTool)
```

Connecting an MCP server for a user takes no code, just a record:

```typescript
import { createMcpServer } from 'openloops/mcps'

await createMcpServer({
    payload: { name: 'my-mcp', type: 'http', url: 'https://example.dev/api/mcp' },
    actor,
})
```

The next time that user talks to *any* agent, the server is there. The first time one of its tools is about to run, the agent asks the user to approve it.

An MCP server of your own solution, one the user never registers, is a connector: it goes in a catalog that an administrator manages, shared with organizations, groups or people, and authenticated with the account or the key of each person or a shared one. A server that is not part of the catalog is given in the run with `trustedMcps`. See [connectors](docs/connectors.md) and [MCP servers](docs/mcp-servers.md).

Blocking sensitive input:

```typescript
import { inputGuards } from 'openloops/guardrails'

agent.addGuard(inputGuards.blockCard)
agent.addGuard(inputGuards.blockEmail)
```

## How it compares to other frameworks

This is a comparison against the self-hosted, open-source versions of LangGraph and CrewAI, not their paid managed offerings, which do handle persistence and infrastructure for you the same way `openloops` does, at a cost. The columns for the other frameworks reflect their public documentation at the time of writing, so check their current docs before you decide.

| | `openloops` | LangGraph (self-hosted OSS) | CrewAI (self-hosted OSS) |
|---|---|---|---|
| Persistence | Built in, zero config (MongoDB) | You choose and configure a checkpointer: in-memory, SQLite or Postgres, the last two in separate packages | Memory is opt-in and stored as local files (ChromaDB and SQLite, or LanceDB in newer versions), tied to the machine |
| Multi-user scoping | Built in: chats, tasks, context, and MCP servers are per-user from the start | Conversations are scoped by a `thread_id`. Mapping them to users, and scoping memory and tools per user, is up to you | Not a concept of the framework, you build it |
| Tool execution & retries | Validation, confirmation of destructive tools, duplicate and invented-id protection, and LLM and MCP connection retries are built into the harness. A failed step goes back to the model, which decides how to continue | Per-node `RetryPolicy` and error handling that you configure | Retry limits are configured per agent or task |
| MCP support | Native: servers are a per-user record, tools load on demand, and every server goes through an approval flow | A separate package (`langchain-mcp-adapters`) with a client that you wire into the graph | Native `mcps` field on agents, or `MCPServerAdapter`. Servers are declared in code, not loaded per user |
| User management | Through `nanosaas` (peer dependency) | Not included, you build your own | Not included, you build your own |
| LLM usage/cost tracking | Included (`openloops/llmcalls`): per answer, per chat, and per-user statistics | Not included in OSS, available via paid LangSmith | Third-party integrations such as OpenLIT report token usage and cost |
| Observability | Traces and LLM calls stored per chat, Studio of AIRunr to analyze them for free (airunr.co), and a hook to report errors to the tool you use | Your own tracing setup, or paid LangSmith | Third-party integrations (Langfuse, OpenLIT, Arize Phoenix, Opik, Weave) that you set up |
| What you write | Your interface, your tools and MCP servers. The loop is included, and you can write your own | Nodes and the graph's edges, explicitly | Agents, tasks, and crew orchestration, declared per role |
| Mental model | A ready-made chassis: you connect your tools and embed the agent in your app | A graph you declare and compile ahead of time | A crew of role-based agents coordinated for you |

Neither approach is "wrong." LangGraph's explicit graph declaration is a deliberate design choice that gives you visual tooling (LangGraph Studio) and fine-grained control over parallel execution, and CrewAI's role-based model is a natural fit for problems that map cleanly onto a team of specialists. `openloops` trades some of that explicitness for a much shorter path from "I have an idea for an agent" to "it's running in production, for all my users."

## Quick start (local)

```bash
npm install openloops nanosaas
# or
yarn add openloops nanosaas
```

Spin up a local MongoDB with the included `docker-compose.yml`:

```bash
docker compose up -d
```

Create a `.env` file:

```bash
IS_LOCAL=true
NODE_ENV=development

OPENLOOPS_DB_URI="mongodb://localhost:27017/"
OPENLOOPS_DB_NAME='openloops'

# Only for ENC:v2: values, see docs/configuration.md
# OPENLOOPS_ENCRYPTION_KEY_V1=

# Default model provider (anthropic, claude-haiku-5-5)
ANTHROPIC_API_KEY=

# Other providers, only if you choose them per chat
OPENAI_API_KEY=
GEMINI_API_KEY=

# Required for login
JWT_SECRET=

# Optional, see docs/configuration.md
LLM_FALLBACK_PROVIDER=
LLM_FALLBACK_MODEL=

# Optional, in milliseconds
AUTOMATIONS_POLL_INTERVAL_MS=
AUTOMATIONS_LEASE_MS=
AUTOMATIONS_MAX_QUEUED_RUNS=
LLM_CALL_TIMEOUT_MS=
MCP_TOOL_TIMEOUT_MS=

# Optional, most MongoDB connections per process (default 3)
OPENLOOPS_MONGO_MAX_POOL_SIZE=

# Optional, see "Web search" and "Slack" below
SERPER_API_KEY=
SLACK_BOT_TOKEN=
```

Every variable is described in [`docs/configuration.md`](docs/configuration.md).

### Database

By default, `openloops` uses a database named `openloops` if `OPENLOOPS_DB_NAME` isn't set. You can point it at an existing database instead, but if that database already has other collections, we recommend using a **separate database** to avoid name collisions with your own collections. If you're starting a project from scratch, using a single unified database for everything (your app's data and `openloops`'s data together) is fine and often simpler.

### Web search

Most agents don't need a search tool. `fetchUrlTool` is built in, free and needs no key: it reads any web page as text, which is enough when the agent already knows the source (a docs page, a price page, an API).

The built-in `webSearchTool` is only for when you strictly need to search Google. It uses [Serper](https://serper.dev) and returns Google result snippets, not pages, so the agent still has to read the sources with `fetchUrlTool`. Create a free API key there and set `SERPER_API_KEY` in your `.env`. See [`docs/tools.md`](docs/tools.md).

### Slack

The built-in `sendSlackMessageTool` posts a message to a channel. Create a Slack app with the `chat:write` scope, install it in your workspace, invite the bot to the channel and set `SLACK_BOT_TOKEN` in your `.env`. See [`docs/tools.md`](docs/tools.md).

### Observability

- **Errors**: register one function with `setErrorReporter` and send them to Sentry or to the tool you use. See [reporting errors](docs/error-reporting.md).
- **LLM calls and traces**: every call is stored with its usage and cost (`openloops/llmcalls`), and every node, skill and guard writes a trace per chat that you can read back.
- **Studio**: to analyze traces, runs and calls without building anything, use Studio of AIRunr, free at [airunr.co](https://airunr.co). Add the connection string of your agent and observe it.

## Files and images

A message can carry files. Your app passes the bytes and the agent reads them, so "summarize this budget" or "register the expenses of this photo" work with no parsing on your side:

```typescript
import { readFile } from 'node:fs/promises'

await agent.run({
    input: {
        message: 'Register the expenses of this invoice',
        attachments: [{ name: 'invoice.jpg', data: await readFile('invoice.jpg') }],
    },
    actor,
})
```

| What the user sends | What the agent does |
| --- | --- |
| Text, Markdown, CSV, JSON, HTML, docx, pptx, xlsx or PDF with a text layer | Turns it into text, keeps it in the chat and searches it when it is long |
| A PNG, JPEG, GIF or WebP image | Writes down its content and keeps that text. A question about what the image shows is answered directly from the image |

Up to 10 files per message by default, and the limits of a message are options of the agent (`attachments`). Their content is treated as data, never as instructions. See [attachments](docs/attachments.md) for limits and behavior, and the examples with [documents](examples/run-agent/run-agent-with-attachments.ts) and [images](examples/run-agent/run-agent-with-images.ts).

### Keeping the files

By default the original is gone once the agent has read it. With the `files` option the agent keeps it, so the user can attach 30 invoices once and keep asking about them in later messages and other chats:

```typescript
import { LocalFileStorage } from 'openloops/files'

const agent = new Agent({
    loop: new AgiLoop(),
    files: {
        storage: new LocalFileStorage({ root: '/var/data/openloops-files' }),
        retentionDays: 30,
        viewerUrl: 'https://app.example.com/files',
    },
})
```

For S3 or R2 use `S3FileStorage` from `openloops/files/s3`, which takes the AWS SDK as an optional peer dependency. A file can be uploaded through your backend or straight from the browser to the bucket, it is only reached by its owner and from the organization where it was uploaded, and it expires after `retentionDays` (without it, never). When the agent cites a file, it writes a link made of `viewerUrl` and the id of the file, and your app decides how to show it. See [files](docs/files.md) and the [examples](examples/files).

## The AGI loop, and your own if you need it

The loop is the transmission of the harness: it decides how the agent reasons, when it asks for confirmation and whether it answers in one shot or works through a sequence of tools, and it lives in an `AgentLoop`. Most products never need to write one: `openloops` ships `AgiLoop`, a reasoning loop that answers directly when it can and otherwise works in cycles of think, act and observe until it has a final answer. What makes your agent yours is the interface you build and the tools and MCP servers you connect.

If you need full control, a loop is a single file with a handful of node functions, so writing your own is a matter of an afternoon, not a sprint. See [Building an `AgentLoop`](docs/loops.md).

## More examples

Every pattern above, and a lot more, lives as a runnable example in [`examples/`](examples), organized by domain: `run-agent`, `loops`, `tools`, `guardrails`, `automations`, `forks`, `mcps`, `chats`, `files`, `usage`, `users` and `errors`.

## Package structure

`openloops` is a single package with organized subpath exports, so you only pull in what you use:

| Subpath | What's in it |
|---|---|
| `openloops/core` | `Agent`, `AgentLoop`, `RunContext`, `Harness`: the harness |
| `openloops/loops` | Built-in loops (`AgiLoop`) and the skills shared by loops |
| `openloops/tools` | `Tool`, `BaseParams`, and built-in tools |
| `openloops/skills` | `Skill`, for writing LLM-backed reasoning steps inside a loop |
| `openloops/guardrails` | `Guard` and the ready-made input guards |
| `openloops/mcps` | MCP server management, connection check and trust decisions |
| `openloops/forks` | Forks of a conversation, their worker and their notifications |
| `openloops/automations` | Scheduled and event tasks, their runs and the runner that executes them |
| `openloops/chats` | Chats and their messages: list, read, update, delete |
| `openloops/tasks`, `openloops/traces`, `openloops/workspaces` | The state of a chat: its tasks and actions, its traces and the items of its workspace |
| `openloops/files` | Stored files: upload (through your backend or direct), list, download, temporary urls, delete and purge, with `LocalFileStorage` and the `FileStorage` interface |
| `openloops/files/s3` | `S3FileStorage` for S3 and R2. It uses the AWS SDK, an optional peer dependency |
| `openloops/memories` | The memory of each user: preferences, facts and reminders |
| `openloops/connectors`, `openloops/connectors/admin` | The MCP servers of your solution, and the catalog that an administrator manages |
| `openloops/llmcalls` | LLM usage and cost tracking |
| `openloops/quotas`, `openloops/quotas/admin`, `openloops/exchange-rates` | Spending quotas, their administration and the conversion of currencies |
| `openloops/db` | Indexes and migrations |
| `openloops/clients` | `LLMClient` and the HTTP clients used by built-in tools (e.g. Serper) |

## Learn more

- [Integration guide](docs/integration-guide.md)
- [Authorization](docs/authorization.md)
- [Documentation index](docs/README.md)
- [The `Agent`](docs/agent.md)
- [Building an `AgentLoop`](docs/loops.md)
- [How the harness works](docs/harness.md)
- [Tools](docs/tools.md)
- [Attachments and images](docs/attachments.md)
- [Files and file storage](docs/files.md)
- [Memory](docs/memory.md)
- [Connectors](docs/connectors.md)
- [Changing model requests](docs/model-requests.md)
- [Skills](docs/skills.md)
- [Guardrails](docs/guardrails.md)
- [MCP servers](docs/mcp-servers.md)
- [Forks](docs/forks.md)
- [Automations](docs/automations.md)
- [Chats](docs/chats.md)
- [User management](docs/users.md)
- [Upgrading to 0.51](docs/upgrading-to-0.51.md)
- [Upgrading to 0.45](docs/upgrading-to-0.45.md)
- [Upgrading to 0.33](docs/upgrading-to-0.33.md)
- [Migrating to 0.11](docs/migrating-to-0.11.md)
- [Authentication](docs/authentication.md)
- [LLM usage tracking](docs/usage.md)
- [Spending quotas](docs/quotas.md)
- [Configuration](docs/configuration.md)
- [Error reporting](docs/error-reporting.md)
- [Changelog](CHANGELOG.md)

## License

Apache-2.0, free and open source, including for commercial and enterprise use.

Questions? Reach out at jose@endeavourai.co.
