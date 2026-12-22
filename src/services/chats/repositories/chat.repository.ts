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

	public async claimRun (params: { id: string, holder: string, now: Date, leaseMs: number }, scope: Scope): Promise<boolean> {
		const { id, holder, now, leaseMs } = params

		const claimed = await this._.patchOne({
			scope,
			where: { _id: this._.parseId(id), $or: [{ runLock: { $exists: false } }, { runLock: null }, { 'runLock.until': { $lte: now } }, { 'runLock.holder': holder }] } as any,
			set: { runLock: { holder, until: new Date(now.getTime() + leaseMs) } } as any,
		})

		return Boolean(claimed)
	}

	public async renewRun (params: { id: string, holder: string, now: Date, leaseMs: number }, scope: Scope): Promise<boolean> {
		const { id, holder, now, leaseMs } = params

		const renewed = await this._.patchOne({
			scope,
			where: { _id: this._.parseId(id), 'runLock.holder': holder } as any,
			set: { 'runLock.until': new Date(now.getTime() + leaseMs) } as any,
		})

		return Boolean(renewed)
	}

	public async releaseRun (params: { id: string, holder: string }, scope: Scope): Promise<void> {
		await this._.patchOne({
			scope,
			where: { _id: this._.parseId(params.id), 'runLock.holder': params.holder } as any,
			unset: { runLock: '' } as any,
		})
	}

	public async softDeleteChildren (parentChatId: string, now: Date): Promise<number> {
		const collection = await this._.raw()
		const result = await collection.updateMany(
			{ parentChatId: this._.parseId(parentChatId), deletedAt: { $exists: false } },
			{ $set: { deletedAt: now, updatedAt: now }, $inc: { __v: 1 } },
		)

		return result.modifiedCount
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
