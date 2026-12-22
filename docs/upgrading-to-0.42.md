# Upgrading to 0.42

0.42 makes a chat run one message at a time. No data has to be migrated.

## What changed

- A run reserves its chat when it starts and releases it when it ends. A message to a chat that another run is using does not start a run and is not saved: `agent.run` returns `{ error, errorCode: 'AGENT_CHAT_BUSY' }`. Before, the run started anyway and both runs overwrote each other, and the last one to write won.
- The reservation is the `runLock` field (`holder`, `until`) of the stored chat. It is renewed while the run goes on and expires after `runLeaseMs` (60000 by default), so a run that dies does not block its chat for ever.
- A run that stops renewing for longer than the lease and loses its chat to another run stops without saving and returns `errorCode: 'AGENT_CHAT_LOCK_LOST'`.

## Checklist

- [ ] Handle `AGENT_CHAT_BUSY` in your client: keep the message in the composer and let the person send it again when the chat stops being `processing`.
- [ ] If you send chats to your client as they are stored (not through `data.toJSON()`), do not send `runLock`.
- [ ] If you wait for a chat to stop being `processing` after a crash, it is free again after `runLeaseMs` (before, it stayed in `processing`).
- [ ] If your runs can be silent for longer than 60 seconds between two of their steps (a very slow tool in a process that is frozen meanwhile), raise `runLeaseMs`.
