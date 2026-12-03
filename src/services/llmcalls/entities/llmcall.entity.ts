import { ObjectId } from 'nanosaas/db'
import type { AssistantMessage } from '@earendil-works/pi-ai'
import { BaseEntity, BaseEntityProps } from 'nanosaas/common'

export interface LLMCallProps extends BaseEntityProps {
	origin?: string
	answerId?: string | ObjectId
	sessionId?: string | ObjectId
	costInUsd?: number
	response?: AssistantMessage
	spendOrganizationId?: string | ObjectId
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
		}
	}

	setResponse (response: AssistantMessage) {
		this.response = response
	}

	setOrigin (origin: string) {
		this.origin = origin
	}
}
