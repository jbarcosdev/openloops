import { BaseUseCase } from 'nanosaas/common'
import { QueryOptions, Scope } from 'nanosaas/db'
import { SpendingQuotaProps } from '../../entities'
import { SpendingQuotaRepository } from '../../repositories'
import { AdminParams } from '../admin-params'

export interface Params extends AdminParams {
    options?: QueryOptions
}

export type Output = { items: SpendingQuotaProps[], hasMore: boolean }

export class ListSpendingQuotasUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly repository = new SpendingQuotaRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        return this.repository.findPage(params.scope ?? Scope.asAdmin(params.actor), { sortBy: { createdAt: 1, _id: 1 }, ...params.options })
    }
}
