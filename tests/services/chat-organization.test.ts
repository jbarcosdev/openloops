import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import { CreateChatUseCase } from '@services/chats/use-cases/create-chat.use-case'
import { UpdateChatUseCase } from '@services/chats/use-cases/update-chat.use-case'
import { SetChatOrganizationUseCase } from '@services/chats/use-cases/set-chat-organization.use-case'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)

const conauto = '64b000000000000000000001'
const ecuaquimica = '64b000000000000000000002'

describe('the organization of a chat in the database', () => {
    const actor: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }
    const stranger: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }
    const chats = () => fakeMongo.collection('chats')

    beforeEach(() => fakeMongo.reset())

    it('is stored when the chat is created in an organization, and only from the parameter', async () => {
        const chat = await new CreateChatUseCase().execute({ payload: { organizationId: ecuaquimica } as any, organizationId: conauto, actor })

        expect(String(chat.organizationId)).toBe(conauto)
        expect(String(chats().docs[0].organizationId)).toBe(conauto)
        expect(String(chats().docs[0].ownerId)).toBe(actor.userId)
    })

    it('ignores an organization that comes in the payload', async () => {
        await new CreateChatUseCase().execute({ payload: { organizationId: ecuaquimica } as any, actor })

        expect(chats().docs[0].organizationId).toBeUndefined()
    })

    it('is never changed by the owner when the chat is updated', async () => {
        const chat = await new CreateChatUseCase().execute({ payload: {}, organizationId: conauto, actor })

        await new UpdateChatUseCase().execute({ id: String(chat._id), payload: { title: 'Report', organizationId: ecuaquimica } as any, actor })

        expect(chats().docs[0].title).toBe('Report')
        expect(String(chats().docs[0].organizationId)).toBe(conauto)
    })

    it('is set once on a chat that has none, by its owner only', async () => {
        const chat = await new CreateChatUseCase().execute({ payload: {}, actor })
        const id = String(chat._id)

        await expect(new SetChatOrganizationUseCase().execute({ id, organizationId: conauto, actor: stranger })).rejects.toMatchObject({ statusCode: 404 })

        await new SetChatOrganizationUseCase().execute({ id, organizationId: conauto, actor })
        await new SetChatOrganizationUseCase().execute({ id, organizationId: ecuaquimica, actor })

        expect(String(chats().docs[0].organizationId)).toBe(conauto)
    })
})
