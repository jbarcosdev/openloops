import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFile, StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import type { FileUploadUrl } from '../storage'
import { cleanFileName } from '../utils/file-name'
import { FilesConfig, THUMBNAIL_MIME_TYPES, cleanMimeType, expiresAtFor, megabytes, resolveFilesConfig, storageKeyFor, thumbnailKeyFor } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    payload?: { name?: string, mimeType?: string, size?: number, thumbnail?: { mimeType?: string, size?: number } }
    files: FilesConfig
    organizationId?: string
}

export interface Output {
    file: StoredFileProps
    upload: FileUploadUrl
    thumbnailUpload?: FileUploadUrl
}

export class CreateFileUploadUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { payload, actor } = params
        const { storage, retentionDays, maxFileBytes, maxPendingUploads, uploadUrlSeconds, maxThumbnailBytes } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!actor) this.throwError403()
        if (!storage?.createUploadUrl) this.throwHttpError({ statusCode: 400, errorMessage: 'This storage does not create upload URLs: upload the file with uploadFile' })
        if (!payload?.name?.trim()) this.throwHttpError({ statusCode: 400, errorMessage: 'The name of the file is required' })
        if (!Number.isInteger(payload?.size) || payload!.size! <= 0) this.throwHttpError({ statusCode: 400, errorMessage: 'The size of the file is required' })
        if (payload!.size! > maxFileBytes) this.throwHttpError({ statusCode: 400, errorMessage: `The file is larger than ${megabytes(maxFileBytes)}` })

        const thumbnail = payload!.thumbnail && { mimeType: cleanMimeType(payload!.thumbnail.mimeType), size: payload!.thumbnail.size! }

        if (thumbnail && !THUMBNAIL_MIME_TYPES.has(thumbnail.mimeType)) this.throwHttpError({ statusCode: 400, errorMessage: 'The thumbnail has to be a WebP, JPEG or PNG image' })
        if (thumbnail && (!Number.isInteger(thumbnail.size) || thumbnail.size <= 0 || thumbnail.size > maxThumbnailBytes)) this.throwHttpError({ statusCode: 400, errorMessage: `The thumbnail needs a size of at most ${megabytes(maxThumbnailBytes)}` })

        const scope = params.scope ?? Scope.canEdit(actor)

        if (await this.storedFileRepository.countPending(String(BaseEntity.toObjectId(actor!.userId)), scope) >= maxPendingUploads) this.throwHttpError({ statusCode: 429, errorMessage: 'There are too many uploads waiting to be completed' })

        const mimeType = cleanMimeType(payload!.mimeType)

        const storageKey = storageKeyFor(String(BaseEntity.toObjectId(actor!.userId)))

        const file = StoredFile.fromJSON({
            name: cleanFileName(payload!.name!),
            mimeType,
            size: payload!.size,
            storageKey,
            status: StoredFileStatus.PENDING,
            expiresAt: expiresAtFor(retentionDays),
            ...(organizationId ? { organizationId } : {}),
            ...(thumbnail ? { thumbnail: { ...thumbnail, storageKey: thumbnailKeyFor(storageKey) } } : {}),
        })

        const upload = await storage.createUploadUrl!(file.storageKey!, { mimeType, size: file.size!, expiresInSeconds: uploadUrlSeconds })
        const thumbnailUpload = file.thumbnail && await storage.createUploadUrl!(file.thumbnail.storageKey, { mimeType: file.thumbnail.mimeType, size: file.thumbnail.size, expiresInSeconds: uploadUrlSeconds })
        const created = await this.storedFileRepository.create(file, scope)

        return { file: created.toJSON(), upload, ...(thumbnailUpload ? { thumbnailUpload } : {}) }
    }
}
