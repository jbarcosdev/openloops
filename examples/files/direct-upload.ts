import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { Agent } from 'openloops/core'
import { completeFileUpload, createFileUpload } from 'openloops/files'
import { S3FileStorage } from 'openloops/files/s3'
import { Logger, Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'

/**
 * The browser sends the file straight to the bucket, so it never goes through your backend or API Gateway.
 * Your backend only signs the upload and confirms it. Pass the paths of the files as arguments.
 *
 * S3 takes the credentials of the role of the Lambda. R2 needs its endpoint and a pair of keys.
 */
const storage = process.env.R2_ACCOUNT_ID
    ? new S3FileStorage({
        bucket: process.env.FILES_BUCKET!,
        region: 'auto',
        endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    })
    : new S3FileStorage({ bucket: process.env.FILES_BUCKET!, region: process.env.AWS_REGION })

const files = { storage, retentionDays: 30 }

/**
 * 1. YOUR BACKEND: POST /files/uploads. It answers the id and the url where the browser sends the file.
 */
async function startUpload (actor: any, file: { name: string, mimeType: string, size: number, thumbnail?: { mimeType: string, size: number } }) {
    const { file: record, upload, thumbnailUpload } = await createFileUpload({ payload: file, files, actor })

    // When the browser made a preview of the file, it sends it to thumbnailUpload in the same way
    return { fileId: String(record._id), url: upload.url, headers: upload.headers, thumbnailUpload }
}

/**
 * 2. THE BROWSER: sends the bytes to the url. It needs no package, only fetch. Here a script plays that role.
 */
async function sendFromBrowser (upload: { url: string, headers: Record<string, string> }, file: Blob) {
    const response = await fetch(upload.url, { method: 'PUT', headers: upload.headers, body: file })

    if (!response.ok) throw new Error(`[Demo] The storage answered ${response.status}`)
}

/**
 * 3. YOUR BACKEND: POST /files/:id/complete. It checks that the object is there with the declared size.
 */
async function finishUpload (actor: any, fileId: string) {
    return await completeFileUpload({ id: fileId, files, actor })
}

/**
 * 4. YOUR BACKEND: POST /chat. The attachments are only ids. A message carries up to 10 files.
 */
async function askAboutFiles (actor: any, fileIds: string[]) {
    const agent = new Agent({ loop: new AgiLoop(), files })

    return await agent.run({
        input: {
            message: 'Tell me the total of each invoice',
            attachments: fileIds.map(fileId => ({ fileId })),
        },
        actor,
    })
}

async function runDirectUpload () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')
    if (!process.env.FILES_BUCKET) throw new Error('[Demo] set FILES_BUCKET')

    const paths = process.argv.slice(2)
    if (!paths.length) throw new Error('[Demo] pass the paths of the files to upload')

    const fileIds: string[] = []

    for (const path of paths) {
        const data = await readFile(path)
        const upload = await startUpload(actor, { name: basename(path), mimeType: 'application/pdf', size: data.length })

        await sendFromBrowser(upload, new Blob([new Uint8Array(data)]))
        await finishUpload(actor, upload.fileId)

        fileIds.push(upload.fileId)
    }

    const result = await askAboutFiles(actor, fileIds)

    if (result.error) throw new Error(`[Demo] ${result.error}`)

    logger.info(result.data?.lastAnswer, '[Demo] Answer')
}

runDirectUpload()
