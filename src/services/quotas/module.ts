import { CheckQuotasUseCase, Params as CParams, Output as COutput } from './use-cases/check-quotas.use-case'
import { GetQuotaStatusesUseCase, Params, Output } from './use-cases/get-quota-statuses.use-case'

export async function getQuotaStatuses (props: Params): Promise<Output> {
    return new GetQuotaStatusesUseCase().execute(props)
}

export async function checkQuotas (props: CParams): Promise<COutput> {
    return new CheckQuotasUseCase().execute(props)
}
