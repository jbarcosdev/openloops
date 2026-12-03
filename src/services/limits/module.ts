import { CheckSpendingLimitsUseCase } from './use-cases/check-spending-limits.use-case'
import { GetSpendingLimitStatusesUseCase, Params, Output } from './use-cases/get-spending-limit-statuses.use-case'

export async function getSpendingLimitStatuses (props: Params): Promise<Output> {
    return new GetSpendingLimitStatusesUseCase().execute(props)
}

export async function checkSpendingLimits (props: Params): Promise<Output> {
    return new CheckSpendingLimitsUseCase().execute(props)
}
