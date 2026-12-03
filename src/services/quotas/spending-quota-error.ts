import { SpendingQuotaStatus } from './spending-quota-status'

export const SPENDING_QUOTA_REACHED = 'SPENDING_QUOTA_REACHED'

export const QUOTA_CHECK_FAILED = 'QUOTA_CHECK_FAILED'

export class SpendingQuotaError extends Error {
    readonly code = SPENDING_QUOTA_REACHED
    readonly isRetryable = false
    readonly userMessage = 'The spending quota has been reached.'

    constructor (readonly status: SpendingQuotaStatus) {
        super(`[Spending quota] "${status.name}": ${status.usedUsd} of ${status.limitUsd} USD spent`)
    }
}
