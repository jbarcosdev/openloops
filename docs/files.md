# Files

By default `openloops` reads the files that come with a message and keeps their text, and the original is gone. With a file storage the agent keeps the original too: uploaded once, linked to the message, read again when it is needed, and removed when its retention ends. This is what lets a user attach many files, come back to them in a later message and download them.

- [Turning it on](#turning-it-on)
- [Storages](#storages)
- [Uploading](#uploading)
- [Using the files in a run](#using-the-files-in-a-run)
- [What is stored and what is read again](#what-is-stored-and-what-is-read-again)
- [Retention](#retention)
- [Who can reach a file](#who-can-reach-a-file)
- [Downloading and deleting](#downloading-and-deleting)
- [Showing a file to the user](#showing-a-file-to-the-user)
- [Reference](#reference)

## Turning it on

Give the `Agent` a `files` config with a storage, and the days a file lives if you want it to expire:

```ts
import { Agent } from 'openloops/core'
import { LocalFileStorage } from 'openloops/files'

const agent = new Agent({
    loop,
    files: {
        storage: new LocalFileStorage({ root: '/var/data/openloops-files' }),
        retentionDays: 30,
    },
})
```

Without `files` nothing changes: their text is saved in the workspace of the chat and the originals are not kept. The limits of what a message can carry are not part of `files`, they are the [`attachments` option](attachments.md#limits) and apply with or without a storage.

The use cases of `openloops/files` take the same object as `files`, so declare it once in a module of yours (`FilesConfig` is exported by `openloops/files`) and pass it to both.

Every field of `files` is described in the [reference](#reference), with the reason for its default.

Create the indexes of the `files` collection with `ensureIndexes`, as in [configuration](configuration.md#indexes).

## Storages

A storage is an object with five operations, and it only ever sees keys that `openloops` made. A key looks like `<ownerId>/<yyyy-mm>/<random id>`: the name of the file never forms part of it, and nobody asks for a path, only for the id of a file that they own.

```ts
interface FileStorage {
    put (key: string, data: Uint8Array, options?: { mimeType?: string }): Promise<void>
    get (key: string): Promise<Uint8Array>
    delete (key: string): Promise<void>
    stat (key: string): Promise<{ size: number, checksum?: string } | undefined>
    createUploadUrl? (key: string, request: { mimeType: string, size: number, expiresInSeconds: number }): Promise<{ url: string, headers: Record<string, string>, expiresAt: Date }>
    createDownloadUrl? (key: string, request: { fileName: string, mimeType: string, disposition: FileDisposition, expiresInSeconds: number }): Promise<{ url: string, expiresAt: Date }>
}
```

`createUploadUrl` and `createDownloadUrl` are optional. A storage with the first allows [direct uploads](#direct-upload-from-the-browser), and with the second it can [show a file to the user](#showing-a-file-to-the-user). `S3FileStorage` has both.

### A folder of the server

```ts
import { LocalFileStorage } from 'openloops/files'

new LocalFileStorage({ root: '/var/data/openloops-files' })
```

It creates the folders of each key under `root`, and refuses any key that resolves outside it. Use it on your machine, or on a server with a disk that survives restarts and that every process can see. It cannot be used in a Lambda: its disk is erased between invocations. It has no `createUploadUrl`, so files go up through your backend.

### S3 and R2

```ts
import { S3FileStorage } from 'openloops/files/s3'

const s3 = new S3FileStorage({ bucket: 'invoices-prod', region: 'us-east-1' })

const r2 = new S3FileStorage({
    bucket: 'invoices-prod',
    region: 'auto',
    endpoint: 'https://<account id>.r2.cloudflarestorage.com',
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
})
```

It uses the AWS SDK for JavaScript, which `openloops` does not install for you. Add it to your project:

```bash
yarn add @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
```

Without `accessKeyId` and `secretAccessKey` the SDK finds the credentials by itself: the role of a Lambda, of an ECS task or of a Kubernetes service account, the environment or a profile. R2 speaks the same API, so the same class serves it with its `endpoint`. You can also pass your own `client` (an `S3Client`), for example to use a proxy. The client that `S3FileStorage` creates uses `requestChecksumCalculation: 'WHEN_REQUIRED'` and `responseChecksumValidation: 'WHEN_REQUIRED'`, because the default of recent SDK versions adds a checksum of an empty body to the signed upload url and the browser upload then fails. Set the same two options in your own client.

The bucket needs no public access. For [direct uploads](#direct-upload-from-the-browser) it needs a CORS rule that lets your origin send `PUT` with the `Content-Type` header.

### Your own

Any object that has the operations above works, so you can write one over another provider or over the SDK with the settings you need. Everything else in `openloops` stays the same.

## Uploading

The upload makes a record in the `files` collection and puts the bytes in the storage. There are two ways, and the record is the same in both.

Each file keeps the `timezone` where it was stored, an IANA name such as `America/Bogota`. Pass it in `payload.timezone` of `uploadFile` or `createFileUpload`, for example the one of the browser that uploads. Without it, or with one that does not exist, the one of the preferences of the user is used, and without that the file has none.

Each `ready` file also keeps a `checksum`, the MD5 of its content in hex. `uploadFile` computes it, and in a direct upload `completeFileUpload` takes it from `storage.stat`, which reads it from the bucket without downloading the file (the ETag of an object sent in one PUT). Two files with the same one are identical byte for byte. A different one does not mean that the content differs: a document saved again changes its bytes. It tells files apart, it is not a proof against someone who forges one, and with a bucket encrypted with your own AWS KMS keys the ETag is not the MD5, so direct uploads do not match the ones of `uploadFile`. Your own storage can leave it out.

### Through your backend

```ts
import { uploadFile } from 'openloops/files'

const file = await uploadFile({
    payload: { name: 'invoice.pdf', mimeType: 'application/pdf', data: bytes },
    files,
    actor,
})

file._id
```

The bytes reach your server, so mind the limits of your infrastructure. A Lambda behind API Gateway accepts requests of up to 6 to 10 MB, less than the 20 MB that a file can have. For those cases use the next way.

### Direct upload from the browser

The file goes from the browser to the bucket and never through your backend. Your backend only signs the upload and confirms it, two small requests.

```ts
import { createFileUpload, completeFileUpload } from 'openloops/files'

const { file, upload } = await createFileUpload({
    payload: { name: 'invoice.pdf', mimeType: 'application/pdf', size: 482113 },
    files,
    actor,
})

await completeFileUpload({ id: String(file._id), files, actor })
```

The first call answers with `file`, which is `pending`, and an `upload` with the `url`, the `headers` to send and its `expiresAt` (`files.uploadUrlSeconds`, 15 minutes by default). Your frontend does not need `openloops`, it only sends the file to the `url`:

```ts
await fetch(upload.url, { method: 'PUT', headers: upload.headers, body: file })
```

The `mimeType` is cleaned (`Text/HTML; charset=utf-8` becomes `text/html`) and a value that is not a valid type becomes `application/octet-stream`. Send the `headers` that come in `upload` as they are. A user can have `files.maxPendingUploads` (50 by default) uploads waiting to be completed, and the next one answers 429 until they are completed or [purged](#retention).

When the PUT finishes, your frontend asks your backend to confirm. `completeFileUpload` checks that the object is in the storage and has the declared size, and then the file is `ready`. A `pending` file cannot be read or downloaded. If the upload is never completed, [the purge](#retention) removes it after `files.pendingMinutes` (an hour by default).

The storage has to have `createUploadUrl`, which `S3FileStorage` does. Otherwise `createFileUpload` answers 400 and the file goes up with `uploadFile`.

The url cannot limit the size of the object, so a client can send more than it declared. `completeFileUpload` rejects it and the purge removes it, but it exists in the bucket until then: set a lifecycle rule or a size limit in the bucket if that matters to you. The url also keeps working until it expires, after the upload was completed, so the owner can replace the object during the life of the url.

Uploading many files is many of these, one per file, in parallel or one after another. Each one is an independent request.

#### Thumbnails

A direct upload can carry a small preview made by the browser, so a list of files draws without downloading them. Declare it in the payload and send it to `thumbnailUpload`, in the same way as the file:

```ts
const { file, upload, thumbnailUpload } = await createFileUpload({
    payload: { name: 'photo.png', mimeType: 'image/png', size: 482113, thumbnail: { mimeType: 'image/webp', size: 14210 } },
    files,
    actor,
})
```

It has to be a WebP, JPEG or PNG of at most `files.maxThumbnailBytes`. `openloops` does not draw it: your frontend does, with a canvas or the library you like. If it does not arrive, or has another size, `completeFileUpload` completes the file without it. It is removed together with the file. `uploadFile` takes it too, with the bytes in place of the size: `payload: { name, mimeType, data, thumbnail: { mimeType, data } }`. If it is missing, add it later to a file that has none: `createFileThumbnailUpload` signs the upload and `completeFileThumbnailUpload` confirms it (both take `payload: { mimeType, size }`), or `uploadFileThumbnail` takes the bytes (`payload: { mimeType, data }`). A thumbnail that did not arrive in `completeFileUpload` is also sent to your error reporter.

Pass `files` to `listFiles` or `getFile` and each file that has one brings a `thumbnailUrl`, signed for `files.downloadUrlSeconds`.

### Limits

`files.maxFileBytes` is the size of a file, 20 MB by default. It is checked when the upload is created and again when it is completed. Raise it only if your infrastructure takes it: a Lambda behind API Gateway receives 6 to 10 MB per request, so a larger file has to go by [direct upload](#direct-upload-from-the-browser), and the extractor of documents has its own limit, `attachments.maxDocumentBytes`, which must be raised too. `files.maxPendingUploads`, `files.uploadUrlSeconds` and `files.pendingMinutes` bound the uploads that were started and not completed. `retentionDays` goes up to 36500 (100 years).

## Using the files in a run

An attachment is either the bytes of a file, or the id of a file that is already stored:

```ts
await agent.run({
    input: {
        message: 'Register this invoice',
        attachments: [
            { fileId: '6860f1c2a1b2c3d4e5f60001' },
            { name: 'receipt.pdf', data: await readFile('receipt.pdf') },
        ],
    },
    actor,
})
```

- A `fileId` needs no name: the file keeps the one it was uploaded with. It is read from the storage when the run needs it.
- Bytes are stored first and then read, so the record exists and the message links to it. A `text` that your app already extracted is not stored: there is no original to keep.
- A file that does not exist, that belongs to somebody else or whose retention ended does not fail the run. Its reference keeps an `error` and the model tells the user, as with [any file that cannot be read](attachments.md#what-is-read).
- A `fileId` with an agent that has no `files` fails the run.

After the run, each attachment of the user message carries its `fileId`, so your app can offer the download.

## What is stored and what is read again

| Where | What |
| --- | --- |
| The storage | The original file. |
| `files` collection | The record: `name`, `mimeType`, `size`, `sha256`, `storageKey`, `status`, `expiresAt` and, for images, the `transcript`. |
| Workspace of the chat | A short item of kind `file` with the name, the description and the `fileId`. It holds no text. |

**The text of a document is not kept.** The agent extracts it from the original when it is needed: when the file arrives, and when `harness_read_context` opens it later, in the same chat or in another one. Within one run a file is extracted once. Between runs it is extracted again, which costs a read from the storage and the parsing, and it means that a fix in the extraction reaches the files that were already uploaded.

**The transcription of an image is kept.** It costs a call to the model and it can come out different each time, so it is made once and saved in the `transcript` of the file, with the model and the version of the skill that wrote it. The next time the image is read, the saved text is used. When the skill changes, the transcription is made again.

Searching with `harness_search_in_context` finds a file by its name and its description, also in other chats. The content of the files is not searched across chats, because that would mean extracting every file. The model finds the file by name and then reads it with `harness_read_context`, giving the chat and the name.

## Retention

`files.retentionDays` sets how long a file lives, counted from the upload. Without it a file does not expire, and nothing removes it but you.

Three things enforce it:

- A file whose time ended cannot be read, downloaded or attached, even before anything removed it.
- `purgeExpiredFiles` removes the objects of the files that expired and of the uploads that stayed `pending` for more than `files.pendingMinutes`, and marks their records as deleted. Run it on a schedule that you own: a cron, an EventBridge rule, or the worker that you already have.
- A rule of the bucket (a lifecycle rule that expires objects by age or prefix) is a good backstop, but not a replacement. If it removes an object that the purge did not, the record keeps pointing to nothing.

```ts
import { purgeExpiredFiles } from 'openloops/files'

const { purged, failed } = await purgeExpiredFiles({ files })
```

A file that cannot be removed is counted in `failed`, reported with `source: 'openloops'` and retried by the next purge. The call takes `limit` to bound one pass: 500 by default, one delete request per file, which is short enough to end inside the time limit of a Lambda, and the next pass takes the rest.

The retention is read when the file is uploaded and written in the record. Changing `files.retentionDays` later does not move the files that already exist.

## Who can reach a file

A file belongs to the user who uploaded it, and to the organization they were working in. Every use case checks both: another user gets a 404, and so does the same user from another organization or from outside it. The agent applies the same rule when it reads a file in a run.

The organization is the `organizationId` that you pass to the use case, or the active organization of the `actor`. The agent takes it from the chat. A file uploaded without an organization is only reached without one.

Sharing a file with other users is not supported yet: the repositories of `openloops` do not read `sharedWith` ([authorization](authorization.md)).

## Listing, downloading and deleting

```ts
import { listFiles, downloadFile, deleteFile, getFile } from 'openloops/files'

const { items, hasMore } = await listFiles({ actor, options: { page: 1, limit: 20 } })

const { file, data } = await downloadFile({ id, files, actor })

await deleteFile({ id, files, actor })
```

`listFiles` answers the `ready` files of the user in the organization (the `organizationId` you pass, or the active one of the `actor`), the newest first, without the ones that expired or were deleted. Each item has `name`, `mimeType`, `size`, `status`, `expiresAt` and `createdAt`, and never `storageKey`, `sha256` or the transcript. `options.limit` is 20 by default and up to 100 (a page of 100 is a few tens of kilobytes), and `hasMore` tells you whether there is another page.

The agent has the same list as the tool `harness_list_files` when you give it the `files` option. The tool answers 20 files per page with their `file_id`, name, type, size, `checksum`, date and `link` (when `viewerUrl` is set), and it does not read their content. `created_at` is in UTC, and a file with a [timezone](#uploading) also brings `timezone` and `created_at_local`, the time of the clock where it was stored, such as `2026-12-21T22:00:00-05:00`. The `file_id` is what `harness_start_forks` takes as `file_id` and what `harness_read_file` reads.

The tool `harness_read_file` reads a stored file by its `file_id`, the same way `harness_read_context` reads an attachment. Without other arguments it returns the start of the file with `total_chars` and `has_more`: a short file comes whole, up to 20000 characters. A longer file never comes whole: the model asks for the passages that mention some words with `find` (best matches first, in pages) or goes on with `offset`. The text is the extracted one, read again from the storage once per run, and an image gives its saved transcription. Each passage that `find` returns says where it is: `section` is the page of a PDF (`Page 21`), the slide of a presentation, the sheet of a spreadsheet or the nearest heading, and `paragraph` is the number of the paragraph with the words inside that section. The paragraphs are counted by the blank lines of the extracted text, and in a PDF the extractor starts one when the gap between lines is large, so the number can differ from the one the document prints: the agent also gives the number the text shows, such as a clause. A Word document does not store its pages, so it has headings and no page numbers. The text of a file stays in memory during the run only for the last `attachments.maxAttachments` files (10 by default), so reading many files does not fill the memory: a file that was dropped is read again from the storage. A result that big stays in the workspace and the model sees it in full in the next cycle, as with any large tool output. The `file_id` has to come from `harness_list_files` or from the user, and a file of another user or organization is a 404.

The records have `storageKey` and `sha256`, which are internal. Do not send the whole record to the browser: answer with `name`, `mimeType`, `size` and `status`.

`getFile` answers with the record only. `downloadFile` also reads the bytes, and your endpoint sends them with the `name` and `mimeType` of the record. `deleteFile` removes the object from the storage for good and then marks the record as deleted (`deletedAt` and `deletedBy`), so the database keeps the proof that the file existed and the bytes are gone. It removes the `transcript` of the record too, which can hold the text of the file. If the storage fails, the record is kept and you can retry.

## Showing a file to the user

The agent cites the files that it used, and a person wants to open them: to see the figure in context, or to download the original. There are two parts, one of them yours.

### What the agent does: `files.viewerUrl`

Tell the agent the address of your viewer, and it adds the id of each file at the end:

```ts
const agent = new Agent({
    loop,
    files: {
        storage,
        viewerUrl: 'https://app.example.com/files',
    },
})
```

The link of a file is then `https://app.example.com/files/<id>`. The harness makes it and puts it as `link` in everything where the model sees a file: the attachments of the message, the files of the chat, and the results of `harness_read_context` and `harness_search_in_context`. The model only copies it, writing the name of the file as a Markdown link, so it cannot invent one. It never builds a link from an id, and a file that has no `link` is named without one.

The link is not saved in the message attachments (the `fileId` is) and carries no secret, only the id. That is what makes it safe to leave in the history of a chat: opening it asks your app who the person is, and the answer is checked then. The text of an answer keeps the link it had when it was written, so if you change your domain, change `files.viewerUrl` and redirect the old one.

`files.viewerUrl` must be an `http` or `https` address without query or fragment, because the id goes at the end. A slash at the end is ignored. Without it the agent names the files and writes no link.

### What your app does: the link opens a page, and the page asks your API

Make the link point to **a page of your frontend**, such as `https://app.example.com/files/<id>`, and not to your API. A link that opens in a new tab does not send the `Authorization` header, so an API that authenticates with a token would answer 401. Your frontend has the session, so it can ask the API with the token. If your API authenticates with a cookie you can point the link at the API, `https://api.example.com/files/<id>/view`, and answer with a redirect to the temporary url.

Behind the page, two endpoints of your API (the structure is a suggestion, name them as you like):

| Endpoint | What it does |
| --- | --- |
| `GET /files/:id/view-url` | Calls `createFileDownloadUrl` and answers `{ name, mimeType, size, url, expiresAt }`. With `?download=1` it asks for `FileDisposition.ATTACHMENT`, which makes the browser save the file. |
| `GET /files/:id/content` | Calls `downloadFile` and sends the bytes with the `Content-Type` and `Content-Disposition` of the file. For a storage that cannot make urls, such as `LocalFileStorage`. The page reads it with the token and shows it from a `Blob`. |

```ts
import { createFileDownloadUrl, FileDisposition } from 'openloops/files'

const { file, url, expiresAt } = await createFileDownloadUrl({
    id,
    files,
    disposition: FileDisposition.INLINE,
    expiresInSeconds: 120,
    actor,
})
```

The url lives `files.downloadUrlSeconds` (5 minutes by default, up to `files.maxDownloadUrlSeconds`, an hour) and is for one click, so ask for it each time the person opens the file and never keep it. Another user, another organization, a `pending` file and an expired one all answer 404. The [example](../examples/files/view-file-endpoint.ts) has both endpoints.

### Showing it: the viewer is yours

`openloops` has no interface, so it does not render documents: it gives you the reference and the url, and your page decides how to show the file. By type:

| Type | How to show it |
| --- | --- |
| PDF, images, text, audio and video | The browser does it. Open the `url` in the page, in an `iframe` or in a new tab. The disposition `inline` is what makes it show instead of download. `createFileDownloadUrl` only gives `inline` for PDF, raster images, plain text, audio and video, and `attachment` for anything else (HTML and SVG among them), because the type comes from the user and a page that the browser runs would run in your domain. |
| docx | A viewer of the browser that reads the bytes, such as `docx-preview` or `mammoth`, which fetch the `url` and render it in the page. |
| xlsx and csv | `SheetJS` (or similar) to turn the sheets into tables. |
| pptx and other formats | Offer the download. |

Keep in mind:

- A viewer that fetches the `url` from the browser needs the bucket to allow `GET` from your origin (CORS). Showing it in an `iframe` or in a tab does not.
- Do not send the file to a viewer of a third party (Office Online, Google Docs) unless you accept it: they need a url that they can reach, and the file leaves your control.
- Send `X-Content-Type-Options: nosniff` and only show inline the types above, as the example does.
- When the viewer cannot show a file, give the download. It is better than an empty page.

## Reference

| Function | Does |
| --- | --- |
| `uploadFile({ payload: { name, mimeType?, data, timezone? }, files, organizationId?, actor })` | Stores the bytes and makes the record, `ready`. |
| `createFileUpload({ payload: { name, mimeType?, size, thumbnail?, timezone? }, files, organizationId?, actor })` | Makes a `pending` record and answers `{ file, upload, thumbnailUpload? }`. |
| `completeFileUpload({ id, files, organizationId?, actor })` | Checks the object and makes the file `ready`. |
| `createFileThumbnailUpload({ id, payload: { mimeType, size }, files, actor })` | Signs the upload of the thumbnail of a file that has none. |
| `completeFileThumbnailUpload({ id, payload: { mimeType, size }, files, actor })` | Checks it and adds it to the file. |
| `uploadFileThumbnail({ id, payload: { mimeType, data }, files, actor })` | The same through your backend. |
| `listFiles({ files?, organizationId?, options?: { page?, limit? }, actor })` | `{ items, hasMore }`: the ready files of the user, newest first, with `thumbnailUrl` when `files` is passed. |
| `getFile({ id, organizationId?, actor })` | The record. |
| `downloadFile({ id, files, organizationId?, actor })` | `{ file, data }`. |
| `createFileDownloadUrl({ id, files, disposition?, expiresInSeconds?, organizationId?, actor })` | A temporary url to see or download the file: `{ file, url, expiresAt }`. |
| `deleteFile({ id, files, organizationId?, actor })` | Removes the object from the storage and marks the record as deleted. |
| `purgeExpiredFiles({ files, limit? })` | Removes what expired. Runs without a user. |

| Field of `files` | Default | What it does and why that value |
| --- | --- | --- |
| `storage` | required | Where the originals are kept. It needs `put`, `get`, `delete` and `stat`. |
| `retentionDays` | none | Days a file lives after the upload. Without it, forever. Up to 36500 (100 years), which is practically forever and far from the date that JavaScript cannot represent. |
| `viewerUrl` | none | The address of your viewer, such as `https://app.example.com/files`. The agent writes `<address>/<id>` as the link of a file in its answers. See [showing a file](#showing-a-file-to-the-user). |
| `maxFileBytes` | 20,000,000 | Size of a file. It is the limit of the extractor of documents, so a stored document can always be read again. |
| `maxThumbnailBytes` | 200,000 | Size of the [thumbnail](#thumbnails). A preview of a few hundred pixels takes tens of kilobytes in WebP or JPEG, so this leaves room for a PNG of a page of text. |
| `maxPendingUploads` | 50 | Uploads a user can have started and not completed. It is five full messages of attachments, and it bounds what abandoned uploads can hold until the purge: 50 files of 20 MB, 1 GB. |
| `uploadUrlSeconds` | 900 | Life of the url of a direct upload. Sending 20 MB at 1 Mbit/s takes about 160 seconds, so 15 minutes is a wide margin, and a url that leaks expires soon. |
| `pendingMinutes` | 60 | How long an upload can stay pending before the purge removes it. It is four times the life of the upload url, so it is never removed while its url works. It cannot be shorter than `uploadUrlSeconds`. |
| `downloadUrlSeconds` | 300 | Life of the url that shows a file. It is for one click: your page asks for a new one each time the person opens the file. |
| `maxDownloadUrlSeconds` | 3600 | The longest url your endpoint can ask for. An hour is a long reading session, and a longer url is a link that works without the session of the user. |

`FilesConfig` is the type of this object. The numbers are whole numbers greater than 0, and the agent fails to start when a field is not valid or when `attachments.maxImageBytes` is greater than `maxFileBytes`, because an image that large could not be stored.

Examples: [local folder](../examples/files/local-storage.ts), [direct upload to S3 or R2](../examples/files/direct-upload.ts), [links in the answers](../examples/files/file-links.ts), [the endpoints behind the links](../examples/files/view-file-endpoint.ts), [list, see and delete for a screen of documents](../examples/files/manage-files-endpoints.ts) and [purge](../examples/files/purge-expired-files.ts).
