import { Scope } from 'nanosaas/db'
import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { ChatRepository } from '../repositories'
import { ChatMessageProps } from '../entities'
import { AgentStateProps } from '@harness/agent-state'

export interface Params extends BaseUseCaseParams {
    id: string
    after?: string
}

export interface ChatChanges {
    cursor?: string
    reset: boolean
    messages: ChatMessageProps[]
    state?: AgentStateProps
    title?: string
}

export type Output = ChatChanges | null

export class GetChatChangesUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly chatRepository = new ChatRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, after, actor } = params
        const chat = await this.chatRepository.findById(id, params.scope ?? Scope.canView(actor), { state: 1, messages: 1, title: 1 } as any)

        if (!chat) return null

        const messages = chat.messages ?? []
        const index = after ? messages.findIndex(message => String(message._id) === after) : -1
        const known = after !== undefined && index >= 0

        return {
            cursor: messages.length ? String(messages[messages.length - 1]._id) : undefined,
            reset: after !== undefined && !known,
            messages: known ? messages.slice(index + 1) : messages,
            state: chat.state,
            title: chat.title,
        }
    }
}
