import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { LLMCall, LLMCallProps } from '../entities'
import { LLMCallRepository } from '../repositories'
import { spendOrganization } from '../utils/spend-attribution'

export interface Params extends BaseUseCaseParams {
	payload?: LLMCallProps
}

export type Output = LLMCallProps

export class CreateLLMCallUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly llmCallRepository = new LLMCallRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { payload, actor } = params

		const llmCall = LLMCall.fromJSON({ ...payload, spendOrganizationId: spendOrganization() })

		const result = await this.llmCallRepository.create(llmCall, params.scope ?? Scope.canEdit(actor))

		return llmCall.toJSON()
	}
}
