import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ChatRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
	id: string
	organizationId: string
}

export type Output = void

export class SetChatOrganizationUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly chatRepository = new ChatRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { id, organizationId, actor } = params

		const chat = await this.chatRepository.findById(id, params.scope ?? Scope.canEdit(actor), { _id: 1, organizationId: 1 } as any)

		if (!chat) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })
		if (chat.organizationId) return

		await this.chatRepository.setOrganization(id, organizationId)
	}
}
