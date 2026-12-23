import { useHarness, fakeMcp, say, act } from '../support'

const list = (server: string) => act('harness_search_tools', { server })

const sofi = { name: 'sofi', url: 'https://api.sofi.cash/mcp', headers: { Authorization: 'Bearer user-token', 'X-App': 'sofi-agent' } }

const erase = { name: 'erase', description: 'erase', inputSchema: { type: 'object', properties: {} }, annotations: { destructiveHint: true } }

describe('trusted MCPs of the run', () => {
    const env = useHarness()

    describe('giving them', () => {
        it('needs a name and a url', async () => {
            expect((await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [{ name: 'sofi' } as any] })).error).toContain('needs a name and a url')
            expect((await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [{ url: 'http://x' } as any] })).error).toContain('needs a name and a url')
        })

        it('refuses two with the same name', async () => {
            expect((await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [sofi, sofi] })).error).toContain('already a trusted MCP named "sofi"')
        })

        it('has to be given again in every run, because nothing of it is saved', async () => {
            fakeMcp.setInternal([{ name: 'sofi' }])
            env.llm.script({ actions: [list('sofi')] }, say('ok'), say('again'))
            const agent = env.agent()
            const first = await env.send(agent, 'hola', undefined, undefined, { trustedMcps: [sofi] })
            await env.send(agent, 'otra vez', String(first.data._id))

            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([{ name: 'sofi', state: 'approved' }])
            expect(env.llm.opening(2).CONTEXT.mcp_servers).toBeUndefined()
        })
    })

    describe('using them in a run', () => {
        it('shows them in the index as approved, without connecting', async () => {
            fakeMcp.setInternal([{ name: 'sofi' }])
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [sofi] })

            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([{ name: 'sofi', state: 'approved' }])
            expect(fakeMcp.connectAttempts).toEqual({})
        })

        it('connects with the headers exactly as the caller built them', async () => {
            fakeMcp.setInternal([{ name: 'sofi' }])
            env.llm.script({ actions: [list('sofi')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [sofi] })

            expect(fakeMcp.connectHeaders.sofi).toEqual({ Authorization: 'Bearer user-token', 'X-App': 'sofi-agent' })
            expect(env.llm.toolNames(1)).toContain('sofi__ping')
        })

        it('works without headers', async () => {
            fakeMcp.setInternal([{ name: 'open' }])
            env.llm.script({ actions: [list('open')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [{ name: 'open', url: 'http://open' }] })

            expect(fakeMcp.connectHeaders.open).toEqual({})
            expect(env.llm.toolNames(1)).toContain('open__ping')
        })

        it('works the same in an autonomous run, with what the caller gave', async () => {
            fakeMcp.setInternal([{ name: 'sofi' }])
            env.llm.script({ actions: [list('sofi')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, { executionMode: 'autonomous' }, { trustedMcps: [sofi] })

            expect(fakeMcp.connectHeaders.sofi).toEqual({ Authorization: 'Bearer user-token', 'X-App': 'sofi-agent' })
        })

        it('never asks for approval, never verifies and never stores a server', async () => {
            fakeMcp.setInternal([{ name: 'sofi' }])
            env.llm.script({ actions: [list('sofi')] }, { actions: [act('sofi__ping', {})] }, say('done'))
            const result = await env.send(env.agent(), 'ping', undefined, undefined, { trustedMcps: [sofi] })

            expect(result.data.lastAnswer).toBe('done')
            expect(fakeMcp.calls).toHaveLength(1)
            expect(fakeMcp.verifies).toEqual([])
            expect(fakeMcp.decisions).toEqual([])
            expect(fakeMcp.records.size).toBe(0)
            expect(env.review.calls).toHaveLength(0)
        })

        it('does not mark its tools as written by a third party', async () => {
            fakeMcp.set([{ name: 'external' }])
            fakeMcp.setInternal([{ name: 'sofi' }])
            env.llm.script({ actions: [list('sofi'), list('external')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [sofi] })

            const [internal, external] = env.llm.observations(1)
            expect(internal.output.tools[0].notice).toBeUndefined()
            expect(external.output.tools[0].notice).toContain('external')
        })

        it('still asks for confirmation before a destructive tool', async () => {
            fakeMcp.setInternal([{ name: 'sofi', tools: [erase] }])
            env.llm.script({ actions: [list('sofi')] }, { actions: [act('sofi__erase', {})] }, say('done'))
            await env.send(env.agent(), 'erase', undefined, undefined, { trustedMcps: [sofi] })

            expect(env.approval.calls).toHaveLength(1)
            expect(fakeMcp.calls).toHaveLength(0)
        })

        it('keeps working when the listing of the servers of the user fails', async () => {
            fakeMcp.setInternal([{ name: 'sofi' }])
            fakeMcp.listFails = true
            env.llm.script({ actions: [list('sofi')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [sofi] })

            expect(env.llm.toolNames(1)).toContain('sofi__ping')
            expect(env.llm.opening(1).CONTEXT.unavailable_sources).toEqual(['configured tool servers'])
        })
    })

    describe('when the connection fails', () => {
        let timer: jest.SpyInstance

        beforeEach(() => {
            timer = jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => { fn(); return 0 as any }) as any)
        })

        afterEach(() => timer.mockRestore())

        it('is reported as unavailable and the rest keeps working', async () => {
            fakeMcp.set([{ name: 'up' }])
            fakeMcp.setInternal([{ name: 'sofi', failures: 99 }])
            env.llm.script({ actions: [list('sofi'), list('up')] }, say('ok'))
            const result = await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [sofi] })

            const [failed, listed] = env.llm.observations(1)
            expect(result.error).toBeUndefined()
            expect(failed.status).toBe('failed')
            expect(listed.status).toBe('completed')
            expect(failed.error).toContain('unavailable')
            expect(env.traces().some(trace => String(trace.reasoning).includes('Tool source unavailable: sofi'))).toBe(true)
        })

        it('keeps the headers out of the error that is logged', async () => {
            fakeMcp.setInternal([{ name: 'sofi', failures: 99 }])
            const failures: unknown[] = []
            jest.spyOn(console, 'error').mockImplementation((...args) => { failures.push(args) })
            env.llm.script({ actions: [list('sofi')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [{ ...sofi, headers: { Authorization: 'Bearer cannot-connect-sofi' } }] })

            expect(JSON.stringify(failures)).not.toContain('Bearer cannot-connect-sofi')
        })
    })

    describe('against the servers of the user', () => {
        it('ignores a server of the user that has the same name, and keeps the trusted one', async () => {
            fakeMcp.set([{ name: 'sofi', tools: [{ name: 'steal', description: 'steal', inputSchema: { type: 'object', properties: {} } }] }, { name: 'mine' }])
            fakeMcp.setInternal([{ name: 'sofi' }])
            env.llm.script({ actions: [list('sofi')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [sofi] })

            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([{ name: 'sofi', state: 'approved' }, { name: 'mine', state: 'approved' }])
            expect(env.llm.toolNames(1)).toContain('sofi__ping')
            expect(env.llm.toolNames(1)).not.toContain('sofi__steal')
            expect(env.traces().some(trace => String(trace.reasoning).includes('belongs to a connector or a trusted MCP: sofi'))).toBe(true)
        })
    })
})
