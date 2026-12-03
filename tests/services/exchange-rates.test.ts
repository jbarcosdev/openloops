import { setMongoDBClientProvider } from 'nanosaas/db'
import { ExchangeRateSource } from '@services/exchange-rates/entities'
import { ExchangeRateError } from '@services/exchange-rates/exchange-rate-error'
import { RateProvider } from '@services/exchange-rates/providers'
import { ExchangeRateRepository } from '@services/exchange-rates/repositories'
import { ConvertCurrencyUseCase } from '@services/exchange-rates/use-cases/convert-currency.use-case'
import { EXCHANGE_RATE_MAX_AGE_MS, GetExchangeRateUseCase } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' }, reportError: jest.fn(async () => {}) }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)

const provider = (source: ExchangeRateSource, rate: () => Promise<number>): RateProvider => ({ source, rate: jest.fn(rate) })

describe('exchange rates', () => {
    const down = () => provider(ExchangeRateSource.COINBASE, async () => { throw new Error('down') })
    const working = (value = 4000) => provider(ExchangeRateSource.EXCHANGE_RATE_API, async () => value)
    const use = (...providers: RateProvider[]) => new GetExchangeRateUseCase(new ExchangeRateRepository(), providers)
    const age = () => {
        for (const doc of fakeMongo.collection('exchange_rates').docs) doc.fetchedAt = new Date(Date.now() - EXCHANGE_RATE_MAX_AGE_MS - 1)
    }

    beforeEach(() => fakeMongo.reset())

    it('asks the next provider when one fails and keeps one document per pair', async () => {
        const first = down()
        const second = working()

        expect((await use(first, second).execute({ from: 'usd', to: 'cop' })).rate).toBe(4000)
        expect((await use(first, second).execute({ from: 'USD', to: 'COP' })).rate).toBe(4000)
        expect(second.rate).toHaveBeenCalledTimes(1)
        expect(fakeMongo.collection('exchange_rates').docs).toHaveLength(1)
    })

    it('refreshes a stale rate over the same document', async () => {
        await use(working()).execute({ from: 'USD', to: 'COP' })
        age()

        expect((await use(working(4100)).execute({ from: 'USD', to: 'COP' })).rate).toBe(4100)
        expect(fakeMongo.collection('exchange_rates').docs).toHaveLength(1)
    })

    it('falls back to the last known rate when every provider fails', async () => {
        await use(working()).execute({ from: 'USD', to: 'COP' })
        age()

        expect((await use(down()).execute({ from: 'USD', to: 'COP' })).rate).toBe(4000)
    })

    it('fails when there is no rate at all', async () => {
        await expect(use(down(), working(0)).execute({ from: 'USD', to: 'COP' })).rejects.toBeInstanceOf(ExchangeRateError)
    })

    it('converts through dollars and leaves the same currency alone', async () => {
        const providers = working()
        const convert = new ConvertCurrencyUseCase(use(providers))

        expect((await convert.execute({ from: 'COP', to: 'USD', amount: 10000 })).value).toBe(2.5)
        expect((await convert.execute({ from: 'USD', to: 'USD', amount: 3 })).value).toBe(3)
        expect(providers.rate).toHaveBeenCalledWith('USD', 'COP')
    })
})
