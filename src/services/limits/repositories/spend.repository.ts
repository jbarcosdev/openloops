import { ObjectId, Scope } from 'nanosaas/db'
import { LLMCallRepository } from '@services/llmcalls/repositories'

export interface SpendFilter {
    userIds?: string[]
    organizationId?: string
    from: Date
    to?: Date
}

export class SpendRepository {
    constructor (private readonly llmCallRepository = new LLMCallRepository()) {}

    public async total (filter: SpendFilter): Promise<number> {
        const { userIds, organizationId, from, to } = filter

        const pipeline = [
            {
                $match: {
                    deletedAt: null,
                    createdAt: { $gte: from, ...(to ? { $lt: to } : {}) },
                    ...(userIds ? { ownerId: { $in: userIds.map(id => new ObjectId(id)) } } : {}),
                    ...(organizationId ? { spendOrganizationId: new ObjectId(organizationId) } : {}),
                },
            },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$response.usage.cost.total', 0] } } } },
        ]

        const [found] = await this.llmCallRepository._.aggregate(pipeline, Scope.system('Add up the spend that counts for a spending limit')) as unknown as { total: number }[]

        return found?.total ?? 0
    }
}
