import { ObjectId, QueryOptions, Scope } from 'nanosaas/db'
import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { AutomationRunProps, AutomationRunStatus } from '../entities'
import { AutomationRepository, AutomationRunRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
	status?: AutomationRunStatus
	options?: QueryOptions
}

export interface Output {
	items: AutomationRunProps[]
	hasMore: boolean
}

export class ListAutomationRunsByUserUseCase extends BaseUseCase<Params, Output> {
	constructor (
		private readonly automationRunRepository = new AutomationRunRepository(),
		private readonly automationRepository = new AutomationRepository(),
	) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { status, options, actor } = params

		if (!actor?.userId) throw new Error('actor is required to list the runs of the automations')

		const { page = 1, limit = 10, sortBy = { createdAt: -1 } } = options || {}
		const scope = params.scope ?? Scope.canView(actor)
		const automations = actor.activeOrganizationId ? await this.automationRepository._.findAll({ scope, where: { ownerId: new ObjectId(actor.userId) }, select: { _id: 1 } }) : undefined
		const result = await this.automationRunRepository._.findManyPaginated({
			scope,
			where: { ownerId: new ObjectId(actor.userId), ...(status ? { status } : {}), ...(automations ? { automationId: { $in: automations.map(automation => automation._id) } } : {}) } as any,
			options: { page, limit, sortBy },
		})

		return { items: result?.items ?? [], hasMore: result?.hasMore ?? false }
	}
}
