import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ChatRepository } from '@services/chats/repositories/chat.repository'
import { ForkRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
    parentChatId: string
}

export type Output = { forks: number, chats: number }

export class DeleteChatForksUseCase extends BaseUseCase<Params, Output> {
    constructor (
        private readonly forkRepository = new ForkRepository(),
        private readonly chatRepository = new ChatRepository(),
    ) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const now = new Date()

        return {
            forks: await this.forkRepository.softDeleteByParent(params.parentChatId, now, params.scope ?? Scope.system('Delete the forks of a chat that its owner deleted')),
            chats: await this.chatRepository.softDeleteChildren(params.parentChatId, now),
        }
    }
}
