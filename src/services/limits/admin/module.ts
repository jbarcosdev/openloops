import { CreateSpendingLimitUseCase, Params as CParams, Output as COutput } from './use-cases/create-spending-limit.use-case'
import { UpdateSpendingLimitUseCase, Params as UParams, Output as UOutput } from './use-cases/update-spending-limit.use-case'
import { DeleteSpendingLimitUseCase, Params as DParams, Output as DOutput } from './use-cases/delete-spending-limit.use-case'
import { GetSpendingLimitByIdUseCase, Params as GParams, Output as GOutput } from './use-cases/get-spending-limit-by-id.use-case'
import { ListSpendingLimitsUseCase, Params as LParams, Output as LOutput } from './use-cases/list-spending-limits.use-case'

export async function createSpendingLimit (props: CParams): Promise<COutput> {
    return new CreateSpendingLimitUseCase().execute(props)
}

export async function updateSpendingLimit (props: UParams): Promise<UOutput> {
    return new UpdateSpendingLimitUseCase().execute(props)
}

export async function deleteSpendingLimit (props: DParams): Promise<DOutput> {
    return new DeleteSpendingLimitUseCase().execute(props)
}

export async function getSpendingLimitById (props: GParams): Promise<GOutput> {
    return new GetSpendingLimitByIdUseCase().execute(props)
}

export async function listSpendingLimits (props: LParams): Promise<LOutput> {
    return new ListSpendingLimitsUseCase().execute(props)
}
