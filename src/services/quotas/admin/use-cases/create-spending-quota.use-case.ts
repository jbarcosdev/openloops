import { BaseUseCase } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { SpendingQuota, SpendingQuotaProps } from '../../entities'
import { SpendingQuotaRepository } from '../../repositories'
import { QuotaMeter } from '../../utils/measure-quota'
import { AdminParams } from '../admin-params'
import { cleanSpendingQuota, SpendingQuotaInput } from '../quota-input'

export interface Params extends AdminParams {
    payload?: SpendingQuotaInput
}

export type Output = SpendingQuotaProps

export class CreateSpendingQuotaUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new SpendingQuotaRepository(),
        private readonly meter = new QuotaMeter(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const scope = params.scope ?? Scope.asAdmin(params.actor)
        const quota = SpendingQuota.fromJSON(cleanSpendingQuota(params.payload ?? {}, message => this.throwHttpError({ statusCode: 400, errorMessage: message })))

        await this.meter.toBase(quota)
        await this.repository.create(quota, scope)

        return quota.toJSON()
    }
}
