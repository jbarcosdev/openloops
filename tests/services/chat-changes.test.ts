import { getChatChanges } from '@services/chats'
import { useHarness, say } from '../support'

describe('the changes of a chat', () => {
    const env = useHarness()

    const changes = (id: string, after?: string) => getChatChanges({ id, after, actor: env.user })

    it('gives every message without a cursor and only the new ones with it', async () => {
        env.llm.script(say('first answer'), say('second answer'))
        await env.send(env.agent(), 'one')

        const id = String(env.db.chats.all()[0]._id)
        const first = await changes(id)

        expect(first!.messages.map(message => message.content)).toEqual(['one', 'first answer'])
        expect(first!.reset).toBe(false)

        await env.send(env.agent(), 'two', id)

        const next = await changes(id, first!.cursor)

        expect(next!.messages.map(message => message.content)).toEqual(['two', 'second answer'])
        expect(next!.cursor).not.toBe(first!.cursor)
        expect(next!.state).toBeDefined()
        expect((await changes(id, next!.cursor))!.messages).toEqual([])
    })

    it('asks to start over when the cursor is not in the chat anymore', async () => {
        env.llm.script(say('answer'))
        await env.send(env.agent(), 'one')

        const result = await changes(String(env.db.chats.all()[0]._id), '6b2ac1386bf8f3b7c826f999')

        expect(result!.reset).toBe(true)
        expect(result!.messages).toHaveLength(2)
    })

    it('returns nothing for a chat that does not exist', async () => {
        expect(await changes('6b2ac1386bf8f3b7c826f999')).toBeNull()
    })
})
