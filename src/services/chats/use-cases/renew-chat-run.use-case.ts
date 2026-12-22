import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ChatRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
	id: string
	holder: string
	leaseMs: number
	now?: Date
}

export type Output = boolean

export class RenewChatRunUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly chatRepository = new ChatRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { id, holder, leaseMs, now, actor } = params

		return await this.chatRepository.renewRun({ id, holder, leaseMs, now: now ?? new Date() }, params.scope ?? Scope.canEdit(actor))
	}
}
