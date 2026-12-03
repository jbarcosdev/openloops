import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, Scope } from 'nanosaas/db'
import { LLMSnapshot, LLMSnapshotProps } from '../entities'

const SCOPE_REASON = 'Keep once each prompt and tool list sent to a model'
const DUPLICATE_KEY = 11000

export class LLMSnapshotRepository {
    public readonly _ = new MongoRepository<LLMSnapshotProps>({
        database: getDatabaseName,
        collection: 'llm_snapshots',
    })

    public async saveOnce (snapshot: LLMSnapshot): Promise<void> {
        const scope = Scope.system(SCOPE_REASON)

        if (await this._.findOne({ scope, where: { hash: snapshot.hash } })) return

        try {
            await this._.createOne({ scope, payload: snapshot.toJSON() })
        } catch (error: any) {
            if (error?.code !== DUPLICATE_KEY) throw error
        }
    }
}
