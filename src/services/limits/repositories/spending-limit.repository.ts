import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, QueryOptions, Scope } from 'nanosaas/db'
import { SpendingLimit, SpendingLimitProps } from '../entities'

export class SpendingLimitRepository {
    public readonly _ = new MongoRepository<SpendingLimitProps>({
        database: getDatabaseName,
        collection: 'spending_limits',
        scoped: true,
    })

    public async create (limit: SpendingLimit, scope: Scope): Promise<SpendingLimit> {
        const { _id, createdAt, createdBy } = await this._.createOne({ payload: limit.toJSON(), scope })
        Object.assign(limit, { _id, createdAt, createdBy })

        return limit
    }

    public async update (limit: SpendingLimit, scope: Scope): Promise<SpendingLimitProps | null> {
        const { name, mode, target, amount, currency, window, enabled } = limit.toJSON()

        return await this._.patchOne({ scope, where: { _id: limit._id }, set: { name, mode, target, amount, currency, window, enabled } })
    }

    public async findById (id: string, scope: Scope): Promise<SpendingLimitProps | null> {
        return await this._.findOne({ scope, where: { _id: this._.parseId(id) } })
    }

    public async findPage (scope: Scope, options: QueryOptions): Promise<{ items: SpendingLimitProps[], hasMore: boolean }> {
        return await this._.findManyPaginated({ scope, where: {}, options })
    }

    public async findEnabled (): Promise<SpendingLimitProps[]> {
        return await this._.findAll({ scope: Scope.system('Load the spending limits that apply to a run'), where: { enabled: true }, options: { sortBy: { createdAt: 1, _id: 1 } } })
    }

    public async deleteById (id: string, scope: Scope): Promise<number> {
        return await this._.deleteOne({ scope, where: { _id: this._.parseId(id) } })
    }
}
