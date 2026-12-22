import { ObjectId, QueryOptions, QueryParams, Scope } from 'nanosaas/db'
import { escapeRegex } from '@common/helpers'
import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { ChatRepository } from '../repositories'
import { ChatProps, ExecutionMode } from '../entities'

export interface Params extends BaseUseCaseParams {
	filters?: Partial<ChatProps>
	executionMode?: ExecutionMode
	includeForks?: boolean
	search?: string
	select?: QueryParams<ChatProps>['select']
	options?: QueryOptions
}

export interface Output {
	items: ChatProps[]
	hasMore: boolean
}

export class ListChatsByUserUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly chatRepository = new ChatRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { options, executionMode, includeForks, search, select, actor } = params
		const { page = 1, limit: pageSize = 10 } = options || {}

		const term = escapeRegex(search?.trim())

		const result = await this.chatRepository._.findManyPaginated({
			scope: params.scope ?? Scope.canView(actor),
			where: { 
				ownerId: new ObjectId(actor?.userId),
				...(includeForks ? {} : { parentChatId: null as any }),
				...(executionMode === 'autonomous' ? { 'settings.executionMode': 'autonomous' } : {}),
				...(executionMode === 'interactive' ? { 'settings.executionMode': { $ne: 'autonomous' } } : {}),
				...(term ? { $or: [{ title: { $regex: term, $options: 'i' } }, { 'messages.content': { $regex: term, $options: 'i' } }] } : {}),
			},
			...(select ? { select } : {}),
			options: { page, limit: pageSize, sortBy: { updatedAt: -1 } },
		})

		return { items: result?.items ?? [], hasMore: result?.hasMore ?? false }
	}
}
