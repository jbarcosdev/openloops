import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { QueryOptions, Scope } from 'nanosaas/db'
import { ForkProps, ForkStatus } from '../entities'
import { ForkRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
    parentChatId: string
    status?: ForkStatus[]
    groupId?: string
    options?: QueryOptions
}

export type Output = ForkProps[]

export class ListForksUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly forkRepository = new ForkRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { parentChatId, status, groupId, options, actor } = params

        return await this.forkRepository.findByParent(parentChatId, { status, groupId }, params.scope ?? Scope.canView(actor), options)
    }
}
