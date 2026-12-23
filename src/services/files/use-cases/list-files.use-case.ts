import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { QueryOptions, Scope } from 'nanosaas/db'
import { StoredFileProps } from '../entities'
import { StoredFileRepository } from '../repositories'
import { DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    organizationId?: string
    options?: Pick<QueryOptions, 'page' | 'limit'>
}

export interface Output {
    items: StoredFileProps[]
    hasMore: boolean
}

export class ListFilesUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { actor, options } = params
        const organizationId = params.organizationId ?? actor?.activeOrganizationId

        if (!actor) this.throwError403()

        const page = Math.max(Math.floor(Number(options?.page)) || 1, 1)
        const limit = Math.min(Math.max(Math.floor(Number(options?.limit)) || DEFAULT_LIST_LIMIT, 1), MAX_LIST_LIMIT)

        return await this.storedFileRepository.findReadyPage(String(actor!.userId), organizationId ?? null, new Date(), { page, limit }, params.scope ?? Scope.canView(actor))
    }
}
