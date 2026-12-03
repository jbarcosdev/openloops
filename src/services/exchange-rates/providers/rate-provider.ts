import { ExchangeRateSource } from '../entities'

export const RATE_REQUEST_TIMEOUT_MS = 5000

export interface RateProvider {
    source: ExchangeRateSource
    rate (from: string, to: string): Promise<number>
}

export async function fetchJson (url: string): Promise<any> {
    const response = await fetch(url, { signal: AbortSignal.timeout(RATE_REQUEST_TIMEOUT_MS) })

    if (!response.ok) throw new Error(`The provider answered ${response.status}`)

    return response.json()
}
