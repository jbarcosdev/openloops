import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFileProps, StoredFileStatus } from '../entities'
import { StoredFileRepository } from '../repositories'
import { FilesConfig, resolveFilesConfig } from '../utils/settings'
import { inOrganization, isExpired } from '../utils/context'

export interface Params extends BaseUseCaseParams {
    id: string
    files: FilesConfig
    organizationId?: string
}

export interface Output {
    file: StoredFileProps
    data: Uint8Array
}

export class DownloadFileUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        const { storage } = resolveFilesConfig(params.files)
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!id) throw new Error('Missing id')
        if (!actor) this.throwError403()

        const file = await this.storedFileRepository.findById(id, params.scope ?? Scope.canView(actor))
        if (!file || file.status !== StoredFileStatus.READY || !inOrganization(file, organizationId) || isExpired(file)) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return { file: file!, data: await storage.get(file!.storageKey!) }
    }
}
