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

        const asked = (value: unknown, fallback: number): number => Number.isSafeInteger(Number(value)) && Number(value) >= 1 ? Number(value) : fallback
        const page = asked(options?.page, 1)
        const limit = Math.min(asked(options?.limit, DEFAULT_LIST_LIMIT), MAX_LIST_LIMIT)

        return await this.storedFileRepository.findReadyPage(String(actor!.userId), organizationId ?? null, new Date(), { page, limit }, params.scope ?? Scope.canView(actor))
    }
}
