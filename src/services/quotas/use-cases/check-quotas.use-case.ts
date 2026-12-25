import { QuotaResource } from '../entities'
import { QuotaError } from '../quota-error'
import { QuotaStatus } from '../quota-status'
import { QuotaMeter } from '../utils/measure-quota'
import { GetQuotaStatusesUseCase, Params as StatusParams } from './get-quota-statuses.use-case'

export interface Params extends StatusParams {
    resource: QuotaResource
}

export type Output = QuotaStatus[]

export class CheckQuotasUseCase {
    constructor (
        private readonly statuses = new GetQuotaStatusesUseCase(),
        private readonly meter = new QuotaMeter(),
    ) {}

    async execute (params: Params): Promise<Output> {
        const { applied, context } = await this.statuses.applicable(params)
        const measured = await this.meter.measure(applied, context)
        const reached = measured.find(item => item.status.exhausted)

        if (reached) throw new QuotaError(reached.status)

        for (const item of measured) await item.pendingStart?.()

        return measured.map(item => item.status)
    }
}
