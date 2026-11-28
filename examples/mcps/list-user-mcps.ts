import { Logger } from 'nanosaas/common'
import { Actor } from 'nanosaas/common'
import { listMcpServersByUser } from 'openloops/mcps'

/**
 * Lists the MCP servers of the user in pages, for a management screen. The internal servers never appear here.
 */
async function getMcpById () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    const result = await listMcpServersByUser({
        options: {
            page: 1,          // optional
            limit: 10,        // optional
            sortBy: {
                createdAt: -1 // optional
            }
        },
        actor, // required
    })

    logger.info(result, '[Demo] MCP Server')
}

getMcpById()
