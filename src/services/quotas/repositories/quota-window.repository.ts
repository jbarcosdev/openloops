import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, Scope } from 'nanosaas/db'
import { QuotaWindowStateProps } from '../entities'

const SCOPE_REASON = 'Remember when the window of a spending quota started'

export class QuotaWindowRepository {
    public readonly _ = new MongoRepository<QuotaWindowStateProps>({
        database: getDatabaseName,
        collection: 'quota_windows',
    })

    public async find (quotaId: string, subject: string): Promise<QuotaWindowStateProps | null> {
        return await this._.findOne({ scope: Scope.system(SCOPE_REASON), where: { quotaId, subject } })
    }

    public async start (quotaId: string, subject: string, startedAt: Date): Promise<void> {
        const scope = Scope.system(SCOPE_REASON)
        const updated = await this._.patchOne({ scope, where: { quotaId, subject }, set: { startedAt } })

        if (updated) return

        try {
            await this._.createOne({ scope, payload: { quotaId, subject, startedAt } })
        } catch (error: any) {
            if (error?.code !== 11000) throw error
        }
    }

    public async deleteByQuota (quotaId: string): Promise<void> {
        await this._.deleteMany({ scope: Scope.system(SCOPE_REASON), where: { quotaId } })
    }
}
