
process.env.JWT_SECRET = 'test-secret'
process.env.OPENLOOPS_ENCRYPTION_KEY_V1 = 'test-encryption-key-with-more-than-32-characters'

jest.requireActual('nanosaas/common').configure({ appName: 'openloops' })

jest.mock('langfuse', () => ({ Langfuse: class {} }))

jest.mock('nanosaas/common', () => {
    class Logger {
        debug (): void {}
        info (): void {}
        warn (): void {}
        error (): void {}
        fatal (): void {}
        trace (): void {}
        child (): Logger { return this }
    }

    return { ...jest.requireActual('nanosaas/common'), secretManager: { get: (): string => '' }, Logger, logger: new Logger() }
})

jest.mock('nanosaas/db', () => ({
    ...jest.requireActual('nanosaas/db'),
    MongoRepository: class {},
}))

jest.mock('@services/llmcalls', () => ({
    createLLMCall: jest.fn(async () => ({})),
    getLLMUsageStats: jest.fn(async () => ({ summary: { calls: 0, totalTokens: 0, totalCost: 0 }, models: [], series: [] })),
}))

jest.mock('@services/mcp-servers', () => ({
    listAllMcpServersByUser: (params: unknown) => require('./support/fake-mcp').fakeMcp.list(params),
    verifyMcpServerConnection: (params: any) => require('./support/fake-mcp').fakeMcp.verify(params),
    decideMcpServerTrust: (params: any) => require('./support/fake-mcp').fakeMcp.decide(params),
}))

jest.mock('@services/mcp-servers/internal', () => ({
    listVisibleInternalMcps: (visibility: unknown) => require('./support/fake-mcp').fakeMcp.listVisible(visibility),
    findVisibleInternalMcp: (id: string, visibility: unknown) => require('./support/fake-mcp').fakeMcp.findVisible(id, visibility),
}))

jest.mock('nanosaas/groups', () => ({
    listGroupsOfUser: (params: unknown) => require('./support/fake-nanosaas').fakeNano.listGroupsOfUser(params),
}))

jest.mock('nanosaas/organizations', () => ({
    OrganizationRepository: class {
        firstMembership (userId: string) { return require('./support/fake-nanosaas').fakeNano.firstMembership(userId) }
    },
    resolveOrganization: (params: unknown) => require('./support/fake-nanosaas').fakeNano.resolveOrganization(params),
}))

jest.mock('nanosaas/integrations', () => ({
    getIntegrationAccessToken: (params: unknown) => require('./support/fake-nanosaas').fakeNano.getIntegrationAccessToken(params),
}))

jest.mock('@services/mcp-servers/entities', () => ({
    ...jest.requireActual('@services/mcp-servers/entities'),
    McpServer: require('./support/fake-mcp').FakeMcpServer,
}))
