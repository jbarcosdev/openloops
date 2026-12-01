import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import { CreateChatUseCase } from '@services/chats/use-cases/create-chat.use-case'
import { ListChatsByUserUseCase } from '@services/chats/use-cases/list-chats-by-user.use-case'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)

const OWNER = new ObjectId().toHexString()
const user: any = { userId: OWNER, isAdmin: () => false }
const asMemberOf = (organizationId: string): any => ({ ...user, activeOrganizationId: organizationId, activeOrganizationRole: 'member' })

describe('the chats of a person by company', () => {
    const company = new ObjectId().toHexString()
    const other = new ObjectId().toHexString()
    const open = (title: string, actor: any, organizationId?: string) => new CreateChatUseCase().execute({ payload: { title } as any, organizationId, actor })
    const titles = async (actor: any) => (await new ListChatsByUserUseCase().execute({ actor })).items.map(chat => chat.title).sort()

    beforeEach(() => fakeMongo.reset())

    it('shows only the chats of the active company and the ones created before any company', async () => {
        await open('here', asMemberOf(company), company)
        await open('there', asMemberOf(other), other)
        await open('before companies', user)

        expect(await titles(asMemberOf(company))).toEqual(['before companies', 'here'])
        expect(await titles(asMemberOf(other))).toEqual(['before companies', 'there'])
        expect(await titles(user)).toEqual(['before companies', 'here', 'there'])
    })

    it('keeps the chats of a person apart from the chats of another person', async () => {
        await open('mine', asMemberOf(company), company)
        await open('hers', { userId: new ObjectId().toHexString(), isAdmin: () => false, activeOrganizationId: company, activeOrganizationRole: 'member' }, company)

        expect(await titles(asMemberOf(company))).toEqual(['mine'])
    })
})
