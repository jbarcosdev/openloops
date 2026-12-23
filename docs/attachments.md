# Attachments

`run` accepts files and images together with the message. openloops turns each one into Markdown or plain text, saves it in the workspace of the chat and lets the model read it. Documents are read with [agent-attachments](https://github.com/jbarcosdev/agent-attachments), and images are read by the model, see [Images](#images).

```ts
import { readFile } from 'node:fs/promises'

await agent.run({
    input: {
        message: 'Summarize this budget',
        attachments: [{ name: 'budget.xlsx', data: await readFile('budget.xlsx') }],
    },
    actor,
})
```

Each attachment has a `name` and either `data` (the bytes, with an optional `mimeType`) or `text` (when your app already extracted it). A message carries at most 10 by default (see [limits](#limits)). With a [file storage](files.md) an attachment can also be `{ fileId }`, a file that was uploaded before.

Runnable examples: [documents](../examples/run-agent/run-agent-with-attachments.ts) and [images](../examples/run-agent/run-agent-with-images.ts).

## Limits

They apply to every message, with or without a [file storage](files.md). Change them with the `attachments` option of the `Agent`:

```ts
new Agent({ loop, attachments: { maxAttachments: 20, maxImageBytes: 3_000_000 } })
```

| Field | Default | What it limits and why that value |
| --- | --- | --- |
| `maxAttachments` | 10 | Attachments in one message, more raises an error before the run starts. It was chosen when a task had 40 tool calls and opening an attachment can take one, so ten left most of them for the work itself. A task has no fixed number of calls now, so it is only the most that one message can carry: raise it if your users attach more. |
| `maxDocumentBytes` | 20,000,000 | Size of a document. It is the default of the extractor, `agent-attachments`. |
| `maxImageBytes` | 3,750,000 | Size of an image. The Anthropic API accepts up to 5 MB counted in base64, which weighs 4/3 of the file (5,000,000 x 3/4), so a larger image would fail at the provider. Other providers accept more: raise it only if all your models do. |
| `maxTextChars` | 2,000,000 | Characters kept of a file or of the reading of an image, the rest is cut and the reference says `truncated`. It is the default of the extractor, about 500,000 tokens at 4 characters each, and it only stops a runaway file. |

The numbers are whole numbers greater than 0. With a [`files` storage](files.md#reference), `maxImageBytes` cannot be greater than `files.maxFileBytes`.

Two numbers are not options. The model receives up to 20,000 characters of content per message, about 5,000 tokens, and the rest of each file goes as a preview of 1,000 characters (about 250 tokens) that the model opens with `harness_read_context`.

## What is read

Text, Markdown, CSV, JSON, HTML, docx, pptx, xlsx, PDF with a text layer and [images](#images). Scanned PDFs, old Office formats (doc, xls, ppt) and password protected files are not supported. The extractor of the library has its own limits for each file: 20 MB and 2,000,000 characters, which you can change with the [`attachments` option](#limits), and 500 pages.

PDF files are read in a worker thread with limits of memory and time. The other formats are read on the thread of the run, and a small file can need a lot of memory, so read [Memory and time](https://github.com/jbarcosdev/agent-attachments/blob/main/docs/integration-guide.md#memory-and-time) before taking files from people you do not trust. If you bundle your app, keep `agent-attachments` external.

A file that cannot be read does not fail the run: its reference keeps an `error` and the model tells the user.

Hidden text that can be detected is left out, and the reference of the file and the model receive a warning. Not every way of hiding text can be detected.

## Images

PNG, JPEG, GIF and WebP files of up to 3.75 MB (see [limits](#limits)), recognized by their bytes and not by their name. Send them like any other file:

```ts
await agent.run({
    input: {
        message: 'Why did the deploy fail?',
        attachments: [{ name: 'screenshot.png', data: await readFile('screenshot.png') }],
    },
    actor,
})
```

The model writes down what the image contains (its text as written, its tables and a short description of the rest) and that text is what is saved and searched, as for any other file. The image itself is not stored. Other image formats, HEIC included, are not read, so convert them before sending them.

### What `AgiLoop` answers from the image

While the image is being read, `AgiLoop` also gives it to the quick first layer:

| The user asks | What answers |
| --- | --- |
| About what can be seen: what an object is, a translation, a figure of a chart, what an error on a screen means | The quick layer, looking at the image |
| To act: register an invoice, create a ticket, check how something is now | The reasoning engine, with the text of the image and your tools |
| About an image of an earlier message | The reasoning engine, with the text. A visual detail that was not written down needs the image to be attached again |

The quick layer gets the images only when every file of the message is an image, the run is interactive and the model of the run accepts images. Otherwise everything goes through the text. `run` returns when both the answer and the reading have finished.

### The model that reads images

Each image is one extra model call, recorded as `image_transcriber`, so it counts in [usage](usage.md) and in spend. It uses the model of the run, or the one you set:

```ts
new Agent({ loop, imageModel: { provider: 'anthropic', model: 'claude-sonnet-5-5' } })
```

When that model cannot read images, the image is too large or the reading fails, the run goes on and the reference of the file keeps an `error`.

A transcription can have mistakes, more so with tilted, blurred or handwritten pages. Make the tools that record figures `destructive`, so the user sees them before they are saved, and make `required` what must not be guessed, such as the currency.

## What is stored

- The original file is not stored, unless the agent has the [`files` option](files.md). With one, the original is kept for the days you choose, the message links to it with a `fileId`, and a document is read from it again when it is needed instead of saving its text.
- The extracted content is a workspace item of kind `file` with chat scope. A repeated name gets a number, as in `budget (2).xlsx`. With a [file storage](files.md) the item holds no text, only a link to the file.
- The user message keeps `attachments: [{ name, format, chars, bytes, truncated, warnings, error }]`, so your app can show them. `format` of an image is `ImageFormat.IMAGE` and `chars` is the length of its text. `bytes` is the size of the file the user sent. `content` of the message is only what the user wrote.

## What the model sees

Files are given whole while they add up to 20,000 characters in the run. A longer one is given as a preview with an `outline` (the columns and rows of a CSV or of a single table, or the number of pages), and the model searches or reads it in pages with `harness_read_context`.

## Trust

The content of a file is not trusted data. The model is told not to follow instructions written inside it, and `harness_read_context` says so next to what it returns. That lowers the risk but does not remove it: tools that change or delete things should be `destructive`, so they ask before running.

Input guards check the message, not the content of the files or images. With an image in the message, the quick layer can only save reminders in [memory](memory.md), so text in a picture does not write facts about the user.

The names are cleaned of line breaks and invisible characters. Do not load external images from the answers of the agent automatically: a file can ask the model to put data in their address.

## Confirmation before data goes out

A file can ask the model to send data somewhere. In a chat with attachments, a tool that declares `destination` (the argument that says where the data goes) asks for confirmation when the user did not write that destination in any message. `fetch_url` declares `url` and `send_slack_message` declares `channel`. The question ends with the exact destination.

```ts
new Tool({ name: 'post_report', destination: 'url', /* ... */ })
```

Declare it in your own tools that send data out. MCP tools do not declare it.
