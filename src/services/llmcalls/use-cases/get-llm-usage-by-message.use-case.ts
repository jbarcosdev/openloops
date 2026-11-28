import { ObjectId } from 'mongodb'
import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { LLMCallRepository } from '../repositories'
import { UsageReport, usageReportPipeline, toUsageReport } from '../utils/usage-totals'

export interface Params extends BaseUseCaseParams {
	messageId: string
}

export type Output = UsageReport

export class GetLLMUsageByMessageUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly llmCallRepository = new LLMCallRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { messageId, actor } = params

		if (!actor?.userId) throw new Error('actor is required to get the usage of a message')
		if (!messageId || !ObjectId.isValid(messageId)) throw new Error('messageId is required and must be a valid id')

		const rows = await this.llmCallRepository._.aggregate(usageReportPipeline({
			ownerId: new ObjectId(actor.userId),
			answerId: new ObjectId(messageId),
		}) as any[], params.scope ?? Scope.canView(actor))

		return toUsageReport(rows as any[])
	}
}
