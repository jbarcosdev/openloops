import { BaseUseCase, ErrorMessage, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { SpendingLimit, SpendingLimitProps } from '../../entities'
import { LimitWindowRepository, SpendingLimitRepository } from '../../repositories'
import { LimitMeter } from '../../utils/measure-limit'
import { AdminParams } from '../admin-params'
import { cleanSpendingLimit, SpendingLimitInput } from '../limit-input'

export interface Params extends AdminParams {
    id?: string
    payload?: SpendingLimitInput
}

export type Output = SpendingLimitProps

export class UpdateSpendingLimitUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly repository = new SpendingLimitRepository(),
        private readonly windows = new LimitWindowRepository(),
        private readonly meter = new LimitMeter(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const scope = params.scope ?? Scope.asAdmin(params.actor)
        const found = await this.repository.findById(params.id!, scope)

        if (!found) return this.throwHttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

        const clean = cleanSpendingLimit({ ...found, ...params.payload }, message => this.throwHttpError({ statusCode: 400, errorMessage: message }))
        const limit = SpendingLimit.fromJSON({ ...found, ...clean })
        const restarted = JSON.stringify(clean.window) !== JSON.stringify(found.window)

        await this.meter.toBase(limit)
        await this.repository.update(limit, scope)
        if (restarted) await this.windows.deleteByLimit(params.id!)

        return limit.toJSON()
    }
}
