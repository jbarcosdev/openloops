import { createHash } from 'node:crypto'
import type { FileDownloadRequest, FileDownloadUrl, FileStorage, FileUploadRequest, FileUploadUrl } from '@services/files'

export class MemoryFileStorage implements FileStorage {
    readonly objects = new Map<string, Uint8Array>()
    readonly calls = { put: 0, get: 0, delete: 0 }

    async put (key: string, data: Uint8Array): Promise<void> {
        this.calls.put++
        this.objects.set(key, new Uint8Array(data))
    }

    async get (key: string): Promise<Uint8Array> {
        this.calls.get++

        const data = this.objects.get(key)
        if (!data) throw new Error('missing object')

        return data
    }

    async delete (key: string): Promise<void> {
        this.calls.delete++
        this.objects.delete(key)
    }

    async stat (key: string): Promise<{ size: number, checksum?: string } | undefined> {
        const data = this.objects.get(key)

        return data ? { size: data.length, checksum: createHash('md5').update(data).digest('hex') } : undefined
    }

    async createUploadUrl (key: string, request: FileUploadRequest): Promise<FileUploadUrl> {
        return {
            url: `https://bucket.test/${key}`,
            headers: { 'Content-Type': request.mimeType },
            expiresAt: new Date(Date.now() + request.expiresInSeconds * 1000),
        }
    }

    async createDownloadUrl (key: string, request: FileDownloadRequest): Promise<FileDownloadUrl> {
        return {
            url: `https://bucket.test/${key}?disposition=${request.disposition}&name=${encodeURIComponent(request.fileName)}&type=${encodeURIComponent(request.mimeType)}`,
            expiresAt: new Date(Date.now() + request.expiresInSeconds * 1000),
        }
    }
}
