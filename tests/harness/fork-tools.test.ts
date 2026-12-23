import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import { Agent } from '@harness/agent'
import { AgentStatus } from '@harness/agent-state'
import { AgiLoop } from '@loops/agi'
import { createForks } from '@services/forks'
import { useHarness, act, say } from '../support'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)

describe('the fork tools', () => {
    const env = useHarness()
    const started: any[] = []
    const forks = () => fakeMongo.collection('forks').docs
    const agent = (options: Record<string, any> = {}) => new Agent({ loop: new AgiLoop(), forks: { onStarted: event => { started.push(event) }, ...options } })
    const items = [{ key: 'stripe-2026-11', input: 'Invoice from Stripe', file_id: 'f1' }, { key: 'spotify-2026-11' }]

    beforeEach(async () => {
        fakeMongo.reset()
        started.length = 0
        await fakeMongo.collection('users').insertOne({ _id: new ObjectId(env.user.userId), email: 'tester@example.com', preferences: {} })
    })

    it('asks the user once before starting the forks, then starts one per element', async () => {
        env.llm.script({ actions: [act('harness_start_forks', { instruction: 'Register the invoice', items })] })

        const first: any = await env.send(agent(), 'register these invoices')

        expect(first.data.state.status).toBe(AgentStatus.AWAITING_USER_CONFIRMATION)
        expect(forks()).toHaveLength(0)

        env.llm.script(say('Started 2 forks'))
        const chatId = first.data.chatId ?? env.db.chats.all()[0]._id.toString()
        await env.send(agent(), 'yes', chatId)

        expect(forks().map(doc => doc.key)).toEqual(['stripe-2026-11', 'spotify-2026-11'])
        expect(forks()[0].message).toBe('Register the invoice\n\nInvoice from Stripe')
        expect(forks()[0].fileIds).toEqual(['f1'])
        expect(forks()[1].message).toBe('Register the invoice')
        expect(started).toMatchObject([{ parentChatId: chatId, count: 2 }])
    })

    it('shows the counts of the forks in the context of the parent', async () => {
        env.llm.script(say('first'))
        const first: any = await env.send(agent(), 'hello')
        const chatId = env.db.chats.all()[0]._id.toString()

        expect(first).toBeDefined()
        await createForks({ parentChatId: chatId, items: [{ key: 'a', message: 'a' }, { key: 'b', message: 'b' }], actor: env.user })
        env.llm.script(say('second'))
        await env.send(agent(), 'how is it going', chatId)

        const calls = JSON.stringify(env.llm.opening(env.llm.calls.length - 1))

        expect(calls).toContain('"forks":{"total":2,"pending":2}')
    })

    it('does not add the tools without the forks option', async () => {
        env.llm.script(say('hi'))
        await env.send(env.agent(), 'hello')

        expect(JSON.stringify(env.llm.call(0).toolList)).not.toContain('harness_start_forks')
    })

    it('refuses to start forks from a fork', async () => {
        const parent = new ObjectId().toString()
        env.llm.script(say('ok'))
        await env.send(agent(), 'hello')
        const chat = env.db.chats.all()[0]
        env.db.chats.patch(chat._id, { parentChatId: new ObjectId(parent) })
        env.llm.script({ actions: [act('harness_start_forks', { instruction: 'x', items })] }, say('cannot'), say('cannot'))
        const second: any = await env.send(agent(), 'again', chat._id.toString())

        expect(second.data.state.status).toBe(AgentStatus.AWAITING_USER_CONFIRMATION)
        await env.send(agent(), 'yes', chat._id.toString())

        expect(JSON.stringify(env.actions())).toContain('cannot start more forks')
        expect(forks()).toHaveLength(0)
    })

    it('rejects invalid options', () => {
        expect(() => agent({ maxDepth: 0 })).toThrow('forks.maxDepth')
        expect(() => agent({ maxPerGroup: 0 })).toThrow('forks.maxPerGroup')
    })
})
