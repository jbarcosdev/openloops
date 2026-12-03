import { BaseUseCase, ErrorMessage, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { SpendingQuota, SpendingQuotaProps } from '../../entities'
import { QuotaWindowRepository, SpendingQuotaRepository } from '../../repositories'
import { QuotaMeter } from '../../utils/measure-quota'
import { AdminParams } from '../admin-params'
import { cleanSpendingQuota, SpendingQuotaInput } from '../quota-input'

export interface Params extends AdminParams {
    id?: string
    payload?: SpendingQuotaInput
}

export type Output = SpendingQuotaProps

export class UpdateSpendingQuotaUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new SpendingQuotaRepository(),
        private readonly windows = new QuotaWindowRepository(),
        private readonly meter = new QuotaMeter(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const scope = params.scope ?? Scope.asAdmin(params.actor)
        const found = await this.repository.findById(params.id!, scope)

        if (!found) return this.throwHttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

        const clean = cleanSpendingQuota({ ...found, ...params.payload }, message => this.throwHttpError({ statusCode: 400, errorMessage: message }))
        const quota = SpendingQuota.fromJSON({ ...found, ...clean })
        const restarted = JSON.stringify(clean.window) !== JSON.stringify(found.window)

        await this.meter.toBase(quota)
        await this.repository.update(quota, scope)
        if (restarted) await this.windows.deleteByQuota(params.id!)

        return quota.toJSON()
    }
}
