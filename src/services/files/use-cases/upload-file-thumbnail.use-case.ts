import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFile, StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import { inOrganization, isExpired } from '../utils/context'
import { FilesConfig, cleanMimeType, resolveFilesConfig, thumbnailKeyFor, thumbnailProblem } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    id: string
    payload?: { mimeType?: string, data?: Uint8Array }
    files: FilesConfig
    organizationId?: string
}

export type Output = StoredFileProps

export class UploadFileThumbnailUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, payload, actor } = params
        const { storage, maxThumbnailBytes } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId
        const mimeType = cleanMimeType(payload?.mimeType)
        const data = payload?.data
        const problem = thumbnailProblem(mimeType, data instanceof Uint8Array ? data.length : undefined, maxThumbnailBytes)

        if (problem) this.throwHttpError({ statusCode: 400, errorMessage: problem })
        if (!id) throw new Error('Missing id')
        if (!actor) this.throwError403()

        const scope = params.scope ?? Scope.canEdit(actor)
        const found = await this.storedFileRepository.findById(id, scope)

        if (!found || found.status !== StoredFileStatus.READY || !inOrganization(found, organizationId) || isExpired(found)) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })
        if (found!.thumbnail) this.throwHttpError({ statusCode: 409, errorMessage: 'The file already has a thumbnail' })

        const storageKey = thumbnailKeyFor(found!.storageKey!)

        await storage.put(storageKey, data!, { mimeType })

        const file = StoredFile.fromJSON(found!)
        file.thumbnail = { storageKey, mimeType, size: data!.length }

        const result = await this.storedFileRepository.update(file, scope)
        if (!result) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return result!
    }
}
