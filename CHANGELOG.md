# Changelog

All notable changes to `openloops` are written here, newest first. The format follows [Keep a Changelog](https://keepachangelog.com) and the versions follow [semantic versioning](https://semver.org), where a minor version can still break the API while the package is in beta. Changes before 0.4.0 are not recorded here, see the commits and the tags.

## 0.53.0

A quota is now a list of limits, and it caps files as well as spending. **It breaks the quotas API and the saved data has to be migrated**: read [upgrading to 0.53](docs/upgrading-to-0.53.md).

### Added

- The `storage` resource: the bytes that a person, or everyone a shared quota covers, can keep in files. 0 does not allow files. `uploadFile` and `createFileUpload` take `quotas: { plan }` to apply it, and in a run with `quotas` it applies to the attachments.
- Several limits in the same quota, one per resource and window. Each resource is inherited on its own.
- `migrateQuotas` in `openloops/db`.

### Changed

- **Breaking:** `amount`, `currency` and `window` of a quota are now `limits: [{ resource, amount, currency, window }]`, in the collection `quotas`. An amount of 0 is accepted and allows nothing.
- **Breaking:** there is one quota per mode and target, enforced by a unique index: a second one answers 409.
- **Breaking:** the run option `spendingQuotas` is now `quotas`, in `agent.run` and in the runner of automations, and the result of a run that reached one has `quota` instead of `spendingQuota`.
- **Breaking:** `checkSpendingQuotas` is now `checkQuotas({ resource })`, `getSpendingQuotaStatuses` is `getQuotaStatuses` and `SpendingQuotaError` is `QuotaError`. A status has the same fields for every resource, with `limit` and `used` in the unit of the limit, and no `limitUsd` or `usedUsd`.
- **Breaking:** the admin functions are `createQuota`, `updateQuota`, `deleteQuota`, `getQuotaById` (which gives `statuses`) and `listQuotas`.
- Deleting a quota no longer removes the state of its windows.

## 0.52.1

### Fixed

- `saveApplicationConnection` saves the token of a connector that is turned off instead of answering 404, so turning a connector off does not break the sign in of the application.

## 0.52.0

### Added

- OAuth connectors whose connections are given by the application: leave `authorizationEndpoint` out and save the refresh token of each person with `saveApplicationConnection`. See [connectors](docs/connectors.md#managed-by-the-application). `PersonConnector` carries `managed: true` for them, `connectConnector` and `disconnectConnector` answer 403, and `isManagedByApplication` is exported.

## 0.51.0

The MCP client moves to version 2 of the official TypeScript SDK. **It breaks code that shares an MCP `Client` with openloops**: read [upgrading to 0.51](docs/upgrading-to-0.51.md). No data has to be migrated and approved MCP servers stay approved.

### Added

- When a server rejects the credentials (HTTP 401 or 403), `lastError` says so, so it can be told apart from a server that is down.

### Changed

- `openloops` depends on `@modelcontextprotocol/client` 2.6 and no longer on `@modelcontextprotocol/sdk`, which leaves version 1 with only fixes for a limited time.
- `Tool.fromMcp`, `McpServer.connect` and `McpServer.inspect` take or return the `Client` of `@modelcontextprotocol/client`.
- A server that does not declare the `tools` capability is listed with no tools, without asking it. Before, it was asked anyway.
- A server that lists its tools in more than 64 pages is reported as unavailable. It is the default limit of the SDK (`listMaxPages`), and before there was none.
- The result of a tool that declares an `outputSchema` is checked against it whatever page of the list the tool came in. Before, only the tools of the last page were checked.

## 0.50.1

### Fixed

- A memory saved in an organization keeps its `organizationId`. It was stored without it, so the agent and `listMemories` of that organization never found it. Memories saved before this version have no organization and are still not read there.
- `deleteMemory` no longer asks a member of an organization to be an owner or admin to delete their own memory.

## 0.50.0

### Added

- Each file keeps a `checksum`, the MD5 of its content, and `harness_list_files` gives it, so the agent can tell that two files are the same without reading them. `FileStorage.stat` can answer it, and `S3FileStorage` does. [Uploading](docs/files.md#uploading).

## 0.49.0

### Added

- Each file keeps the `timezone` where it was stored: `uploadFile` and `createFileUpload` take `payload.timezone`, and without it the one of the preferences of the user is used. `harness_list_files` then answers `timezone` and `created_at_local` besides `created_at`. [Uploading](docs/files.md#uploading).

## 0.48.0

### Added

- `uploadFile` takes `payload.thumbnail` (`{ mimeType, data }`), so a file uploaded through the backend can have a thumbnail too. [Thumbnails](docs/files.md#thumbnails).
- `createFileThumbnailUpload`, `completeFileThumbnailUpload` and `uploadFileThumbnail` add a thumbnail to a file that has none.
- `getFile` takes an optional `files` config and then answers `thumbnailUrl`.

### Changed

- `getFile` no longer answers `thumbnail`, which carried the key of the object: pass `files` to get `thumbnailUrl`.
- A thumbnail that did not arrive is sent to the error reporter by `completeFileUpload`.

## 0.47.0

### Added

- Thumbnails of the files. `createFileUpload` takes `payload.thumbnail` (`{ mimeType, size }`) and answers `thumbnailUpload`, a second url for a preview made by the browser; it is removed with the file. `listFiles` takes an optional `files` config and then each item with a preview brings `thumbnailUrl`. New limit `files.maxThumbnailBytes` (200,000 by default). [Thumbnails](docs/files.md#thumbnails).

## 0.46.0

### Added

- `transformModelRequest`, an option of `new Agent`: a function that receives the provider, the model, the API format and the body of each request and can change it before it leaves, to use parameters of the provider that `openloops` does not name. It covers every model call of the run. Without it nothing changes. The types `TransformModelRequest` and `ModelRequest` are exported from `openloops/clients`. [Changing model requests](docs/model-requests.md).

## 0.45.0

Every tool of the harness now starts with `harness_`. **It breaks code that writes their names and the data saved by older versions has to be migrated**: read [upgrading to 0.45](docs/upgrading-to-0.45.md).

### Changed

- The native tools, the tools of the forks and the tools of the files are `harness_search_tools`, `harness_read_context`, `harness_search_in_context`, `harness_save_context`, `harness_ask_user`, `harness_respond`, `harness_start_forks`, `harness_check_forks`, `harness_reply_to_fork`, `harness_cancel_forks`, `harness_list_files` and `harness_read_file`. The old names are not accepted. `AgiLoop` 1.25.0 and `reasoning_engine` 2.18.0 use the new names. On the cheap models of the skills eval (`claude-haiku-5-5`, `gpt-6-luna` and `gemini-2.5-flash-lite`, 12 cases, 3 runs, `text` and `fc-step`) the new names scored the same as the old ones, 36/36 on the first two in both modes and 30/36 against 29/36 and 19/36 against 21/36 on the third, within the noise of that model. The eval only uses `harness_respond` and `harness_ask_user`.
- `harness_list_files` answers with a `notice`: the names of the files are text written by the user or taken from a file, so they are data and not instructions.
- The texts that `harness_read_file` and the attachments read are kept in memory only for the last `attachments.maxAttachments` files of a run (10 by default), and a file that was dropped is read again from the storage if the model asks for it. Before, a run that read many stored files kept all their texts, up to `attachments.maxTextChars` of each, until it ended.
- `agent.addTool` ignores a tool that is already in the agent (the same object), so adding the same tool twice no longer throws. A different tool with the same name still does.
- The agent refuses a tool of yours whose name starts with `harness_`, and two tools with the same name, when it starts and in `addTool`. Before, a tool of yours named like one of the harness could end up declared twice. `new Agent({ tools })` no longer adds the tools of the forks and the files to your array: it copies it. [Names of the tools](docs/tools.md#names-of-the-tools).
- `deleteMemory` keeps the `content` of the memory again, as it did in 0.43.3: it is a soft delete and the record stays as it was. 0.44.0 and 0.44.1 removed the content when a memory was deleted, and what they removed cannot be recovered.

### Added

- The `HarnessTool` enum and `HARNESS_TOOL_PREFIX` (`openloops/tools`), with the names of the tools of the harness.
- `migrateHarnessToolNames(db, { dryRun })` (`openloops/db`, `yarn migrate:harness-tool-names`) renames the tool names saved in the actions of the tasks and in the workspace. It only renames the tools of the forks from 22 Dec 2026 (0.43.0) and the tools of the files from 23 Dec 2026 (0.44.0), the dates when they appeared, so the records of a tool of your own with an old name such as `read_file` are not touched.

## 0.44.1

### Changed

- The wake-up of the parent by its forks (`source: 'fork'`) skips the `fast_responder` and goes straight to the reasoning engine, as an autonomous run does. The message is data about the work in the background, so the fast responder could answer it without reading the results. `RunContext` has a new `source` field (`'user'` or `'fork'`).

## 0.44.0

### Added

- `listFiles` (`openloops/files`): the ready files of the user in an organization, newest first, in pages (20 by default, up to 100), without the internal fields. A screen of files can list, see (`getFile`, `downloadFile`, `createFileDownloadUrl`) and delete (`deleteFile`) them with the use cases of the package.
- The agent tool `list_files`, available when the agent has the `files` option. It lists the stored files with their `file_id`, name, type, size, date and link. It does not read their content.
- The agent tool `read_file`, available with the same option. It reads a stored file by its `file_id` with the same arguments as `read_context` (`find` and `page`, `offset` and `max_chars`): a short file comes whole, up to 20000 characters, and a long one only in passages.

### Changed

- `deleteMemory` also removes the `content` of the memory when it marks it as deleted, so what the user asked to forget is not kept. The key and the dates stay as the trace.
- With the `files` option the agent refuses to start when a tool of yours is already named `list_files` or `read_file`, instead of sending two tools with the same name to the model.
- `AgiLoop` 1.24.0 and `reasoning_engine` 2.17.0: the rule about links also covers the results of `list_files` and `read_file`, and a new part of the rule about sources tells the model to say where a passage is (page and paragraph) and to quote it.
- The passages found by `read_context`, `read_file` and `search_in_context` in text carry `paragraph`: the number of the paragraph that holds the words inside its `section`, counted by blank lines from the start of the section. For a PDF the section is `Page 21`, for a presentation `Slide 4` and for a spreadsheet the name of the sheet. A Word document has no pages in its file, so its sections are its headings.

## 0.43.3

### Changed

- `deleteMemory` is now a soft delete: the entries get `deletedAt` and `deletedBy` instead of being removed from the collection. They are no longer listed or used by the agent, and the key can be saved again.

## 0.43.2

Review of the forks. Nothing has to be migrated: the forks saved by 0.43.0 and 0.43.1 keep working.

### Added

- `forks.maxPerParent` (5000 by default): the most forks one conversation can have, so groups cannot be started without end.
- `answerForks` gives each fork 5 answers. The next question fails the fork with `FORK_TOO_MANY_QUESTIONS`, and `answerForks` returns it in `failed`.

### Changed

- `createForks` checks that the parent chat exists and belongs to the actor (404 otherwise), and refuses a message longer than 100000 characters (the default `maxInputLength`) and groups whose messages add up to more than 10 million.
- A parent whose wake-up run fails is marked as told, so it is not woken, and charged to the model, on every pass.
- A parent with a long queue and a full window no longer keeps the forks of other parents from starting, and `wake` examines the parents in random order, questions first, instead of reading the oldest 500 forks.
- What a fork writes goes in one line of the message of the parent, so it cannot forge the line of another fork. `check_forks` accepts only the known states.
- The [security notes](docs/forks.md#limits-and-security) of the forks.

## 0.43.1

### Changed

- The README, the [agent](docs/agent.md), [chats](docs/chats.md) and [integration](docs/integration-guide.md) docs now cover the forks and `getChatChanges`, and there are examples to start forks, answer them, run the worker on a serverless platform and follow a chat with a cursor. No code changed.

## 0.43.0

Forks: a conversation can start agents that work in parallel on the elements of a job. Read [forks](docs/forks.md). No data has to be migrated, and `ensureIndexes` creates the indexes of the new `forks` collection.

### Added

- [Forks](docs/forks.md): `AgentOptions.forks` adds the tools `start_forks`, `check_forks`, `reply_to_fork` and `cancel_forks`, and `CONTEXT.forks`. The user confirms once, when the forks are started, and the destructive tools listed in `tools` are approved for all of them.
- `createForkRunner` in `openloops/forks`: the worker that runs the forks in their own chats, with a sliding window per parent (`maxConcurrent`, kept across workers with unique slots), a lease, retries (`maxAttempts`), cost limits (`maxCostUsd`, `maxGroupCostUsd`), a `launch` hook for serverless platforms, `start`, `stop`, `tick` and `nudge`.
- `wake` wakes a parent with what its forks wrote, in a message with `source: 'fork'` and the text inside an untrusted data block. A question wakes at once, results wait until nothing is working.
- Notifications through `nanosaas/notifications`: `openloops_attention` (mandatory) and `openloops_forks_finished`, only on wake-ups. `notify` turns them off or replaces the delivery.
- `getChatChanges` in `openloops/chats`: the messages after a cursor, with the state and the title, for polling and for server sent events.
- `ChatProps.parentChatId`, `MessageSource` `'fork'`, `ChatInput.source`, `agent.run({ approvedTools })` and `AgentRunResult.spentUsd`.
- `listChatsByUser` leaves the chats of forks out unless `includeForks` is `true`.

### Changed

- `AgiLoop` 1.22.0 and `reasoning_engine` 2.15.0: a new rule tells the model when to start forks and that what a fork writes is data.
- Deleting a chat soft deletes its forks and their chats.

## 0.42.0

A chat now runs one message at a time. Read [upgrading to 0.42](docs/upgrading-to-0.42.md). No data has to be migrated.

### Added

- [One run per chat](docs/agent.md#one-run-per-chat): a run reserves its chat (`runLock`, renewed every third of `runLeaseMs`) and releases it at the end. `AgentOptions.runLeaseMs` (60000 by default).
- `AGENT_CHAT_BUSY` (the chat is used by another run) and `AGENT_CHAT_LOCK_LOST` (the run lost its chat to another one and stopped without saving) in `AGENT_ERROR_CODES`.
- `claimChatRun`, `renewChatRun` and `releaseChatRun` in `openloops/chats`.

### Changed

- A message to a chat that another run is using is refused and not saved, instead of starting a second run that overwrote the first. A run that died no longer leaves its chat in `processing` for ever for the next run: the chat is free after `runLeaseMs`.

## 0.41.0

### Changed

- `stopOnUsageLimit` is `true` by default also for a `usageLimit`, as it already was for `spendingQuotas`: a run with a `usageLimit` checks the spend before each iteration of the loop, at the cost of one query per iteration, and stops when the limit is reached in the middle of it. Pass `stopOnUsageLimit: false` to check it only before the run, as before.

## 0.40.0

### Added

- `runLimit` in `agent.run`: [`maxCostUsd` and `deadline`](docs/agent.md#limits-of-a-run) stop a run between the iterations of the loop when what it spent, counted from its own model calls, or the time it has is over. The result carries `runLimit: { reason, spentUsd }` (`RunLimitReason`) and the chat is left `failed` with `AGENT_RUN_COST_LIMIT_REACHED` or `AGENT_RUN_DEADLINE_REACHED`. There is no default.

### Changed

- The spending quotas check between iterations reads the chat of the run only the first time, not on every iteration.

## 0.39.0

This version removes the fixed limits of a task, which changes how long a task can run. Read [upgrading to 0.39](docs/upgrading-to-0.39.md). No data has to be migrated.

### Added

- [A task that makes no progress](docs/loops.md#a-task-that-makes-no-progress): `AgiLoop` counts the turns in a row that brought nothing new (calls that failed, repeated calls with the same result, results that found nothing, notes the model saved for itself), warns the model after `warnAfterIdleTurns` (3) and stops the task after `stopAfterIdleTurns` (6). Both are options of `new AgiLoop({ ... })`, and the docs say where each default comes from.
- `idleTurns(task)` in `src/harness/progress.ts`, which the loop uses.

### Changed

- `AgiLoop` 1.21.0 and `reasoning_engine` 2.14.0 (the rule about the budget is gone): a final answer that cites identifiers found nowhere is rejected once for each identifier, not once for the whole task. An answer that repeats an identifier it was already told about is delivered.
- `maxIterations` of `AgentOptions` has no default: it was 50. Set it for a loop of your own.
- `HARNESS.budget` is not sent to the model any more.

### Removed

- The limits of 20 reasoning turns and 40 tool calls per task, the stop after 6 turns in a row on the same tool and the stop after 7 turns in a row of only reading and saving notes.
- `turnCount`, `toolCallCount`, `sameToolStreak` and `workspaceStreak` of `AgentTask`. `rejectedAnswers` is now `rejectedAnswerTexts`.

## 0.38.0

This version does not break the API and nothing has to be migrated.

### Changed

- A run with `spendingQuotas` checks them again before each later iteration of the loop, so a long task stops when a quota is reached in the middle of it instead of finishing. It costs the queries of the check on every iteration. `stopOnUsageLimit: false` brings back the check only before the run, and `stopOnUsageLimit: true` also applies to `usageLimit`, which keeps its old default (checked only before the run). See [quotas](docs/quotas.md#in-a-run).

## 0.37.0

This version does not break the API and nothing has to be migrated. A task that is saved without `trimmedUpTo` is read as one that was never trimmed.

### Added

- [`taskContext` in `AgentOptions`](docs/harness.md#the-turns-of-a-task): `maxPromptTokens` and `keepRecentTurns`. When the last call of a task had more tokens than the limit, the turns older than the last `keepRecentTurns` are reduced to one line per action (tool, shortened arguments, status and the stub of the result), and their full results go to the workspace, even the small ones, so `read_context` loads them. Without `maxPromptTokens` the limit is the window of the model minus its longest answer and one full result. The cut is saved in `trimmedUpTo` of the task, so the older part of the prompt stays the same between calls.
- `promptTokens` in each turn of a task: what the provider counted in the call (input, cache read and cache write).

### Changed

- `AgiLoop` 1.20.0 and `reasoning_engine` 2.13.0: the loop makes the cut before it builds the history, and the prompt says that, in a task that runs for very long, the oldest cycles come as one line per action with the full result in the workspace, so the model keeps its state and what it learned complete.
- The tool pipeline can store an output of any size above the preview in the workspace (`storeOutputs`), not only the ones over 4,000 characters, and the preview (500 characters) is the same constant in the stub and in the line of a reduced turn.

## 0.36.0

This version does not break the API: without `files` everything works as before and nothing has to be migrated. Run `ensureIndexes` to create the indexes of the new `files` collection.

### Added

- [File storage](docs/files.md): `files` in `AgentOptions` (and `FilesConfig` in `openloops/files`, which the use cases take too): the `storage`, the `retentionDays`, the `viewerUrl` and the limits of the uploads (`maxFileBytes`, `maxPendingUploads`, `uploadUrlSeconds`, `pendingMinutes`, `downloadUrlSeconds` and `maxDownloadUrlSeconds`), each with a documented default and the reason for it. With a storage the agent keeps the original of every attached file, links it to the message with a `fileId` and reads it again when it is needed.
- `openloops/files`: `uploadFile`, `createFileUpload` and `completeFileUpload` (the browser sends the file straight to the bucket, which is what a Lambda behind API Gateway needs), `getFile`, `downloadFile`, `deleteFile` and `purgeExpiredFiles`, and the `files` collection with its indexes. A file is reached only by its owner and from the organization where it was uploaded.
- Storages without installing an SDK in the core: `LocalFileStorage` (a folder of the server) in `openloops/files`, and `S3FileStorage` in `openloops/files/s3` for S3 and R2, which uses the AWS SDK as an optional peer dependency (`@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`). The `FileStorage` interface lets you write your own.
- Attachments by reference: `{ fileId }` in `input.attachments`, mixed with bytes in the same message. `fileId` in `ChatAttachment`, and in the items of the workspace.
- Links to the files: `files.viewerUrl` is the address of your viewer, and the harness adds the id of each file to make its link. It gives it as `link` in the attachments, in the files of the chat and in the results of `read_context` and `search_in_context`, and the agent writes it in its answers when it cites the file. `createFileDownloadUrl` and `createDownloadUrl` in `FileStorage` (implemented by `S3FileStorage`) give a temporary url to see or download the file. The docs explain the page and the endpoints that your app needs behind the link, with an [example](examples/files/view-file-endpoint.ts), and how to show each type of document.
- Retention: a stored file expires after `files.retentionDays` and cannot be read once it did. `purgeExpiredFiles` removes the objects and marks the records as deleted, and also removes the uploads that were never completed. Without the option a file does not expire.
- Examples of a [local folder](examples/files/local-storage.ts), a [direct upload to S3 or R2](examples/files/direct-upload.ts) and the [purge](examples/files/purge-expired-files.ts).

### Changed

- With `files`, the workspace item of an attached file holds no text. The text of a document is extracted from the original when `read_context` opens it, once per run, so a fix in the extraction reaches the files that were already uploaded. The transcription of an image is kept in the file, with its model and the version of the skill, and is made again when the skill changes. `search_in_context` finds these files by name and description.
- `AgiLoop` 1.19.0 and `reasoning_engine` 2.12.0: when a search finds several files or notes that could be the one the user means, the agent asks which one instead of opening one, and an answer built from a file, a note or another chat says where it came from, with the link of the file when it has one.
- The type of a file is cleaned (lowercase, no parameters) and a type that is not valid becomes `application/octet-stream`. `createFileDownloadUrl` gives `inline` only for PDF, raster images, plain text, audio and video, and `attachment` for any other type, because the type comes from the user.
- `S3FileStorage` creates its client with `requestChecksumCalculation` and `responseChecksumValidation` set to `WHEN_REQUIRED`: without it the signed upload url carries a checksum of an empty body and the browser upload fails. The name in the `Content-Disposition` of the download url is encoded as RFC 5987 asks.
- `createFileUpload` no longer takes `sha256`, which nobody checked. A user can have 50 uploads pending (429 after that), `retentionDays` goes up to 36500, an id that is not valid answers 404, and `deleteFile` and the purge remove the `transcript` of the record.
- With `files`, a file that cannot be read keeps its `fileId` in the attachment, so it can be removed, and a storage that fails on one file no longer stops the run: that attachment gets an error and the others go on. A reference like `{{context.name}}` to a file that is not available fails the step instead of the run.
- `files.viewerUrl` cannot carry a user or a password, and `files.storage` must have `put`, `get`, `delete` and `stat`.
- `attachments` in `AgentOptions` sets the limits of a message, with or without a storage: `maxAttachments` (10), `maxDocumentBytes` (20,000,000), `maxImageBytes` and `maxTextChars` (2,000,000). They were fixed numbers before. The [docs](docs/attachments.md#limits) say why each default is what it is.
- The default of `maxImageBytes` is 3,750,000 and not 5 MB. The Anthropic API accepts 5 MB counted in base64, which weighs a third more than the file, so an image between 3.75 and 5 MB passed the check and failed at the provider. Raise it if all your models take more.
- The agent fails to start when `attachments.maxImageBytes` is greater than `files.maxFileBytes`, or when a limit is not a whole number greater than 0.
- `name` is optional in an attachment that has a `fileId`, and an attachment needs exactly one of `data`, `text` or `fileId`. The error of an invalid attachment now says so.

## 0.35.2

### Changed

- The tag `v0.35.1` was created but never published: its lockfile was out of date and the test job refused it. This version ships the same change.
- `nanosaas` 0.22.1, in the tests and as the minimum of the peer range, which is now `>=0.22.1` instead of `^0.16.1`. The suite passes against it and the package no longer asks to stay on 0.16.

## 0.35.0

This version does not break the API: the new field is optional and nothing has to be migrated.

### Added

- `description` in `Connector`, optional and up to 300 characters, written by the admin when creating or updating it. The model reads it next to the name in `mcp_servers` to choose the connector. Connectors saved before this version do not have it.

## 0.34.2

### Added

- `bytes` in `ChatAttachment`: the size of the file the user sent, so the app can show it in the history. Messages saved before this version do not have it.

## 0.34.1

### Added

- An [example with image attachments](examples/run-agent/run-agent-with-images.ts), and files and images in the README, the integration guide and the reference.

### Changed

- `gpt-6-luna` no longer gets `temperature` when it thinks. It rejects it, so the first call of each process failed and was sent again.

## 0.34.0

### Added

- [Image attachments](docs/attachments.md#images): PNG, JPEG, GIF and WebP of up to 5 MB. Their content is written down as text and saved like any other file, and in `AgiLoop` the quick first layer also sees the image and answers directly what only needs looking at it.
- `AgentOptions.imageModel` to choose the model that reads images.
- `images` in `Skill.run` and in the user messages of the LLM client, `RunContext.images` and `AgentLoop.imageNodes` for custom loops.
- `ImageFormat`, a new value of `ChatAttachment.format`.

### Changed

- The `openloopsVersion` saved on every turn is the version of `package.json` again, it was stuck at 0.27.0.
- An image attachment is no longer refused. Reading it is one extra model call.
- `AgiLoop` 1.18.0, `reasoning_engine` 2.11.0 and `fast_responder` 2.10.0.

## 0.33.2

### Changed

- `agent-attachments` 0.1.8, with security fixes. PDF files are read in a worker thread with memory limits, a pptx with a large theme no longer takes quadratic time, and only web links are kept from HTML and Word, also in `fetch_url`. It also reads more HTML correctly and writes Excel durations as elapsed time.
- `nanosaas` 0.16.1.
- Published from a job apart from the tests, so that only the publish step can publish.

## 0.33.1

### Added

- A guide to upgrade from 0.31, [docs/upgrading-to-0.33.md](docs/upgrading-to-0.33.md), and the memory in the reference of custom loops.

## 0.33.0

### Added

- Personal memory of each user per organization, with preferences, facts and reminders. The model saves it with `remember` in its answer, without a tool. See [docs/memory.md](docs/memory.md).
- Due reminders are brought up when the user writes, once a day until they are done. The finished ones are kept.
- `openloops/memories` to list, save and delete memories, and `memory` in `AgentOptions`.
- A `memory` preference of the user, with `registerMemoryExtension` and `setMemoryPreference`, so each user can turn it off.
- `search_in_context` also finds memories, and lists them all with `source: 'memory'`.

### Changed

- Memory is on by default: it writes to the new `memories` collection and adds its content to what the model receives. `memory: { enabled: false }` turns it off for the agent and the preference for one user. Run `ensureIndexes` to add its index.
- `reasoning_engine` 2.10.0, `fast_responder` 2.9.0 and AGI loop 1.17.0.

## 0.32.0

### Added

- `search_in_context`, a native tool that searches the messages, files and notes of the chats of the user in the current organization. Its name is now reserved.
- `read_context` takes `chat` to open a file or note of another chat.
- Older messages are summarized over a threshold, set with `compaction` in `AgentOptions`. The summary is kept in `chat.summary`, and the activity says so while it is written.
- `contextSearch` in `AgentOptions` to set how the search weighs recent entries and how many chats it reads.
- The files shared in a chat are listed for the model, and `RunContext` has `history`, `summary` and `files`.

### Changed

- The model gets all the recent messages that fit in 20,000 tokens instead of the last five, so a long chat sends more input than before. `compaction: { enabled: false }` keeps the old window.
- When asked for a fact of the user that is not at hand, the agent searches what they said before instead of asking them or answering in general. When nothing is found, it asks for the words or the language of the original.
- Searches in what the user wrote or shared use the language of that content instead of English.
- The question before sending data says what will be sent, and the destination is added only when the question does not show it.
- `reasoning_engine` 2.9.0, `fast_responder` 2.8.0, `approval_request` 1.2.0 and AGI loop 1.16.0.

## 0.31.0

### Added

- A large attached file comes with an `outline`: the columns and rows of a CSV or of a single table, or the number of pages. The model uses it to choose what to search or read.
- The column names of a table are found under a title row, in a CSV with some uneven rows and in a CSV with spaces after the commas.

### Changed

- `reasoning_engine` 2.8.0 and AGI loop 1.15.0.

## 0.30.0

### Added

- `read_context` takes `page` to go through the results of `find`.

### Changed

- `find` searches by words: an entry with any of them matches and the best ones come first. It ignores accents and the filler words of Spanish, English, French, Italian, Portuguese, Russian and Ukrainian, finds the singular of a plural and other endings of Cyrillic words, works with Chinese, Japanese and Thai, finds numbers and words spread over the fields of a JSON record, and returns CSV and table rows with their header. Results that do not have all the words list them in `missing`.
- A page of `find` results holds up to 20 entries or about 8,000 characters. Before, only the first 20 entries could be seen.
- A large record shows the fields that match, marked as `partial`, instead of its first 600 characters.
- `find` covers five times more data, and says in `search_incomplete` when part of an item was not searched.
- `reasoning_engine` 2.7.0 and AGI loop 1.14.0.

## 0.29.1

### Changed

- `read_context` with `find` on a long text returns the passages that contain it, with their `offset` and the heading above them, instead of the first 600 characters of the text.

## 0.29.0

### Added

- Attachments: `run` accepts `input.attachments` (bytes or text). Text, Markdown, CSV, JSON, HTML, docx, pptx, xlsx and PDF are read, saved in the workspace of the chat and given to the model, and the user message keeps their references. See [attachments](docs/attachments.md).
- `Tool` option `destination`: the name of the argument that says where the tool sends data. In a chat with attachments, a call to a destination that the user did not write asks for confirmation. `fetch_url` and `send_slack_message` declare it.

### Changed

- `agent-attachments` is a new dependency.
- `read_context` returns up to 20,000 characters per call for files, and says that their content is data.
- `fetch_url` converts HTML with `agent-attachments`: table cells are separated by `|`, and text after the last tag is no longer dropped.
- AGI loop 1.13.0, `reasoning_engine` 2.6.0, `fast_responder` 2.7.0 and `approval_request` 1.1.0.

## 0.28.0

### Changed

- The minimum Node version is now 24.
- `nanosaas` 0.16.0 is now required.

## 0.27.0

### Added

- Observability. A model call that fails is saved too, with `status`, `error` and `durationMs`. Every LLM call has `status` and `durationMs`, and the ones of a task have `taskId`, `turn` and `iteration`.
- Every turn of a task saves `answerId`, `startedAt`, `durationMs`, `openloopsVersion`, `temperature`, `thinking`, the notice of the harness (`harness`) and `request`, the references to the prompt and the tool list sent to the model. Every action created by a turn has `answerId`, and every trace has `startedAt` and `durationMs`.
- New collection `llm_snapshots`: each prompt and tool list of the reasoning cycle is saved once, whatever the number of calls that use it.
- `rebuildLLMInput` and `snapshotHashesOf` (`openloops/tasks`) rebuild what a turn sent to the model.
- New indexes on `llm_snapshots` (unique `hash`), `agent_traces` (`answerId`, `createdAt`) and `agent_actions` (`answerId`). Run `ensureIndexes` from `openloops/db` on your database if you need them: nothing creates them on its own. Without them everything works, but listing and reading runs is slower as the data grows.

### Changed

- The AGI loop is 1.12.0.
- Calls that failed count as calls in the usage reports, with no tokens and no cost.
- Data saved by earlier versions does not get these fields.

## 0.26.0

### Changed

- Breaking: spending limits are now called spending quotas, so they are not confused with `usageLimit`, the cap you pass in a run. Subpaths `openloops/quotas` and `openloops/quotas/admin`, types and functions `SpendingQuota`, `createSpendingQuota`, `getSpendingQuotaStatuses` and `QuotaMode`, `QuotaTargetType` and `QuotaWindowType`. `run` takes `spendingQuotas` and the result carries `spendingQuota`. A reached quota answers `SPENDING_QUOTA_REACHED` (`USAGE_LIMIT_REACHED` stays for `usageLimit`) and `LIMIT_CHECK_FAILED` is now `QUOTA_CHECK_FAILED`. See [spending quotas](docs/quotas.md).
- Breaking: the collections `spending_limits` and `limit_windows` are now `spending_quotas` and `quota_windows`, and the field `limitId` of the windows is `quotaId`. If you saved limits with 0.25.0, rename the collections, drop the index `limitId_1_subject_1`, rename the field and run `ensureIndexes`.

## 0.25.0

### Added

- Spending limits stored in the database, in any currency: per person (everyone, plan, group or user) and shared (tenant, group or organization), renewed every some hours, day, week or month, or never. New subpaths `openloops/limits` and `openloops/limits/admin`. `run` takes `spendingLimits`, which also works in the `run` option of the automation runner, and the result carries `spendingLimit` when one is reached. See [spending limits](docs/limits.md).
- Exchange rates with three providers and a cache: `openloops/exchange-rates`.
- Every model call of a run held in an organization is saved with `spendOrganizationId`.
- New indexes: run `ensureIndexes` after updating.

### Changed

- A run of an automation that fails before it starts keeps the error code of the run, such as `USAGE_LIMIT_REACHED`, in place of `AGENT_RUN_FAILED`.

## 0.23.0

### Added

- A connector can authenticate with the session that the person already has in your product: `auth: 'user_session'` (`ConnectorAuth.USER_SESSION`). Nobody connects it. Give the token in every run with `connectorTokens: { [connector name]: token }`; it is sent as `Authorization: Bearer <token>` and never saved. Without it, as in an automation, the connector is unavailable for that run. It can be left open also when the tenant has organizations, and it follows the tools of its server instead of being approved. `testConnector` takes a `sessionToken` and answers `needs_session` without it. See [connectors](docs/connectors.md#how-it-authenticates).
- `run` takes `appContext`, a text of up to 4000 characters in which your application says where the person is (the workspace or the screen they have open). The agent reads it as data.

### Changed

- Works with nanosaas 0.15.0, the new peer range (`^0.15.0`), which brings the users that live in another system.
- `ConnectorCredentialFailure` is an enum.
- AGI loop 1.11.0 (reasoning engine 2.5.7) reads `appContext`.

## 0.22.1

### Changed

- Works with nanosaas 0.14.0, the new peer range (`^0.14.0`). It brings the origin of a user and the verifications. Nothing else changes.

## 0.22.0

### Changed

- The chats and the automations are organization aware (`organizationContext` of nanosaas 0.12.0): when the actor has an active organization, `listChatsByUser`, `listAutomationsByUser`, `listAutomationRunsByUser` and every other operation on them reach only what belongs to that organization plus what has none, and a new chat or automation is stamped with it. Without an active organization nothing changes. The runs follow the automation they belong to, and the organization of an automation is still written only when it is created. Requires nanosaas 0.12.0.

## 0.21.0

### Added

- `testConnector` (`openloops/connectors`) tests the connection of a person with a connector: it opens the server with their credential and answers the tools that it gives (`{ ok: true, tools }`), or the reason why not (`needs_connection`, `revoked` or `unreachable`) without the error of the server, which can carry secrets. It saves nothing.

## 0.20.0

### Changed

- Requires nanosaas 0.11.0, where a trusted flow can set and remove the avatar of an organization that has no members.

## 0.19.0

### Changed

- The tools of an MCP server or a connector are prefixed with the name of the server normalized to lowercase snake case (`Slack ROI` gives `slack_roi__send_message`). A name with spaces, accents, Chinese or emoji used to make every tool of the server vanish without an error, because the full tool name must be letters, numbers, `_` and `-`. The prefix has at most 24 characters, a name with no latin letters gets `server_` and a short hash, and two servers with the same prefix are told apart with `_2`, `_3`. A server with a hyphen in the name (`my-server`) is now `my_server`. `search_tools` accepts the original name of the server or the prefix.

## 0.18.1

### Added

- The OAuth app of a connector takes `scopeParameter` (the query parameter that carries the scopes, `scope` by default), `codeTokenPath` (where the answer of the code exchange keeps the tokens, the root by default) and `claims` (the names of the fields of the account that `userInfoEndpoint` answers), and gives them to the provider. They describe providers that differ from the usual OAuth 2, such as Slack with `user_scope` and `authed_user`. Without them nothing changes.

### Changed

- Requires nanosaas 0.10.0.

## 0.17.1

### Changed

- `nanosaas` updated to 0.9.0, in the development dependency and in the peer dependency (`^0.9.0`), which keeps the new refresh token that a provider rotates and accepts a connection whose token does not expire, as Slack gives without token rotation.

## 0.17.0

### Added

- A connector is shared with `sharedWith`, a list of `{ type, id }` where `type` is `organization`, `group` or `user`, instead of one `organizationId` and a list of `groupIds`. It reaches several organizations, groups of different organizations and single people, and a chat still sees only what is shared with its organization. A connector with no recipients is open, and it is refused (400) while the tenant has organizations, so a connector of a company is never left open by mistake. One shared with an organization that was deleted is seen by nobody.
- `listConnectorsOfPerson`, `connectConnector`, `disconnectConnector`, `connectorVisibility` and `ConnectorStatus` (`openloops/connectors`): what a person does with the connectors they see, which was code of the integrator. `ConnectorVisibility` has the `userId` of the person.

### Removed

- **Breaking.** `organizationId` and `groupIds` of a connector, in the entity, in `createConnector` and `updateConnector`: use `sharedWith`. No migration: nothing in production had them.

### Changed

- The integration of a connector belongs to the person and not to the active organization (`nanosaas` 0.8.0): the same connection works from any organization of the person, or from none. The organization and the groups of the connector only decide who sees it.
- The service definitions that the connectors give to `nanosaas` no longer carry `ownership`, which `nanosaas` removed (every integration is personal now).
- `nanosaas` updated to 0.8.0, in the development dependency and in the peer dependency (`^0.8.0`). `sharedWith` is now a list of `{ type, id, permission }`.

## 0.16.0

### Added

- Connectors: the MCP servers of your own solution have their own collection, `connectors`, apart from the servers that the users add (`openloops/connectors` and `openloops/connectors/admin`: `createConnector`, `updateConnector`, `getConnectorById`, `listConnectors`, `deleteConnector` and `approveConnector`). A connector is one document with its address, the organization and groups that see it, how people authenticate (`auth`: `none`, `shared` key, `api_key` of each person or `oauth` of each person) and, for `oauth`, the client of its own app, so every company can have its own app of the same provider. The client secret and the headers are encrypted and never come back from the admin functions. The integration of a person is saved with the `service` of the connector and the `appId` of the connector, so two connectors of the same service do not mix their connections. `connectorServices()` and `connectorProviders()` are the sources that `nanosaas` asks for the services and the OAuth providers of the connectors. See [connectors](docs/connectors.md).
- A chat belongs to an organization. A new chat is created in the `organizationId` of the run, or in the active organization of the `actor`, or in the first one of the person, and keeps it: when it goes on, the organization of the chat wins and asking for another one fails. A chat that has none (an old one) gets the one of the next run. The owner cannot change it (`createChat` takes it as a parameter and `updateChat` does not write it), and `setChatOrganization` sets it once on a chat that has none. See [the organization of a chat](docs/chats.md#the-organization-of-a-chat).
- An automation keeps the organization in which it was created (`createAutomation` takes `organizationId` or uses the active organization of the `actor`) and the runner holds the chat of every run in it, unless the `run` option answers another one. See [the organization of an automation](docs/automations.md#the-organization-of-an-automation).

### Removed

- **Breaking.** The internal MCP servers are gone from the collection `mcp_servers`: `openloops/mcps/admin` (`createInternalMcp`, `updateInternalMcp`, `getInternalMcpById`, `listInternalMcps`, `deleteInternalMcp` and `approveInternalMcp`), the fields `internal`, `enabled`, `groupIds` and `credential` of an MCP server, `McpServer.initializeInternal`, the functions `listVisibleInternalMcps` and `findVisibleInternalMcp` and `resolveMcpHeaders`. The servers of your solution are [connectors](docs/connectors.md) now: create each one again with `createConnector` (the shared integration of `credential: { integrationId }` becomes `auth: 'shared'` with its key in `headers`, and the personal one of `credential: { service }` becomes `auth: 'oauth'` or `'api_key'` with the same `service`), approve it with `approveConnector`, and delete the old documents with `internal: true` from `mcp_servers`. A connection that a person made with an integration of a service is not tied to a connector yet: they connect again, because the integration of a connector carries its `appId`. The unique index of the names of the internal servers is not created anymore, and the old one in your database does no harm.

### Changed

- The agent reads the catalog of connectors, not the internal servers of `mcp_servers`. A server of the user whose name is the one of a connector or of a trusted MCP is still ignored for that run.
- `nanosaas` updated to 0.7.0, in the development dependency and in the peer dependency (`^0.7.0`), for the organizations without an owner, the origin of a membership and the `appId` of an integration.

## 0.15.0

### Changed

- `nanosaas` updated to 0.6.0, in the development dependency and in the peer dependency (`^0.6.0`), for `disabledAt` and the settings of the lifetime of the tokens.
- The runner of the automations does not run the automations of a disabled owner (`disabledAt` of `nanosaas`): the run is `failed` with the code `OWNER_DISABLED`, no model is called and the schedule stays on, so the automation works again when the account is enabled. Without this, a blocked account would keep spending from its automations.

## 0.14.0

### Removed

- **Breaking.** The Langfuse integration: the `langfuse` dependency and the settings `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` and `LANGFUSE_BASE_URL`, which are ignored now. Setting them no longer traces the calls. Nothing replaces it inside the package, because what it sent is already stored: every LLM call is saved with its usage and cost (`openloops/llmcalls`), and every node, skill and guard writes a trace per chat. For observability you can use Studio of AIRunr, completely free, at [airunr.co](https://airunr.co): open Studio, add the connection string of your agent and analyze its traces, runs and calls. If you prefer another tool, read the same data from the database. Reporting errors was not part of it and keeps working with `setErrorReporter`.

## 0.13.0

### Added

- `run` takes `trustedMcps`, a list of `{ name, url, headers }` that the agent trusts (no approval, no manifest review) for that run. They come already built, so building the token is the work of the code that calls `run`. They replace a server of the catalog with the same name, are never saved and have to be given in every run, also when a chat resumes after a confirmation. All the values of their headers are masked in the errors that are logged. See [trusted MCPs of a run](docs/mcp-servers.md#trusted-mcps-of-a-run).
- `createAutomationRunner` takes `run`, asked for every automation with its owner, that answers the `trustedMcps` and the `organizationId` of that run. The internal servers of the catalog need nothing from it: they use the integration of the owner, as in a chat. See [MCP servers in an automation](docs/automations.md#mcp-servers-in-an-automation).
- `run` takes `organizationId`, the organization whose internal MCP servers the person may use. Without it the agent uses the active organization of the `actor` and, failing that, the first organization of the person; with none, only the servers without organization are available. The groups of the person in that organization (`nanosaas/groups`) decide the rest.
- Internal MCP servers belong to an organization and can be limited to groups: `createInternalMcp` and `updateInternalMcp` take `organizationId`, `groupIds` (groups of that organization, see `nanosaas/groups`) and `credential`. A server without organization is visible to everyone, one with an organization to its members, and one with groups only to the members of one of them. `listInternalMcps` takes `organizationId`, and `listVisibleInternalMcps` and `findVisibleInternalMcp` (`@services/mcp-servers/internal`) answer what a person can see.
- `credential` says how the server authenticates, by reference and never by name: `{ integrationId }` for a shared integration of the organization (an API key or an OAuth account; the agent sends the id of the user in `X-User-Id`) or `{ service }` for the integration of each person with that service. `resolveMcpHeaders` builds the headers of a connection with the access token of the integration, and a person that did not connect, or whose connection was revoked, is told apart.
- `approveInternalMcp` connects to an internal server, with its credential, and pins the manifest it reads (`trust: 'approved'` and `approvedHash`). Changing the address or the credential of a server that has a trust state locks it again until it is approved again.
- `migrateMcpHeaders(db, { dryRun })` (`openloops/db`) and `yarn migrate:mcp-headers` encrypt the headers that the MCP servers still have in plain text. It can be run again without changing anything. See [encrypted headers](docs/mcp-servers.md#encrypted-headers).

### Changed

- `nanosaas` updated to 0.5.0, in the development dependency and in the peer dependency (`^0.5.0`). It brings the groups, the integrations of each person and the services and providers that an app defines, which the internal MCP servers use.
- The internal MCP servers of the catalog are loaded for the person, by organization and groups, and are checked again when the agent opens the connection: a server that was disabled, deleted or taken from the groups of the person after the run started is not opened. A server with a credential connects with the access token that its integration gives at that moment, in a chat and in an automation alike (an automation runs as its owner). A person who did not connect the service, or whose connection was revoked, finds the server unavailable with its reason in a trace, and the run continues. A server whose tools changed since an administrator approved them is unavailable for everybody until it is approved again.
- The headers of the MCP servers, of the users and internal ones, are stored encrypted (one encrypted field, `headersCipher`, with the data key of `nanosaas`; it needs `<PREFIX>_ENCRYPTION_KEY_V1`). The functions still return the `headers` map and still read the records that have them in plain text, which are encrypted the next time they are saved. Run `migrateMcpHeaders` once per database after updating.

### Removed

- **Breaking.** `internalMcps` in the options of `Agent`, `Agent.addInternalMcp`, `mcpTokens` in `run`, `autonomousToken` and the `{{token}}` placeholder of the headers. They tied the token to the name of the server and mixed three ways of authenticating. Give the server in the run with `trustedMcps`, built with its token, or add it to the catalog with a `credential`. A server of the catalog that used `{{token}}` has to be given a `credential` (its header with `{{token}}` is sent as written now).
- `listActiveInternalMcps` and `McpServerRepository.findActiveInternals`, replaced by `listVisibleInternalMcps` and `findVisibleInternalMcp`, which answer what one person can see.

## 0.12.0

### Changed

- `nanosaas` updated to 0.4.0, in the development dependency and in the peer dependency (`^0.4.0`). Install `nanosaas` 0.4.0 or later next to `openloops`; the peer range of 0.x versions only accepts the same minor, so an app that provides another minor gets a peer dependency warning. No change of API.

## 0.11.4

### Changed

- The package is published from GitHub Actions with npm provenance, so each version links to the commit and the workflow that built it. No change of API.
- `nanosaas` updated to 0.2.1, in the development dependency and in the peer dependency (`^0.2.1`). Install `nanosaas` 0.2.1 or later next to `openloops`.

## 0.11.3

### Changed

- Dependencies updated: `@earendil-works/pi-ai` 1.7 (the catalog of models keeps every model that `openloops` uses), `croner` 11.0.1, and the transitive dependencies of the MCP SDK, which brings `@hono/node-server` to a version without the two reported advisories. No change of API. `typescript` stays on 6, because `ts-jest` and the build tools do not support 7 yet.

## 0.11.2

### Changed

- The peer dependency is `nanosaas@^0.1.0`, the first stable release, and no longer an exact beta. The old names that `nanosaas` kept as aliases (`currentUser`, `currentSession`, `CurrentUser`, `CurrentSession`) are removed there, so they are not accepted anywhere. The [migration guide](docs/migrating-to-0.11.md) lists these changes and what is new in `nanosaas` 0.1.0.

## 0.11.1

### Removed

- Reporting errors to Sentry with `SENTRY_DSN` is gone: the error reporting now belongs to `nanosaas`, which has no Sentry client. Register one function with `setErrorReporter` (see [reporting errors](docs/error-reporting.md)). `@sentry/node` is no longer a peer dependency.
- `mongodb`, `bcryptjs`, `jsonwebtoken`, `pino` and `iso-data` are no longer dependencies: they come with `nanosaas`, so every app that uses `openloops` shares one copy. Import `ObjectId` and the MongoDB types from `nanosaas/db`.
- The peer dependency is `nanosaas@0.1.0-beta.5`.

## 0.11.0

**Breaking.** Read [migrating to 0.11](docs/migrating-to-0.11.md) first: it lists every step, the three things to do with your data (re-encrypt `ENC:` values, apply the indexes, check the roles) and a checklist. `openloops` no longer ships its own users, authentication, repository base or secrets. They come from [`nanosaas`](https://www.npmjs.com/package/nanosaas), which is now a peer dependency at an exact version: install it next to `openloops` and call `configure({ appName: 'openloops' })` once when your process starts (the package never calls it for you).

### Changed

- `currentUser` is `actor` and `currentSession` is `requestContext` in every function. The `actor` is built from the claims of the token with `Actor.fromClaims({ userId })` and does no read of the database; the agent reads the stored profile of the user once per run (`profileOf`).
- The context that skills hand to the model separates where the person lives (the stored preferences) from where they are now (the situation of the request), and says when they are away from home.
- The internal MCP admin functions (`openloops/mcps/admin`) take the actor of a delegated token as `actor`.
- The subpaths `openloops/base`, `openloops/common`, `openloops/authentication` and `openloops/users` are gone. Import `Actor`, `RequestContext`, `Logger`, `HttpError`, `runWithConfigs` and the rest from `nanosaas/common`, `Scope` and `MongoRepository` from `nanosaas/db`, and the users and authentication functions from `nanosaas/users` and `nanosaas/authentication`.
- Encrypted values use one format, `ENC:v2:<key id>:<data>`, with the master key in `<PREFIX>_ENCRYPTION_KEY_V<N>` (`OPENLOOPS_ENCRYPTION_KEY_V1` with `appName: 'openloops'`). `SECRET_MANAGER_KEY` and `SECRET_MANAGER_KEY_V<N>` are no longer read and `SecretManager.encrypt` is gone. The earlier formats are not read: before you update, migrate the `ENC:` values that you store with `reencrypt` of `nanosaas/common` (see the encryption page of `nanosaas`), decrypting the old ones with the `SecretManager` of 0.10.
- The tokens of the sessions no longer carry `email`, `firstName` and `lastName`, and the issuer is the one you set with `configure` (`openloops` by default of `appName`). Tokens issued before the update stay valid only if the issuer and the key are the same.
- The indexes of `refresh_tokens` and `revoked_tokens` are `AUTH_INDEXES` of `nanosaas/authentication`, and `ensureIndexes` of `openloops/db` no longer creates them.
- Variables with the prefix of your `appName` (`OPENLOOPS_DB_URI`, `OPENLOOPS_DB_NAME`, `OPENLOOPS_MONGO_MAX_POOL_SIZE`) are read through `nanosaas`.

### Added

- `registerDefaultModelExtension()` and `setDefaultModel` (`openloops/core`): the default model of a user is a preference that `openloops` adds to the user, checked against the catalog of providers. It is no longer written with `updateUser`.

### Removed

- `cryptr` and `dotenv` are no longer dependencies.

## 0.10.2

### Added

- `openloops/tasks`, `openloops/traces` and `openloops/workspaces` are exported, so a backend can read the tasks, actions, traces and workspace items of a chat (`listAgentTasksByChat`, `getAgentTaskById`, `listAgentActionsByTask`, `listAgentTracesByChat`, `listWorkspaceItems`, `getWorkspaceItem`, `searchWorkspaceItems`, `saveWorkspaceItem`, `deleteWorkspaceItem`). Their functions already existed and only the subpaths were missing.

- Recurrence of type `interval` for automations: every X minutes or hours counted from a `start` date and time (`{ type: 'interval', every, unit, start }`, `IntervalUnit` enum). It is an exact interval from `start`, not tied to the clock, and the shortest is 5 minutes. No migration needed.

### Changed

- The chat of an automation run takes the name of the automation as its title. Before, it took the first 80 characters of the instructions, or had none.

## 0.10.0

### Added

- `runWithConfigs(configs, fn)` (`openloops/common`) runs `fn` with its own configuration, so one process can serve several agents. `secretManager.get` reads the configs of the current context first (values can be `ENC:` or `ENC:v<N>:`) and the environment when there is no context.
- Versioned encrypted values, `ENC:v<N>:`, with the master key in `SECRET_MANAGER_KEY_V<N>`. `SecretManager.encrypt(value, version?)` writes them. `ENC:` values keep using `SECRET_MANAGER_KEY`.

### Changed

- The repositories resolve the database name and the Mongo client on every call, not when the module loads. Mongo clients are cached by connection string. `getMongoDBClient` returns `undefined` when the connection string is not configured.
- The LLM client sends the API key of the provider on each request (`apiKey`) and no longer writes `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` into `process.env`. When the key is not configured, the provider falls back to its own environment variable as before.

## 0.9.1

### Changed

- A run blocked by `usageLimit` that continues an existing chat (`chatId`) now saves the message of the user in it, with no answer, and returns the chat in `data`. Before, nothing was saved and `data` was `undefined`. It still calls no guard, no model and no loop, the status of the chat does not change, a chat with no messages takes the message as its title, and the next run reads the saved message, so the user can say `continue` when the limit is lifted. With no `chatId`, or with one that does not exist, nothing is saved. Read [usage limit](docs/agent.md#usage-limit).
- The type of `AgentState.currentActivity` is `string`. It listed `'running'` and `'stopped'`, values from the activity that was removed in 0.8.0.

## 0.9.0

### Added

- `usageLimit` in `agent.run`, as `{ maxCostUsd, period }` with `period` required (`day`, `week` or `month`, in the time zone of the user). If the cost of all the model calls of the user in that period is equal to or greater than `maxCostUsd`, the run does not start, nothing is saved and the result carries `error`, `errorCode: 'USAGE_LIMIT_REACHED'` and `usageLimit: { used, limit, period }`. Without it nothing changes. A blocked run is not sent to the error reporter. Read [usage limit](docs/agent.md#usage-limit).
- `stopOnUsageLimit` option of the `Agent`, `false` by default. When `true`, the limit is checked again before each iteration of the loop and the run stops with the chat `failed` and `USAGE_LIMIT_REACHED` in `state.lastError`.
- `UsageLimit`, `UsageLimitError`, `USAGE_LIMIT_REACHED` and `AgentRunResult` are exported from `openloops/core`.
- Examples: `run-agent-with-usage-limit` (one limit per plan) and `run-agent-with-usage-limit-stop` (stopping in the middle of a run).

## 0.8.3

### Added

- `productInfo` option of the `Agent`, with `name`, `company` and `about`, injected into the context of the skills next to the identity. Read [product info](docs/agent.md#product-info).
- `AgentIdentity` and `AgentProductInfo` are exported from `openloops/core`.

### Changed

- The fast responder (2.6.0) now knows it is the front layer of an agent, adopts `identity` like the reasoning engine does, and delegates to the engine every message about the product, the agent or its capabilities, and the data or advice that belong to the domain described in `productInfo.about`. It no longer lists what the agent can or cannot do, and it delegates when in doubt. Keep `identity.role` short.
- The reasoning engine (2.5.6) states more firmly that the final answer goes inside the `respond` action and that text written outside the JSON is never delivered, which reduces the plain text answers that were rejected as `invalid_response` and cost an extra call. The message sent back after a response that is not JSON now says that text meant for the user belongs in the `answer` of a `respond` action. It also reads `productInfo` when the user asks about the product or the company.
- The description of the package, the README and the docs index present `openloops` as the harness for building multitenant AI agents for your SaaS, where the model is the engine, `openloops` the chassis and your interface the body. The README no longer shows the `CustomerSupportLoop` and `CodeSpecialistLoop` examples, which the package does not ship, and links to the live demo at openloopsai.co.

## 0.8.1

### Added

- `setErrorReporter(callback)` in `openloops/common`, to receive the errors that the package catches and send them to the tool you use. The callback gets the error and `details`, with a `source` (`agent`, `mongo`, `automations` or `openloops`) and, when they exist, `code`, `chatId` and `userId`. It is global to the process, it is awaited, and an error in it is ignored. Read [reporting errors](docs/error-reporting.md) and the [example](examples/errors/error-reporting.ts).
- The `Agent` reports a failed run, an `onActivity` listener that throws, a guard that throws, and the traces or the failed state of the chat that it cannot save, and the automations runner reports the errors it catches (`sync`, `tick`, `run` and `onRunFinished`). Before, those only went to the log. A reporter also receives the failures of the model that are not a problem of yours, such as `LLM_RATE_LIMITED`: filter them by `code`.

### Changed

- The error that the secret manager throws when `SECRET_MANAGER_KEY` is missing now names that variable. It said `SSUID`.
- `migrateChatTitles` removes the HTML tags of the message it takes as a title, as the entities do with any text. Before, the title kept them.
- Reporting errors to Sentry with `SENTRY_DSN` is deprecated and will be removed in a future version. `@sentry/node` is no longer installed with the package: it is an optional peer dependency, loaded only when `SENTRY_DSN` is set and no reporter is registered, and the package no longer starts Sentry when it is imported. If you rely on `SENTRY_DSN`, install `@sentry/node` in your project, or move to `setErrorReporter`: read [moving from `SENTRY_DSN`](docs/error-reporting.md#moving-from-sentry_dsn). Registering a reporter turns the old path off.

## 0.8.0

This version removes `state.currentActivity` from the chat and needs a migration of the chats that were saved before. Follow the [migration steps](docs/chats.md#migrating-to-080) when you update.

### Added

- `status` in `listAutomationRunsByAutomation`, as `listAutomationRunsByUser` already had, so a page of runs is filtered before it is paginated.
- Four codes for the failures of the model, saved in `state.lastError.code` with their own message: `LLM_AUTH_FAILED`, `LLM_CONTEXT_TOO_LONG`, `LLM_CONTENT_FILTERED` and `LLM_INCOMPLETE_RESPONSE`. They used to end in `LLM_FAILED`, so a client that compared `lastError.code` with it to show a generic message must handle the new ones. The first three are not retryable. Read [agent](docs/agent.md#error-handling).
- `title` in `ChatProps`, a short text that names the chat. In an interactive run the `fast_responder` writes it in the first message of a chat that has none, in the language of the user, and it never replaces a title that exists. Rename a chat with `updateChat({ payload: { title } })` and remove the title with `unset: { title: '' }`. A chat that comes back without a title (the model returned nothing usable) is asked again in its next message. An autonomous run skips the `fast_responder`, so its chat has no title unless you set one. Read [chats](docs/chats.md#the-title).
- `migrateChatTitles(db, { dryRun })` in `openloops/db`, which gives each chat without a title its first message of the user, on one line and cut to 80 characters. It can be run again without changing anything. In a checkout of this repository: `yarn migrate:chat-titles --dry-run` and `yarn migrate:chat-titles`. **Run it once when you update from an earlier version**: read [the migration to 0.8.0](docs/chats.md#migrating-to-080).
- `select` in `listChatsByUser`, to get only some fields of each chat, such as `{ title: 1, updatedAt: 1 }` for a history list. Without it the chats come complete, as before. `search` still looks in the messages when they are not returned.

### Changed

- A paused run of an automation whose chat was deleted is closed as `failed` with the code `CHAT_DELETED`, when the runner syncs it, and the automation runs again on its next occurrence.
- `search` in `listChatsByUser` also matches the title of the chat, not only the content of its messages.
- The `fast_responder` skill is now 2.5.0 and returns an optional `title`, and the AgiLoop is now 1.10.0. The context that the loop sends to the skill has `needs_title: true` while the chat has no title.
- `sanitizeString`, which cleans every text field of the entities and the email of a user, no longer uses `sanitize-html`, so that package and its dependencies are gone. It still removes tags, scripts, styles and comments and keeps the text, but now `&` stays as it is (before it was saved as `&amp;`) HTML entities are no longer decoded (`&copy;` stays `&copy;`, before it became `©`), and a `<` or `>` that does not belong to a tag is saved as `&lt;` or `&gt;` (before the text that followed a lone `<` was lost). Values already saved do not change.
- `pino-pretty` moved from `dependencies` to `devDependencies`, so it is no longer installed with the package. The logger loads it only when `IS_LOCAL` is `true` or `NODE_ENV` is `development`, and falls back to plain JSON logs if it is not installed. If you want the colored logs in your own local environment, install it: `yarn add -D pino-pretty`.

### Removed

- `state.currentActivity`, deprecated since 0.3.0. `AgentStateProps` no longer has it, and `getChatById` no longer adds a generic word (`Thinking...`, `Cooking...`) to it while a run is `processing`. The helper `deprecatedActivity` is gone too. A client that polls the chat and reads that field gets nothing now: move it to [`agent.onActivity`](docs/agent.md#activity-updates), which tells the real activity of the run as it happens, and use `state.status` to know whether the run is in progress. The versions of your app that still poll the chat need to be updated before you update `openloops`. A chat saved before 0.3.0 can still carry the old field in the database, ignore it. `AgentState.setCurrentActivity` and `AgentState.currentActivity` stay as the in-memory value that feeds the listener, they are not saved.

## 0.7.6

### Changed

- The description of `fetchUrlTool` tells the model to prefer a source that returns plain text or JSON and needs no key, such as a public API it knows, over a regular web page, and to search when it knows none instead of guessing a URL.

## 0.7.4

### Added

- `fetchUrlTool` in `openloops/tools`, a basic `curl` for the model: GET to an `http` or `https` URL, HTML converted to text with no dependencies. It refuses private and internal addresses, has fixed limits and does not run JavaScript. Opt-in with `agent.addTool(fetchUrlTool)`. Read [tools](docs/tools.md#fetchurltool).

### Changed

- The `notice` of a tool now goes in every observation of its results, next to `output`, in the turns that follow and in failed calls too, so the model sees it as long as the content is in its context. Before, it only showed when a tool was described by `search_tools`, and a local tool never showed it. The agent saves it in the new `notice` field of `AgentAction` when it runs the tool, an action saved earlier has none. The AgiLoop is now 1.9.0. Read [tools](docs/tools.md#notice).
- The notice of the tools of external MCP servers, of `webSearchTool` and of `fetchUrlTool` is shorter, because it repeats in every observation.
- `webSearchTool` tells the model that its results are snippets that can be outdated and use many tokens, and to read a source it already knows first when it has a tool to read pages. It also carries a `notice`, because the results come from the internet.
- `CurrentUser.isFreePlan()` always returned `false`, now it is `true` for a user that is not premium.
- `login` and `issuePasswordResetToken` find the user whatever the case of the email or the username, and ignore spaces around it.

## 0.7.3

### Changed

- `autonomousToken` is only accepted by the internal MCP servers declared in code (`InternalMcp`). The stored ones (`createInternalMcp` and `updateInternalMcp`) no longer take it, so the token never goes in the database.

## 0.7.1

### Added

- **Internal MCP servers stored in the database**, managed from a back office. `createInternalMcp`, `updateInternalMcp`, `getInternalMcpById`, `listInternalMcps` and `deleteInternalMcp` in the new entry point `openloops/mcps/admin`, all for admins only. The agent loads the enabled ones in every run next to the ones declared in code, with the same rules: trusted, no manifest review, destructive tools still ask. `{{token}}` in a header uses the token of the run, a token written in the header is sent as it is. Read [MCP servers](docs/mcp-servers.md#internal-servers-stored-in-the-database).
- `internal` and `enabled` in `McpServerProps`. A record without them is a normal server, so no migration is needed.
- A unique index on the name of the internal servers: run `ensureIndexes`.
- `autonomousToken` in the internal MCP servers, declared in code (`InternalMcp`) or stored (`createInternalMcp` and `updateInternalMcp`). It is the token of a service account, used for `{{token}}` only in an autonomous run that brings no token for that server, and then the agent sends the id of the user in `X-User-Id`. An interactive run never uses it. It is temporary, until the integrations give the runner the token of the owner.
- `environment` in `McpServerProps`, an optional text for every MCP server, internal or not, to say which environment it belongs to. It is only a label. The functions of `openloops/mcps` and of `openloops/mcps/admin` accept it, and a blank text removes it.

### Changed

- The functions of `openloops/mcps` never see an internal server, not even for an admin, and ignore `internal` and `enabled` in the payload of a user.
- `listMcpServersByUser` failed because it sent no scope to the repository, now it lists the servers of the user.
- The connection errors of an internal server mask the values of its headers in the logs.

### Removed

- `INTERNAL_MCP_TOKEN` and the `serviceToken` parameter of `Agent.run`. Use `autonomousToken` in each internal MCP server.

## 0.7.0

This version breaks the API of the entities, of the repository, of the results of the use cases and of the authentication, and removes `tsyringe`. The tokens that 0.6 issued (logins and event automations) stop working: issue new ones. Read [authentication](docs/authentication.md). The parameters of the use cases do not change, except for `updateChat`, which accepts `unset`.

### Added

- **Sessions with refresh.** `refreshSession`, `logout` and `revokeUserSessions` in `openloops/authentication`, and the collection `refresh_tokens` (the index is created by `ensureIndexes`). The refresh token rotates in each use, a token that is used again after 10 seconds closes the whole session, and a session ends at 90 days at most (7 for an admin).
- **Password reset.** `issuePasswordResetToken` and `resetPassword` in `openloops/authentication`, and `changePassword` in `openloops/users`, which closes the other sessions. The package does not send the email, and does not limit the attempts: your backend does both.
- `verifySessionToken`, `signToken`, `verifyToken`, `TokenError` and the audiences, to read the tokens in your backend.
- `MongoRepository.patchOne`, `archiveByPatch` and `claimOne`. `patchOne` takes `set` and `unset` (paths with dots), stamps who and when, drops the paths of control of a user scope, never writes `_id`, `__v`, `createdAt` nor `createdBy`, and accepts `expectedVersion` to detect conflicts. `claimOne` gives back the document as it was before the change.
- `softDelete` accepts `unset`.
- `toPatch` and `entityPatch` in `@common/base/utils`: the first turns an object into `set` and `unset` (a `null` or a blank text removes the field), the second adds the `clearedFields` of an entity.
- `clearedFields` in `Chat`, `Automation` and `User`, for the fields that an entity removes from the stored document.
- `updateChat` accepts `unset`, with the paths to remove.

### Changed

- **One convention for every token.** They are signed with `HS256`, carry `iss: openloops`, an `aud` (`session`, `password-reset` or `automation-event`) and `sub`, and are refused if any of them is wrong. The tokens of event automations follow it too.
- **`login` gives `{ accessToken, refreshToken, expiresIn, refreshExpiresAt, user }`**, not `{ token, user }`. The access token lasts 1 hour for everyone. An unknown user and a wrong password fail with the same 401 (`{{invalid_credentials}}`), before it was 404 and 401.
- `revokeToken` answers `true` the first time and `false` if the `jti` was already revoked, and not the record.
- `updateUser` refuses a `password` (400): use `changePassword`.
- **The use cases and the functions of the services return the result itself, no longer `{ data }`.** `const { data } = await getChatById(...)` becomes `const chat = await getChatById(...)`. The lists return `{ items, hasMore }` (`hasMore` is always there), the functions that delete return the record, or `{ deletedCount }` on a hard delete, and `execute` does not return an `HttpError` anymore: it throws. `BaseUseCaseOutput` is gone. `Agent.run` and the tools are not affected, they still use `{ data, error }` and `{ data }`.
- A getter that finds nothing answers `null`, also `getChatById`, which answered `{}`.
- `BaseEntity` is the one with `toJSON` only. Its static `toDate` and `toNumber` are public, an invalid id, date or number is a 400 `HttpError` and not a plain `Error`, and `toText` answers `undefined` for a blank text (it answered `''`).
- The repositories save with `patchOne`, so a text that is blank inside a document is removed and not stored as `''`, and the inserts and the patches ignore the `undefined` values, also inside arrays.
- The use cases take their repositories as default parameters of the constructor (`new XUseCase(repository)` still works).

### Removed

- `tsyringe`, `reflect-metadata`, the `MaskInLogs` decorator and `BaseUseCaseOutput`.
- `toDocument`, `toFlatDocument`, `toUnset`, `unset`, `setId`, `setDefaults`, `stringify` and `clean` of `BaseEntity`, and the `Document` type.
- `MongoRepository.updateOne`, replaced by `patchOne`.

## 0.6.0

This version breaks the API of the use cases. The functions that read or write the records of a user need the `currentUser` or a `scope` (login, the tokens, the preview of runs, the events and the functions of the runner do not), creating a record takes its owner from the scope and not from the payload, and the ownership of the records is checked by the repository. Follow the [migration steps](docs/authorization.md#migrating-from-05) when you update.

### Added

- `Scope`, exported from `openloops/base`. Every repository receives one and filters by owner in the same query that reads or writes, so a record that is not the user's is answered as not found (a 404 `HttpError`, `{}` in `getChatById`, `null` in the other getters). `Scope.canView`, `canEdit` and `canManage` take the `currentUser`, `Scope.asAdmin` fails with 403 when the user is not an admin, and `Scope.system(reason)` is for workers and flows without a user.
- Every use case accepts `scope`, to override the one it builds from `currentUser`.
- The repository removes the fields of control (`ownerId`, `sharedWith`, `createdAt`, `createdBy`, `updatedAt`, `updatedBy`, `deletedAt`, `deletedBy`, `archivedAt`, `archivedBy`, `__v`, and `role`, `marketing.drawNumber` and `acquisition.referrerCode` in the users) from the payload of a user and fills them in itself. `createOne` returns the stored document, and there are `softDelete` and `createMany` with the same behavior.
- `docs/authorization.md`.

### Changed

- **Creating records.** `createChat`, `createMcpServer`, `createAutomation`, `createUser`, `createLLMCall`, `createAgentTask`, `createAgentAction`, `createAgentTraces` and `saveWorkspaceItem` set the owner and the author from the scope. A user scope ignores the `ownerId` and the other fields of control of the payload, and a record cannot be created without a `currentUser` or a `scope` (401). To create a record for another user, or without a user, pass `Scope.asAdmin(currentUser)` or `Scope.system(reason)`. See [creating records](docs/authorization.md#creating-records).
- `getAutomationById`, `listAutomationRunsByAutomation`, `startAutomationRun` and `runner.runNow` need the `currentUser` and only reach the automations of that user. `runner.runNow` also accepts `scope`.
- A call without `currentUser` and without `scope` fails with 401.
- `issueAutomationEventToken`, `revokeAutomationEventToken` and `rotateAutomationEventTokens` are for the owner, and an admin needs `Scope.asAdmin`. They answer 404, not 403, to anyone else.
- The hard delete is for `Scope.asAdmin` or `Scope.system`, and a user that asks for it gets 403.
- Updating or deleting a record that does not exist or is not the user's answers a 404 `HttpError` and not a generic error.
- `sharedWith` is a list of `{ userId, permission }`, where `permission` is `read`, `write` or `manage`, and not a list of ids. Nothing reads it yet.
- `createUser` creates the account with the scope you pass, and keeps `role`, the draw number and the referrer code only with a trusted scope.

### Removed

- The `sanitize` parameter of `createUser`.
- `setOwner`, `setCreatedBy`, `setUpdatedBy`, `setDeletedBy` and `setArchivedBy` of `BaseEntity`, and the `AdminOnly` and `OwnerOnly` decorators. The repository does that work.

## 0.5.0

This version breaks the shape of the automations. Follow the [migration steps](docs/automations.md#migrating-to-050) when you update.

### Added

- An automation can have a schedule and an event trigger at the same time. `triggers` is an object with the optional keys `schedule` and `event`, at least one of them, and never more than one of each type.
- Every trigger has its own `enabled`. `updateAutomation` merges the triggers key by key, adds a trigger by sending its key and removes it with `null`. The last trigger cannot be removed.
- `migrateAutomations` also moves `trigger` into `triggers` and replaces the index `enabled_1_nextRunAt_1`. Its report has a new `triggersMoved` count.
- The documentation of what `issueAutomationEventToken`, `revokeAutomationEventToken` and `rotateAutomationEventTokens` do and which of them changes `eventTokenVersion`.
- `AutomationPayload`, the type of the payload of `createAutomation` and `updateAutomation`, where a trigger can be sent partially (`event: {}`, `schedule: { enabled: false }`) or as `null` to remove it.
- Removing the event trigger counts as a rotation of its tokens, so the tokens issued before do not work again if an event is added later.

### Changed

- `trigger` is now `triggers`. The schedule is `triggers.schedule` with `enabled`, `recurrence`, `timezone` and `nextRunAt`, and the event is `triggers.event` with only `enabled`. The event trigger has no `timezone`. `tokenVersion` is now `eventTokenVersion`, a field of the automation that starts at 1 and only goes up, so it survives when the event trigger is removed.
- `enabled` and `nextRunAt` moved from the automation to the trigger they belong to. There is no switch for the whole automation, so pausing everything means turning off both triggers. `createAutomation` and `updateAutomation` fail when they receive `trigger` or `enabled`.
- Events are refused with the reason `disabled` when `triggers.event.enabled` is `false`, and the queued events of an automation without an enabled event trigger are skipped with the reason `The event trigger of the automation is turned off`.
- The runner gives the agent the timezone of the owner of the automation, taken from their preferences, and not the one of the trigger.
- The index of the automations is now `{ 'triggers.schedule.enabled': 1, 'triggers.schedule.nextRunAt': 1 }`. Run `ensureIndexes` or the migration.

### Removed

- The fields `trigger`, `enabled` and `nextRunAt` of the automation, and the possibility to keep one trigger only. There are no aliases.

## 0.4.4

### Fixed

- Claude models on Amazon Bedrock failed with `temperature may only be set to 1 when thinking is enabled`. The temperature is no longer sent to them when thinking is on. The rules live in `src/clients/llm/sampling-rules.ts`, one entry per provider and model, so another model that rejects the temperature is one more line.
- A provider error saying the temperature "may only" take some value is now seen as a rejected sampling parameter, so the existing retry without temperature also covers it.

## 0.4.3

### Added

- `search` in `listChatsByUser`: returns only the chats with a message whose content contains the text, ignoring case. The text is escaped, so it is matched literally and not as a regular expression.
- `escapeRegex` helper in `src/common/helpers`, now used by `listChatsByUser`, `searchWorkspaceItems` and the tool ranking instead of three copies of the same escape.

## 0.4.2

### Added

- `hasMore` in the output of every list use case that did not have it: `listChatsByProps`, `listUsersByProps`, `listLLMCallsByProps`, `listAgentTasksByChat`, `listAgentActionsByTask`, `listAgentTracesByChat`, `listWorkspaceItems`, `searchWorkspaceItems` and `listAllMcpServersByUser`. The last one is never paginated, so it is always `false`.
- `WorkspaceItemRepository.findManyPaginated`, which returns `{ items, hasMore }`. `findMany` is unchanged.

### Changed

- `findByProps` of the chat, LLM call, user, agent task, agent action and agent trace repositories now returns `{ items, hasMore }` instead of an array. Read `items` if you call them directly.

## 0.4.1

### Added

- `hasMore` in the output of `listChatsByUser`, `listMcpServersByUser`, `listAutomationsByUser`, `listAutomationRunsByUser` and `listAutomationRunsByAutomation`. It is `true` when there is a next page, so the client does not need to guess from the size of the last one. It is computed by reading one extra item, without a count query.
- `MongoRepository.findManyPaginated`, which returns `{ items, hasMore }`. `findMany` is unchanged.

## 0.4.0

This version breaks the API of the former agentic jobs. Follow the [migration steps](docs/automations.md#migrating-from-agentic-jobs) when you update.

### Added

- Automations with an event trigger: another system sends an event, it becomes a queued run with its payload, and the runner executes the events of an automation one at a time and in order. See [automations](docs/automations.md#events).
- Tokens for those events, signed and not stored, that can be issued again, revoked one by one or rotated all at once (`issueAutomationEventToken`, `revokeAutomationEventToken`, `rotateAutomationEventTokens`).
- `receiveAutomationEvent`, with idempotency keys, a limit on the payload and a limit on the queue (`AUTOMATIONS_MAX_QUEUED_RUNS`).
- `runner.wake()` to make the runner check right away.
- `revokeToken` and `isTokenRevoked` in `openloops/authentication`, over the new generic collection `revoked_tokens`.
- `migrateAutomations` in `openloops/db` and `yarn migrate:automations` to move the data of the former agentic jobs.

### Changed

- Agentic jobs are now automations. The import is `openloops/automations`, the collections are `automations` and `automation_runs`, the runs use `automationId` and the variables are `AUTOMATIONS_POLL_INTERVAL_MS` and `AUTOMATIONS_LEASE_MS`. The old variables are not read anymore.
- `recurrence` and `timezone` of an automation now live inside its `trigger`, which is either a `schedule` or an `event`. The type of the trigger cannot be changed after the automation is created.
- A run can now have the status `queued` and the trigger `event`, and keeps the `payload` and `idempotencyKey` of the event.
- `JWT_SECRET` is also needed to sign the tokens of event automations.

### Removed

- The `openloops/agentic-jobs` export and every name that had `AgenticJob` in it. There are no aliases.
