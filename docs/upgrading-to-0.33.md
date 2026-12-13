# Upgrading from 0.31 to 0.33

0.32 adds context search and compaction, and 0.33 adds memory. All of it is on by default. No existing data has to be migrated.

## Checklist

- [ ] Run `ensureIndexes` once: it creates the index of the `memories` collection.
- [ ] Check that you have no tool named `search_in_context`: the name is reserved.
- [ ] Call `registerMemoryExtension()` at startup if users should be able to turn memory off.
- [ ] Add the endpoints for memory to your backend.
- [ ] If your app has its own reminder or calendar tools, try them with memory on.
- [ ] Watch your usage: long chats and memory send more input to the model.

## Memory

The agent keeps preferences, facts and reminders of each user in each organization. Read [Memory](memory.md) for how it works.

To turn it off for the whole agent:

```ts
new Agent({ loop, memory: { enabled: false } })
```

To let each user decide:

```ts
import { registerMemoryExtension, setMemoryPreference } from 'openloops/core'

registerMemoryExtension()

await setMemoryPreference({ id: userId, enabled: false, actor })
```

### Endpoints

`openloops` has no HTTP layer, so your backend exposes what the front needs:

| Action | Call |
|---|---|
| List | `listMemories({ actor, organizationId, type })` |
| Edit | `saveMemory({ actor, organizationId, payload: { key, content } })` |
| Mark a reminder done | `saveMemory({ actor, organizationId, payload: { key, status: ReminderStatus.DONE } })` |
| Move a reminder | `saveMemory({ actor, organizationId, payload: { key, rememberAt: 'YYYY-MM-DD' } })` |
| Erase | `deleteMemory({ actor, organizationId, key })` |

All of them come from `openloops/memories`. Take `actor` and `organizationId` from your authentication, never from the request body, and pass the same organization that the chats use: without it, you read the memory that belongs to no organization.

A user with memory turned off can still list and erase what was saved before.

### Reminders

- They only reach the user when the user writes. To notify by email or push, query the pending reminders from a job of your own.
- "Today" is taken from `preferences.timezone.ianaIdentifier` of the user. Without it, UTC is used.
- Autonomous runs use preferences and facts, but save nothing and bring up no reminders.
- Private sessions save nothing.

### Your own reminder tools

With memory on, a request to be reminded of something is saved in memory and may not reach your own reminder or calendar tool. How the two behave together has not been tested: try it in your app, and turn memory off if they compete.

## Context search and compaction

- The model gets the recent messages that fit in 20,000 tokens, not the last five. `compaction: { enabled: false }` keeps the old window.
- Older messages are summarized in `chat.summary`. If your backend returns whole chats to the front, it now returns that field too.
- `search_in_context` lets the model search the messages, files and notes of the other chats of the user in the organization.
- After the model reads another chat, a tool with a `destination` asks for confirmation when the user did not write that destination in the current chat.

```ts
new Agent({
    loop,
    compaction: { triggerTokens: 20000, keepTokens: 8000 },
    contextSearch: { recencyWeight: 0.3, halfLifeDays: 30, maxChats: 200 },
})
```

## Custom loops

`AgiLoop` needs no changes. A loop of your own only uses memory if it passes `ctx.memory` to its skills and hands their output to the harness:

```ts
await harness.updateMemory(result, { delivered: true })
```

`delivered` says whether this output answers the user, which marks the due reminders as told. Add `fromUser: true` only for a skill that never reads tool results or files. See [Building an `AgentLoop`](loops.md).
