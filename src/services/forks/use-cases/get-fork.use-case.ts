import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ForkProps } from '../entities'
import { ForkRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
    id: string
}

export type Output = ForkProps | null

export class GetForkUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly forkRepository = new ForkRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        return await this.forkRepository.findById(params.id, params.scope ?? Scope.canView(params.actor))
    }
}
