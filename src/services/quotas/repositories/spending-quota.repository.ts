import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, QueryOptions, Scope } from 'nanosaas/db'
import { SpendingQuota, SpendingQuotaProps } from '../entities'

export class SpendingQuotaRepository {
    public readonly _ = new MongoRepository<SpendingQuotaProps>({
        database: getDatabaseName,
        collection: 'spending_quotas',
        scoped: true,
    })

    public async create (quota: SpendingQuota, scope: Scope): Promise<SpendingQuota> {
        const { _id, createdAt, createdBy } = await this._.createOne({ payload: quota.toJSON(), scope })
        Object.assign(quota, { _id, createdAt, createdBy })

        return quota
    }

    public async update (quota: SpendingQuota, scope: Scope): Promise<SpendingQuotaProps | null> {
        const { name, mode, target, amount, currency, window, enabled } = quota.toJSON()

        return await this._.patchOne({ scope, where: { _id: quota._id }, set: { name, mode, target, amount, currency, window, enabled } })
    }

    public async findById (id: string, scope: Scope): Promise<SpendingQuotaProps | null> {
        return await this._.findOne({ scope, where: { _id: this._.parseId(id) } })
    }

    public async findPage (scope: Scope, options: QueryOptions): Promise<{ items: SpendingQuotaProps[], hasMore: boolean }> {
        return await this._.findManyPaginated({ scope, where: {}, options })
    }

    public async findEnabled (): Promise<SpendingQuotaProps[]> {
        return await this._.findAll({ scope: Scope.system('Load the spending quotas that apply to a run'), where: { enabled: true }, options: { sortBy: { createdAt: 1, _id: 1 } } })
    }

    public async deleteById (id: string, scope: Scope): Promise<number> {
        return await this._.deleteOne({ scope, where: { _id: this._.parseId(id) } })
    }
}
