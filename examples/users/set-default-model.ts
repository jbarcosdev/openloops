import { Actor, Logger } from 'nanosaas/common'
import { registerDefaultModelExtension, setDefaultModel } from 'openloops/core'

registerDefaultModelExtension()

/**
 * Sets the default model of the user, used when a run or a chat does not choose one.
 */
async function setUserDefaultModel () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    const result = await setDefaultModel({
        id: '6ab56894eb20887d1ef7942c',
        model: { provider: 'anthropic', model: 'claude-haiku-5-5' },
        actor,
    })

    logger.info(result.preferences?.defaultModel, '[Demo] Default model:')
}

/**
 * Removes the default model of the user.
 */
async function removeDefaultModel () {
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    await setDefaultModel({ id: '6ab56894eb20887d1ef7942c', model: null, actor })
}

setUserDefaultModel()

// removeDefaultModel()
