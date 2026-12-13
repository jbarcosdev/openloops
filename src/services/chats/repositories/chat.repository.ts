import { entityPatch, getDatabaseName } from 'nanosaas/common'
import { MongoRepository, QueryOptions, QueryParams, Scope } from 'nanosaas/db'
import { Chat, ChatProps } from '../entities'

export class ChatRepository {
	public readonly _ = new MongoRepository<ChatProps>({
		database: getDatabaseName,
		collection: 'chats',
		scoped: true,
		organizationContext: true,
	})

	public async create (chat: Chat, scope: Scope): Promise<Chat> {
		const { _id, ownerId, createdAt, createdBy } = await this._.createOne({ payload: chat.toJSON(), scope })
		Object.assign(chat, { _id, ownerId, createdAt, createdBy })
		if (chat.organizationId) await this.setOrganization(String(_id), String(chat.organizationId))
		return chat
	}

	public async setOrganization (id: string, organizationId: string): Promise<void> {
		await this._.patchOne({
			scope: Scope.system('Remember the organization in which a chat is held, which the owner of the chat cannot write'),
			where: { _id: this._.parseId(id), organizationId: null } as any,
			set: { organizationId: this._.parseId(organizationId) },
		})
	}

	public async update (chat: Chat, scope: Scope): Promise<ChatProps | null> {
		return await this._.patchOne({ scope, where: { _id: chat._id }, ...entityPatch(chat) })
	}

	public async findById (id: string, scope: Scope, select?: QueryParams<ChatProps>['select']): Promise<ChatProps | null> {
		return await this._.findOne({ scope, where: { _id: this._.parseId(id) }, select })
	}

	public async softDeleteById (id: string, scope: Scope): Promise<ChatProps | null> {
		return await this._.softDelete({ scope, where: { _id: this._.parseId(id) } })
	}

	public async deleteById (id: string, scope: Scope): Promise<number> {
		return await this._.deleteOne({ scope, where: { _id: this._.parseId(id) } })
	}

	public async findForSearch (where: Record<string, unknown>, limit: number, scope: Scope): Promise<ChatProps[]> {
		return await this._.findMany({ scope, where: where as any, select: { title: 1, messages: 1, organizationId: 1 } as any, options: { limit, sortBy: { updatedAt: -1 } } })
	}

	public async findByProps (where: ChatProps, options: QueryOptions, scope: Scope): Promise<{ items: ChatProps[], hasMore: boolean }> {
		return await this._.findManyPaginated({ scope, where, options })
	}
}
