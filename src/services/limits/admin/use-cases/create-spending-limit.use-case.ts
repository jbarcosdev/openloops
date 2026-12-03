import { BaseUseCase } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { SpendingLimit, SpendingLimitProps } from '../../entities'
import { SpendingLimitRepository } from '../../repositories'
import { LimitMeter } from '../../utils/measure-limit'
import { AdminParams } from '../admin-params'
import { cleanSpendingLimit, SpendingLimitInput } from '../limit-input'

export interface Params extends AdminParams {
    payload?: SpendingLimitInput
}

export type Output = SpendingLimitProps

export class CreateSpendingLimitUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new SpendingLimitRepository(),
        private readonly meter = new LimitMeter(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const scope = params.scope ?? Scope.asAdmin(params.actor)
        const limit = SpendingLimit.fromJSON(cleanSpendingLimit(params.payload ?? {}, message => this.throwHttpError({ statusCode: 400, errorMessage: message })))

        await this.meter.toBase(limit)
        await this.repository.create(limit, scope)

        return limit.toJSON()
    }
}
