import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { AgentTaskRepository } from '../repositories'
import { AgentTaskProps } from '../entities'

export interface Params extends BaseUseCaseParams {
	id: string
}

export type Output = AgentTaskProps | null

export class GetAgentTaskByIdUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly agentTaskRepository = new AgentTaskRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { id, currentUser } = params
		const data = await this.agentTaskRepository.findById(id, params.scope ?? Scope.canView(currentUser)) ?? null

		return data
	}
}
