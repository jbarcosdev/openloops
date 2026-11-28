import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { LLMCall, LLMCallProps } from '../entities'
import { LLMCallRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
	payload?: LLMCallProps
}

export type Output = LLMCallProps

export class CreateLLMCallUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly llmCallRepository = new LLMCallRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { payload, currentUser } = params

		const llmCall = LLMCall.fromJSON({ ...payload })

		const result = await this.llmCallRepository.create(llmCall, params.scope ?? Scope.canEdit(currentUser))

		return llmCall.toJSON()
	}
}
