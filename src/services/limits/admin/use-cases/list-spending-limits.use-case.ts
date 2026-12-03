import { BaseUseCase } from 'nanosaas/common'
import { QueryOptions, Scope } from 'nanosaas/db'
import { SpendingLimitProps } from '../../entities'
import { SpendingLimitRepository } from '../../repositories'
import { AdminParams } from '../admin-params'

export interface Params extends AdminParams {
    options?: QueryOptions
}

export type Output = { items: SpendingLimitProps[], hasMore: boolean }

export class ListSpendingLimitsUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly repository = new SpendingLimitRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        return this.repository.findPage(params.scope ?? Scope.asAdmin(params.actor), { sortBy: { createdAt: 1, _id: 1 }, ...params.options })
    }
}
