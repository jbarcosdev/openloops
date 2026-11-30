import { Logger, Actor } from 'nanosaas/common'
import { createInternalMcp, updateInternalMcp, listInternalMcps, deleteInternalMcp, approveInternalMcp } from 'openloops/mcps/admin'

/**
 * Back office of the internal MCP servers of the catalog. It needs an admin, anyone else gets 403.
 *
 * These servers are stored in the database, trusted (the user is never asked) and loaded by the agent for the people who may see them. The users never register them.
 */
async function manageInternalMcps (organizationId: string, marketingGroupId: string) {
    const logger = new Logger()
    const admin = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!admin) throw new Error('[Demo] admin is not defined')

    /**
     * A server for the groups of marketing. Each person connects their own account of the service (an OAuth flow of `nanosaas/integrations`), and the agent asks for a fresh access token with it when the server is needed, in a chat and in an automation of that person.
     *
     * A person who has not connected it sees the server as unavailable, and the agent continues without it.
     */
    const hubspot = await createInternalMcp({
        payload: {
            name: 'hubspot',
            url: 'https://mcp.hubspot.example/mcp',
            organizationId,
            groupIds: [marketingGroupId],
            credential: { service: 'hubspot' },
        },
        actor: admin,
    })

    logger.info(hubspot, '[Demo] Created internal mcp:')

    /**
     * A server for the whole organization with a shared credential: one integration of the organization, such as the API key of a service account. The agent sends the id of the person in `X-User-Id`.
     */
    const catalog = await createInternalMcp({
        payload: {
            name: 'catalog',
            url: 'https://catalog.example.com/mcp',
            organizationId,
            credential: { integrationId: '6ab56894eb20887d1ef79999' },
            headers: { 'X-App': 'catalog-agent' },
        },
        actor: admin,
    })

    /**
     * Pins the tools that the server shows now. From then on the agent uses the server only while its tools are these ones: if they change, it is unavailable for everybody until an administrator approves it again. The server is read with its credential, so a server with a personal service needs the integration of the admin.
     */
    await approveInternalMcp({ id: String(catalog._id), actor: admin })

    /**
     * Disables the server without deleting it. A disabled server is not loaded and is not opened by a run that already started.
     */
    await updateInternalMcp({ id: String(catalog._id), payload: { enabled: false }, actor: admin })

    /**
     * Lists the internal servers of an organization in pages.
     */
    const page = await listInternalMcps({ organizationId, options: { page: 1, limit: 10 }, actor: admin })

    logger.info({ names: page.items.map(item => item.name) }, '[Demo] Internal mcps:')

    /**
     * Deletes the server for good.
     */
    await deleteInternalMcp({ id: String(catalog._id), actor: admin })
}

manageInternalMcps(process.env.ORGANIZATION_ID ?? '', process.env.GROUP_ID ?? '')
