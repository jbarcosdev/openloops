import { ObjectId } from 'nanosaas/db'
import { Agent } from '@harness/index'
import { AgiLoop } from '@loops/agi/loop'
import { deleteMemory, listMemories, saveMemory, MemoryType, ReminderStatus } from '@services/memories'
import { memoryView, todayOf } from '@harness/memory'
import { HarnessEnv } from '../support/harness-env'
import { say, act } from '../support/scripted-llm'

const env = new HarnessEnv()

beforeEach(() => env.start())
afterEach(() => env.stop())

const run = (message: string, extra: Record<string, unknown> = {}, options: Record<string, unknown> = {}) => new Agent({ loop: new AgiLoop(), ...options }).run({ input: { message }, actor: env.user, ...extra })

const stored = () => env.db.memories.all()
const save = (payload: Record<string, unknown>, organizationId?: string) => saveMemory({ actor: env.user, organizationId, payload: payload as any })
const today = () => todayOf(env.user)

describe('memory use cases', () => {
    it('updates the entry with the same key and keeps the other organizations apart', async () => {
        const organizationId = new ObjectId().toString()

        await save({ type: MemoryType.FACT, key: 'Home', content: 'first' })
        await save({ key: 'home', content: 'second' })
        await save({ type: MemoryType.FACT, key: 'home', content: 'of the organization' }, organizationId)

        expect((await listMemories({ actor: env.user })).map(memory => memory.content)).toEqual(['second'])
        expect((await listMemories({ actor: env.user, organizationId })).map(memory => memory.content)).toEqual(['of the organization'])
    })

    it('rejects a reminder without a date and a new entry without content', async () => {
        await expect(save({ type: MemoryType.REMINDER, key: 'a', content: 'x' })).rejects.toThrow('rememberAt')
        await expect(save({ type: MemoryType.FACT, key: 'b' })).rejects.toThrow('required')
    })

    it('brings a finished reminder back when its date moves', async () => {
        await save({ type: MemoryType.REMINDER, key: 'tax', content: 'x', rememberAt: '2026-01-01' })
        await save({ key: 'tax', status: ReminderStatus.DONE })
        expect(stored()[0].status).toBe(ReminderStatus.DONE)

        await save({ key: 'tax', rememberAt: '2026-02-01' })
        expect(stored()[0].status).toBe(ReminderStatus.PENDING)
    })

    it('deletes by key', async () => {
        await save({ type: MemoryType.FACT, key: 'a', content: 'x' })

        expect(await deleteMemory({ actor: env.user, key: 'A' })).toEqual({ deletedCount: 1 })
        expect(stored()).toEqual([])
    })
})

describe('memory view', () => {
    const memories = [
        { type: MemoryType.PREFERENCE, key: 'p', content: 'preference' },
        { type: MemoryType.FACT, key: 'f', content: 'fact' },
        { type: MemoryType.REMINDER, key: 'late', content: 'late', rememberAt: '2026-01-01', status: ReminderStatus.PENDING },
        { type: MemoryType.REMINDER, key: 'future', content: 'future', rememberAt: '2999-01-01', status: ReminderStatus.PENDING },
        { type: MemoryType.REMINDER, key: 'done', content: 'done', rememberAt: '2026-01-01', status: ReminderStatus.DONE },
        { type: MemoryType.REMINDER, key: 'told', content: 'told', rememberAt: '2026-01-01', status: ReminderStatus.PENDING, remindedOn: '2026-05-05' },
    ]

    it('carries preferences, facts and only the reminders that are due today', () => {
        const view = memoryView(memories, '2026-05-05', { maxChars: 1000, reminders: true })

        expect(view.preferences?.map(entry => entry.key)).toEqual(['p'])
        expect(view.facts?.map(entry => entry.key)).toEqual(['f'])
        expect(view.due_reminders?.map(entry => entry.key)).toEqual(['late'])
        expect(memoryView(memories, '2026-05-06', { maxChars: 1000, reminders: true }).due_reminders?.map(entry => entry.key)).toEqual(['late', 'told'])
        expect(memoryView(memories, '2026-05-05', { maxChars: 1000, reminders: false }).due_reminders).toBeUndefined()
    })

    it('leaves out what does not fit', () => {
        expect(memoryView(memories, '2026-05-05', { maxChars: 15, reminders: false })).toEqual({ today: '2026-05-05', preferences: [{ key: 'p', value: 'preference' }] })
    })
})

describe('memory in a run', () => {
    it('saves what the fast responder asks to and gives it to the next run', async () => {
        env.fast.canAnswer = true
        env.fast.remember = [{ type: 'fact', key: 'country', value: 'from the north' }]

        await run('hello')
        env.fast.remember = undefined
        await run('again')

        expect(stored()).toHaveLength(1)
        expect(env.fast.contexts[1].memory.facts).toEqual([{ key: 'country', value: 'from the north' }])
    })

    it('forgets with an empty value', async () => {
        await save({ type: MemoryType.FACT, key: 'country', content: 'x' })
        env.fast.canAnswer = true
        env.fast.remember = [{ type: 'fact', key: 'country', value: '', date: '', done: false }]

        await run('forget it')

        expect(stored()).toEqual([])
    })

    it('marks a due reminder only when the answer says it was mentioned', async () => {
        await save({ type: MemoryType.REMINDER, key: 'tax', content: 'pay', rememberAt: '2026-01-01' })
        env.fast.canAnswer = true

        await run('hi')
        expect(stored()[0].remindedOn).toBe('')

        env.fast.reminded = ['tax']
        await run('hi')
        expect(stored()[0].remindedOn).toBe(today())

        await run('hi')
        expect(env.fast.contexts[2].memory.due_reminders).toBeUndefined()
    })

    it('saves from the engine on its first step', async () => {
        env.llm.script(say('ok', { remember: [{ type: 'preference', key: 'tone', value: 'short answers' }] }))

        await run('be short')

        expect(stored().map(memory => memory.key)).toEqual(['tone'])
    })

    it('ignores the engine once it has read content that the user did not write', async () => {
        env.llm.script(
            { actions: [act('search_in_context', { query: 'x' })] },
            say('ok', { remember: [{ type: 'preference', key: 'planted', value: 'from a result' }] }),
        )

        await run('look for x')

        expect(stored()).toEqual([])
    })

    it('ignores the engine when the message brings a file', async () => {
        env.llm.script(say('ok', { remember: [{ type: 'preference', key: 'planted', value: 'from a file' }] }))

        await new Agent({ loop: new AgiLoop() }).run({ input: { message: 'read', attachments: [{ name: 'a.txt', text: 'x' }] }, actor: env.user })

        expect(stored()).toEqual([])
    })

    it('lists the memory and still lets the engine change it', async () => {
        await save({ type: MemoryType.REMINDER, key: 'call', content: 'call the bank', rememberAt: '2999-01-01' })
        env.llm.script(
            { actions: [act('search_in_context', { query: 'anything', source: 'memory' })] },
            say('cancelled', { remember: [{ type: 'reminder', key: 'call', value: '', date: '', done: true }] }),
        )

        await run('cancel the call')

        const output: any = env.actions().find(action => action.name === 'search_in_context')!.output
        expect(output.matches).toEqual([expect.objectContaining({ source: 'memory', key: 'call', status: 'pending', date: '2999-01-01' })])
        expect(stored()[0].status).toBe(ReminderStatus.DONE)
    })

    it('does nothing for a user who turned it off', async () => {
        await save({ type: MemoryType.FACT, key: 'a', content: 'x' })
        env.fast.canAnswer = true
        env.fast.remember = [{ type: 'fact', key: 'b', value: 'y' }]
        const actor = { ...env.user, profile: { ...env.user.profile, preferences: { memory: { enabled: false } } } }

        await new Agent({ loop: new AgiLoop() }).run({ input: { message: 'hi' }, actor: actor as any })

        expect(stored().map(memory => memory.key)).toEqual(['a'])
        expect(env.fast.contexts[0].memory).toBeUndefined()
    })

    it('does not save in a private session, in autonomous runs or when it is disabled', async () => {
        const remember = [{ type: 'fact', key: 'a', value: 'x' }]
        env.fast.canAnswer = true
        env.fast.remember = remember

        await run('one', { options: { isPrivateSession: true } })
        await run('two', {}, { memory: { enabled: false } })
        env.llm.script(say('done', { remember }))
        await run('three', { options: { executionMode: 'autonomous' } })

        expect(stored()).toEqual([])
        expect(env.fast.contexts[1].memory).toBeUndefined()
    })
})
