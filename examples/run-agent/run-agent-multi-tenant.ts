import { Agent } from 'openloops/core'
import { Actor, Logger, encryptConfigValue, runWithTenant } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'

/**
 * Serves two agents from the same process. Each one has its own database, its own JWT secret and its own model key, and the
 * values are stored encrypted. Everything inside `runWithTenant` reads that configuration and never the environment.
 */
const agents: Record<string, Record<string, string>> = {
    acme: {
        OPENLOOPS_DB_URI: 'mongodb://localhost:27017',
        OPENLOOPS_DB_NAME: 'agent_acme',
        JWT_SECRET: encryptConfigValue('JWT_SECRET', 'acme-jwt-secret', { tenantId: 'acme' }),
        ANTHROPIC_API_KEY: encryptConfigValue('ANTHROPIC_API_KEY', process.env.ACME_ANTHROPIC_API_KEY as string, { tenantId: 'acme' }),
    },
    globex: {
        OPENLOOPS_DB_URI: 'mongodb://localhost:27017',
        OPENLOOPS_DB_NAME: 'agent_globex',
        JWT_SECRET: encryptConfigValue('JWT_SECRET', 'globex-jwt-secret', { tenantId: 'globex' }),
        ANTHROPIC_API_KEY: encryptConfigValue('ANTHROPIC_API_KEY', process.env.GLOBEX_ANTHROPIC_API_KEY as string, { tenantId: 'globex' }),
    },
}

async function handleRequest (agentName: string, userId: string, message: string) {
    return runWithTenant(agentName, agents[agentName], async () => {
        const actor = Actor.fromClaims({ userId: userId })

        if (!actor) throw new Error('[Demo] current user is not defined')

        const agent = new Agent({ loop: new AgiLoop() })

        return agent.run({ input: { message }, actor })
    })
}

async function runMultiTenant () {
    const logger = new Logger()

    try {
        const [acme, globex] = await Promise.all([
            handleRequest('acme', '6ab56894eb20887d1ef7942c', 'hi from acme'),
            handleRequest('globex', '6ab56894eb20887d1ef7942d', 'hi from globex'),
        ])

        logger.info({ acme, globex }, '[Demo] Result')
    } catch (error: any) {
        logger.error(error, '[Demo] Error')
    }
}

runMultiTenant()
