import { ConvertCurrencyUseCase } from '@services/exchange-rates/use-cases/convert-currency.use-case'
import { BASE_CURRENCY } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { SpendRepository } from '../repositories/spend.repository'
import { ResourceDefinition } from './resource'

export const SPENDING_QUOTA_REACHED = 'SPENDING_QUOTA_REACHED'

// Money spent in model calls, compared in US dollars, which is what the providers charge
export const spending: ResourceDefinition = {
    windowed: true,
    currency: true,
    code: SPENDING_QUOTA_REACHED,
    userMessage: () => 'The spending quota has been reached.',
    rateOf: async limit => (await new ConvertCurrencyUseCase().execute({ from: limit.currency!, to: BASE_CURRENCY, amount: 1 })).value,
    used: async (counted, { from, to }) => new SpendRepository().total({ ...counted, from: from!, to }),
}
