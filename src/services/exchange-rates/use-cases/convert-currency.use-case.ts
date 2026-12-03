import { BASE_CURRENCY, GetExchangeRateUseCase, normalizeCurrency } from './get-exchange-rate.use-case'

export interface Params {
    from: string
    to: string
    amount: number
}

export interface Output {
    value: number
    rate: number
}

export class ConvertCurrencyUseCase {
    constructor (private readonly getRate = new GetExchangeRateUseCase()) {}

    async execute (params: Params): Promise<Output> {
        const from = normalizeCurrency(params.from)
        const to = normalizeCurrency(params.to)

        if (from === to) return { value: params.amount, rate: 1 }

        if (from === BASE_CURRENCY) {
            const { rate } = await this.getRate.execute({ from, to })

            return { value: params.amount * rate, rate }
        }

        const inBase = params.amount / (await this.getRate.execute({ from: BASE_CURRENCY, to: from })).rate

        if (to === BASE_CURRENCY) return { value: inBase, rate: params.amount ? inBase / params.amount : 0 }

        const value = inBase * (await this.getRate.execute({ from: BASE_CURRENCY, to })).rate

        return { value, rate: params.amount ? value / params.amount : 0 }
    }
}
