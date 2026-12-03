import { ExchangeRateSource } from '../entities'
import { fetchJson, RateProvider } from './rate-provider'

export const exchangeRateApiProvider: RateProvider = {
    source: ExchangeRateSource.EXCHANGE_RATE_API,
    async rate (from: string, to: string): Promise<number> {
        const body = await fetchJson(`https://open.er-api.com/v6/latest/${from}`)

        return Number(body?.rates?.[to])
    },
}
