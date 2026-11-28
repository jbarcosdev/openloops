import { Logger } from 'openloops/common'
import { ActorLike } from 'openloops/base'
import { getLLMUsageStats } from 'openloops/llmcalls'

/**
 * Usage of the user in the current month, with the total, the breakdown by model and the series by day.
 */
async function getCurrentMonthStats () {
    const logger = new Logger()
    const actor = await ActorLike.asyncFromDB('6ab56894eb20887d1ef7942c')

    const result = await getLLMUsageStats({ actor })

    logger.info({
        summary: result.summary,
        models: result.models,
        series: result.series,
    }, '[Demo] This month usage by day')
}

getCurrentMonthStats()
