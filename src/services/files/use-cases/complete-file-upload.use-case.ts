import { BaseUseCase, BaseUseCaseParams, reportError } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFile, StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import { FilesConfig, resolveFilesConfig } from '../utils/settings'
import { inOrganization, isExpired } from '../utils/context'

export interface Params extends BaseUseCaseParams {
    id: string
    files: FilesConfig
    organizationId?: string
}

export type Output = StoredFileProps

export class CompleteFileUploadUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        const { storage } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!id) throw new Error('Missing id')
        if (!actor) this.throwError403()

        const scope = params.scope ?? Scope.canEdit(actor)
        const found = await this.storedFileRepository.findById(id, scope)

        if (!found || !inOrganization(found, organizationId) || isExpired(found)) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })
        if (found!.status === StoredFileStatus.READY) return found!

        const stored = await storage.stat(found!.storageKey!)
        if (!stored) this.throwHttpError({ statusCode: 409, errorMessage: 'The file was not uploaded' })
        if (stored!.size !== found!.size) this.throwHttpError({ statusCode: 409, errorMessage: 'The uploaded file does not have the declared size' })

        const file = StoredFile.fromJSON(found!)
        file.status = StoredFileStatus.READY
        file.checksum = stored!.checksum

        // A thumbnail that did not arrive is only lost: the file is complete without it
        if (file.thumbnail && (await storage.stat(file.thumbnail.storageKey))?.size !== file.thumbnail.size) {
            await reportError(new Error('The thumbnail did not arrive or has another size'), { source: 'openloops', stage: 'files_thumbnail', fileId: id })
            await storage.delete(file.thumbnail.storageKey)
            file.thumbnail = undefined
            file.clearedFields.thumbnail = ''
        }

        const result = await this.storedFileRepository.update(file, scope)
        if (!result) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return result!
    }
}
