import { ExchangeRateSource } from '../entities'
import { fetchJson, RateProvider } from './rate-provider'

export const coinbaseProvider: RateProvider = {
    source: ExchangeRateSource.COINBASE,
    async rate (from: string, to: string): Promise<number> {
        const body = await fetchJson(`https://api.coinbase.com/v2/prices/${from}-${to}/spot`)

        return Number(body?.data?.amount)
    },
}
