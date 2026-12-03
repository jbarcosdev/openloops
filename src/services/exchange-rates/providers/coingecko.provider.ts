import { ExchangeRateSource } from '../entities'
import { fetchJson, RateProvider } from './rate-provider'

const PIVOT = 'bitcoin'

export const coingeckoProvider: RateProvider = {
    source: ExchangeRateSource.COINGECKO,
    async rate (from: string, to: string): Promise<number> {
        const [source, target] = [from.toLowerCase(), to.toLowerCase()]
        const body = await fetchJson(`https://api.coingecko.com/api/v3/simple/price?ids=${PIVOT}&vs_currencies=${source},${target}`)

        return Number(body?.[PIVOT]?.[target]) / Number(body?.[PIVOT]?.[source])
    },
}
