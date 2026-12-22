import { createHash } from 'node:crypto'
import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFile, StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import { cleanFileName } from '../utils/file-name'
import { FilesConfig, cleanMimeType, expiresAtFor, megabytes, resolveFilesConfig, storageKeyFor } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    payload?: { name?: string, mimeType?: string, data?: Uint8Array }
    files: FilesConfig
    organizationId?: string
}

export type Output = StoredFileProps

export class UploadFileUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { payload, actor } = params
        const { storage, retentionDays, maxFileBytes } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!actor) this.throwError403()
        if (!payload?.name?.trim()) this.throwHttpError({ statusCode: 400, errorMessage: 'The name of the file is required' })
        if (!(payload?.data instanceof Uint8Array) || payload.data.length === 0) this.throwHttpError({ statusCode: 400, errorMessage: 'The content of the file is required' })
        if (payload!.data!.length > maxFileBytes) this.throwHttpError({ statusCode: 400, errorMessage: `The file is larger than ${megabytes(maxFileBytes)}` })

        const data = payload!.data!
        const mimeType = cleanMimeType(payload!.mimeType)

        const file = StoredFile.fromJSON({
            name: cleanFileName(payload!.name!),
            mimeType,
            size: data.length,
            sha256: createHash('sha256').update(data).digest('hex'),
            storageKey: storageKeyFor(String(BaseEntity.toObjectId(actor!.userId))),
            status: StoredFileStatus.READY,
            expiresAt: expiresAtFor(retentionDays),
            ...(organizationId ? { organizationId } : {}),
        })

        await storage.put(file.storageKey!, data, { mimeType })

        try {
            const created = await this.storedFileRepository.create(file, params.scope ?? Scope.canEdit(actor))
            return created.toJSON()
        } catch (error) {
            await storage.delete(file.storageKey!).catch(() => undefined)
            throw error
        }
    }
}
