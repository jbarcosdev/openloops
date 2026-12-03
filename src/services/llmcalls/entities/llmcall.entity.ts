import { ObjectId } from 'nanosaas/db'
import type { AssistantMessage } from '@earendil-works/pi-ai'
import { BaseEntity, BaseEntityProps } from 'nanosaas/common'

export enum LLMCallStatus {
	COMPLETED = 'completed',
	FAILED = 'failed',
}

export interface LLMCallProps extends BaseEntityProps {
	origin?: string
	answerId?: string | ObjectId
	sessionId?: string | ObjectId
	costInUsd?: number
	response?: AssistantMessage
	spendOrganizationId?: string | ObjectId
	taskId?: string | ObjectId
	turn?: number
	iteration?: number
	status?: LLMCallStatus
	error?: string
	durationMs?: number
}

export class LLMCall extends BaseEntity {
	static fromJSON (props: LLMCallProps) {
		return new LLMCall(
			props,
			props.origin || undefined,
			BaseEntity.toObjectId(props.answerId),
			BaseEntity.toObjectId(props.sessionId),
			props.costInUsd ? Number(props.costInUsd) : undefined,
			props.response || undefined,
			BaseEntity.toObjectId(props.spendOrganizationId),
			BaseEntity.toObjectId(props.taskId),
			props.turn,
			props.iteration,
			props.status,
			props.error,
			props.durationMs,
		)
	}

	constructor (
		private readonly props: LLMCallProps,
		public origin?: string,
		public answerId?: ObjectId,
		public sessionId?: ObjectId,
		public costInUsd?: number,
		public response?: AssistantMessage,
		public spendOrganizationId?: ObjectId,
		public taskId?: ObjectId,
		public turn?: number,
		public iteration?: number,
		public status?: LLMCallStatus,
		public error?: string,
		public durationMs?: number,
	) {
		super(props)
	}

	toJSON (): LLMCallProps {
		return {
			...super.toJSON(),
			origin: this.origin,
			answerId: this.answerId,
			sessionId: this.sessionId,
			costInUsd: this.costInUsd,
			response: this.response,
			spendOrganizationId: this.spendOrganizationId,
			taskId: this.taskId,
			turn: this.turn,
			iteration: this.iteration,
			status: this.status,
			error: this.error,
			durationMs: this.durationMs,
		}
	}

	setResponse (response: AssistantMessage) {
		this.response = response
	}

	setOrigin (origin: string) {
		this.origin = origin
	}
}
