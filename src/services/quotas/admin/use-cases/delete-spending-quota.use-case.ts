import { BaseUseCase, ErrorMessage, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { QuotaWindowRepository, SpendingQuotaRepository } from '../../repositories'
import { AdminParams } from '../admin-params'

export interface Params extends AdminParams {
    id?: string
}

export type Output = void

export class DeleteSpendingQuotaUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new SpendingQuotaRepository(),
        private readonly windows = new QuotaWindowRepository(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const deleted = await this.repository.deleteById(params.id!, params.scope ?? Scope.asAdmin(params.actor))

        if (!deleted) this.throwHttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

        await this.windows.deleteByQuota(params.id!)
    }
}
