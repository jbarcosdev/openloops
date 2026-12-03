import { BaseUseCase, ErrorMessage, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { LimitMode, SpendingLimit, SpendingLimitProps } from '../../entities'
import { SpendingLimitRepository } from '../../repositories'
import { SpendingLimitStatus } from '../../spending-limit-status'
import { LimitMeter } from '../../utils/measure-limit'
import { AdminParams } from '../admin-params'

export interface Params extends AdminParams {
    id?: string
}

export type Output = SpendingLimitProps & { status?: SpendingLimitStatus }

export class GetSpendingLimitByIdUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new SpendingLimitRepository(),
        private readonly meter = new LimitMeter(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const found = await this.repository.findById(params.id!, params.scope ?? Scope.asAdmin(params.actor))

        if (!found) return this.throwHttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })
        if (found.mode !== LimitMode.SHARED) return found

        const { status } = await this.meter.measure(SpendingLimit.fromJSON(found), { timezone: 'UTC', now: new Date() })

        return { ...found, status }
    }
}
