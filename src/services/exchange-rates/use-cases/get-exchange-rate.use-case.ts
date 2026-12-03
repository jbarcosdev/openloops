import { Logger, reportError } from 'nanosaas/common'
import { ExchangeRate } from '../entities'
import { ExchangeRateError } from '../exchange-rate-error'
import { RATE_PROVIDERS, RateProvider } from '../providers'
import { ExchangeRateRepository } from '../repositories'

export const BASE_CURRENCY = 'USD'

export const EXCHANGE_RATE_MAX_AGE_MS = 12 * 60 * 60 * 1000

const CURRENCY_FORMAT = /^[A-Z]{3}$/

export interface Params {
    from: string
    to: string
}

export interface Output {
    rate: number
    fetchedAt: Date
}

export const normalizeCurrency = (code: string): string => {
    const currency = String(code ?? '').trim().toUpperCase()

    if (!CURRENCY_FORMAT.test(currency)) throw new Error(`[Exchange rates] "${code}" is not a currency code`)

    return currency
}

export class GetExchangeRateUseCase {
    private readonly logger = new Logger()

    constructor (
        private readonly repository = new ExchangeRateRepository(),
        private readonly providers: RateProvider[] = RATE_PROVIDERS,
    ) {}

    async execute (params: Params): Promise<Output> {
        const from = normalizeCurrency(params.from)
        const to = normalizeCurrency(params.to)

        if (from === to) return { rate: 1, fetchedAt: new Date() }

        const cached = await this.repository.findByPair(from, to)

        if (cached && !cached.isStale(EXCHANGE_RATE_MAX_AGE_MS)) return { rate: cached.rate, fetchedAt: cached.fetchedAt }

        const failures: Record<string, string> = {}

        for (const provider of this.providers) {
            try {
                const rate = await provider.rate(from, to)

                if (!Number.isFinite(rate) || rate <= 0) throw new Error('No rate for the pair')

                const fresh = ExchangeRate.fromJSON({ from, to, rate, source: provider.source, fetchedAt: new Date() })
                await this.repository.save(fresh)

                return { rate, fetchedAt: fresh.fetchedAt }
            } catch (error: any) {
                failures[provider.source] = error?.message ?? String(error)
                this.logger.warn({ from, to, provider: provider.source, error: failures[provider.source] }, '[Exchange rates] A provider could not give the rate')
            }
        }

        const failure = new ExchangeRateError(from, to, failures)
        await reportError(failure.message, { source: 'openloops', error: failure, from, to, failures, stale: Boolean(cached) })

        if (cached) return { rate: cached.rate, fetchedAt: cached.fetchedAt }

        throw failure
    }
}
