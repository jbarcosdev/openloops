import { Logger } from 'openloops/common'
import { ActorLike } from 'openloops/base'
import { listAutomationsByUser } from 'openloops/automations'

/**
 * Lists the automations of the user with the state of their triggers and the result of the last run.
 */
async function listAutomations () {
    const logger = new Logger()
    const actor = await ActorLike.asyncFromDB('6ab56894eb20887d1ef7942c')

    const result = await listAutomationsByUser({
        options: {
            page: 1,
            limit: 20,
        },
        actor,
    })

    logger.info(result.items.map(automation => ({
        name: automation.name,
        scheduleEnabled: automation.triggers?.schedule?.enabled,
        eventEnabled: automation.triggers?.event?.enabled,
        nextRunAt: automation.triggers?.schedule?.nextRunAt,
        lastRunStatus: automation.lastRunStatus,
    })), '[Demo] Automations')
}

listAutomations()
