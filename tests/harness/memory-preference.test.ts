import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import { UserExtensionLocation, userExtensions } from 'nanosaas/users'
import { registerMemoryExtension, setMemoryPreference } from '@harness/memory-preference'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)

const users = () => fakeMongo.collection('users')
const owner: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }

describe('the memory preference of a user', () => {
    let id: string

    beforeEach(async () => {
        fakeMongo.reset()
        userExtensions.clear()
        registerMemoryExtension()
        const { insertedId } = await users().insertOne({ _id: new ObjectId(owner.userId), email: 'jose@endeavourai.co', firstName: 'Jose', preferences: { language: { isoCode: 'es' } }, __v: 1 })
        id = String(insertedId)
    })

    it('is registered as a preference that the client cannot write', () => {
        const extension = userExtensions.list(UserExtensionLocation.PREFERENCES).find(item => item.key === 'memory')

        expect(extension?.clientWritable).toBe(false)
    })

    it('is saved and removed without touching the other preferences', async () => {
        await setMemoryPreference({ id, enabled: false, actor: owner })
        expect(users().docs[0].preferences).toMatchObject({ language: { isoCode: 'es' }, memory: { enabled: false } })

        await setMemoryPreference({ id, enabled: null, actor: owner })
        expect(users().docs[0].preferences.memory).toBeUndefined()
        expect(users().docs[0].preferences.language.isoCode).toBe('es')
    })

    it('can only be set by the user or by an admin', async () => {
        const other: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }

        await expect(setMemoryPreference({ id, enabled: false, actor: other })).rejects.toMatchObject({ statusCode: 403 })
    })
})
