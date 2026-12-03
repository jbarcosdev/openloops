import { SpendingQuotaError } from '../spending-quota-error'
import { GetSpendingQuotaStatusesUseCase, Params, Output } from './get-spending-quota-statuses.use-case'

export type { Params, Output }

export class CheckSpendingQuotasUseCase {
    constructor (private readonly statuses = new GetSpendingQuotaStatusesUseCase()) {}

    async execute (params: Params): Promise<Output> {
        const measured = await this.statuses.measure(params)
        const reached = measured.find(item => item.status.exhausted)

        if (reached) throw new SpendingQuotaError(reached.status)

        for (const item of measured) await item.pendingStart?.()

        return measured.map(item => item.status)
    }
}
