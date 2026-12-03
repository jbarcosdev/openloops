export const EXCHANGE_RATE_UNAVAILABLE = 'EXCHANGE_RATE_UNAVAILABLE'

export class ExchangeRateError extends Error {
    readonly code = EXCHANGE_RATE_UNAVAILABLE
    readonly isRetryable = true
    readonly userMessage = 'The exchange rate could not be obtained. Try again in a few minutes.'

    constructor (readonly from: string, readonly to: string, readonly failures: Record<string, string>) {
        super(`[Exchange rates] No provider could give the rate from ${from} to ${to}`)
    }
}
