import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import { FileDisposition } from '../storage'
import type { FileDownloadUrl } from '../storage'
import { inOrganization, isExpired } from '../utils/context'
import { DEFAULT_MIME_TYPE, FilesConfig, isInlineSafe, resolveFilesConfig } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    id: string
    files: FilesConfig
    disposition?: FileDisposition
    expiresInSeconds?: number
    organizationId?: string
}

export interface Output extends FileDownloadUrl {
    file: StoredFileProps
}

export class CreateFileDownloadUrlUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, disposition = FileDisposition.INLINE, actor } = params
        const { storage, downloadUrlSeconds, maxDownloadUrlSeconds } = resolveFilesConfig(params.files)
        const expiresInSeconds = params.expiresInSeconds ?? downloadUrlSeconds
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!id) throw new Error('Missing id')
        if (!actor) this.throwError403()
        if (!storage?.createDownloadUrl) this.throwHttpError({ statusCode: 400, errorMessage: 'This storage does not create download URLs: send the file with downloadFile' })
        if (!Object.values(FileDisposition).includes(disposition)) this.throwHttpError({ statusCode: 400, errorMessage: 'The disposition is not valid' })
        if (!Number.isInteger(expiresInSeconds) || expiresInSeconds <= 0 || expiresInSeconds > maxDownloadUrlSeconds) this.throwHttpError({ statusCode: 400, errorMessage: `expiresInSeconds must be between 1 and ${maxDownloadUrlSeconds}` })

        const file = await this.storedFileRepository.findById(id, params.scope ?? Scope.canView(actor))
        if (!file || file.status !== StoredFileStatus.READY || !inOrganization(file, organizationId) || isExpired(file)) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        const download = await storage.createDownloadUrl!(file!.storageKey!, {
            fileName: file!.name ?? 'file',
            mimeType: file!.mimeType ?? DEFAULT_MIME_TYPE,
            disposition: disposition === FileDisposition.INLINE && isInlineSafe(file!.mimeType ?? DEFAULT_MIME_TYPE) ? FileDisposition.INLINE : FileDisposition.ATTACHMENT,
            expiresInSeconds,
        })

        return { file: file!, ...download }
    }
}
