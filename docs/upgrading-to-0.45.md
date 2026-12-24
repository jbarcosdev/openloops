# Upgrading to 0.45

0.45 gives every tool of the harness the prefix `harness_`. **This breaks your code if it writes the name of a tool of the harness**, and the data saved by older versions has to be renamed once.

| Before | Now |
| --- | --- |
| `search_tools` | `harness_search_tools` |
| `read_context` | `harness_read_context` |
| `search_in_context` | `harness_search_in_context` |
| `save_context` | `harness_save_context` |
| `ask_user` | `harness_ask_user` |
| `respond` | `harness_respond` |
| `start_forks`, `check_forks`, `reply_to_fork`, `cancel_forks` | `harness_start_forks`, `harness_check_forks`, `harness_reply_to_fork`, `harness_cancel_forks` |
| `list_files`, `read_file` | `harness_list_files`, `harness_read_file` |

## Why

The harness tools shared the namespace of yours, and a name such as `read_file` is exactly what a tool of your own is likely to be called. Now the prefix is reserved, so a tool of the harness added in a later version cannot collide with one of yours, and the model can tell `harness_search_tools` from the `search_tools` that an MCP server may offer (that one is `<server>__search_tools`). The old names are not accepted: a model that writes `respond` gets a "tool not found" and corrects itself, but the prompt and the tool list already use the new names.

## What changed

- The names of the native tools, of the tools of the forks and of the tools of the files. `AgiLoop` is 1.25.0 and `reasoning_engine` 2.18.0.
- The agent refuses a tool of yours whose name starts with `harness_` (in `tools`, and in `addTool`) and two tools with the same name. Both throw an `[AGENT]` error when the agent starts or when you add the tool.
- The `HarnessTool` enum (`openloops/tools`) has the names, so you can write `HarnessTool.RESPOND` and not the text.
- `migrateHarnessToolNames` renames what older versions saved.

## Checklist

- [ ] **Take a backup and run `migrateHarnessToolNames` once per database**, with `dryRun` first, which only counts:

    ```typescript
    import { migrateHarnessToolNames } from 'openloops/db'

    const report = await migrateHarnessToolNames(db, { dryRun: true })
    ```

    The report has `actions` (the `name` and `requestedName` of the saved actions of the tasks) and `workspaceItems` (the `source` of the notes and outputs of the workspace). It renames the deleted records too and can be run again without changing anything. The names of the forks (`start_forks` and the others) are only renamed in what was saved from 22 Dec 2026 (0.43.0), and `list_files` and `read_file` from 23 Dec 2026 (0.44.0), the dates when those tools appeared: a tool of your own with one of those names that ran before has its records untouched, and one that ran after that date in an agent without the `files` option is renamed too, so check them. In a checkout of this repository: `yarn migrate:harness-tool-names --dry-run` and `yarn migrate:harness-tool-names`, which read `OPENLOOPS_DB_URI` and `OPENLOOPS_DB_NAME`. Run it as you deploy 0.45: a task that was paused before and is resumed after has its actions with the old name until you do.
- [ ] **Search your code for the old names**: guards that look at `action.name`, lists of tools that need approval, filters of your traces and activity, dashboards, and tests that script the model with `act('respond', ...)`.
- [ ] **Rename your own tools that start with `harness_`.** There should be none, but the agent will not start if there is one.
- [ ] If you wrote a custom loop with its own prompts, change the names of the harness tools in them.

## What the migration does not touch

The text that the model wrote (`rawResponse` and `reasoning` of the turns, the traces and the saved calls to the LLM) is a record of what happened and keeps the names it had. Nothing reads it back to the model.
