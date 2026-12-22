import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ForkStatus } from '../entities'
import { ForkRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
    parentChatId: string
}

export type Output = Record<ForkStatus, number>

export class CountForksUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly forkRepository = new ForkRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const counts = await this.forkRepository.countByStatus(params.parentChatId, params.scope ?? Scope.canView(params.actor))

        return Object.fromEntries(Object.values(ForkStatus).map(status => [status, counts[status] ?? 0])) as Output
    }
}
