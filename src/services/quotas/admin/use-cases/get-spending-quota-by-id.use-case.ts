import { BaseUseCase, ErrorMessage, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { QuotaMode, SpendingQuota, SpendingQuotaProps } from '../../entities'
import { SpendingQuotaRepository } from '../../repositories'
import { SpendingQuotaStatus } from '../../spending-quota-status'
import { QuotaMeter } from '../../utils/measure-quota'
import { AdminParams } from '../admin-params'

export interface Params extends AdminParams {
    id?: string
}

export type Output = SpendingQuotaProps & { status?: SpendingQuotaStatus }

export class GetSpendingQuotaByIdUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new SpendingQuotaRepository(),
        private readonly meter = new QuotaMeter(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const found = await this.repository.findById(params.id!, params.scope ?? Scope.asAdmin(params.actor))

        if (!found) return this.throwHttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })
        if (found.mode !== QuotaMode.SHARED) return found

        const { status } = await this.meter.measure(SpendingQuota.fromJSON(found), { timezone: 'UTC', now: new Date() })

        return { ...found, status }
    }
}
