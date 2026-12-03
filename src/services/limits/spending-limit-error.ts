import { USAGE_LIMIT_REACHED } from '@harness/usage-limit-code'
import { SpendingLimitStatus } from './spending-limit-status'

export const LIMIT_CHECK_FAILED = 'LIMIT_CHECK_FAILED'

export class SpendingLimitError extends Error {
    readonly code = USAGE_LIMIT_REACHED
    readonly isRetryable = false
    readonly userMessage = 'The usage limit has been reached.'

    constructor (readonly status: SpendingLimitStatus) {
        super(`[Spending limit] "${status.name}": ${status.usedUsd} of ${status.limitUsd} USD spent`)
    }
}
