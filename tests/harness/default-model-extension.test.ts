import { ObjectId } from 'mongodb'
import { setMongoDBClientProvider } from 'nanosaas/db'
import { UserExtensionLocation, userExtensions } from 'nanosaas/users'
import { DefaultModel, registerDefaultModelExtension, setDefaultModel } from '@harness/default-model'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
jest.mock('@clients/llm/model-resolution', () => ({
    ...jest.requireActual('@clients/llm/model-resolution'),
    isKnownModel: jest.fn(async (provider: string, model: string) => provider === 'anthropic' && model.startsWith('claude')),
}))
setMongoDBClientProvider(() => fakeMongo as any)

const users = () => fakeMongo.collection('users')
const owner: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }
const HAIKU = { provider: 'anthropic', model: 'claude-haiku-5-5' }

describe('the default model of a user', () => {
    let id: string

    beforeEach(async () => {
        fakeMongo.reset()
        userExtensions.clear()
        registerDefaultModelExtension()
        const { insertedId } = await users().insertOne({ _id: new ObjectId(owner.userId), email: 'jose@endeavourai.co', firstName: 'Jose', preferences: { language: { isoCode: 'es' }, currency: { isoCode: 'PEN' } }, __v: 1 })
        id = String(insertedId)
    })

    it('is registered as a preference that the client cannot write', () => {
        const extension = userExtensions.list(UserExtensionLocation.PREFERENCES).find(item => item.key === 'defaultModel')

        expect(extension?.clientWritable).toBe(false)
    })

    it('reads and writes the provider and the model', () => {
        expect(DefaultModel.fromJSON({ provider: 'openai', model: 'gpt-4o-mini' }).toJSON()).toEqual({ provider: 'openai', model: 'gpt-4o-mini' })
    })

    it('is saved without touching the other preferences', async () => {
        await setDefaultModel({ id, model: HAIKU, actor: owner })

        expect(users().docs[0].preferences).toMatchObject({ language: { isoCode: 'es' }, currency: { isoCode: 'PEN' }, defaultModel: HAIKU })
    })

    it('can be changed', async () => {
        await setDefaultModel({ id, model: HAIKU, actor: owner })
        await setDefaultModel({ id, model: { provider: 'anthropic', model: 'claude-sonnet-5-5' }, actor: owner })

        expect(users().docs[0].preferences.defaultModel).toEqual({ provider: 'anthropic', model: 'claude-sonnet-5-5' })
    })

    it('is removed with null, and the other preferences stay', async () => {
        await setDefaultModel({ id, model: HAIKU, actor: owner })
        await setDefaultModel({ id, model: null, actor: owner })

        expect(users().docs[0].preferences.defaultModel).toBeUndefined()
        expect(users().docs[0].preferences.language.isoCode).toBe('es')
    })

    it.each([
        [{ provider: 'anthropic' }, /needs a provider and a model/],
        [{ model: 'claude-haiku-5-5' }, /needs a provider and a model/],
        [{ provider: '', model: '' }, /needs a provider and a model/],
        [{ provider: 'anthropic', model: 'gpt-4o-mini' }, /does not exist/],
        [{ provider: 'nobody', model: 'claude-haiku-5-5' }, /does not exist/],
    ])('rejects %j', async (model, message) => {
        await expect(setDefaultModel({ id, model, actor: owner })).rejects.toThrow(message)
        expect(users().docs[0].preferences.defaultModel).toBeUndefined()
    })

    it('can only be set by the user or by an admin', async () => {
        const other: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }
        const admin: any = { userId: new ObjectId().toHexString(), isAdmin: () => true }

        await expect(setDefaultModel({ id, model: HAIKU, actor: other })).rejects.toMatchObject({ statusCode: 403 })
        await setDefaultModel({ id, model: HAIKU, actor: admin })

        expect(users().docs[0].preferences.defaultModel).toEqual(HAIKU)
    })
})
