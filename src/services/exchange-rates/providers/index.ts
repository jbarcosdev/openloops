import { coinbaseProvider } from './coinbase.provider'
import { coingeckoProvider } from './coingecko.provider'
import { exchangeRateApiProvider } from './exchange-rate-api.provider'
import { RateProvider } from './rate-provider'

export type { RateProvider }

export const RATE_PROVIDERS: RateProvider[] = [coinbaseProvider, exchangeRateApiProvider, coingeckoProvider]
