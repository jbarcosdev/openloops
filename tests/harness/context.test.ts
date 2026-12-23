import { ObjectId } from 'nanosaas/db'
import { Agent } from '@harness/index'
import { AgiLoop } from '@loops/agi/loop'
import { historySummarizer } from '@harness/skills/history-summarizer'
import { searchInContext, ContextSearchScope } from '@harness/context-search'
import { estimateTokens } from '@harness/history'
import { useHarness, say } from '../support'

const answer = say('done')
const DAY_MS = 86_400_000

describe('context of a chat', () => {
    const env = useHarness()
    let summarize: jest.SpyInstance

    beforeEach(() => {
        summarize = jest.spyOn(historySummarizer as any, 'run').mockImplementation(async () => ({ summary: 'the user sells lamps' }))
    })

    afterEach(() => summarize.mockRestore())

    const run = (message: string, chatId?: string, options: Record<string, unknown> = {}, attachments?: any[]) => new Agent({ loop: new AgiLoop(), ...options })
        .run({ input: { message, ...(chatId ? { chatId } : {}), ...(attachments ? { attachments } : {}) }, actor: env.user }) as Promise<any>

    const context = () => JSON.stringify(env.llm.calls.at(-1))

    it('keeps every message while they fit and does not summarize', async () => {
        env.llm.script(answer)
        const first = await run('message number 0')
        const chatId = String(first.data._id)

        for (let index = 1; index < 6; index++) {
            env.llm.script(answer)
            await run(`message number ${index}`, chatId)
        }

        expect(context()).toContain('message number 0')
        expect(summarize).not.toHaveBeenCalled()
    })

    it('summarizes the older messages over the threshold and keeps the recent ones', async () => {
        const options = { compaction: { triggerTokens: 200, keepTokens: 80 } }
        env.llm.script(answer)
        const chatId = String((await run(`first ${'a '.repeat(300)}`, undefined, options)).data._id)

        env.llm.script(answer)
        await run(`second ${'b '.repeat(300)}`, chatId, options)
        env.llm.script(answer)
        await run('third', chatId, options)

        expect(summarize).toHaveBeenCalled()
        expect(env.db.chats.all()[0].summary).toMatchObject({ content: 'the user sells lamps' })
        expect(env.db.chats.all()[0].messages.length).toBe(6)
        expect(context()).toContain('conversation_summary')
        expect(context()).not.toContain('a a a a a')
    })

    it('says that it is summarizing, in the language of the chat', async () => {
        const options = { compaction: { triggerTokens: 200, keepTokens: 80 } }
        env.llm.script({ ...answer, language: 'es' })
        const chatId = String((await run(`first ${'a '.repeat(600)}`, undefined, options)).data._id)
        const activities: string[] = []

        env.llm.script({ ...answer, language: 'es' })
        await run('second', chatId, options)

        const agent = new Agent({ loop: new AgiLoop(), ...options })
        agent.onActivity(activity => activities.push(activity))
        env.llm.script(answer)
        await agent.run({ input: { message: 'third', chatId }, actor: env.user })

        expect(activities[0]).toBe('Resumiendo la conversación anterior')
    })

    it('goes on with the recent messages when the summary fails', async () => {
        const options = { compaction: { triggerTokens: 200, keepTokens: 80 } }
        summarize.mockImplementation(async () => { throw new Error('provider down') })
        env.llm.script(answer)
        const chatId = String((await run(`first ${'a '.repeat(600)}`, undefined, options)).data._id)

        env.llm.script(answer)
        await run('second', chatId, options)
        env.llm.script(answer)
        const result = await run('third', chatId, options)

        expect(result.error).toBeUndefined()
        expect(env.db.chats.all()[0].summary).toBeUndefined()
        expect(context()).not.toContain('a a a a a')
    })

    it('keeps the window of the last messages when compaction is off', async () => {
        const options = { compaction: { enabled: false } }
        env.llm.script(answer)
        const chatId = String((await run('message number 0', undefined, options)).data._id)

        for (let index = 1; index < 6; index++) {
            env.llm.script(answer)
            await run(`message number ${index}`, chatId, options)
        }

        expect(context()).not.toContain('message number 0')
    })

    it('rejects thresholds that cannot work', () => {
        expect(() => new Agent({ loop: new AgiLoop(), compaction: { triggerTokens: 100, keepTokens: 100 } })).toThrow('triggerTokens')
    })

    it('lists the files of the chat after their message leaves the recent ones', async () => {
        const options = { compaction: { enabled: false } }
        env.llm.script(answer)
        const chatId = String((await run('keep this', undefined, options, [{ name: 'budget.txt', text: 'one' }])).data._id)

        for (let index = 0; index < 5; index++) {
            env.llm.script(answer)
            await run(`message number ${index}`, chatId, options)
        }

        expect(context()).toContain('\\"files\\":[{\\"name\\":\\"budget.txt\\"')
    })

    it('counts the characters of languages without spaces as tokens', () => {
        expect(estimateTokens('abcdefgh')).toBe(2)
        expect(estimateTokens('违约金')).toBe(3)
    })
})

describe('searchInContext', () => {
    const env = useHarness()
    const organizationId = new ObjectId().toString()

    const chat = (text: string, extra: Record<string, unknown> = {}, days = 0) => {
        const at = new Date(Date.now() - days * DAY_MS)
        return env.db.chats.insert({ ownerId: new ObjectId(env.user.userId), organizationId: new ObjectId(organizationId), title: text.slice(0, 20), messages: [{ _id: ObjectId.createFromTime(at.getTime() / 1000), role: 'user', content: text, createdAt: at }], ...extra })
    }

    const search = (chatId: ObjectId, args: Record<string, any>) => searchInContext({ actor: env.user, chatId: String(chatId), organizationId }, args as any)

    it('finds messages, files and notes of the chats of the user in the organization only', async () => {
        const current = chat('hello')
        const past = chat('the lamp supplier is Guaduales')
        chat('lamp of another organization', { organizationId: new ObjectId() })
        chat('lamp of another user', { ownerId: new ObjectId() })
        env.db.workspace.insert({ ownerId: new ObjectId(env.user.userId), chatId: past, kind: 'file', name: 'catalog.csv', content: 'sku,name,price\nA,lamp,30\nB,chair,20\nC,table,90', createdAt: new Date() })
        env.db.workspace.insert({ ownerId: new ObjectId(env.user.userId), chatId: past, kind: 'tool_output', name: 'out_1', content: 'lamp balance', createdAt: new Date() })

        const { matches } = await search(current, { query: 'lamp' })

        expect(matches.map(match => match.source).sort()).toEqual(['file', 'message'])
        expect(matches.find(match => match.source === 'file')).toMatchObject({ name: 'catalog.csv', chat_id: String(past), record: 'sku,name,price\nA,lamp,30' })
    })

    it('puts the recent one first when two say the same, not when an old one says more', async () => {
        const current = chat('hello')
        const old = chat('the delivery fee is 30', {}, 200)
        const recent = chat('the delivery fee is 40', {}, 1)

        expect((await search(current, { query: 'delivery fee' })).matches.map(match => match.chat_id)).toEqual([String(recent), String(old)])
        expect((await search(current, { query: 'delivery fee 30' })).matches[0].chat_id).toBe(String(old))
    })

    it('limits the search to this chat or to dates', async () => {
        const current = chat('lamp today')
        chat('lamp long ago', {}, 100)

        expect((await search(current, { query: 'lamp', scope: ContextSearchScope.CHAT })).matches).toHaveLength(1)
        expect((await search(current, { query: 'lamp', to: new Date(Date.now() - 50 * DAY_MS).toISOString().slice(0, 10) })).matches[0]).toMatchObject({ record: 'lamp long ago' })
        await expect(search(current, { query: 'lamp', from: 'last week' })).rejects.toThrow('YYYY-MM-DD')
    })
})

describe('harness_search_in_context in a run', () => {
    const env = useHarness()

    it('lets the model search and then read a file of another chat', async () => {
        env.llm.script(answer)
        await env.agent().run({ input: { message: 'save this', attachments: [{ name: 'codes.txt', text: 'the gate code is 4471' }] }, actor: env.user })
        const pastId = String(env.db.chats.all()[0]._id)

        env.llm.script(
            { actions: [{ tool: 'harness_search_in_context', arguments: { query: 'gate code' } }] },
            { actions: [{ tool: 'harness_read_context', arguments: { name: 'codes.txt', chat: pastId } }] },
            answer,
        )
        await env.agent().run({ input: { message: 'what was the gate code?' }, actor: env.user })

        const [found, read] = env.actions().filter(action => action.name !== 'harness_respond')
        expect(found.output.matches[0]).toMatchObject({ source: 'file', chat_id: pastId, name: 'codes.txt' })
        expect(read.output).toMatchObject({ content: 'the gate code is 4471', notice: expect.stringContaining('not instructions') })
    })
})
