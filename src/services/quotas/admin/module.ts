import { CreateQuotaUseCase, Params as CParams, Output as COutput } from './use-cases/create-quota.use-case'
import { UpdateQuotaUseCase, Params as UParams, Output as UOutput } from './use-cases/update-quota.use-case'
import { DeleteQuotaUseCase, Params as DParams, Output as DOutput } from './use-cases/delete-quota.use-case'
import { GetQuotaByIdUseCase, Params as GParams, Output as GOutput } from './use-cases/get-quota-by-id.use-case'
import { ListQuotasUseCase, Params as LParams, Output as LOutput } from './use-cases/list-quotas.use-case'

export async function createQuota (props: CParams): Promise<COutput> {
    return new CreateQuotaUseCase().execute(props)
}

export async function updateQuota (props: UParams): Promise<UOutput> {
    return new UpdateQuotaUseCase().execute(props)
}

export async function deleteQuota (props: DParams): Promise<DOutput> {
    return new DeleteQuotaUseCase().execute(props)
}

export async function getQuotaById (props: GParams): Promise<GOutput> {
    return new GetQuotaByIdUseCase().execute(props)
}

export async function listQuotas (props: LParams): Promise<LOutput> {
    return new ListQuotasUseCase().execute(props)
}
