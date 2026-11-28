import { Agent } from 'openloops/core'
import { Logger } from 'nanosaas/common'
import { Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'

/**
 * Gives the agent a name, a gender and a role, so it answers as that persona.
 */
async function runAgentWithIdentity () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    const loop = new AgiLoop()
    const agent = new Agent({
        loop,
        identity: {
            name: 'Ava',
            gender: 'Female',
            role: 'Personal assistant and daily companion',
        },
    })

    try {
        const result = await agent.run({
            input: {
                message: 'hi, what is your name?',
            },
            actor,
        })

        logger.info(result, '[Demo] Result')
    } catch (error: any) {
        logger.error(error, '[Demo] Error')
    }
}

runAgentWithIdentity()
