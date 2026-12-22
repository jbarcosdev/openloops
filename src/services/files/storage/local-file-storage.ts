import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import type { FileStorage } from './file-storage'

export interface LocalFileStorageOptions {
    root: string
}

export class LocalFileStorage implements FileStorage {
    private readonly root: string

    constructor (options: LocalFileStorageOptions) {
        if (!options?.root) throw new Error('[LocalFileStorage] A root folder is required')

        this.root = resolve(options.root)
    }

    async put (key: string, data: Uint8Array): Promise<void> {
        const path = this.pathOf(key)

        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, data)
    }

    async get (key: string): Promise<Uint8Array> {
        return await readFile(this.pathOf(key))
    }

    async delete (key: string): Promise<void> {
        await rm(this.pathOf(key), { force: true })
    }

    async stat (key: string): Promise<{ size: number } | undefined> {
        try {
            return { size: (await stat(this.pathOf(key))).size }
        } catch (error: any) {
            if (error?.code === 'ENOENT') return undefined
            throw error
        }
    }

    private pathOf (key: string): string {
        const path = resolve(this.root, key)

        if (!path.startsWith(this.root + sep)) throw new Error('[LocalFileStorage] The key is outside the root folder')

        return path
    }
}
