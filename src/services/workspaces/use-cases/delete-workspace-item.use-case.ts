import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { WorkspaceItemRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
	chatId: string
	name: string
	taskId?: string
}

export type Output = { deletedCount: number }

export class DeleteWorkspaceItemUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly workspaceItemRepository = new WorkspaceItemRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { chatId, name, taskId, actor } = params

		if (!chatId || !name) throw new Error('chatId and name are required')
		if (!actor) this.throwError403()

		const scope = params.scope ?? Scope.canManage(actor)

		const existing = await this.workspaceItemRepository.findByName(
			{
				ownerId: BaseEntity.toObjectId(actor?.userId),
				chatId: BaseEntity.toObjectId(chatId)!,
				taskId: BaseEntity.toObjectId(taskId),
				name,
			},
			scope,
			{ _id: 1 },
		)

		if (!existing?._id) return { deletedCount: 0 }

		const deletedCount = await this.workspaceItemRepository.deleteById(existing._id.toString(), scope)

		return { deletedCount: deletedCount ?? 0 }
	}
}
