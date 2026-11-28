import { ObjectId } from 'mongodb'
import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { LLMCallRepository } from '../repositories'
import { UsageReport, usageReportPipeline, toUsageReport } from '../utils/usage-totals'

export interface Params extends BaseUseCaseParams {
	chatId: string
}

export type Output = UsageReport

export class GetLLMUsageByChatUseCase extends BaseUseCase<Params, Output> {
	constructor (private readonly llmCallRepository = new LLMCallRepository()) {
		super()
	}

	async execute (params: Params): Promise<Output> {
		const { chatId, actor } = params

		if (!actor?.userId) throw new Error('actor is required to get the usage of a chat')
		if (!chatId || !ObjectId.isValid(chatId)) throw new Error('chatId is required and must be a valid id')

		const rows = await this.llmCallRepository._.aggregate(usageReportPipeline({
			ownerId: new ObjectId(actor.userId),
			sessionId: new ObjectId(chatId),
		}) as any[], params.scope ?? Scope.canView(actor))

		return toUsageReport(rows as any[])
	}
}
