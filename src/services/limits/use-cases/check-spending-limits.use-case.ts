import { SpendingLimitError } from '../spending-limit-error'
import { GetSpendingLimitStatusesUseCase, Params, Output } from './get-spending-limit-statuses.use-case'

export type { Params, Output }

export class CheckSpendingLimitsUseCase {
    constructor (private readonly statuses = new GetSpendingLimitStatusesUseCase()) {}

    async execute (params: Params): Promise<Output> {
        const measured = await this.statuses.measure(params)
        const reached = measured.find(item => item.status.exhausted)

        if (reached) throw new SpendingLimitError(reached.status)

        for (const item of measured) await item.pendingStart?.()

        return measured.map(item => item.status)
    }
}
