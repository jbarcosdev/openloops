import { Agent } from 'openloops/core'
import { Logger } from 'nanosaas/common'
import { Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'
import { webSearchTool, sendSlackMessageTool } from 'openloops/tools'

/**
 * Adds two tools: a web search and a message to Slack. The agent decides by itself when to use each one.
 */
async function runAgentWithSlack () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    const loop = new AgiLoop()
    const agent = new Agent({ loop })
    agent.addTool(webSearchTool) // requires a serper api key (add SERPER_API_KEY to your .env file)
    agent.addTool(sendSlackMessageTool) // requires a slack bot token (add SLACK_BOT_TOKEN to your .env file) and the bot invited to the channel

    try {
        const result = await agent.run({
            input: {
                message: 'search the price of the bitcoin and send it to the #general channel on slack',
            },
            actor,
        })

        logger.debug(result, '[Demo] Result')
    } catch (error: any) {
        logger.error(error, '[Demo] Error')
    }
}

runAgentWithSlack()
