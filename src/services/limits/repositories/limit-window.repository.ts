import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, Scope } from 'nanosaas/db'
import { LimitWindowStateProps } from '../entities'

const SCOPE_REASON = 'Remember when the window of a spending limit started'

export class LimitWindowRepository {
    public readonly _ = new MongoRepository<LimitWindowStateProps>({
        database: getDatabaseName,
        collection: 'limit_windows',
    })

    public async find (limitId: string, subject: string): Promise<LimitWindowStateProps | null> {
        return await this._.findOne({ scope: Scope.system(SCOPE_REASON), where: { limitId, subject } })
    }

    public async start (limitId: string, subject: string, startedAt: Date): Promise<void> {
        const scope = Scope.system(SCOPE_REASON)
        const updated = await this._.patchOne({ scope, where: { limitId, subject }, set: { startedAt } })

        if (updated) return

        try {
            await this._.createOne({ scope, payload: { limitId, subject, startedAt } })
        } catch (error: any) {
            if (error?.code !== 11000) throw error
        }
    }

    public async deleteByLimit (limitId: string): Promise<void> {
        await this._.deleteMany({ scope: Scope.system(SCOPE_REASON), where: { limitId } })
    }
}
