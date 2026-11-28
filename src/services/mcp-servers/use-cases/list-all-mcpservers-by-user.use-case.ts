import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { McpServerRepository } from '../repositories'
import { McpServerProps } from '../entities'

export interface Params extends BaseUseCaseParams {}

export interface Output {
	items: McpServerProps[]
	hasMore: boolean
}

export class ListAllMcpServersByUserUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly mcpServerRepository = new McpServerRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { actor } = params

		if (!actor?.userId) throw new Error('actor is required to list the Mcp Servers')

		const results = await this.mcpServerRepository.findAllByOwner(actor.userId, params.scope ?? Scope.canView(actor))

		return { items: results ?? [], hasMore: false }
	}
}
