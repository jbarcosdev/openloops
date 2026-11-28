import { QueryOptions, Scope } from 'nanosaas/db'
import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { WorkspaceItemRepository } from '../repositories'
import { WorkspaceItemProps, WorkspaceItemKind } from '../entities'

const DEFAULT_LIMIT = 50

export interface Params extends BaseUseCaseParams {
	chatId: string
	taskId?: string
	kind?: WorkspaceItemKind
	options?: QueryOptions
}

export interface Output {
	items: WorkspaceItemProps[]
	hasMore: boolean
}

export class ListWorkspaceItemsUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly workspaceItemRepository = new WorkspaceItemRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { chatId, taskId, kind, options, actor } = params

		if (!chatId) throw new Error('chatId is required')
		if (!actor) this.throwError403()

		const where = {
			ownerId: BaseEntity.toObjectId(actor?.userId),
			chatId: BaseEntity.toObjectId(chatId),
			...(taskId ? { taskId: BaseEntity.toObjectId(taskId) } : {}),
			...(kind ? { kind } : {}),
		}

		const result = await this.workspaceItemRepository.findManyPaginated(
			where,
			params.scope ?? Scope.canView(actor),
			{ content: 0 },
			{ limit: DEFAULT_LIMIT, sortBy: { _id: -1 }, ...options },
		)

		return { items: result?.items ?? [], hasMore: result?.hasMore ?? false }
	}
}
