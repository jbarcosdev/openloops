import { createServer } from 'node:http'
import { Actor } from 'nanosaas/common'
import { LocalFileStorage, deleteFile, getFile, listFiles } from 'openloops/files'

/**
 * What a screen of documents needs from your API, with the use cases of the package:
 *
 *   GET    /files?page=2   answers { items, hasMore }: the ready files of the user, the newest first, 20 per page.
 *   GET    /files/:id      answers the record of one file. To see or download it, use the endpoints of view-file-endpoint.ts.
 *   DELETE /files/:id      removes the bytes from the storage for good and keeps the record marked as deleted (deletedAt), so the
 *                          database still says that the file existed.
 *
 * All of them only reach the files of the user in their organization: another user gets a 404. The list never has `storageKey` or `sha256`,
 * but `getFile` answers the whole record, so this example sends only what a screen needs. Nothing here depends on the agent: it is
 * the same list that the tool `harness_list_files` gives it.
 */
const files = { storage: new LocalFileStorage({ root: './openloops-files' }) }

const ONE_FILE = /^\/files\/([0-9a-f]{24})$/

const send = (response: import('node:http').ServerResponse, status: number, body: unknown) => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(body))
}

const view = (file: { _id?: unknown, name?: string, mimeType?: string, size?: number, status?: string, createdAt?: Date | string, expiresAt?: Date | string }) => ({
    id: String(file._id),
    name: file.name,
    mimeType: file.mimeType,
    size: file.size,
    status: file.status,
    createdAt: file.createdAt,
    expiresAt: file.expiresAt,
})

createServer(async (request, response) => {
    try {
        const actor = Actor.fromClaims({ userId: String(request.headers['x-user-id'] ?? '') })
        if (!actor) return send(response, 401, { error: 'Not authenticated' })

        const url = new URL(request.url ?? '/', 'http://localhost')

        if (request.method === 'GET' && url.pathname === '/files') {
            const { items, hasMore } = await listFiles({ options: { page: Number(url.searchParams.get('page')) || 1 }, actor })

            return send(response, 200, { items: items.map(view), hasMore })
        }

        const one = ONE_FILE.exec(url.pathname)

        if (one && request.method === 'GET') return send(response, 200, view(await getFile({ id: one[1], actor })))

        if (one && request.method === 'DELETE') {
            await deleteFile({ id: one[1], files, actor })

            return send(response, 200, { deleted: true })
        }

        send(response, 404, { error: 'Not found' })
    } catch (error: any) {
        send(response, error?.statusCode ?? 500, { error: error?.errorMessage ?? 'Something went wrong' })
    }
}).listen(3000)
