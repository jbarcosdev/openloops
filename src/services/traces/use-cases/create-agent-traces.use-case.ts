import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { AgentTraceRepository } from '../repositories'
import { AgentTraceEntry, AgentTraceEntryProps } from '../entities'

export interface Params extends BaseUseCaseParams {
	payload?: AgentTraceEntryProps[]
}

export type Output = { insertedCount: number }

export class CreateAgentTracesUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly agentTraceRepository = new AgentTraceRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { payload, currentUser } = params

		const entries = (payload ?? []).map(props => AgentTraceEntry.fromJSON({ ...props }))

		const insertedCount = await this.agentTraceRepository.createMany(entries, params.scope ?? Scope.canEdit(currentUser)) ?? 0

		return { insertedCount }
	}
}
