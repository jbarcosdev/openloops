import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import type { ActorLike } from 'nanosaas/common'
import { listFiles, StoredFileStatus } from '@services/files'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)

describe('listFiles with the real repository', () => {
    const userId = new ObjectId()
    const home = new ObjectId()
    const other = new ObjectId()
    const actor = (activeOrganizationId?: ObjectId): ActorLike => ({ userId: userId.toString(), activeOrganizationId: activeOrganizationId?.toString(), activeOrganizationRole: activeOrganizationId ? 'member' : undefined, profile: { email: 'tester@example.com' }, isAdmin: () => false } as unknown as ActorLike)
    const file = (name: string, organizationId: ObjectId | null) => fakeMongo.collection('files').insertOne({ ownerId: userId, organizationId, name, status: StoredFileStatus.READY, createdAt: new Date(), deletedAt: null })

    beforeEach(async () => {
        fakeMongo.reset()
        await file('mine.txt', null)
        await file('home.txt', home)
        await file('other.txt', other)
    })

    it('lists the files of the active organization and the ones without organization, and never the ones of another organization', async () => {
        const names = async (organizationId?: string) => (await listFiles({ actor: actor(home), ...(organizationId ? { organizationId } : {}) })).items.map(item => item.name)

        expect(await names()).toEqual(['home.txt'])
        expect(await names(other.toString())).toEqual([])
    })
})
