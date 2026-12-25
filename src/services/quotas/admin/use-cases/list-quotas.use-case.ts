import { BaseUseCase } from 'nanosaas/common'
import { QueryOptions, Scope } from 'nanosaas/db'
import { Quota, QuotaProps } from '../../entities'
import { QuotaRepository } from '../../repositories'
import { AdminParams } from '../admin-params'

export interface Params extends AdminParams {
    options?: QueryOptions
}

export type Output = { items: QuotaProps[], hasMore: boolean }

export class ListQuotasUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly repository = new QuotaRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { items, hasMore } = await this.repository.findPage(params.scope ?? Scope.asAdmin(params.actor), { sortBy: { createdAt: 1, _id: 1 }, ...params.options })

        return { items: items.map(item => Quota.fromJSON(item).toJSON()), hasMore }
    }
}
