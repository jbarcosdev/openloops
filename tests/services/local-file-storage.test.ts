import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalFileStorage } from '@services/files/storage'

describe('LocalFileStorage', () => {
    let root: string
    let storage: LocalFileStorage

    beforeEach(async () => {
        root = await mkdtemp(join(tmpdir(), 'openloops-files-'))
        storage = new LocalFileStorage({ root })
    })

    afterEach(() => rm(root, { recursive: true, force: true }))

    it('creates the folders of the key under the root', async () => {
        await storage.put('user-1/2026-12/file-1', Buffer.from('hello'))

        expect(await readFile(join(root, 'user-1/2026-12/file-1'), 'utf8')).toBe('hello')
        expect(Buffer.from(await storage.get('user-1/2026-12/file-1')).toString()).toBe('hello')
    })

    it('says the size of an object, and nothing when it is not there', async () => {
        await storage.put('a/b', Buffer.from('hello'))

        expect(await storage.stat('a/b')).toEqual({ size: 5 })
        expect(await storage.stat('a/missing')).toBeUndefined()
    })

    it('removes an object, also when it does not exist', async () => {
        await storage.put('a/b', Buffer.from('hello'))

        await storage.delete('a/b')
        await storage.delete('a/b')

        expect(existsSync(join(root, 'a/b'))).toBe(false)
    })

    it('never leaves the root folder', async () => {
        await expect(storage.put('../outside', Buffer.from('x'))).rejects.toThrow('outside the root')
        await expect(storage.get('a/../../outside')).rejects.toThrow('outside the root')
        await expect(storage.delete('/etc/passwd')).rejects.toThrow('outside the root')
        await expect(storage.stat(root)).rejects.toThrow('outside the root')
    })

    it('does not make upload urls', () => {
        expect((storage as any).createUploadUrl).toBeUndefined()
    })

    it('needs a root', () => {
        expect(() => new LocalFileStorage({ root: '' })).toThrow('root folder')
    })
})
