import { createHash } from 'node:crypto'
import { ObjectId } from 'nanosaas/db'
import type { ActorLike } from 'nanosaas/common'
import { FileDisposition, completeFileThumbnailUpload, completeFileUpload, createFileDownloadUrl, createFileThumbnailUpload, uploadFileThumbnail, createFileUpload, deleteFile, downloadFile, getFile, listFiles, purgeExpiredFiles, uploadFile, StoredFileStatus } from '@services/files'
import type { FileStorage } from '@services/files'
import { MemoryDb, MemoryFileStorage } from '../support'

const person = (): ActorLike => ({ userId: new ObjectId().toString(), profile: { email: 'tester@example.com' }, isAdmin: () => false } as unknown as ActorLike)

describe('files', () => {
    const db = new MemoryDb()
    const storage = new MemoryFileStorage()
    const files = { storage }
    const actor = person()
    const data = Buffer.from('invoice HL-204, total 118.00')

    beforeEach(() => {
        db.reset()
        db.install()
        storage.objects.clear()
        storage.calls.put = 0
        storage.calls.get = 0
        storage.calls.delete = 0
    })

    afterEach(() => jest.restoreAllMocks())

    const expire = (id: unknown) => db.files.patch(String(id), { expiresAt: new Date(Date.now() - 1000) })

    describe('uploadFile', () => {
        it('keeps the bytes in the storage and the record in the collection', async () => {
            const file = await uploadFile({ payload: { name: 'invoice.pdf', mimeType: 'application/pdf', data }, files, actor })

            expect(file).toMatchObject({ name: 'invoice.pdf', mimeType: 'application/pdf', size: data.length, status: StoredFileStatus.READY, sha256: createHash('sha256').update(data).digest('hex') })
            expect(file.storageKey).toMatch(new RegExp(`^${actor.userId}/\\d{4}-\\d{2}/[0-9a-f-]{36}$`))
            expect(Buffer.from(storage.objects.get(file.storageKey!)!)).toEqual(data)
            expect(file.expiresAt).toBeUndefined()
        })

        it('never puts the name of the user in the key', async () => {
            const file = await uploadFile({ payload: { name: '../../etc/passwd', data }, files, actor })

            expect(file.name).toBe('passwd')
            expect(file.storageKey).not.toContain('passwd')
        })

        it('sets the expiration from the retention', async () => {
            const before = Date.now()
            const file = await uploadFile({ payload: { name: 'a.txt', data }, files: { storage, retentionDays: 30 }, actor })

            expect(new Date(file.expiresAt!).getTime()).toBeGreaterThanOrEqual(before + 30 * 86_400_000)
        })

        it('rejects a retention that is not a positive number', async () => {
            await expect(uploadFile({ payload: { name: 'a.txt', data }, files: { storage, retentionDays: 0 }, actor })).rejects.toThrow('retentionDays')
            await expect(uploadFile({ payload: { name: 'a.txt', data }, files: { storage, retentionDays: 1e12 }, actor })).rejects.toThrow('retentionDays')
        })

        it('keeps a known type and falls back to a generic one when the type is not valid', async () => {
            const html = await uploadFile({ payload: { name: 'a.html', mimeType: 'Text/HTML; charset=utf-8', data }, files, actor })
            const invalid = await uploadFile({ payload: { name: 'b.txt', mimeType: 'text/plain\r\nX-Evil: 1', data }, files, actor })

            expect(html.mimeType).toBe('text/html')
            expect(invalid.mimeType).toBe('application/octet-stream')
        })

        it('removes the object when the record cannot be saved', async () => {
            const { StoredFileRepository } = jest.requireActual('@services/files/repositories')
            jest.spyOn(StoredFileRepository.prototype, 'create').mockRejectedValue(new Error('db down'))

            await expect(uploadFile({ payload: { name: 'a.txt', data }, files, actor })).rejects.toThrow('db down')
            expect(storage.objects.size).toBe(0)
        })

        it('uses the limit of the config instead of the default', async () => {
            await expect(uploadFile({ payload: { name: 'a.txt', data: Buffer.from('abcdef') }, files: { storage, maxFileBytes: 5 }, actor })).rejects.toMatchObject({ statusCode: 400 })
            await expect(uploadFile({ payload: { name: 'a.txt', data: Buffer.from('abcde') }, files: { storage, maxFileBytes: 5 }, actor })).resolves.toMatchObject({ size: 5 })
        })

        it('rejects an empty or a very large file', async () => {
            await expect(uploadFile({ payload: { name: 'a.txt', data: new Uint8Array() }, files, actor })).rejects.toMatchObject({ statusCode: 400 })
            await expect(uploadFile({ payload: { name: 'a.txt', data: new Uint8Array(20 * 1024 * 1024 + 1) }, files, actor })).rejects.toMatchObject({ statusCode: 400 })
        })
    })

    describe('direct uploads', () => {
        const start = (size = data.length) => createFileUpload({ payload: { name: 'invoice.pdf', mimeType: 'application/pdf', size }, files: { storage, retentionDays: 7 }, actor })

        it('gives a url and leaves the file pending', async () => {
            const { file, upload } = await start()

            expect(file).toMatchObject({ status: StoredFileStatus.PENDING, size: data.length })
            expect(upload.url).toBe(`https://bucket.test/${file.storageKey}`)
            expect(upload.headers).toEqual({ 'Content-Type': 'application/pdf' })
            expect(storage.objects.size).toBe(0)
        })

        it('is ready once the object is there with the declared size', async () => {
            const { file } = await start()
            await storage.put(file.storageKey!, data)

            const done = await completeFileUpload({ id: String(file._id), files, actor })

            expect(done.status).toBe(StoredFileStatus.READY)
        })

        it('does not complete a file that was not uploaded', async () => {
            const { file } = await start()

            await expect(completeFileUpload({ id: String(file._id), files, actor })).rejects.toMatchObject({ statusCode: 409 })
        })

        it('does not complete a file with another size', async () => {
            const { file } = await start()
            await storage.put(file.storageKey!, Buffer.from('other'))

            await expect(completeFileUpload({ id: String(file._id), files, actor })).rejects.toMatchObject({ statusCode: 409 })
        })

        it('cannot be downloaded while it is pending', async () => {
            const { file } = await start()
            await storage.put(file.storageKey!, data)

            await expect(downloadFile({ id: String(file._id), files, actor })).rejects.toMatchObject({ statusCode: 404 })
        })

        it('does not accept more pending uploads than the limit', async () => {
            for (let index = 0; index < 50; index++) await start()

            await expect(start()).rejects.toMatchObject({ statusCode: 429 })
            await expect(createFileUpload({ payload: { name: 'a.txt', size: 3 }, files, actor: person() })).resolves.toBeDefined()
        })

        it('takes the limit of pending uploads from the config', async () => {
            const limited = { storage, maxPendingUploads: 2 }
            for (let index = 0; index < 2; index++) await createFileUpload({ payload: { name: 'a.txt', size: 3 }, files: limited, actor })

            await expect(createFileUpload({ payload: { name: 'a.txt', size: 3 }, files: limited, actor })).rejects.toMatchObject({ statusCode: 429 })
        })

        it('signs the upload url for the time of the config', async () => {
            const { upload } = await createFileUpload({ payload: { name: 'a.txt', size: 3 }, files: { storage, uploadUrlSeconds: 60 }, actor })

            expect(upload.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 60_000)
        })

        it('does not keep a hash that nobody checked', async () => {
            const { file } = await createFileUpload({ payload: { name: 'a.txt', size: 3, sha256: 'f'.repeat(64) } as any, files, actor })

            expect(file.sha256).toBeUndefined()
        })

        it('needs a storage that makes upload urls', async () => {
            const local: FileStorage = { put: storage.put.bind(storage), get: storage.get.bind(storage), delete: storage.delete.bind(storage), stat: storage.stat.bind(storage) }

            await expect(createFileUpload({ payload: { name: 'a.txt', size: 3 }, files: { storage: local }, actor })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('checks the declared size', async () => {
            await expect(start(0)).rejects.toMatchObject({ statusCode: 400 })
            await expect(start(20 * 1024 * 1024 + 1)).rejects.toMatchObject({ statusCode: 400 })
        })
    })

    describe('access', () => {
        const upload = (who: ActorLike = actor, organizationId?: string) => uploadFile({ payload: { name: 'a.txt', data }, files, organizationId, actor: who })

        it('downloads the bytes for the owner', async () => {
            const file = await upload()

            const result = await downloadFile({ id: String(file._id), files, actor })

            expect(Buffer.from(result.data)).toEqual(data)
            expect(result.file.name).toBe('a.txt')
        })

        it('is not found for anyone else', async () => {
            const file = await upload()

            await expect(getFile({ id: String(file._id), actor: person() })).rejects.toMatchObject({ statusCode: 404 })
            await expect(downloadFile({ id: String(file._id), files, actor: person() })).rejects.toMatchObject({ statusCode: 404 })
        })

        it('is only reached from the organization where it was uploaded', async () => {
            const organizationId = new ObjectId().toString()
            const file = await upload(actor, organizationId)

            await expect(getFile({ id: String(file._id), organizationId, actor })).resolves.toMatchObject({ name: 'a.txt' })
            await expect(getFile({ id: String(file._id), organizationId: new ObjectId().toString(), actor })).rejects.toMatchObject({ statusCode: 404 })
            await expect(getFile({ id: String(file._id), actor })).rejects.toMatchObject({ statusCode: 404 })
        })

        it('uses the active organization of the actor when none is given', async () => {
            const organizationId = new ObjectId().toString()
            const member = { ...actor, activeOrganizationId: organizationId, activeOrganizationRole: 'member' } as unknown as ActorLike
            const file = await upload(member)

            await expect(getFile({ id: String(file._id), actor: member })).resolves.toMatchObject({ name: 'a.txt' })
        })

        it('is not found once it expired, even before the purge', async () => {
            const file = await upload()
            expire(file._id)

            await expect(getFile({ id: String(file._id), actor })).rejects.toMatchObject({ statusCode: 404 })
            await expect(downloadFile({ id: String(file._id), files, actor })).rejects.toMatchObject({ statusCode: 404 })
        })
    })

    describe('thumbnails', () => {
        const preview = Buffer.from('preview')
        const start = () => createFileUpload({ payload: { name: 'photo.png', mimeType: 'image/png', size: data.length, thumbnail: { mimeType: 'image/webp', size: preview.length } }, files, actor })
        const send = async (thumbnail?: Uint8Array) => {
            const { file, thumbnailUpload } = await start()

            await storage.put(file.storageKey!, data)
            if (thumbnail) await storage.put(file.thumbnail!.storageKey, thumbnail)

            return { id: String(file._id), file, thumbnailUpload, completed: await completeFileUpload({ id: String(file._id), files, actor }) }
        }

        it('gives a second url and lists the thumbnail as a url, never as a key', async () => {
            const { thumbnailUpload } = await send(preview)
            const [listed] = (await listFiles({ files, actor })).items

            expect(thumbnailUpload?.url).toBeDefined()
            expect(listed.thumbnailUrl).toBeDefined()
            expect(listed).not.toHaveProperty('thumbnail')
        })

        it('lists no url without the files config', async () => {
            await send(preview)
            const [listed] = (await listFiles({ actor })).items

            expect(listed).not.toHaveProperty('thumbnailUrl')
            expect(listed).not.toHaveProperty('thumbnail')
        })

        it('completes the file and drops a thumbnail that did not arrive or changed its size', async () => {
            for (const thumbnail of [undefined, Buffer.from('another size')]) {
                const { completed, file } = await send(thumbnail)

                expect(completed.status).toBe(StoredFileStatus.READY)
                expect(completed.thumbnail).toBeFalsy()
                expect(storage.objects.has(file.thumbnail!.storageKey)).toBe(false)
            }
        })

        it('removes the thumbnail with the file, deleted or purged', async () => {
            const deleted = await send(preview)
            await deleteFile({ id: deleted.id, files, actor })

            const expired = await send(preview)
            await expire(expired.id)
            await purgeExpiredFiles({ files })

            expect(storage.objects.size).toBe(0)
        })

        it('stores the thumbnail of an upload through the backend', async () => {
            const file = await uploadFile({ payload: { name: 'photo.png', data, thumbnail: { mimeType: 'image/webp', data: preview } }, files, actor })

            expect(file.thumbnail).toMatchObject({ mimeType: 'image/webp', size: preview.length })
            expect(storage.objects.has(file.thumbnail!.storageKey)).toBe(true)
            await expect(uploadFile({ payload: { name: 'a.png', data, thumbnail: { mimeType: 'image/svg+xml', data: preview } }, files, actor })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('keeps the file when its thumbnail cannot be stored', async () => {
            const put = storage.put.bind(storage)
            jest.spyOn(storage, 'put').mockImplementation((key, bytes) => key.endsWith('.thumbnail') ? Promise.reject(new Error('down')) : put(key, bytes))

            const file = await uploadFile({ payload: { name: 'photo.png', data, thumbnail: { mimeType: 'image/webp', data: preview } }, files, actor })

            expect(file.status).toBe(StoredFileStatus.READY)
            expect(file.thumbnail).toBeUndefined()
        })

        it('adds a thumbnail to a file that has none, from the browser or the backend', async () => {
            const payload = { mimeType: 'image/webp', size: preview.length }
            const direct = await send()
            const { upload } = await createFileThumbnailUpload({ id: direct.id, payload, files, actor })

            await expect(completeFileThumbnailUpload({ id: direct.id, payload, files, actor })).rejects.toMatchObject({ statusCode: 409 })
            await storage.put(direct.file.thumbnail!.storageKey, preview)

            expect(upload.url).toBeDefined()
            await expect(completeFileThumbnailUpload({ id: direct.id, payload, files, actor })).resolves.toMatchObject({ thumbnail: payload })
            await expect(createFileThumbnailUpload({ id: direct.id, payload, files, actor })).rejects.toMatchObject({ statusCode: 409 })

            const backend = await uploadFile({ payload: { name: 'a.png', data }, files, actor })

            await expect(uploadFileThumbnail({ id: String(backend._id), payload: { mimeType: 'image/png', data: preview }, files, actor })).resolves.toMatchObject({ thumbnail: { size: preview.length } })
            await expect(uploadFileThumbnail({ id: String(backend._id), payload: { mimeType: 'image/png', data: preview }, files, actor: person() })).rejects.toMatchObject({ statusCode: 404 })
        })

        it('answers the url of the thumbnail of one file', async () => {
            const { id } = await send(preview)
            const found = await getFile({ id, files, actor })

            expect(found.thumbnailUrl).toBeDefined()
            expect(found).not.toHaveProperty('thumbnail')
        })

        it('removes a thumbnail that was uploaded and never confirmed', async () => {
            const { id, file } = await send()

            await createFileThumbnailUpload({ id, payload: { mimeType: 'image/webp', size: preview.length }, files, actor })
            await storage.put(file.thumbnail!.storageKey, preview)
            await deleteFile({ id, files, actor })

            expect(storage.objects.size).toBe(0)
        })

        it('rejects a thumbnail that is not an image or is too large', async () => {
            const ask = (thumbnail: { mimeType: string, size: number }) => createFileUpload({ payload: { name: 'a.txt', size: 3, thumbnail }, files, actor })

            await expect(ask({ mimeType: 'image/svg+xml', size: 10 })).rejects.toMatchObject({ statusCode: 400 })
            await expect(ask({ mimeType: 'image/webp', size: 200_001 })).rejects.toMatchObject({ statusCode: 400 })
        })
    })

    describe('createFileDownloadUrl', () => {
        const upload = (who: ActorLike = actor, organizationId?: string, mimeType = 'application/pdf') => uploadFile({ payload: { name: 'budget 2026.pdf', mimeType: mimeType, data }, files, organizationId, actor: who })

        it('gives a short url to see the file in the browser', async () => {
            const file = await upload()

            const result = await createFileDownloadUrl({ id: String(file._id), files, actor })
            const url = new URL(result.url)

            expect(url.searchParams.get('disposition')).toBe(FileDisposition.INLINE)
            expect(url.searchParams.get('name')).toBe('budget 2026.pdf')
            expect(url.searchParams.get('type')).toBe('application/pdf')
            expect(result.file.name).toBe('budget 2026.pdf')
            expect(result.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 300_000)
        })

        it('forces a download for any type that a browser could run', async () => {
            for (const mimeType of ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'application/vnd.ms-excel']) {
                const file = await upload(actor, undefined, mimeType)

                const result = await createFileDownloadUrl({ id: String(file._id), files, disposition: FileDisposition.INLINE, actor })

                expect(new URL(result.url).searchParams.get('disposition')).toBe(FileDisposition.ATTACHMENT)
            }
        })

        it('can ask for a download instead', async () => {
            const file = await upload()

            const result = await createFileDownloadUrl({ id: String(file._id), files, disposition: FileDisposition.ATTACHMENT, expiresInSeconds: 60, actor })

            expect(new URL(result.url).searchParams.get('disposition')).toBe(FileDisposition.ATTACHMENT)
            expect(result.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 60_000)
        })

        it('uses the expiration and the maximum of the config', async () => {
            const file = await upload()

            const short = await createFileDownloadUrl({ id: String(file._id), files: { storage, downloadUrlSeconds: 30 }, actor })
            expect(short.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30_000)

            await expect(createFileDownloadUrl({ id: String(file._id), files: { storage, downloadUrlSeconds: 30, maxDownloadUrlSeconds: 60 }, expiresInSeconds: 61, actor })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('rejects an expiration that is not between one second and an hour', async () => {
            const file = await upload()

            await expect(createFileDownloadUrl({ id: String(file._id), files, expiresInSeconds: 0, actor })).rejects.toMatchObject({ statusCode: 400 })
            await expect(createFileDownloadUrl({ id: String(file._id), files, expiresInSeconds: 3601, actor })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('is not found for anyone else, from another organization or once it expired', async () => {
            const organizationId = new ObjectId().toString()
            const file = await upload(actor, organizationId)

            await expect(createFileDownloadUrl({ id: String(file._id), files, organizationId, actor: person() })).rejects.toMatchObject({ statusCode: 404 })
            await expect(createFileDownloadUrl({ id: String(file._id), files, actor })).rejects.toMatchObject({ statusCode: 404 })

            expire(file._id)
            await expect(createFileDownloadUrl({ id: String(file._id), files, organizationId, actor })).rejects.toMatchObject({ statusCode: 404 })
        })

        it('is not given while the upload is pending', async () => {
            const { file } = await createFileUpload({ payload: { name: 'a.txt', size: 3 }, files, actor })

            await expect(createFileDownloadUrl({ id: String(file._id), files, actor })).rejects.toMatchObject({ statusCode: 404 })
        })

        it('needs a storage that makes download urls', async () => {
            const file = await upload()
            const local: FileStorage = { put: storage.put.bind(storage), get: storage.get.bind(storage), delete: storage.delete.bind(storage), stat: storage.stat.bind(storage) }

            await expect(createFileDownloadUrl({ id: String(file._id), files: { storage: local }, actor })).rejects.toMatchObject({ statusCode: 400 })
        })
    })

    describe('listFiles', () => {
        const upload = (name: string, owner = actor, organizationId?: string) => uploadFile({ payload: { name, data }, files, actor: owner, organizationId })

        it('lists the ready files of the user, the newest first, without the internal fields', async () => {
            await upload('first.txt')
            await upload('second.txt')
            await createFileUpload({ payload: { name: 'pending.txt', size: 10 }, files, actor })

            const { items, hasMore } = await listFiles({ actor })

            expect(items.map(file => file.name)).toEqual(['second.txt', 'first.txt'])
            expect(hasMore).toBe(false)
        })

        it('leaves out the files of other users, other organizations, the expired and the deleted', async () => {
            const organizationId = new ObjectId().toString()
            await upload('mine.txt')
            await upload('theirs.txt', person())
            await upload('in-organization.txt', actor, organizationId)
            const old = await upload('old.txt')
            const gone = await upload('gone.txt')
            expire(old._id)
            await deleteFile({ id: String(gone._id), files, actor })

            expect((await listFiles({ actor })).items.map(file => file.name)).toEqual(['mine.txt'])
            expect((await listFiles({ actor, organizationId })).items.map(file => file.name)).toEqual(['in-organization.txt'])
        })

        it('pages the list', async () => {
            await upload('a.txt')
            await upload('b.txt')
            await upload('c.txt')

            const first = await listFiles({ actor, options: { page: 1, limit: 2 } })
            const second = await listFiles({ actor, options: { page: 2, limit: 2 } })

            expect(first.items.map(file => file.name)).toEqual(['c.txt', 'b.txt'])
            expect(first.hasMore).toBe(true)
            expect(second.items.map(file => file.name)).toEqual(['a.txt'])
            expect(second.hasMore).toBe(false)
        })

        it('needs an actor', async () => {
            await expect(listFiles({} as any)).rejects.toMatchObject({ statusCode: 403 })
        })
    })

    describe('deleteFile', () => {
        it('does not keep the transcript of a deleted file', async () => {
            const file = await uploadFile({ payload: { name: 'a.png', mimeType: 'image/png', data }, files, actor })
            db.files.patch(String(file._id), { transcript: { text: 'invoice HL-204', model: 'm', version: '1', at: new Date() } })

            await deleteFile({ id: String(file._id), files, actor })

            expect(db.files.all()[0].transcript).toBeUndefined()
        })

        it('removes the object and marks the record as deleted', async () => {
            const file = await uploadFile({ payload: { name: 'a.txt', data }, files, actor })

            await deleteFile({ id: String(file._id), files, actor })

            expect(storage.objects.size).toBe(0)
            expect(db.files.all()[0].deletedAt).toBeInstanceOf(Date)
            await expect(getFile({ id: String(file._id), actor })).rejects.toMatchObject({ statusCode: 404 })
        })

        it('keeps the record when the object cannot be removed', async () => {
            const file = await uploadFile({ payload: { name: 'a.txt', data }, files, actor })
            jest.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('storage down'))

            await expect(deleteFile({ id: String(file._id), files, actor })).rejects.toThrow('storage down')
            expect(db.files.all()[0].deletedAt).toBeUndefined()
        })

        it('is not found for anyone else', async () => {
            const file = await uploadFile({ payload: { name: 'a.txt', data }, files, actor })

            await expect(deleteFile({ id: String(file._id), files, actor: person() })).rejects.toMatchObject({ statusCode: 404 })
            expect(storage.objects.size).toBe(1)
        })
    })

    describe('purgeExpiredFiles', () => {
        it('removes the expired files and the uploads that were never completed', async () => {
            const expired = await uploadFile({ payload: { name: 'old.txt', data }, files: { storage, retentionDays: 1 }, actor })
            const kept = await uploadFile({ payload: { name: 'kept.txt', data }, files: { storage, retentionDays: 1 }, actor })
            const forever = await uploadFile({ payload: { name: 'forever.txt', data }, files, actor })
            const stale = (await createFileUpload({ payload: { name: 'stale.txt', size: 3 }, files, actor })).file
            const fresh = (await createFileUpload({ payload: { name: 'fresh.txt', size: 3 }, files, actor })).file

            expire(expired._id)
            db.files.patch(String(stale._id), { createdAt: new Date(Date.now() - 2 * 3_600_000) })

            const result = await purgeExpiredFiles({ files })

            expect(result).toEqual({ purged: 2, failed: 0 })
            const alive = db.files.all().filter(file => !file.deletedAt).map(file => file.name).sort()
            expect(alive).toEqual([forever.name, fresh.name, kept.name].sort())
            expect(storage.objects.has(expired.storageKey!)).toBe(false)
            expect(storage.objects.has(kept.storageKey!)).toBe(true)
        })

        it('keeps going and counts the files it could not remove', async () => {
            const first = await uploadFile({ payload: { name: 'a.txt', data }, files: { storage, retentionDays: 1 }, actor })
            const second = await uploadFile({ payload: { name: 'b.txt', data }, files: { storage, retentionDays: 1 }, actor })
            expire(first._id)
            expire(second._id)
            jest.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('storage down'))

            const result = await purgeExpiredFiles({ files })

            expect(result).toEqual({ purged: 1, failed: 1 })
            expect(db.files.all().filter(file => !file.deletedAt)).toHaveLength(1)
        })
    })
})
