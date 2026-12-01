import { useHarness, fakeMcp, fakeNano, say } from '../support'

const conauto = '64b000000000000000000001'
const ecuaquimica = '64b000000000000000000002'

describe('the organization of a chat', () => {
    const env = useHarness()

    const user = () => env.user.userId!
    const chat = () => env.db.chats.all()[0]

    beforeEach(() => {
        fakeNano.join(user(), conauto)
    })

    it('is stored when the chat is created with the organization that the caller names', async () => {
        env.llm.script(say('ok'))
        await env.send(env.agent(), 'hola', undefined, undefined, { organizationId: conauto })

        expect(String(chat().organizationId)).toBe(conauto)
    })

    it('uses the first organization of the person when nobody names one', async () => {
        env.llm.script(say('ok'))
        await env.send(env.agent(), 'hola')

        expect(String(chat().organizationId)).toBe(conauto)
    })

    it('leaves a chat with no organization when the person has none', async () => {
        fakeNano.reset()
        env.llm.script(say('ok'))
        await env.send(env.agent(), 'hola')

        expect(chat().organizationId).toBeUndefined()
    })

    it('keeps the organization of the chat when it goes on, with no need to name it again', async () => {
        env.llm.script(say('one'), say('two'))
        await env.send(env.agent(), 'hola', undefined, undefined, { organizationId: conauto })
        const chatId = String(chat()._id)
        fakeMcp.visibilityQueries = []

        const result = await env.send(env.agent(), 'otra vez', chatId)

        expect(result.error).toBeUndefined()
        expect(fakeMcp.visibilityQueries).toEqual([{ userId: user(), organizationId: conauto, groupIds: [] }])
    })

    it('refuses to go on with a chat in another organization', async () => {
        fakeNano.join(user(), ecuaquimica)
        env.llm.script(say('one'), say('two'))
        await env.send(env.agent(), 'hola', undefined, undefined, { organizationId: conauto })
        const chatId = String(chat()._id)

        const result = await env.send(env.agent(), 'otra vez', chatId, undefined, { organizationId: ecuaquimica })

        expect(result.error).toContain('another organization')
    })

    it('gives a chat that has none the organization of the run', async () => {
        env.llm.script(say('one'), say('two'))
        await env.send(env.agent(), 'hola', undefined, undefined, { organizationId: conauto })
        const chatId = String(chat()._id)
        env.db.chats.patch(chatId, {}, ['organizationId'], { merge: true })
        expect(chat().organizationId).toBeUndefined()

        await env.send(env.agent(), 'otra vez', chatId, undefined, { organizationId: conauto })

        expect(String(chat().organizationId)).toBe(conauto)
    })
})
