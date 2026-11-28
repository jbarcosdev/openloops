import { Logger } from 'nanosaas/common'
import { Actor } from 'nanosaas/common'
import { getLLMUsageByChat } from 'openloops/llmcalls'

/**
 * Tokens and cost of a whole chat, with the breakdown by model.
 */
async function getChatUsage () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    const result = await getLLMUsageByChat({
        chatId: '6abc454162624f9e01929cd8',
        actor,
    })

    logger.info({
        summary: result.summary,
        models: result.models,
    }, '[Demo] Chat usage')
}

getChatUsage()
