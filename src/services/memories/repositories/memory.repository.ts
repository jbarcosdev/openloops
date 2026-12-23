import { ObjectId, MongoRepository, Scope } from 'nanosaas/db'
import { entityPatch, getDatabaseName } from 'nanosaas/common'
import { Memory, MemoryProps } from '../entities'

export const MAX_MEMORIES = 200
const MAX_READ = 1000

export class MemoryRepository {
    public readonly _ = new MongoRepository<MemoryProps>({
        database: getDatabaseName,
        collection: 'memories',
        scoped: true,
    })

    public async create (memory: Memory, scope: Scope): Promise<Memory> {
        const { _id, ownerId, createdAt, createdBy } = await this._.createOne({ payload: memory.toJSON(), scope })
        Object.assign(memory, { _id, ownerId, createdAt, createdBy })
        return memory
    }

    public async update (memory: Memory, scope: Scope): Promise<MemoryProps | null> {
        return await this._.patchOne({ scope, where: { _id: memory._id }, ...entityPatch(memory) })
    }

    public async findByOwner (ownerId: ObjectId, organizationId: ObjectId | null, scope: Scope): Promise<MemoryProps[]> {
        return await this._.findMany({ scope, where: { ownerId, organizationId } as any, options: { limit: MAX_READ, sortBy: { _id: -1 } } })
    }

    public async deleteById (id: string, scope: Scope): Promise<number> {
        const deleted = await this._.softDelete({ scope, where: { _id: this._.parseId(id) }, unset: { content: 1 } })
        return deleted ? 1 : 0
    }
}
