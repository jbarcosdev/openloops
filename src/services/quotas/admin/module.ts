import { CreateSpendingQuotaUseCase, Params as CParams, Output as COutput } from './use-cases/create-spending-quota.use-case'
import { UpdateSpendingQuotaUseCase, Params as UParams, Output as UOutput } from './use-cases/update-spending-quota.use-case'
import { DeleteSpendingQuotaUseCase, Params as DParams, Output as DOutput } from './use-cases/delete-spending-quota.use-case'
import { GetSpendingQuotaByIdUseCase, Params as GParams, Output as GOutput } from './use-cases/get-spending-quota-by-id.use-case'
import { ListSpendingQuotasUseCase, Params as LParams, Output as LOutput } from './use-cases/list-spending-quotas.use-case'

export async function createSpendingQuota (props: CParams): Promise<COutput> {
    return new CreateSpendingQuotaUseCase().execute(props)
}

export async function updateSpendingQuota (props: UParams): Promise<UOutput> {
    return new UpdateSpendingQuotaUseCase().execute(props)
}

export async function deleteSpendingQuota (props: DParams): Promise<DOutput> {
    return new DeleteSpendingQuotaUseCase().execute(props)
}

export async function getSpendingQuotaById (props: GParams): Promise<GOutput> {
    return new GetSpendingQuotaByIdUseCase().execute(props)
}

export async function listSpendingQuotas (props: LParams): Promise<LOutput> {
    return new ListSpendingQuotasUseCase().execute(props)
}
