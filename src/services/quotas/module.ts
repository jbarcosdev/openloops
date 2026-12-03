import { CheckSpendingQuotasUseCase } from './use-cases/check-spending-quotas.use-case'
import { GetSpendingQuotaStatusesUseCase, Params, Output } from './use-cases/get-spending-quota-statuses.use-case'

export async function getSpendingQuotaStatuses (props: Params): Promise<Output> {
    return new GetSpendingQuotaStatusesUseCase().execute(props)
}

export async function checkSpendingQuotas (props: Params): Promise<Output> {
    return new CheckSpendingQuotasUseCase().execute(props)
}
