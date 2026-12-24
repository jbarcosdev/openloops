import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFileProps } from '../entities'
import { StoredFileRepository } from '../repositories'
import { FilesConfig, resolveFilesConfig, thumbnailKeyFor } from '../utils/settings'
import { inOrganization } from '../utils/context'

export interface Params extends BaseUseCaseParams {
    id: string
    files: FilesConfig
    organizationId?: string
}

export type Output = StoredFileProps

export class DeleteFileUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        const { storage } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!id) throw new Error('Missing id')
        if (!actor) this.throwError403()

        const scope = params.scope ?? Scope.canManage(actor)
        const file = await this.storedFileRepository.findById(id, scope)
        if (!file || !inOrganization(file, organizationId)) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        await storage.delete(thumbnailKeyFor(file!.storageKey!))
        await storage.delete(file!.storageKey!)

        const result = await this.storedFileRepository.softDeleteById(id, scope)
        if (!result) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return result!
    }
}
