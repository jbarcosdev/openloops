import { QuotaResource } from '@services/quotas/entities'
import { CheckQuotasUseCase } from '@services/quotas/use-cases/check-quotas.use-case'
import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFile, StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import type { FileUploadUrl } from '../storage'
import { cleanFileName } from '../utils/file-name'
import { FilesConfig, cleanMimeType, expiresAtFor, megabytes, resolveFilesConfig, storageKeyFor, thumbnailKeyFor, thumbnailProblem } from '../utils/settings'
import { fileTimezone } from '../utils/timezone'

export interface Params extends BaseUseCaseParams {
    payload?: { name?: string, mimeType?: string, timezone?: string, size?: number, thumbnail?: { mimeType?: string, size?: number } }
    files: FilesConfig
    organizationId?: string
    // Given, the storage quotas of the person are checked, as in a run
    quotas?: { plan?: string }
}

export interface Output {
    file: StoredFileProps
    upload: FileUploadUrl
    thumbnailUpload?: FileUploadUrl
}

export class CreateFileUploadUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly storedFileRepository = new StoredFileRepository(),
        private readonly checkQuotas = new CheckQuotasUseCase(),
    ) {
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

        const problem = thumbnail && thumbnailProblem(thumbnail.mimeType, thumbnail.size, maxThumbnailBytes)

        if (problem) this.throwHttpError({ statusCode: 400, errorMessage: problem })

        const scope = params.scope ?? Scope.canEdit(actor)

        if (await this.storedFileRepository.countPending(String(BaseEntity.toObjectId(actor!.userId)), scope) >= maxPendingUploads) this.throwHttpError({ statusCode: 429, errorMessage: 'There are too many uploads waiting to be completed' })

        if (params.quotas) await this.checkQuotas.execute({ resource: QuotaResource.STORAGE, userId: String(actor!.userId), plan: params.quotas.plan, organizationId, needed: payload!.size })

        const mimeType = cleanMimeType(payload!.mimeType)

        const timezone = fileTimezone(payload!.timezone, actor)
        const storageKey = storageKeyFor(String(BaseEntity.toObjectId(actor!.userId)))

        const file = StoredFile.fromJSON({
            name: cleanFileName(payload!.name!),
            mimeType,
            size: payload!.size,
            storageKey,
            status: StoredFileStatus.PENDING,
            expiresAt: expiresAtFor(retentionDays),
            ...(organizationId ? { organizationId } : {}),
            ...(timezone ? { timezone } : {}),
            ...(thumbnail ? { thumbnail: { ...thumbnail, storageKey: thumbnailKeyFor(storageKey) } } : {}),
        })

        const upload = await storage.createUploadUrl!(file.storageKey!, { mimeType, size: file.size!, expiresInSeconds: uploadUrlSeconds })
        const thumbnailUpload = file.thumbnail && await storage.createUploadUrl!(file.thumbnail.storageKey, { mimeType: file.thumbnail.mimeType, size: file.thumbnail.size, expiresInSeconds: uploadUrlSeconds })
        const created = await this.storedFileRepository.create(file, scope)

        return { file: created.toJSON(), upload, ...(thumbnailUpload ? { thumbnailUpload } : {}) }
    }
}
