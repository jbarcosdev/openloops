import { ObjectId, MongoRepository, QueryOptions, Scope } from 'nanosaas/db'
import { entityPatch, getDatabaseName } from 'nanosaas/common'
import { Fork, ForkProps, ForkStatus } from '../entities'

export class ForkRepository {
	public readonly _ = new MongoRepository<ForkProps>({
		database: getDatabaseName,
		collection: 'forks',
		scoped: true,
		organizationContext: true,
	})

	public async createMany (forks: Fork[], scope: Scope): Promise<number> {
		if (!forks.length) return 0

		const created = await this._.createMany({ scope, payload: forks.map(fork => fork.toJSON()) as any })

		return (created as any)?.insertedCount ?? forks.length
	}

	public async update (fork: Fork, scope: Scope): Promise<ForkProps | null> {
		return await this._.patchOne({ scope, where: { _id: fork._id }, ...entityPatch(fork) })
	}

	public async findById (id: string, scope: Scope): Promise<ForkProps | null> {
		return await this._.findOne({ scope, where: { _id: this._.parseId(id) } })
	}

	public async findByParent (parentChatId: string, filters: { status?: ForkStatus[], groupId?: string }, scope: Scope, options?: QueryOptions): Promise<ForkProps[]> {
		return await this._.findMany({
			scope,
			where: {
				parentChatId: new ObjectId(parentChatId),
				...(filters.status ? { status: { $in: filters.status } } : {}),
				...(filters.groupId ? { groupId: new ObjectId(filters.groupId) } : {}),
			} as any,
			options: { sortBy: { createdAt: 1, _id: 1 }, ...options },
		})
	}

	public async findKeys (parentChatId: string, keys: string[], scope: Scope): Promise<string[]> {
		const found = await this._.findMany({ scope, where: { parentChatId: new ObjectId(parentChatId), key: { $in: keys } } as any, select: { key: 1 } as any })

		return found.map(fork => fork.key as string)
	}

	public async countByStatus (parentChatId: string, scope: Scope): Promise<Partial<Record<ForkStatus, number>>> {
		const rows = await this._.aggregate([
			{ $match: { parentChatId: new ObjectId(parentChatId), deletedAt: { $exists: false } } },
			{ $group: { _id: '$status', count: { $sum: 1 } } },
		], scope) as unknown as { _id: ForkStatus, count: number }[]

		return Object.fromEntries(rows.map(row => [row._id, row.count]))
	}
}
