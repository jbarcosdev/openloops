import { Agent } from 'openloops/core'
import { Logger } from 'nanosaas/common'
import { Actor } from 'nanosaas/common'

/**
 * Asks a running chat to stop. The loop stops before its next node, so a node that is already running finishes first.
 */
async function interruptAgent () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    await Agent.interruptExecution('6abc454162624f9e01929cd8', actor)

    logger.info('[Demo] Stop requested, the running loop will stop before its next node')
}

interruptAgent()
