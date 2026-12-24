import { createHash } from 'node:crypto'
import { Agent } from 'openloops/core'
import type { TransformModelRequest } from 'openloops/clients'
import { AgiLoop } from 'openloops/loops'
import { Actor, Logger, configure } from 'nanosaas/common'

/**
 * Adds parameters of the provider to the requests of an agent. Here OpenAI gets a stable, hashed identifier of the person,
 * which it uses to tell apart the users of your product. Needs OPENAI_API_KEY and OPENLOOPS_DB_URI.
 */
configure({ appName: 'openloops' })

const identifyPerson = (userId: string): TransformModelRequest => {
    const safetyIdentifier = createHash('sha256').update(userId).digest('hex')

    return ({ provider, payload }) => provider === 'openai' ? { ...payload, safety_identifier: safetyIdentifier } : undefined
}

async function run () {
    const logger = new Logger()

    try {
        const userId = '6ab56894eb20887d1ef7942c'
        const actor = Actor.fromClaims({ userId })

        if (!actor) throw new Error('[Demo] current user is not defined')

        const agent = new Agent({ loop: new AgiLoop(), transformModelRequest: identifyPerson(userId) })
        const result = await agent.run({ input: { message: 'What can you help me with?' }, options: { modelProvider: 'openai', modelName: 'gpt-6-luna' }, actor })

        logger.info({ result }, '[Demo] Result')
    } catch (error: any) {
        logger.error(error, '[Demo] Error')
    }
}

run()
