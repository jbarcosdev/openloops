import { ObjectId, Scope, setMongoDBClientProvider } from 'nanosaas/db'
import { MemoryRepository } from '@services/memories/repositories'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)

describe('forgetting a memory', () => {
    it('keeps the trace of the memory and not what it said', async () => {
        fakeMongo.reset()
        const userId = new ObjectId()
        const scope = Scope.system('Test the soft delete of a memory')
        const _id = new ObjectId()
        await fakeMongo.collection('memories').insertOne({ _id, ownerId: userId, organizationId: null, key: 'tax', content: 'My tax id is 123-45-6789', type: 'fact' })

        expect(await new MemoryRepository().deleteById(String(_id), scope)).toBe(1)

        const [doc] = fakeMongo.collection('memories').docs
        expect(doc).toMatchObject({ key: 'tax' })
        expect(doc.deletedAt).toBeInstanceOf(Date)
        expect(doc.content).toBeUndefined()
        expect(await new MemoryRepository().findByOwner(userId, null, scope)).toEqual([])
    })
})
