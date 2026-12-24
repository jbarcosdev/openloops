import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFileRepository } from '../repositories'
import { inOrganization, isExpired } from '../utils/context'
import { FilesConfig } from '../utils/settings'
import { ListedFile, withThumbnailUrl } from '../utils/thumbnail'

export interface Params extends BaseUseCaseParams {
    id: string
    organizationId?: string
    files?: FilesConfig
}

export type Output = ListedFile

export class GetFileUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!id) throw new Error('Missing id')
        if (!actor) this.throwError403()

        const file = await this.storedFileRepository.findById(id, params.scope ?? Scope.canView(actor))
        if (!file || !inOrganization(file, organizationId) || isExpired(file)) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return await withThumbnailUrl(file!, params.files)
    }
}
