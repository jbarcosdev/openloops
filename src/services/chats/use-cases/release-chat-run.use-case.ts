import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ChatRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
	id: string
	holder: string
}

export type Output = void

export class ReleaseChatRunUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly chatRepository = new ChatRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { id, holder, actor } = params

		await this.chatRepository.releaseRun({ id, holder }, params.scope ?? Scope.canEdit(actor))
	}
}
