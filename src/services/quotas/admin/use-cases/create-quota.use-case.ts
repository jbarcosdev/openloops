import { BaseUseCase, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { Quota, QuotaProps } from '../../entities'
import { QuotaRepository } from '../../repositories'
import { RESOURCES } from '../../resources'
import { AdminParams } from '../admin-params'
import { cleanQuota, QuotaInput } from '../quota-input'

const DUPLICATE_KEY = 11000

export const QUOTA_EXISTS = 'There is already a quota for these people: add the limit to it'

export interface Params extends AdminParams {
    payload?: QuotaInput
}

export type Output = QuotaProps

export class CreateQuotaUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly repository = new QuotaRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const scope = params.scope ?? Scope.asAdmin(params.actor)
        const quota = Quota.fromJSON(cleanQuota(params.payload ?? {}, message => this.throwHttpError({ statusCode: 400, errorMessage: message })))

        if ((await this.repository.findByTarget(quota)).length) this.throwHttpError({ statusCode: HttpStatus.CONFLICT, errorMessage: QUOTA_EXISTS })
        // A currency without a rate is refused now and not in the middle of a run
        for (const limit of quota.limits) await RESOURCES[limit.resource].rateOf(limit)

        try {
            await this.repository.create(quota, scope)
        } catch (error: any) {
            if (error?.code !== DUPLICATE_KEY) throw error

            this.throwHttpError({ statusCode: HttpStatus.CONFLICT, errorMessage: QUOTA_EXISTS })
        }

        return quota.toJSON()
    }
}
