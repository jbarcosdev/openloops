# Attachments

`run` accepts files together with the message. openloops turns each one into Markdown or plain text with [agent-attachments](https://github.com/jbarcosdev/agent-attachments), saves it in the workspace of the chat and lets the model read it.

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

Each attachment has a `name` and either `data` (the bytes, with an optional `mimeType`) or `text` (when your app already extracted it). A message carries at most 10.

A runnable example is in [`examples/run-agent/run-agent-with-attachments.ts`](../examples/run-agent/run-agent-with-attachments.ts).

## What is read

Text, Markdown, CSV, JSON, HTML, docx, pptx, xlsx, PDF with a text layer and [images](#images). Scanned PDFs, old Office formats (doc, xls, ppt) and password protected files are not supported. The limits of the library apply to each file (20 MB, 500 pages, 2,000,000 characters).

PDF files are read in a worker thread with limits of memory and time. The other formats are read on the thread of the run, and a small file can need a lot of memory, so read [Memory and time](https://github.com/jbarcosdev/agent-attachments/blob/main/docs/integration-guide.md#memory-and-time) before taking files from people you do not trust. If you bundle your app, keep `agent-attachments` external.

A file that cannot be read does not fail the run: its reference keeps an `error` and the model tells the user.

Hidden text that can be detected is left out, and the reference of the file and the model receive a warning. Not every way of hiding text can be detected.

## Images

PNG, JPEG, GIF and WebP files of up to 5 MB, recognized by their bytes. The model writes down what the image contains (its text as written, its tables and a short description of the rest) and that text is what is saved and searched, as for any other file. The image itself is not stored.

While the image is being read, `AgiLoop` also gives it to the quick first layer, which answers directly what only needs looking at it (`What is that object above the mountain?`). This happens when every file of the message is an image and the model of the run accepts images. A request that needs tools goes on with the text, and so do the following messages, so a visual detail that was not written down needs the image to be attached again.

The reading is one extra model call per image, recorded as `image_transcriber`. It uses the model of the run, or the one you set:

```ts
new Agent({ loop, imageModel: { provider: 'anthropic', model: 'claude-sonnet-5-5' } })
```

When that model cannot read images, or the reading fails, the run goes on and the reference of the file keeps an `error`. A transcription can have mistakes, so tools that record figures should be `destructive`, so the user sees them before they are saved.

## What is stored

- The original file is not stored. Keep it in your own storage if you need it.
- The extracted content is a workspace item of kind `file` with chat scope. A repeated name gets a number, as in `budget (2).xlsx`.
- The user message keeps `attachments: [{ name, format, chars, truncated, warnings, error }]`, so your app can show them. `format` of an image is `ImageFormat.IMAGE` and `chars` is the length of its text. `content` of the message is only what the user wrote.

## What the model sees

Files are given whole while they add up to 20,000 characters in the run. A longer one is given as a preview with an `outline` (the columns and rows of a CSV or of a single table, or the number of pages), and the model searches or reads it in pages with `read_context`.

## Trust

The content of a file is not trusted data. The model is told not to follow instructions written inside it, and `read_context` says so next to what it returns. That lowers the risk but does not remove it: tools that change or delete things should be `destructive`, so they ask before running.

Input guards check the message, not the content of the files.

The names are cleaned of line breaks and invisible characters. Do not load external images from the answers of the agent automatically: a file can ask the model to put data in their address.

## Confirmation before data goes out

A file can ask the model to send data somewhere. In a chat with attachments, a tool that declares `destination` (the argument that says where the data goes) asks for confirmation when the user did not write that destination in any message. `fetch_url` declares `url` and `send_slack_message` declares `channel`. The question ends with the exact destination.

```ts
new Tool({ name: 'post_report', destination: 'url', /* ... */ })
```

Declare it in your own tools that send data out. MCP tools do not declare it.
