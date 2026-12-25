import { createHash } from 'node:crypto'
import { QuotaResource } from '@services/quotas/entities'
import { CheckQuotasUseCase } from '@services/quotas/use-cases/check-quotas.use-case'
import { BaseUseCase, BaseUseCaseParams, BaseEntity, reportError } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFile, StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import { cleanFileName } from '../utils/file-name'
import { FilesConfig, cleanMimeType, expiresAtFor, megabytes, resolveFilesConfig, storageKeyFor, thumbnailKeyFor, thumbnailProblem } from '../utils/settings'
import { fileTimezone } from '../utils/timezone'
import { checksumOf } from '../utils/checksum'

export interface Params extends BaseUseCaseParams {
    payload?: { name?: string, mimeType?: string, timezone?: string, data?: Uint8Array, thumbnail?: { mimeType?: string, data?: Uint8Array } }
    files: FilesConfig
    organizationId?: string
    // Given, the storage quotas of the person are checked, as in a run
    quotas?: { plan?: string }
}

export type Output = StoredFileProps

export class UploadFileUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly storedFileRepository = new StoredFileRepository(),
        private readonly checkQuotas = new CheckQuotasUseCase(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { payload, actor } = params
        const { storage, retentionDays, maxFileBytes, maxThumbnailBytes } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!actor) this.throwError403()
        if (!payload?.name?.trim()) this.throwHttpError({ statusCode: 400, errorMessage: 'The name of the file is required' })
        if (!(payload?.data instanceof Uint8Array) || payload.data.length === 0) this.throwHttpError({ statusCode: 400, errorMessage: 'The content of the file is required' })
        if (payload!.data!.length > maxFileBytes) this.throwHttpError({ statusCode: 400, errorMessage: `The file is larger than ${megabytes(maxFileBytes)}` })

        if (params.quotas) await this.checkQuotas.execute({ resource: QuotaResource.STORAGE, userId: String(actor!.userId), plan: params.quotas.plan, organizationId, needed: payload!.data!.length })

        const data = payload!.data!
        const mimeType = cleanMimeType(payload!.mimeType)

        const thumbnail = payload!.thumbnail && { mimeType: cleanMimeType(payload!.thumbnail.mimeType), data: payload!.thumbnail.data }
        const problem = thumbnail && thumbnailProblem(thumbnail.mimeType, thumbnail.data instanceof Uint8Array ? thumbnail.data.length : undefined, maxThumbnailBytes)

        if (problem) this.throwHttpError({ statusCode: 400, errorMessage: problem })

        const timezone = fileTimezone(payload!.timezone, actor)
        const storageKey = storageKeyFor(String(BaseEntity.toObjectId(actor!.userId)))

        const file = StoredFile.fromJSON({
            name: cleanFileName(payload!.name!),
            mimeType,
            size: data.length,
            sha256: createHash('sha256').update(data).digest('hex'),
            checksum: checksumOf(data),
            storageKey,
            status: StoredFileStatus.READY,
            expiresAt: expiresAtFor(retentionDays),
            ...(organizationId ? { organizationId } : {}),
            ...(timezone ? { timezone } : {}),
            ...(thumbnail ? { thumbnail: { mimeType: thumbnail.mimeType, size: thumbnail.data!.length, storageKey: thumbnailKeyFor(storageKey) } } : {}),
        })

        await storage.put(file.storageKey!, data, { mimeType })

        // As in a direct upload, a thumbnail that cannot be stored is only lost
        if (file.thumbnail) await storage.put(file.thumbnail.storageKey, thumbnail!.data!, { mimeType: file.thumbnail.mimeType }).catch(async (error) => {
            await reportError(error as Error, { source: 'openloops', stage: 'files_thumbnail' })
            file.thumbnail = undefined
        })

        try {
            const created = await this.storedFileRepository.create(file, params.scope ?? Scope.canEdit(actor))
            return created.toJSON()
        } catch (error) {
            if (file.thumbnail) await storage.delete(file.thumbnail.storageKey).catch(() => undefined)
            await storage.delete(file.storageKey!).catch(() => undefined)
            throw error
        }
    }
}
