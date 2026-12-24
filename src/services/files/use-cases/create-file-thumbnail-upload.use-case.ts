import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import type { FileUploadUrl } from '../storage'
import { inOrganization, isExpired } from '../utils/context'
import { FilesConfig, cleanMimeType, resolveFilesConfig, thumbnailKeyFor, thumbnailProblem } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    id: string
    payload?: { mimeType?: string, size?: number }
    files: FilesConfig
    organizationId?: string
}

export interface Output {
    upload: FileUploadUrl
}

export class CreateFileThumbnailUploadUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, payload, actor } = params
        const { storage, maxThumbnailBytes, uploadUrlSeconds } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId
        const mimeType = cleanMimeType(payload?.mimeType)
        const problem = thumbnailProblem(mimeType, payload?.size, maxThumbnailBytes)

        if (!storage.createUploadUrl) this.throwHttpError({ statusCode: 400, errorMessage: 'This storage does not create upload URLs: send the thumbnail with uploadFileThumbnail' })
        if (problem) this.throwHttpError({ statusCode: 400, errorMessage: problem })
        if (!id) throw new Error('Missing id')
        if (!actor) this.throwError403()

        const scope = params.scope ?? Scope.canEdit(actor)
        const found = await this.storedFileRepository.findById(id, scope)

        if (!found || found.status !== StoredFileStatus.READY || !inOrganization(found, organizationId) || isExpired(found)) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })
        if (found!.thumbnail) this.throwHttpError({ statusCode: 409, errorMessage: 'The file already has a thumbnail' })

        return { upload: await storage.createUploadUrl!(thumbnailKeyFor(found!.storageKey!), { mimeType, size: payload!.size!, expiresInSeconds: uploadUrlSeconds }) }
    }
}
