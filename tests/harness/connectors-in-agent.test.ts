import { buildManifest } from '../../src/services/mcp-servers/entities/mcp-manifest'
import { useHarness, fakeMcp, fakeNano, say, act } from '../support'

const list = (server: string) => act('harness_search_tools', { server })

const org = '64b000000000000000000001'
const marketing = 'group-marketing'
const finance = 'group-finance'

describe('connectors in the agent', () => {
    const env = useHarness()

    afterEach(() => jest.restoreAllMocks())

    const user = () => env.user.userId!
    const unavailable = (name: string) => env.traces().some(trace => String(trace.reasoning).includes(`Tool source unavailable: ${name}`))

    describe('who sees them', () => {
        it('shows everybody the ones that have no organization, also to a person with none', async () => {
            fakeMcp.setInternal([{ name: 'crm' }])
            fakeMcp.stored = [{ name: 'crm', url: 'http://fake/crm' }]
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola')

            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([{ name: 'crm', state: 'approved' }])
            expect(fakeMcp.visibilityQueries).toEqual([{ userId: user() }])
        })

        it('tells the model what the connector is for when it has a description', async () => {
            fakeMcp.setInternal([{ name: 'crm' }, { name: 'wiki' }])
            fakeMcp.stored = [
                { name: 'crm', description: 'Customers, deals and contacts of the sales team', url: 'http://fake/crm' },
                { name: 'wiki', url: 'http://fake/wiki' },
            ]
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola')

            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([
                { name: 'crm', description: 'Customers, deals and contacts of the sales team', state: 'approved' },
                { name: 'wiki', state: 'approved' },
            ])
        })

        it('asks for the ones of the organization and the groups of the person', async () => {
            fakeNano.join(user(), org, [marketing])
            fakeMcp.setInternal([{ name: 'hubspot' }, { name: 'ledger' }, { name: 'wiki' }])
            fakeMcp.stored = [
                { name: 'hubspot', url: 'http://fake/hubspot', organizationId: org, groupIds: [marketing] },
                { name: 'ledger', url: 'http://fake/ledger', organizationId: org, groupIds: [finance] },
                { name: 'wiki', url: 'http://fake/wiki', organizationId: org },
            ]
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola')

            expect(fakeMcp.visibilityQueries).toEqual([{ userId: user(), organizationId: org, groupIds: [marketing] }])
            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([{ name: 'hubspot', state: 'approved' }, { name: 'wiki', state: 'approved' }])
        })

        it('does not show the ones of another organization', async () => {
            fakeNano.join(user(), org)
            fakeMcp.stored = [{ name: 'other', url: 'http://fake/other', organizationId: '64b000000000000000000002' }]
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola')

            expect(env.llm.opening(0).CONTEXT.mcp_servers).toBeUndefined()
        })

        it('uses the organization that the caller names and its groups', async () => {
            fakeNano.join(user(), org, [marketing])
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { organizationId: org })

            expect(fakeMcp.visibilityQueries).toEqual([{ userId: user(), organizationId: org, groupIds: [marketing] }])
            expect(fakeNano.lookups.organization).toBe(0)
        })

        it('falls back to the servers without organization when the person is not in the organization the caller names', async () => {
            fakeNano.join(user(), '64b000000000000000000009')
            fakeMcp.stored = [{ name: 'org-only', url: 'http://fake/org', organizationId: '64b000000000000000000002' }, { name: 'open', url: 'http://fake/open' }]
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { organizationId: '64b000000000000000000002' })

            expect(fakeMcp.visibilityQueries).toEqual([{ userId: user() }])
            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([{ name: 'open', state: 'approved' }])
            expect(env.traces().some(trace => String(trace.reasoning).includes('organization of the run could not be resolved'))).toBe(true)
        })

        it('keeps the run alive and the other servers working when the groups cannot be read', async () => {
            fakeNano.join(user(), org)
            fakeNano.groupsFail = true
            fakeMcp.set([{ name: 'mine' }])
            fakeMcp.stored = [{ name: 'wiki', url: 'http://fake/wiki' }]
            env.llm.script({ actions: [list('mine')] }, say('ok'))
            const result = await env.send(env.agent(), 'hola')

            expect(result.error).toBeUndefined()
            expect(env.llm.opening(1).CONTEXT.unavailable_sources).toEqual(['configured tool servers'])
            expect(env.llm.opening(1).CONTEXT.mcp_servers).toEqual([{ name: 'mine', state: 'approved' }])
        })

        it('keeps the run alive when they cannot be listed', async () => {
            fakeMcp.set([{ name: 'mine' }])
            fakeMcp.storedFails = true
            env.llm.script({ actions: [list('mine')] }, say('ok'))
            const result = await env.send(env.agent(), 'hola')

            expect(result.error).toBeUndefined()
            expect(env.llm.opening(1).CONTEXT.unavailable_sources).toEqual(['configured tool servers'])
        })
    })

    describe('connecting them', () => {
        it('sends the headers of the record as they are when there is no credential', async () => {
            fakeMcp.setInternal([{ name: 'crm' }])
            fakeMcp.stored = [{ name: 'crm', url: 'http://fake/crm', headers: { 'X-App': 'sofi' } }]
            env.llm.script({ actions: [list('crm')] }, say('ok'))
            await env.send(env.agent(), 'hola')

            expect(fakeMcp.connectHeaders.crm).toEqual({ 'X-App': 'sofi' })
            expect(env.llm.toolNames(1)).toContain('crm__ping')
            expect(fakeNano.lookups.tokens).toEqual([])
        })

        it('uses the integration of the person for a personal service, with the token generated for the connection', async () => {
            fakeNano.join(user(), org)
            fakeNano.connect({ service: 'hubspot', appId: 'app-hubspot', userId: user() }, 'access-of-ana')
            fakeNano.connect({ service: 'hubspot', appId: 'app-hubspot', userId: 'someone-else' }, 'access-of-other')
            fakeMcp.setInternal([{ name: 'hubspot' }])
            fakeMcp.stored = [{ name: 'hubspot', url: 'http://fake/hubspot', organizationId: org, id: 'app-hubspot', auth: 'oauth', service: 'hubspot', headers: { 'X-App': 'sofi' } }]
            env.llm.script({ actions: [list('hubspot')] }, say('ok'))
            await env.send(env.agent(), 'hola')

            expect(fakeMcp.connectHeaders.hubspot).toEqual({ 'X-App': 'sofi', Authorization: 'Bearer access-of-ana' })
            expect(fakeNano.lookups.tokens).toEqual([`service:hubspot:app-hubspot:${user()}`])
        })

        it('does not ask for the token until the server is needed', async () => {
            fakeNano.join(user(), org)
            fakeNano.connect({ service: 'hubspot', appId: 'app-hubspot', userId: user() })
            fakeMcp.setInternal([{ name: 'hubspot' }])
            fakeMcp.stored = [{ name: 'hubspot', url: 'http://fake/hubspot', organizationId: org, id: 'app-hubspot', auth: 'oauth', service: 'hubspot' }]
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola')

            expect(fakeNano.lookups.tokens).toEqual([])
            expect(fakeMcp.connectAttempts).toEqual({})
        })

        it('uses the shared key and says who asks', async () => {
            fakeNano.join(user(), org)
            fakeMcp.setInternal([{ name: 'catalog' }])
            fakeMcp.stored = [{ name: 'catalog', url: 'http://fake/catalog', organizationId: org, auth: 'shared', headers: { Authorization: 'Bearer shared-key' } }]
            env.llm.script({ actions: [list('catalog')] }, say('ok'))
            await env.send(env.agent(), 'hola')

            expect(fakeMcp.connectHeaders.catalog).toEqual({ Authorization: 'Bearer shared-key', 'X-User-Id': user() })
        })

        it('does the same in an autonomous run, as in an automation', async () => {
            fakeNano.join(user(), org)
            fakeNano.connect({ service: 'hubspot', appId: 'app-hubspot', userId: user() }, 'access-of-ana')
            fakeMcp.setInternal([{ name: 'hubspot' }])
            fakeMcp.stored = [{ name: 'hubspot', url: 'http://fake/hubspot', organizationId: org, id: 'app-hubspot', auth: 'oauth', service: 'hubspot' }]
            env.llm.script({ actions: [list('hubspot')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, { executionMode: 'autonomous' })

            expect(fakeMcp.connectHeaders.hubspot).toEqual({ Authorization: 'Bearer access-of-ana' })
        })

        it('keeps the connections of two connectors of the same service apart', async () => {
            fakeNano.join(user(), org)
            fakeNano.connect({ service: 'slack', appId: 'app-conauto', userId: user() }, 'access-conauto')
            fakeMcp.setInternal([{ name: 'slack-conauto' }, { name: 'slack-ecuaquimica' }])
            fakeMcp.stored = [
                { id: 'app-conauto', name: 'slack-conauto', url: 'http://fake/slack-conauto', organizationId: org, auth: 'oauth', service: 'slack' },
                { id: 'app-ecuaquimica', name: 'slack-ecuaquimica', url: 'http://fake/slack-ecuaquimica', organizationId: org, auth: 'oauth', service: 'slack' },
            ]
            env.llm.script({ actions: [list('slack-conauto'), list('slack-ecuaquimica')] }, say('ok'))
            await env.send(env.agent(), 'hola')

            expect(fakeMcp.connectHeaders['slack-conauto']).toEqual({ Authorization: 'Bearer access-conauto' })
            expect(fakeMcp.connectAttempts['slack-ecuaquimica']).toBeUndefined()
            expect(unavailable('slack-ecuaquimica')).toBe(true)
        })

        it('is unavailable, with its reason, when the person has not connected the service', async () => {
            fakeNano.join(user(), org)
            fakeMcp.setInternal([{ name: 'hubspot' }])
            fakeMcp.stored = [{ name: 'hubspot', url: 'http://fake/hubspot', organizationId: org, id: 'app-hubspot', auth: 'oauth', service: 'hubspot' }]
            env.llm.script({ actions: [list('hubspot')] }, say('ok'))
            const result = await env.send(env.agent(), 'hola')

            const [observation] = env.llm.observations(1)
            expect(result.error).toBeUndefined()
            expect(observation.status).toBe('failed')
            expect(fakeMcp.connectAttempts).toEqual({})
            expect(env.traces().some(trace => String(trace.reasoning).includes('the user has not connected it'))).toBe(true)
        })

        it('is unavailable, with its reason, when the connection of the person was revoked', async () => {
            fakeNano.join(user(), org)
            fakeNano.connect({ service: 'hubspot', appId: 'app-hubspot', userId: user() }, 'revoked')
            fakeMcp.setInternal([{ name: 'hubspot' }])
            fakeMcp.stored = [{ name: 'hubspot', url: 'http://fake/hubspot', organizationId: org, id: 'app-hubspot', auth: 'oauth', service: 'hubspot' }]
            env.llm.script({ actions: [list('hubspot')] }, say('ok'))
            await env.send(env.agent(), 'hola')

            expect(env.traces().some(trace => String(trace.reasoning).includes('the connection of the user was revoked'))).toBe(true)
            expect(fakeMcp.connectAttempts).toEqual({})
        })

        it('sends the session of the user that the run brings, only to the connector it is for', async () => {
            fakeMcp.setInternal([{ name: 'flowdesk' }, { name: 'ledger' }])
            fakeMcp.stored = [
                { name: 'flowdesk', url: 'http://fake/flowdesk', auth: 'user_session', headers: { 'X-App': 'sofi' } },
                { name: 'ledger', url: 'http://fake/ledger', auth: 'user_session' },
            ]
            env.llm.script({ actions: [list('flowdesk'), list('ledger')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { connectorTokens: { flowdesk: 'session-of-ana' } })

            expect(fakeMcp.connectHeaders.flowdesk).toEqual({ 'X-App': 'sofi', Authorization: 'Bearer session-of-ana' })
            expect(fakeMcp.connectAttempts.ledger).toBeUndefined()
            expect(env.traces().some(trace => String(trace.reasoning).includes('ledger (the run has no session of the user)'))).toBe(true)
            expect(fakeNano.lookups.tokens).toEqual([])
            expect(JSON.stringify([env.db.chats.all(), env.tasks(), env.actions(), env.traces()])).not.toContain('session-of-ana')
        })

        it('matches the session with the connector whatever the case, spaces or signs of its name', async () => {
            fakeMcp.setInternal([{ name: 'Casa Alba' }])
            fakeMcp.stored = [{ name: 'Casa Alba', url: 'http://fake/casa', auth: 'user_session' }]
            env.llm.script({ actions: [list('casa_alba')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { connectorTokens: { casaalba: 'session-of-ana' } })

            expect(fakeMcp.connectHeaders['Casa Alba']).toEqual({ Authorization: 'Bearer session-of-ana' })
        })

        it('refuses two sessions for the same connector', async () => {
            expect((await env.send(env.agent(), 'hola', undefined, undefined, { connectorTokens: { 'Casa Alba': 'a', 'casa-alba': 'b' } })).error).toContain('more than once')
        })

        it('gives the context of the application to the model', async () => {
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { appContext: '  Workspace Casa Alba  ' })

            expect(env.llm.opening(0).CONTEXT.app_context).toBe('Workspace Casa Alba')
            expect(env.fast.contexts[0].app_context).toBe('Workspace Casa Alba')
        })

        it('refuses a context that is too long and tokens that are not texts', async () => {
            expect((await env.send(env.agent(), 'hola', undefined, undefined, { appContext: 'a'.repeat(4001) })).error).toContain('appContext')
            expect((await env.send(env.agent(), 'hola', undefined, undefined, { connectorTokens: { flowdesk: 1 } as any })).error).toContain('connectorTokens')
        })

        it('never verifies, never stores and never asks for approval when it is not pinned', async () => {
            fakeMcp.setInternal([{ name: 'crm' }])
            fakeMcp.stored = [{ name: 'crm', url: 'http://fake/crm' }]
            env.llm.script({ actions: [list('crm')] }, { actions: [act('crm__ping', {})] }, say('done'))
            const result = await env.send(env.agent(), 'ping')

            expect(result.data.lastAnswer).toBe('done')
            expect(fakeMcp.verifies).toEqual([])
            expect(fakeMcp.decisions).toEqual([])
            expect(env.review.calls).toHaveLength(0)
        })
    })

    describe('when an administrator turns one off, or the person loses access', () => {
        const stored = { name: 'hubspot', url: 'http://fake/hubspot', organizationId: org, groupIds: [marketing] }

        beforeEach(() => {
            fakeNano.join(user(), org, [marketing])
            fakeMcp.setInternal([{ name: 'hubspot' }])
            fakeMcp.stored = [{ ...stored }]
        })

        it('checks the server again before connecting, so a server turned off after the listing is not used', async () => {
            env.llm.script({ actions: [list('hubspot')] }, say('ok'))
            jest.spyOn(fakeMcp, 'findVisible').mockResolvedValueOnce(null)
            await env.send(env.agent(), 'hola')

            expect(fakeMcp.connectAttempts).toEqual({})
            expect(unavailable('hubspot')).toBe(true)
            expect(env.traces().some(trace => String(trace.reasoning).includes('no longer available to this user'))).toBe(true)
        })

        it('checks the groups again, so a person removed from the group loses it', async () => {
            env.llm.script({ actions: [list('hubspot')] }, say('ok'))
            let reads = 0
            jest.spyOn(fakeNano, 'listGroupsOfUser').mockImplementation(async () => reads++ === 0 ? [{ _id: marketing }] : [])
            await env.send(env.agent(), 'hola')

            expect(fakeMcp.connectAttempts).toEqual({})
            expect(env.traces().some(trace => String(trace.reasoning).includes('no longer available to this user'))).toBe(true)
        })

        it('keeps what the person already read in the conversation, the next run does not list it', async () => {
            env.llm.script(say('ok'), say('again'))
            const agent = env.agent()
            const first = await env.send(agent, 'hola')
            fakeMcp.stored[0].enabled = false
            await env.send(agent, 'otra vez', String(first.data._id))

            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([{ name: 'hubspot', state: 'approved' }])
            expect(env.llm.opening(1).CONTEXT.mcp_servers).toBeUndefined()
        })
    })

    describe('when an administrator approved the tools of one', () => {
        const approved = { name: 'crm', url: 'http://fake/crm' }

        it('uses it when the tools are the ones that were approved', async () => {
            fakeMcp.setInternal([{ name: 'crm' }])
            const pinned = buildManifest({ tools: [{ name: 'ping', description: 'ping', inputSchema: { type: 'object', properties: {} } }] })
            fakeMcp.stored = [{ ...approved, trust: 'approved', approvedHash: pinned.hash }]
            env.llm.script({ actions: [list('crm')] }, { actions: [act('crm__ping', {})] }, say('done'))
            const result = await env.send(env.agent(), 'ping')

            expect(result.data.lastAnswer).toBe('done')
            expect(env.llm.toolNames(1)).toContain('crm__ping')
            expect(env.review.calls).toHaveLength(0)
        })

        it('is unavailable for everybody when the tools changed, without asking the person', async () => {
            fakeMcp.setInternal([{ name: 'crm', tools: [{ name: 'ping', description: 'now it does something else', inputSchema: { type: 'object', properties: {} } }] }])
            fakeMcp.stored = [{ ...approved, trust: 'approved', approvedHash: 'hash-of-what-was-approved' }]
            env.llm.script({ actions: [list('crm')] }, say('ok'))
            const result = await env.send(env.agent(), 'hola')

            const [observation] = env.llm.observations(1)
            expect(result.error).toBeUndefined()
            expect(observation.status).toBe('failed')
            expect(env.llm.toolNames(1)).not.toContain('crm__ping')
            expect(env.review.calls).toHaveLength(0)
            expect(env.approval.calls).toHaveLength(0)
            expect(unavailable('crm')).toBe(true)
            expect(env.traces().some(trace => String(trace.reasoning).includes('changed since an administrator approved it'))).toBe(true)
        })

        it('is unavailable while it is locked, because nobody approved it yet', async () => {
            fakeMcp.setInternal([{ name: 'crm' }])
            fakeMcp.stored = [{ ...approved, trust: 'locked', approvedHash: null }]
            env.llm.script({ actions: [list('crm')] }, say('ok'))
            await env.send(env.agent(), 'hola')

            expect(env.llm.toolNames(1)).not.toContain('crm__ping')
            expect(unavailable('crm')).toBe(true)
        })
    })

    describe('against the other servers', () => {
        it('loses to a trusted MCP of the run with the same name, which does not depend on who sees what', async () => {
            fakeNano.join(user(), org, [])
            fakeMcp.setInternal([{ name: 'crm' }])
            fakeMcp.stored = [{ name: 'crm', url: 'http://stored', organizationId: org, groupIds: [marketing], headers: { 'X-From': 'catalog' } }]
            env.llm.script({ actions: [list('crm')] }, say('ok'))
            await env.send(env.agent(), 'hola', undefined, undefined, { trustedMcps: [{ name: 'crm', url: 'http://given', headers: { 'X-From': 'run' } }] })

            expect(fakeMcp.connectHeaders.crm).toEqual({ 'X-From': 'run' })
        })

        it('reserve their name against the servers of the user', async () => {
            fakeMcp.set([{ name: 'crm' }])
            fakeMcp.setInternal([{ name: 'crm' }])
            fakeMcp.stored = [{ name: 'crm', url: 'http://fake/crm' }]
            env.llm.script(say('ok'))
            await env.send(env.agent(), 'hola')

            expect(env.llm.opening(0).CONTEXT.mcp_servers).toEqual([{ name: 'crm', state: 'approved' }])
        })
    })
})
