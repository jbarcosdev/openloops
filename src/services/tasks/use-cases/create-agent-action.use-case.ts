import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { AgentActionRepository } from '../repositories'
import { AgentAction, AgentActionProps } from '../entities'

export interface Params extends BaseUseCaseParams {
	payload?: AgentActionProps
}

export type Output = AgentActionProps

export class CreateAgentActionUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly agentActionRepository = new AgentActionRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { payload, currentUser } = params

		if (!payload?.taskId || !payload?.chatId) throw new Error('chatId and taskId are required to create an action')

		const action = AgentAction.fromJSON({ ...payload })

		const result = await this.agentActionRepository.create(action, params.scope ?? Scope.canEdit(currentUser))

		return result.toJSON()
	}
}
