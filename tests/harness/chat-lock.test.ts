import { Agent, AgentStatus, AGENT_ERROR_CODES } from '@harness/index'
import { useHarness, makeLoop } from '../support'

describe('One run at a time in a chat', () => {
    const env = useHarness()

    const idle = () => makeLoop({ initialNode: 'a', nodes: { a: async ctx => { ctx.chat.state.setStatus(AgentStatus.IDLE) } } })
    const waiting = (gate: Promise<void>, started?: () => void) => makeLoop({ initialNode: 'a', nodes: { a: async ctx => { started?.(); await gate; ctx.chat.state.setStatus(AgentStatus.IDLE) } } })
    const send = (agent: Agent, chatId?: string) => agent.run({ input: { message: 'x', ...(chatId ? { chatId } : {}) }, actor: env.user })
    const chatId = async () => String((await send(new Agent({ loop: idle() }))).data!._id)
    const lock = (id: string) => env.db.chats.findById(id)?.runLock

    it('does not start a run in a chat that another run is using', async () => {
        const id = await chatId()
        let open!: () => void
        const gate = new Promise<void>(resolve => { open = resolve })
        let started!: () => void
        const running = new Promise<void>(resolve => { started = resolve })

        const first = send(new Agent({ loop: waiting(gate, started) }), id)

        await running

        const second = await send(new Agent({ loop: idle() }), id)

        expect(second.errorCode).toBe(AGENT_ERROR_CODES.CHAT_BUSY)
        expect(second.data).toBeUndefined()
        expect(env.db.chats.findById(id)?.messages).toHaveLength(2)

        open()
        await first

        expect((await send(new Agent({ loop: idle() }), id)).errorCode).toBeUndefined()
    })

    it('releases the chat when the run ends, fails or is blocked', async () => {
        const id = await chatId()

        expect(lock(id)).toBeUndefined()

        await send(new Agent({ loop: makeLoop({ initialNode: 'a', nodes: { a: async () => { throw new Error('boom') } } }) }), id)
        expect(lock(id)).toBeUndefined()

        await send(new Agent({ loop: idle(), guards: [{ name: 'deny', type: 'input', ref: 'x', check: async () => ({ allowed: false, reason: 'no' }) } as any] }), id)
        expect(lock(id)).toBeUndefined()
    })

    it('reserves a new chat while its first run is going', async () => {
        let open!: () => void
        const gate = new Promise<void>(resolve => { open = resolve })
        let started!: () => void
        const running = new Promise<void>(resolve => { started = resolve })

        const first = send(new Agent({ loop: waiting(gate, started) }))

        await running

        const [stored] = env.db.chats.all()

        expect(lock(String(stored._id))?.holder).toBeDefined()

        open()
        await first

        expect(lock(String(stored._id))).toBeUndefined()
    })

    it('takes a chat whose lease has ended, which a run that died left behind', async () => {
        const id = await chatId()

        env.db.chats.mutateQuietly(id, doc => { doc.runLock = { holder: 'dead-run', until: new Date(Date.now() - 1) }; return true })

        expect((await send(new Agent({ loop: idle() }), id)).errorCode).toBeUndefined()
        expect(lock(id)).toBeUndefined()
    })

    it('does not take a chat whose lease is still valid', async () => {
        const id = await chatId()

        env.db.chats.mutateQuietly(id, doc => { doc.runLock = { holder: 'other-run', until: new Date(Date.now() + 60_000) }; return true })

        expect((await send(new Agent({ loop: idle() }), id)).errorCode).toBe(AGENT_ERROR_CODES.CHAT_BUSY)
        expect(lock(id)?.holder).toBe('other-run')
    })

    it('keeps the chat reserved with a heartbeat while a slow run goes on', async () => {
        jest.useFakeTimers({ advanceTimers: true })

        try {
            const id = await chatId()
            let open!: () => void
            const gate = new Promise<void>(resolve => { open = resolve })
            let started!: () => void
            const running = new Promise<void>(resolve => { started = resolve })
            const first = send(new Agent({ loop: waiting(gate, started), runLeaseMs: 3_000 }), id)

            await running
            await jest.advanceTimersByTimeAsync(10_000)

            expect(new Date(lock(id).until).getTime()).toBeGreaterThan(Date.now())
            expect((await send(new Agent({ loop: idle() }), id)).errorCode).toBe(AGENT_ERROR_CODES.CHAT_BUSY)

            open()
            await first
        } finally {
            jest.useRealTimers()
        }
    })

    it('stops without saving when another run took the chat over', async () => {
        jest.useFakeTimers({ advanceTimers: true })

        try {
            const id = await chatId()
            let open!: () => void
            const gate = new Promise<void>(resolve => { open = resolve })
            let started!: () => void
            const running = new Promise<void>(resolve => { started = resolve })
            const first = send(new Agent({ loop: waiting(gate, started), runLeaseMs: 3_000 }), id)

            await running
            env.db.chats.mutateQuietly(id, doc => { doc.runLock = { holder: 'taker', until: new Date(Date.now() + 60_000) }; return true })
            await jest.advanceTimersByTimeAsync(2_000)
            open()

            const result = await first

            expect(result.errorCode).toBe(AGENT_ERROR_CODES.CHAT_LOCK_LOST)
            expect(lock(id)?.holder).toBe('taker')
        } finally {
            jest.useRealTimers()
        }
    })

    it('rejects a lease that is not valid', () => {
        expect(() => new Agent({ loop: idle(), runLeaseMs: 0 })).toThrow('runLeaseMs')
        expect(() => new Agent({ loop: idle(), runLeaseMs: 1.5 })).toThrow('runLeaseMs')
    })
})
