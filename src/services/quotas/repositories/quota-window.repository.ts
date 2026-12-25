import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, Scope } from 'nanosaas/db'
import { QuotaWindowStateProps } from '../entities'

const SCOPE_REASON = 'Remember when the windows of a quota started'

const DUPLICATE_KEY = 11000

export class QuotaWindowRepository {
    public readonly _ = new MongoRepository<QuotaWindowStateProps>({
        database: getDatabaseName,
        collection: 'quota_windows',
    })

    public async find (quotaId: string, subject: string): Promise<QuotaWindowStateProps | null> {
        return await this._.findOne({ scope: Scope.system(SCOPE_REASON), where: { quotaId, subject } })
    }

    public async start (quotaId: string, subject: string, key: string, startedAt: Date): Promise<void> {
        const scope = Scope.system(SCOPE_REASON)
        const patch = () => this._.patchOne({ scope, where: { quotaId, subject }, set: { [`starts.${key}`]: startedAt } as any })

        if (await patch()) return

        try {
            await this._.createOne({ scope, payload: { quotaId, subject, starts: { [key]: startedAt } } })
        } catch (error: any) {
            if (error?.code !== DUPLICATE_KEY) throw error

            // Somebody else created it in between
            await patch()
        }
    }

    // The windows of the limits that changed start again with the next use
    public async forget (quotaId: string, keys: string[]): Promise<void> {
        if (!keys.length) return

        const scope = Scope.system(SCOPE_REASON)

        for (const { _id } of await this._.findAll({ scope, where: { quotaId } })) {
            await this._.patchOne({ scope, where: { _id }, unset: Object.fromEntries(keys.map(key => [`starts.${key}`, ''])) as any })
        }
    }
}
