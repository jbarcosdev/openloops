import { StoredFileProps } from '../entities'
import { FileDisposition } from '../storage'
import { FilesConfig, resolveFilesConfig } from './settings'

export type ListedFile = Omit<StoredFileProps, 'thumbnail'> & { thumbnailUrl?: string }

// The key of the thumbnail never leaves: what the caller gets is a signed url, and only when it passes its files config
export async function withThumbnailUrl ({ thumbnail, ...file }: StoredFileProps, files: FilesConfig | undefined): Promise<ListedFile> {
    if (!thumbnail || !files) return file

    const { storage, downloadUrlSeconds } = resolveFilesConfig(files)
    if (!storage.createDownloadUrl) return file

    const { url } = await storage.createDownloadUrl(thumbnail.storageKey, { fileName: 'thumbnail', mimeType: thumbnail.mimeType, disposition: FileDisposition.INLINE, expiresInSeconds: downloadUrlSeconds })

    return { ...file, thumbnailUrl: url }
}
