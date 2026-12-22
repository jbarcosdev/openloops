import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFile, StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import type { FileUploadUrl } from '../storage'
import { cleanFileName } from '../utils/file-name'
import { FilesConfig, cleanMimeType, expiresAtFor, megabytes, resolveFilesConfig, storageKeyFor } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    payload?: { name?: string, mimeType?: string, size?: number }
    files: FilesConfig
    organizationId?: string
}

export interface Output {
    file: StoredFileProps
    upload: FileUploadUrl
}

export class CreateFileUploadUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { payload, actor } = params
        const { storage, retentionDays, maxFileBytes, maxPendingUploads, uploadUrlSeconds } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!actor) this.throwError403()
        if (!storage?.createUploadUrl) this.throwHttpError({ statusCode: 400, errorMessage: 'This storage does not create upload URLs: upload the file with uploadFile' })
        if (!payload?.name?.trim()) this.throwHttpError({ statusCode: 400, errorMessage: 'The name of the file is required' })
        if (!Number.isInteger(payload?.size) || payload!.size! <= 0) this.throwHttpError({ statusCode: 400, errorMessage: 'The size of the file is required' })
        if (payload!.size! > maxFileBytes) this.throwHttpError({ statusCode: 400, errorMessage: `The file is larger than ${megabytes(maxFileBytes)}` })

        const scope = params.scope ?? Scope.canEdit(actor)

        if (await this.storedFileRepository.countPending(String(BaseEntity.toObjectId(actor!.userId)), scope) >= maxPendingUploads) this.throwHttpError({ statusCode: 429, errorMessage: 'There are too many uploads waiting to be completed' })

        const mimeType = cleanMimeType(payload!.mimeType)

        const file = StoredFile.fromJSON({
            name: cleanFileName(payload!.name!),
            mimeType,
            size: payload!.size,
            storageKey: storageKeyFor(String(BaseEntity.toObjectId(actor!.userId))),
            status: StoredFileStatus.PENDING,
            expiresAt: expiresAtFor(retentionDays),
            ...(organizationId ? { organizationId } : {}),
        })

        const upload = await storage.createUploadUrl!(file.storageKey!, { mimeType, size: file.size!, expiresInSeconds: uploadUrlSeconds })
        const created = await this.storedFileRepository.create(file, scope)

        return { file: created.toJSON(), upload }
    }
}
