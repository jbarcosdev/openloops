import { BaseUseCase, ErrorMessage, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { limitKey, Quota, QuotaLimit, QuotaProps } from '../../entities'
import { QuotaRepository, QuotaWindowRepository } from '../../repositories'
import { RESOURCES } from '../../resources'
import { AdminParams } from '../admin-params'
import { cleanQuota, QuotaInput } from '../quota-input'
import { QUOTA_EXISTS } from './create-quota.use-case'

export interface Params extends AdminParams {
    id?: string
    payload?: QuotaInput
}

export type Output = QuotaProps

// The windows that are no longer the same, so they start again
const changedWindows = (before: Quota, after: Quota): string[] => {
    const idOf = (limit: QuotaLimit) => `${limitKey(limit)}|${limit.window?.expiresInDays ?? ''}`
    const kept = new Set(after.limits.map(idOf))

    return before.limits.filter(limit => limit.window && !kept.has(idOf(limit))).map(limitKey)
}

export class UpdateQuotaUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new QuotaRepository(),
        private readonly windows = new QuotaWindowRepository(),
    ) {
        super()
    }

    // What is not sent stays as it is, and the limits are replaced as a whole
    async execute (params: Params): Promise<Output> {
        const scope = params.scope ?? Scope.asAdmin(params.actor)
        const found = await this.repository.findById(params.id!, scope)

        if (!found) return this.throwHttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

        const current = Quota.fromJSON(found)
        const clean = cleanQuota({ ...current.toJSON(), ...params.payload }, message => this.throwHttpError({ statusCode: 400, errorMessage: message }))
        const quota = Quota.fromJSON({ ...current.toJSON(), ...clean })
        const moved = quota.mode !== current.mode || JSON.stringify(quota.target) !== JSON.stringify(current.target)

        if (moved && (await this.repository.findByTarget(quota)).some(item => String(item._id) !== params.id)) this.throwHttpError({ statusCode: HttpStatus.CONFLICT, errorMessage: QUOTA_EXISTS })
        for (const limit of quota.limits) await RESOURCES[limit.resource].rateOf(limit)

        await this.repository.update(quota, scope)
        await this.windows.forget(params.id!, changedWindows(current, quota))

        return quota.toJSON()
    }
}
