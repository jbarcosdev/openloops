import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ForkRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
    parentChatId: string
    forkIds?: string[]
    groupId?: string
}

export type Output = { cancelled: number }

export class CancelForksUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly forkRepository = new ForkRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { parentChatId, forkIds, groupId, actor } = params

        if (!actor) this.throwError403()
        if (!forkIds?.length && !groupId) throw new Error('forkIds or groupId is required to cancel forks')

        return { cancelled: await this.forkRepository.cancel(parentChatId, { ids: forkIds?.length ? forkIds : undefined, groupId }, new Date(), params.scope ?? Scope.canEdit(actor)) }
    }
}
