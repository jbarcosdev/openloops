import { Logger } from 'openloops/common'
import { ActorLike } from 'openloops/base'
import { getLLMUsageByMessage } from 'openloops/llmcalls'

/**
 * Tokens and cost of the answer to one message.
 */
async function getMessageUsage () {
    const logger = new Logger()
    const actor = await ActorLike.asyncFromDB('6ab56894eb20887d1ef7942c')

    const result = await getLLMUsageByMessage({
        messageId: '6abc454162624f9e01929cd7',
        actor,
    })

    logger.info({
        summary: result.summary,
        models: result.models,
    }, '[Demo] Usage for assistant answer')
}

getMessageUsage()
