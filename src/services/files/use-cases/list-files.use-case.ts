import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { QueryOptions, Scope } from 'nanosaas/db'
import { StoredFileProps } from '../entities'
import { StoredFileRepository } from '../repositories'
import { FileDisposition } from '../storage'
import { DEFAULT_LIST_LIMIT, FilesConfig, MAX_LIST_LIMIT, resolveFilesConfig } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    organizationId?: string
    files?: FilesConfig
    options?: Pick<QueryOptions, 'page' | 'limit'>
}

export type ListedFile = Omit<StoredFileProps, 'thumbnail'> & { thumbnailUrl?: string }

export interface Output {
    items: ListedFile[]
    hasMore: boolean
}

export class ListFilesUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { actor, options } = params
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!actor) this.throwError403()

        const asked = (value: unknown, fallback: number): number => Number.isSafeInteger(Number(value)) && Number(value) >= 1 ? Number(value) : fallback
        const page = asked(options?.page, 1)
        const limit = Math.min(asked(options?.limit, DEFAULT_LIST_LIMIT), MAX_LIST_LIMIT)

        const found = await this.storedFileRepository.findReadyPage(String(actor!.userId), organizationId ?? null, new Date(), { page, limit }, params.scope ?? Scope.canView(actor))

        return { items: await Promise.all(found.items.map(item => this.listed(item, params.files))), hasMore: found.hasMore }
    }

    // The key of the thumbnail never leaves: what the caller gets is a signed url, and only when it passes its files config
    private async listed ({ thumbnail, ...item }: StoredFileProps, files: FilesConfig | undefined): Promise<ListedFile> {
        if (!thumbnail || !files) return item

        const { storage, downloadUrlSeconds } = resolveFilesConfig(files)
        if (!storage.createDownloadUrl) return item

        const { url } = await storage.createDownloadUrl(thumbnail.storageKey, { fileName: 'thumbnail', mimeType: thumbnail.mimeType, disposition: FileDisposition.INLINE, expiresInSeconds: downloadUrlSeconds })

        return { ...item, thumbnailUrl: url }
    }
}
