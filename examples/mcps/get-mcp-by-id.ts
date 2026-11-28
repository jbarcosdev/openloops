import { Logger } from 'openloops/common'
import { ActorLike } from 'openloops/base'
import { getMcpServerById } from 'openloops/mcps'

/**
 * Gets one MCP server of the user, with its manifest history.
 */
async function getMcpById () {
    const logger = new Logger()
    const actor = await ActorLike.asyncFromDB('6ab56894eb20887d1ef7942c')

    const result = await getMcpServerById({
        id: '6ab59c88d3ea4199c9b7ba09',
        actor,
    })

    logger.info(result, '[Demo] MCP Server')
}

getMcpById()
