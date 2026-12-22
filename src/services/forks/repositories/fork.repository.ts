import { ObjectId, MongoRepository, QueryOptions, Scope } from 'nanosaas/db'
import { entityPatch, getDatabaseName } from 'nanosaas/common'
import { Fork, ForkProps, ForkStatus } from '../entities'
import { MAX_FORK_ANSWERS } from '../utils/settings'

/** Error code of MongoDB when a write breaks a unique index. A fork that takes a slot another one already holds raises it, and that is how the window is kept. */
const DUPLICATE_KEY = 11000

export class ForkRepository {
	public readonly _ = new MongoRepository<ForkProps>({
		database: getDatabaseName,
		collection: 'forks',
		scoped: true,
		organizationContext: true,
	})

	public async createMany (forks: Fork[], scope: Scope): Promise<number> {
		if (!forks.length) return 0

		const insertedIds = await this._.createMany({ scope, payload: forks.map(fork => fork.toJSON()) as any })

		return Object.keys(insertedIds ?? {}).length
	}

	public async update (fork: Fork, scope: Scope): Promise<ForkProps | null> {
		return await this._.patchOne({ scope, where: { _id: fork._id }, ...entityPatch(fork) })
	}

	public async findById (id: string, scope: Scope): Promise<ForkProps | null> {
		return await this._.findOne({ scope, where: { _id: this._.parseId(id) } })
	}

	public async findByParent (parentChatId: string, filters: { status?: ForkStatus[], groupId?: string }, scope: Scope, options?: QueryOptions): Promise<ForkProps[]> {
		const query = {
			scope,
			where: {
				parentChatId: new ObjectId(parentChatId),
				...(filters.status ? { status: { $in: filters.status } } : {}),
				...(filters.groupId ? { groupId: new ObjectId(filters.groupId) } : {}),
			} as any,
			options: { sortBy: { createdAt: 1, _id: 1 } as Record<string, 1 | -1>, ...options },
		}

		return options?.limit ? await this._.findMany(query) : await this._.findAll(query)
	}

	public async findKeys (parentChatId: string, keys: string[], scope: Scope): Promise<string[]> {
		const found = await this._.findAll({ scope, where: { parentChatId: new ObjectId(parentChatId), key: { $in: keys } } as any, select: { key: 1 } as any })

		return found.map(fork => fork.key as string)
	}

	public async countByStatus (parentChatId: string, scope: Scope): Promise<Partial<Record<ForkStatus, number>>> {
		const rows = await this._.aggregate([
			{ $match: { parentChatId: new ObjectId(parentChatId), deletedAt: { $exists: false } } },
			{ $group: { _id: '$status', count: { $sum: 1 } } },
		], scope) as unknown as { _id: ForkStatus, count: number }[]

		return Object.fromEntries(rows.map(row => [row._id, row.count]))
	}

	public async runningCountsByParent (now: Date, scope: Scope): Promise<Record<string, number>> {
		const rows = await this._.aggregate([
			{ $match: { status: ForkStatus.RUNNING, lockedUntil: { $gt: now }, deletedAt: { $exists: false } } },
			{ $group: { _id: '$parentChatId', count: { $sum: 1 } } },
		], scope) as unknown as { _id: ObjectId, count: number }[]

		return Object.fromEntries(rows.map(row => [String(row._id), row.count]))
	}

	public async findPending (parentChatId: string | undefined, limit: number, scope: Scope, excludeParents: string[] = []): Promise<ForkProps[]> {
		return await this._.findMany({
			scope,
			where: { status: ForkStatus.PENDING, ...(parentChatId ? { parentChatId: new ObjectId(parentChatId) } : excludeParents.length ? { parentChatId: { $nin: excludeParents.map(id => new ObjectId(id)) } } : {}) } as any,
			options: { limit, sortBy: { createdAt: 1, _id: 1 } },
		})
	}

	public async findUnreported (parentChatId: string | undefined, limit: number, scope: Scope): Promise<ForkProps[]> {
		return await this._.findMany({
			scope,
			where: { status: { $in: [ForkStatus.AWAITING_PARENT, ForkStatus.FAILED, ForkStatus.COMPLETED] }, reportedAt: { $exists: false }, ...(parentChatId ? { parentChatId: new ObjectId(parentChatId) } : {}) } as any,
			options: { limit, sortBy: { finishedAt: 1, _id: 1 } },
		})
	}

	public async parentsWithNews (): Promise<{ questions: string[], finished: string[] }> {
		const collection = await this._.raw()
		const open = { deletedAt: { $exists: false }, reportedAt: { $exists: false } }
		const [questions, finished] = await Promise.all([
			collection.distinct('parentChatId', { ...open, status: ForkStatus.AWAITING_PARENT }),
			collection.distinct('parentChatId', { ...open, status: { $in: [ForkStatus.COMPLETED, ForkStatus.FAILED] } }),
		])

		return { questions: questions.map(String), finished: finished.map(String) }
	}

	public async markReported (ids: string[], now: Date, scope: Scope): Promise<number> {
		return await this._.updateMany({
			scope,
			where: { _id: { $in: ids.map(id => new ObjectId(id)) }, reportedAt: { $exists: false } } as any,
			payload: { reportedAt: now } as any,
		})
	}

	public async claim (id: string, params: { holder: string, now: Date, leaseMs: number, slots: number }): Promise<{ fork?: ForkProps, full?: boolean }> {
		const { holder, now, leaseMs, slots } = params
		const collection = await this._.raw()

		for (let slot = 0; slot < slots; slot++) {
			try {
				const claimed = await collection.findOneAndUpdate(
					{ _id: this._.parseId(id), status: ForkStatus.PENDING, deletedAt: { $exists: false } },
					{
						$set: { status: ForkStatus.RUNNING, slot, lockedBy: holder, lockedUntil: new Date(now.getTime() + leaseMs), startedAt: now, updatedAt: now },
						$unset: { reply: '' },
						$inc: { __v: 1 },
					},
					{ returnDocument: 'after' },
				)

				return claimed ? { fork: claimed as unknown as ForkProps } : {}
			} catch (error: any) {
				if (error?.code !== DUPLICATE_KEY) throw error
			}
		}

		return { full: true }
	}

	public async renew (id: string, holder: string, until: Date, scope: Scope): Promise<boolean> {
		const renewed = await this._.patchOne({ scope, where: { _id: this._.parseId(id), lockedBy: holder } as any, set: { lockedUntil: until } as any })

		return Boolean(renewed)
	}

	public async attachChat (id: string, holder: string, chatId: string, scope: Scope): Promise<boolean> {
		const attached = await this._.patchOne({ scope, where: { _id: this._.parseId(id), lockedBy: holder } as any, set: { chatId: this._.parseId(chatId) } as any })

		return Boolean(attached)
	}

	public async settle (id: string, holder: string, change: { set: Partial<ForkProps>, unset?: Record<string, ''>, costUsd?: number, failedAttempt?: boolean }, scope: Scope): Promise<ForkProps | null> {
		const inc = { ...(change.costUsd ? { costUsd: change.costUsd } : {}), ...(change.failedAttempt ? { attempts: 1 } : {}) }

		return await this._.patchOne({
			scope,
			where: { _id: this._.parseId(id), lockedBy: holder } as any,
			set: change.set as any,
			unset: { lockedBy: '', lockedUntil: '', slot: '', ...change.unset } as any,
			...(Object.keys(inc).length ? { inc } : {}),
		})
	}

	public async findExpired (now: Date, limit: number, scope: Scope): Promise<ForkProps[]> {
		return await this._.findMany({
			scope,
			where: { status: ForkStatus.RUNNING, lockedUntil: { $lte: now } } as any,
			options: { limit, sortBy: { lockedUntil: 1 } },
		})
	}

	public async releaseExpired (fork: ForkProps, set: Partial<ForkProps>, scope: Scope): Promise<ForkProps | null> {
		return await this._.patchOne({
			scope,
			where: { _id: fork._id, status: ForkStatus.RUNNING, lockedBy: fork.lockedBy, lockedUntil: fork.lockedUntil } as any,
			set: set as any,
			unset: { lockedBy: '', lockedUntil: '', slot: '' } as any,
			inc: { attempts: 1 } as any,
		})
	}

	public async totalCost (parentChatId: string, scope: Scope): Promise<number> {
		const [row] = await this._.aggregate([
			{ $match: { parentChatId: new ObjectId(parentChatId), deletedAt: { $exists: false } } },
			{ $group: { _id: null, total: { $sum: '$costUsd' } } },
		], scope) as unknown as { total: number }[]

		return row?.total ?? 0
	}

	public async cancelPending (parentChatId: string, error: ForkProps['error'], now: Date, scope: Scope): Promise<number> {
		return await this._.updateMany({
			scope,
			where: { parentChatId: new ObjectId(parentChatId), status: ForkStatus.PENDING } as any,
			payload: { status: ForkStatus.CANCELLED, error, finishedAt: now } as any,
		})
	}

	public async softDeleteByParent (parentChatId: string, now: Date, scope: Scope): Promise<number> {
		const collection = await this._.raw()
		const result = await collection.updateMany(
			{ parentChatId: new ObjectId(parentChatId), deletedAt: { $exists: false } },
			{ $set: { deletedAt: now, updatedAt: now }, $unset: { key: '', slot: '', lockedBy: '', lockedUntil: '' }, $inc: { __v: 1 } },
		)

		return result.modifiedCount
	}

	public async answer (id: string, parentChatId: string, reply: string, scope: Scope): Promise<'answered' | 'failed' | 'skipped'> {
		const where = { _id: this._.parseId(id), parentChatId: new ObjectId(parentChatId), status: ForkStatus.AWAITING_PARENT } as any

		const answered = await this._.patchOne({
			scope,
			where: { ...where, $or: [{ answers: { $exists: false } }, { answers: { $lt: MAX_FORK_ANSWERS } }] },
			set: { status: ForkStatus.PENDING, reply } as any,
			unset: { question: '', reportedAt: '' } as any,
			inc: { answers: 1 } as any,
		})

		if (answered) return 'answered'

		const exhausted = await this._.patchOne({
			scope,
			where: { ...where, answers: { $gte: MAX_FORK_ANSWERS } },
			set: { status: ForkStatus.FAILED, finishedAt: new Date(), error: { code: 'FORK_TOO_MANY_QUESTIONS', message: `The fork asked more than ${MAX_FORK_ANSWERS} times` } } as any,
			unset: { question: '' } as any,
		})

		return exhausted ? 'failed' : 'skipped'
	}

	public async cancel (parentChatId: string, filter: { ids?: string[], groupId?: string }, now: Date, scope: Scope): Promise<number> {
		return await this._.updateMany({
			scope,
			where: {
				parentChatId: new ObjectId(parentChatId),
				status: { $in: [ForkStatus.PENDING, ForkStatus.AWAITING_PARENT] },
				...(filter.ids ? { _id: { $in: filter.ids.map(id => new ObjectId(id)) } } : {}),
				...(filter.groupId ? { groupId: new ObjectId(filter.groupId) } : {}),
			} as any,
			payload: { status: ForkStatus.CANCELLED, finishedAt: now } as any,
		})
	}
}
