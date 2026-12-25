import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, QueryOptions, Scope } from 'nanosaas/db'
import { Quota, QuotaProps } from '../entities'

export class QuotaRepository {
    public readonly _ = new MongoRepository<QuotaProps>({
        database: getDatabaseName,
        collection: 'quotas',
        scoped: true,
    })

    public async create (quota: Quota, scope: Scope): Promise<Quota> {
        const { _id, createdAt, createdBy } = await this._.createOne({ payload: quota.toJSON(), scope })
        Object.assign(quota, { _id, createdAt, createdBy })

        return quota
    }

    public async update (quota: Quota, scope: Scope): Promise<QuotaProps | null> {
        const { name, mode, target, limits, enabled } = quota.toJSON()

        return await this._.patchOne({ scope, where: { _id: quota._id }, set: { name, mode, target, limits, enabled } })
    }

    public async findById (id: string, scope: Scope): Promise<QuotaProps | null> {
        return await this._.findOne({ scope, where: { _id: this._.parseId(id) } })
    }

    public async findPage (scope: Scope, options: QueryOptions): Promise<{ items: QuotaProps[], hasMore: boolean }> {
        return await this._.findManyPaginated({ scope, where: {}, options })
    }

    public async findEnabled (): Promise<QuotaProps[]> {
        return await this._.findAll({ scope: Scope.system('Load the quotas that apply to a person'), where: { enabled: true }, options: { sortBy: { createdAt: 1, _id: 1 } } })
    }

    public async findByTarget (quota: Quota): Promise<QuotaProps[]> {
        const { type, id } = quota.target

        return await this._.findAll({ scope: Scope.system('Know if there is already a quota for the same people'), where: { mode: quota.mode, 'target.type': type, ...(id ? { 'target.id': id } : {}) } as any })
    }

    public async deleteById (id: string, scope: Scope): Promise<boolean> {
        return Boolean(await this._.softDelete({ scope, where: { _id: this._.parseId(id) } }))
    }
}
