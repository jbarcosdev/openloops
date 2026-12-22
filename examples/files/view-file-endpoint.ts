import { createServer } from 'node:http'
import { Actor } from 'nanosaas/common'
import { FileDisposition, LocalFileStorage, createFileDownloadUrl, downloadFile } from 'openloops/files'
import { S3FileStorage } from 'openloops/files/s3'

/**
 * What answers behind the links that the agent writes (`files.viewerUrl`). The link opens a page of your frontend, which has the session of
 * the user, and the page asks your API for the file:
 *
 *   GET /files/:id/view-url   answers { name, mimeType, size, url, expiresAt }. The page shows the file with `url`, or offers it.
 *   GET /files/:id/content    sends the bytes. For a storage that makes no urls, such as a folder of the server.
 *
 * Both check the owner and the organization: another user, or an expired file, gets a 404. Nothing travels in the link but the id.
 * This example uses node:http and takes the user from a header to stay short. Take it from your own authentication instead.
 */
const files = {
    storage: process.env.FILES_BUCKET
        ? new S3FileStorage({ bucket: process.env.FILES_BUCKET, region: process.env.AWS_REGION })
        : new LocalFileStorage({ root: './openloops-files' }),
}

const SHOWN_IN_THE_BROWSER = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain', 'audio/mpeg', 'video/mp4', 'video/webm'])

const VIEW_URL = /^\/files\/([0-9a-f]{24})\/view-url$/
const CONTENT = /^\/files\/([0-9a-f]{24})\/content$/

const send = (response: import('node:http').ServerResponse, status: number, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) => {
    response.writeHead(status, headers)
    response.end(body instanceof Uint8Array ? body : JSON.stringify(body))
}

createServer(async (request, response) => {
    try {
        const actor = Actor.fromClaims({ userId: String(request.headers['x-user-id'] ?? '') })
        if (!actor) return send(response, 401, { error: 'Not authenticated' })

        const url = new URL(request.url ?? '/', 'http://localhost')
        const download = url.searchParams.get('download') === '1'

        const viewUrl = VIEW_URL.exec(url.pathname)
        if (viewUrl) {
            const { file, url: temporary, expiresAt } = await createFileDownloadUrl({
                id: viewUrl[1],
                files,
                disposition: download ? FileDisposition.ATTACHMENT : FileDisposition.INLINE,
                actor,
            })

            return send(response, 200, { name: file.name, mimeType: file.mimeType, size: file.size, url: temporary, expiresAt })
        }

        const content = CONTENT.exec(url.pathname)
        if (content) {
            const { file, data } = await downloadFile({ id: content[1], files, actor })

            const mimeType = file.mimeType ?? 'application/octet-stream'
            const disposition = !download && SHOWN_IN_THE_BROWSER.has(mimeType) ? FileDisposition.INLINE : FileDisposition.ATTACHMENT

            return send(response, 200, data, {
                'Content-Type': mimeType,
                'Content-Disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(file.name ?? 'file')}`,
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': 'sandbox',
            })
        }

        send(response, 404, { error: 'Not found' })
    } catch (error: any) {
        send(response, error?.statusCode ?? 500, { error: error?.errorMessage ?? 'Something went wrong' })
    }
}).listen(3000)
