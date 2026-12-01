import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { Automation, AutomationPayload, AutomationProps } from '../entities'
import { AutomationRepository } from '../repositories'
import { readAutomationFields, assertModel } from '../utils/automation-fields'

export interface Params extends BaseUseCaseParams {
	payload?: AutomationPayload
	organizationId?: string
}

export type Output = AutomationProps

export class CreateAutomationUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly automationRepository = new AutomationRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { payload, actor } = params

		if (!actor?.userId) throw new Error('actor is required to create an automation')

		const fields = readAutomationFields(payload as Record<string, any>, { complete: true })
		assertModel(fields.modelProvider, fields.modelName)

		const automation = Automation.fromJSON({
			name: fields.name,
			instructions: fields.instructions,
			triggers: fields.triggers,
			eventTokenVersion: 1,
			modelProvider: fields.modelProvider ?? undefined,
			modelName: fields.modelName ?? undefined,
			organizationId: params.organizationId ?? actor.activeOrganizationId,
		})

		automation.scheduleNextRun()

		const schedule = automation.triggers?.schedule
		if (schedule?.enabled && !schedule.nextRunAt) throw new Error('The date of the recurrence has already passed')

		await this.automationRepository.create(automation, params.scope ?? Scope.canEdit(actor))

		return automation.toJSON()
	}
}
