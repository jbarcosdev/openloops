import { QuotaResource } from '../entities'
import { QuotaError } from '../quota-error'
import { QuotaStatus } from '../quota-status'
import { QuotaMeter } from '../utils/measure-quota'
import { GetQuotaStatusesUseCase, Params as StatusParams } from './get-quota-statuses.use-case'

export interface Params extends StatusParams {
    resource: QuotaResource
    // What is about to be used, in the unit of the resource. Left out, there must be room left. With 0, as when a file that is already stored is used again, the resource only has to be allowed
    needed?: number
}

export type Output = QuotaStatus[]

const isReached = (status: QuotaStatus, needed?: number): boolean => {
    if (needed === undefined) return status.exhausted

    return status.expired || status.limit === 0 || (needed > 0 && status.used + needed > status.limit)
}

export class CheckQuotasUseCase {
    constructor (
        private readonly statuses = new GetQuotaStatusesUseCase(),
        private readonly meter = new QuotaMeter(),
    ) {}

    async execute (params: Params): Promise<Output> {
        const { applied, context } = await this.statuses.applicable(params)
        const measured = await this.meter.measure(applied, context)
        const reached = measured.find(item => isReached(item.status, params.needed))

        if (reached) throw new QuotaError(reached.status)

        for (const item of measured) await item.pendingStart?.()

        return measured.map(item => item.status)
    }
}
