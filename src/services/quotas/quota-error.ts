import { RESOURCES } from './resources'
import { QuotaStatus } from './quota-status'

export const QUOTA_CHECK_FAILED = 'QUOTA_CHECK_FAILED'

const PAYMENT_REQUIRED = 402

export class QuotaError extends Error {
    readonly code: string
    readonly statusCode = PAYMENT_REQUIRED
    readonly isRetryable = false
    readonly userMessage: string

    constructor (readonly status: QuotaStatus) {
        super(`[Quota] "${status.name}": ${status.used} of ${status.limit} ${status.currency ?? ''} of ${status.resource} used`)
        this.code = RESOURCES[status.resource].code
        this.userMessage = RESOURCES[status.resource].userMessage(status.limit)
    }
}
