import { Logger } from 'nanosaas/common'
import { Actor } from 'nanosaas/common'
import { getMcpServerById } from 'openloops/mcps'

/**
 * Gets one MCP server of the user, with its manifest history.
 */
async function getMcpById () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    const result = await getMcpServerById({
        id: '6ab59c88d3ea4199c9b7ba09',
        actor,
    })

    logger.info(result, '[Demo] MCP Server')
}

getMcpById()
