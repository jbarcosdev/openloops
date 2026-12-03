import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, Scope } from 'nanosaas/db'
import { ExchangeRate, ExchangeRateProps } from '../entities'

const SCOPE_REASON = 'Cache the exchange rates, which belong to nobody'

export class ExchangeRateRepository {
    public readonly _ = new MongoRepository<ExchangeRateProps>({
        database: getDatabaseName,
        collection: 'exchange_rates',
    })

    public async findByPair (from: string, to: string): Promise<ExchangeRate | null> {
        const found = await this._.findOne({ scope: Scope.system(SCOPE_REASON), where: { from, to } })

        return found ? ExchangeRate.fromJSON(found) : null
    }

    public async save (rate: ExchangeRate): Promise<void> {
        const scope = Scope.system(SCOPE_REASON)
        const set = { rate: rate.rate, source: rate.source, fetchedAt: rate.fetchedAt }
        const updated = await this._.patchOne({ scope, where: { from: rate.from, to: rate.to }, set })

        if (updated) return

        try {
            await this._.createOne({ scope, payload: rate.toJSON() })
        } catch (error: any) {
            if (error?.code !== 11000) throw error
        }
    }
}
