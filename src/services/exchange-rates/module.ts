import { ConvertCurrencyUseCase, Params as CParams, Output as COutput } from './use-cases/convert-currency.use-case'
import { GetExchangeRateUseCase, Params as GParams, Output as GOutput } from './use-cases/get-exchange-rate.use-case'

export async function getExchangeRate (props: GParams): Promise<GOutput> {
    return new GetExchangeRateUseCase().execute(props)
}

export async function convertCurrency (props: CParams): Promise<COutput> {
    return new ConvertCurrencyUseCase().execute(props)
}
