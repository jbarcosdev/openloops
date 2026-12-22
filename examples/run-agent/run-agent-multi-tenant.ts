import { Agent } from 'openloops/core'
import { Actor, Logger, encryptConfigValue, runWithTenant } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'

/**
 * Serves two agents from the same process. Each one has its own database, its own JWT secret and its own model key, and the
 * values are stored encrypted. Everything inside `runWithTenant` reads that configuration and never the environment.
 */
const agents: Record<string, Record<string, string>> = {
    stripe: {
        OPENLOOPS_DB_URI: 'mongodb://localhost:27017',
        OPENLOOPS_DB_NAME: 'agent_stripe',
        JWT_SECRET: encryptConfigValue('JWT_SECRET', 'stripe-jwt-secret', { tenantId: 'stripe' }),
        ANTHROPIC_API_KEY: encryptConfigValue('ANTHROPIC_API_KEY', process.env.STRIPE_ANTHROPIC_API_KEY as string, { tenantId: 'stripe' }),
    },
    shopify: {
        OPENLOOPS_DB_URI: 'mongodb://localhost:27017',
        OPENLOOPS_DB_NAME: 'agent_shopify',
        JWT_SECRET: encryptConfigValue('JWT_SECRET', 'shopify-jwt-secret', { tenantId: 'shopify' }),
        ANTHROPIC_API_KEY: encryptConfigValue('ANTHROPIC_API_KEY', process.env.SHOPIFY_ANTHROPIC_API_KEY as string, { tenantId: 'shopify' }),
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
        const [stripe, shopify] = await Promise.all([
            handleRequest('stripe', '6ab56894eb20887d1ef7942c', 'hi from stripe'),
            handleRequest('shopify', '6ab56894eb20887d1ef7942d', 'hi from shopify'),
        ])

        logger.info({ stripe, shopify }, '[Demo] Result')
    } catch (error: any) {
        logger.error(error, '[Demo] Error')
    }
}

runMultiTenant()
