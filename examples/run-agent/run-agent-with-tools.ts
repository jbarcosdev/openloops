import { Agent } from 'openloops/core'
import { Logger } from 'nanosaas/common'
import { Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'
import { webSearchTool } from 'openloops/tools'

/**
 * Adds a tool to the agent. The model decides when to call it, and you can add more with `addTool` or in the options.
 */
async function runAgentWithTools () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    const loop = new AgiLoop()
    const agent = new Agent({ loop })
    agent.addTool(webSearchTool) // requires a serper api key (add SERPER_API_KEY to your .env file)

    try {
        const result = await agent.run({
            input: {
                message: 'what is the price of the bitcoin?',
            },
            actor,
        })

        logger.debug(result, '[Demo] Result')
    } catch (error: any) {
        logger.error(error, '[Demo] Error')
    }
}

runAgentWithTools()
