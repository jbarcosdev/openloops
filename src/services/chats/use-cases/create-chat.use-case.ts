import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ChatRepository } from '../repositories'
import { Chat, ChatProps } from '../entities'

export interface Params extends BaseUseCaseParams {
	payload?: ChatProps
	organizationId?: string
}

export type Output = ChatProps

export class CreateChatUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly chatRepository = new ChatRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { payload, actor } = params

		const chat = Chat.fromJSON({ ...payload, organizationId: params.organizationId })

		const result = await this.chatRepository.create(chat, params.scope ?? Scope.canEdit(actor))

		return result.toJSON()
	}
}
