# Memory

The agent keeps a personal memory of each user, per organization. It is on by default.

| Type | What it holds | When the model sees it |
|---|---|---|
| `preference` | How the user wants things done, or what they like | Always |
| `fact` | Who the user is and their circumstances | Always |
| `reminder` | Something to bring up on a date | From that date, once a day, until it is done |

## How it is written

There is no tool to save. The model returns `remember` in its answer, and the harness applies it: an entry with the same `key` is replaced, and an empty `value` forgets it. A reminder is not erased: it is marked `done` and kept as history, and a new one with the same `key` is a separate entry. The activity says so while it is saved.

Only what the user says is meant to be saved. As a guard, once the run has read something else (a tool result, a file or another chat), or when the message brings attachments, the reasoning engine can only close or move a reminder that already exists. Nothing is saved in private sessions or autonomous runs.

## Reminders

A reminder is shown when the user writes on or after its date. Once it has been given to the model for an answer, it is not repeated until the next day. The user can say it is done or move it to another date. Nothing is sent when the user does not write: to notify, read the pending reminders from your application.

Dates are days (`YYYY-MM-DD`) in the time zone of the profile of the user.

## Managing it from your application

```ts
import { listMemories, saveMemory, deleteMemory, MemoryType, ReminderStatus } from 'openloops/memories'

const memories = await listMemories({ actor, organizationId })

await saveMemory({ actor, organizationId, payload: { key: 'tax', status: ReminderStatus.DONE } })
await saveMemory({ actor, organizationId, payload: { key: 'tax', rememberAt: '2027-01-15' } })
await deleteMemory({ actor, organizationId, key: 'tax' })
```

A user keeps up to 200 memories in each organization, finished reminders apart. `deleteMemory` forgets every entry of the key, history included. It is a soft delete (`deletedAt`): the entries stop being read and the key can be saved again, and the collection keeps the record, `content` included, marked with who deleted it and when. Run `ensureIndexes` after updating: it adds the index of the `memories` collection.

## Turning it off

Each user can turn it off. Call `registerMemoryExtension()` once when your process starts, before the first use case runs:

```ts
import { registerMemoryExtension, setMemoryPreference } from 'openloops/core'

registerMemoryExtension()

await setMemoryPreference({ id: userId, enabled: false, actor })
```

`null` removes the preference. Without it, memory is on. With it off, nothing is saved, shown or searched, and what was already saved is kept.

## Options

```ts
new Agent({ loop, memory: { enabled: false } })
new Agent({ loop, memory: { maxChars: 4000 } })
```

`maxChars` (6000 by default) limits what goes to the model. What does not fit is still found by `harness_search_in_context`, which also lists the whole memory with `source: 'memory'`.
