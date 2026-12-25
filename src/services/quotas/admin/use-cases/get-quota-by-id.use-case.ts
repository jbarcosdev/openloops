import { BaseUseCase, ErrorMessage, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { Quota, QuotaMode, QuotaProps } from '../../entities'
import { QuotaRepository } from '../../repositories'
import { QuotaStatus } from '../../quota-status'
import { QuotaMeter } from '../../utils/measure-quota'
import { AdminParams } from '../admin-params'

export interface Params extends AdminParams {
    id?: string
}

export type Output = QuotaProps & { statuses?: QuotaStatus[] }

export class GetQuotaByIdUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new QuotaRepository(),
        private readonly meter = new QuotaMeter(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const found = await this.repository.findById(params.id!, params.scope ?? Scope.asAdmin(params.actor))

        if (!found) return this.throwHttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

        const quota = Quota.fromJSON(found)
        if (quota.mode !== QuotaMode.SHARED) return quota.toJSON()

        const measured = await this.meter.measure(quota.limits.map(limit => ({ quota, limit })), { timezone: 'UTC', now: new Date() })

        return { ...quota.toJSON(), statuses: measured.map(item => item.status) }
    }
}
