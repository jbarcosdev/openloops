# Upgrading to 0.39

0.39 removes the fixed limits of a task. No data has to be migrated.

## What changed

- `AgiLoop` no longer stops a task at 20 reasoning turns or 40 tool calls, nor when the same tool is called 6 turns in a row or 7 turns go to reading and saving notes. It stops a task when several turns in a row bring nothing new. See [a task that makes no progress](loops.md#a-task-that-makes-no-progress).
- `maxIterations` has no default. It was 50, which cut a task at about 24 turns, because every turn takes two iterations.
- The model no longer gets `HARNESS.budget` (`turns_left` and `tool_calls_left`).
- `AgentTask` loses `turnCount`, `toolCallCount`, `sameToolStreak` and `workspaceStreak`, and `rejectedAnswers` is now `rejectedAnswerTexts`.

## Checklist

- [ ] If you write your own loop, set `maxIterations`: a node that never calls the model and never ends would run for ever.
- [ ] Make sure that the spend of your runs is limited, with [`spendingQuotas`](quotas.md) or a `usageLimit` (both are checked between iterations since 0.41). They are what stops a task that goes on without making progress in a way the loop cannot see.
- [ ] If you read `HARNESS.budget` or the removed getters of `AgentTask`, stop doing it.
- [ ] If your tasks explore a lot, raise `stopAfterIdleTurns` in `new AgiLoop({ ... })`.
- [ ] Watch the cost of your longest tasks: they are not cut at 20 turns any more. See [`taskContext`](harness.md#the-turns-of-a-task) to limit the size of their prompt.
