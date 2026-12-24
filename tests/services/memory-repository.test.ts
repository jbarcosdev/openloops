import { ObjectId, Scope, ScopeKind } from 'nanosaas/db'
import { Memory, MemoryType } from '@services/memories/entities'
import { MemoryRepository } from '@services/memories/repositories'

const ownerId = new ObjectId()
const organizationId = new ObjectId()
const id = new ObjectId()
const scope = Scope.self({ userId: String(ownerId), isAdmin: () => false })
const memory = (organization?: ObjectId) => Memory.fromJSON({ type: MemoryType.FACT, key: 'home', content: 'x', ...(organization ? { organizationId: organization } : {}) })

describe('memory repository', () => {
    let repository: MemoryRepository
    let patch: jest.Mock

    beforeEach(() => {
        repository = new MemoryRepository()
        patch = jest.fn(async () => null)
        Object.assign(repository, { _: { createOne: async () => ({ _id: id, ownerId }), patchOne: patch, parseId: (value: string) => new ObjectId(value) } })
    })

    it('saves the organization apart, because the owner cannot write it', async () => {
        await repository.create(memory(organizationId), scope)

        expect(patch).toHaveBeenCalledWith(expect.objectContaining({
            scope: expect.objectContaining({ kind: ScopeKind.SYSTEM }),
            where: { _id: id, organizationId: null },
            set: { organizationId },
        }))
    })

    it('leaves a memory without organization as created', async () => {
        await repository.create(memory(), scope)

        expect(patch).not.toHaveBeenCalled()
    })
})
