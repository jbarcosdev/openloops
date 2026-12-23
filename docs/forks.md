# Forks

A fork is an agent that works on one element of a job, in its own chat, while the conversation that started it goes on. Use them when a job is made of many independent elements (registering 200 invoices, researching 10 topics) and not for a single task.

The parent conversation calls one tool, `harness_start_forks`, with an instruction and the list of elements. The user confirms once. The parent run ends, the forks run in the background, and the parent is woken when a fork asks something or when all of them finished.

## Turn it on

```ts
const agent = new Agent({
    loop: new AgiLoop(),
    forks: { maxPerGroup: 1000, maxPerParent: 5000, maxDepth: 1, onStarted: () => runner.nudge() },
})
```

`forks` adds four tools to the agent:

| Tool | What it does |
| --- | --- |
| `harness_start_forks` | `instruction`, `items` (`key`, `input`, `file_id`) and `tools`. Destructive, so the user is asked once before anything starts. The destructive tools named in `tools` are approved for all the forks with that one answer. The MCP trust flow still applies to each server. |
| `harness_check_forks` | Counts by state, the questions that wait and the failures. With `status` it lists the forks of that state with their results, 20 per page. |
| `harness_reply_to_fork` | Answers one or more forks that wait (`awaiting_parent`) with the same message. |
| `harness_cancel_forks` | Cancels the forks that did not start or that wait. |

`CONTEXT.forks` shows the parent how many forks it has in each state.

- `key` is the identity of the element (a file id, an invoice number). Starting the same key again in the same conversation does nothing, so a retry never does the work twice. Keys are at most 200 characters.
- `maxPerGroup` (1000 by default) stops a model that sends a list without end.
- `maxPerParent` (5000 by default) is the most forks one conversation can have in all its groups together. Without it a model could start groups without end.
- `maxDepth` (1 by default) is how many levels of forks are allowed: with 1 a fork cannot start forks. A fork is a chat with `parentChatId`, and the lists of chats leave them out unless you pass `includeForks`.
- `onStarted({ parentChatId, groupId, count })` is called after the forks are saved. Use it to wake your worker or to launch a function. If it fails, the forks stay saved and the worker finds them on its next pass.

## The worker

Forks are executed by a worker, not by the run that created them. It is a bounded step you can run anywhere:

```ts
const runner = createForkRunner({
    agent: { tools: [webSearchTool], maxIterations: 30 },
    run: async ({ actor }) => ({ trustedMcps: [] }),
    maxConcurrent: 3,
})

runner.start()
```

`start` loops forever (every `intervalMs`, 5000 by default, or as soon as a fork finishes), `stop` waits for what is running. In a serverless platform call `claim` and `advance({ parentChatId, deadline })`, or pass `launch(claim)` to hand each claimed fork to another function (for example an asynchronous invoke) and call `execute(claim)` there.

| Option | Default | Meaning |
| --- | --- | --- |
| `maxConcurrent` | 1 | Forks of one parent that run at the same time. A sliding window, not fixed groups. Several workers respect it together. |
| `maxConcurrentRuns` | none | Forks one worker runs at the same time, whatever their parent. |
| `maxAttempts` | 2 | Failed attempts before the fork is left as failed. Only errors marked as retryable are retried. |
| `maxCostUsd` | none | Cost limit of one fork run. |
| `maxGroupCostUsd` | none | Cost limit of all the forks of a parent. The ones that did not start are cancelled with `FORK_GROUP_COST_LIMIT`. |
| `leaseMs` | 60000 | A fork is reserved for a worker and renewed every third of this time. A worker that dies loses it and another one takes it. |
| `notify` | nanosaas notifications | `false` turns the notifications off, a function replaces the delivery. |

`maxConcurrent`, `maxAttempts` and `leaseMs` are choices, not measurements: the real ceiling is set by the rate limits of your model provider and of the system the forks call.

## Limits and security

- **No fork bombs.** A fork cannot start forks (`maxDepth`), a group has at most `maxPerGroup` forks, a conversation at most `maxPerParent`, and the messages of one group together at most 10 million characters, because the instruction is copied into every fork. A fork that asks the parent more than 5 times (it gets 5 answers) is failed with `FORK_TOO_MANY_QUESTIONS`, so two models cannot talk for ever. A parent whose wake-up run fails is not woken again for the same news.
- **Money.** Nothing caps the spend of the forks by default: set `maxCostUsd` and `maxGroupCostUsd` in the runner, and pass `spendingQuotas` or `usageLimit` from `run` so the forks count against the plan of the owner.
- **One confirmation, with the tools in it.** `harness_start_forks` is destructive, so the user sees its arguments, `tools` included, and only the destructive tools named there are approved for the forks. Any other destructive tool pauses the fork (`awaiting_parent`) and the parent has to ask. MCP servers keep their own approval flow. In an autonomous parent the confirmation pauses the run until the user answers.
- **Data is not instructions.** What a fork writes (its question, its result, its error) reaches the parent inside `<fork_events>`, in one line per fork, marked as untrusted.
- **Who can do what.** Every use case checks the owner with the `actor`: `createForks` refuses a parent chat that is not the actor's, and `answerForks` and `cancelForks` only reach the forks of that parent. `approvedTools` of `agent.run` and `source: 'fork'` of the input are for your worker: never copy them from a request of a user.
- **Fairness.** A parent with a long queue and a full window does not hide the forks of other parents, and the parents are examined in random order, questions first, so one that is not ready does not hide the rest.

## States

`pending` -> `running` -> `completed` | `failed`. A fork that needs someone stops as `awaiting_parent` with its `question`, and goes back to `pending` when the parent answers with `harness_reply_to_fork`. `cancelled` is final. Nothing is deleted: when the parent chat is deleted, its forks and their chats are soft deleted.

The result of a fork is kept in the record cut to 500 characters. The whole answer is in the chat of the fork (`chatId`).

## How the parent is woken

`runner.wake()` (called by `tick`) tells each parent in a message with `source: 'fork'`:

- A question wakes the parent at once.
- Results and failures wait until no fork of that parent is pending or running, so many forks that finish together become one wake-up.
- The text of the forks goes inside a `<fork_events>` block that the model is told is untrusted data, like the event of an automation.
- A parent that is waiting for a user answer is not woken, and a parent that is running (`AGENT_CHAT_BUSY`) is tried again on the next pass. A user message that arrives while a wake-up runs gets `AGENT_CHAT_BUSY` like any other concurrent message: keep it in the composer and send it again.

The parent answers a question with `harness_reply_to_fork` if it can, or asks the user with `harness_ask_user` and then answers.

## Notifications

When a wake-up leaves the parent waiting for the user, the owner gets `openloops_attention`. When all the forks stopped, the owner gets `openloops_forks_finished`. Only wake-ups notify, never each fork. They go through `nanosaas/notifications`; the two types are registered when the worker is created, unless you registered them before.

`openloops_attention` is mandatory (it ignores muted channels) because the work is stopped until the person answers. Register at least one external channel (email, push) in your product, or the owner only finds the notification inside the app. Pass `notify` to localize the text or to send it somewhere else.

Examples: [`examples/forks`](../examples/forks) (`start-forks.ts`, `answer-forks.ts`, `run-fork-worker.ts`, `run-fork-worker-serverless.ts`) and [`examples/chats/follow-chat.ts`](../examples/chats/follow-chat.ts).

## Showing it in a client

`getChatChanges({ id, after })` (in `openloops/chats`) returns the messages after the one with that id, plus `cursor`, `state` and `title`. Send the `cursor` of the previous answer as `after`. When the cursor is no longer in the chat (it was compacted), `reset` is `true` and you get every message. It works the same over polling and over server sent events. Messages with `source: 'fork'` are events of the forks: show them as system events, not as something the user wrote.

## Indexes

`ensureIndexes` creates the indexes of the `forks` collection, among them two unique ones: `(parentChatId, key)`, which makes a key start once, and `(parentChatId, slot)` for the running forks, which is what keeps `maxConcurrent` true across workers.
