import { Agent } from 'openloops/core'
import { Logger, Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'

/**
 * Gives trusted MCP servers to one run. They belong to your solution, not to the user: no approval, no manifest review, no notice of third party. A destructive tool still asks the user.
 *
 * The servers come already built, with the headers exactly as they must be sent, so building the token is the work of the code that calls `run`. Nothing is saved: give them again in every run, also when a chat resumes after a confirmation.
 */
async function runAgentWithTrustedMcps (sessionToken: string) {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    const agent = new Agent({
        loop: new AgiLoop(),
    })

    try {
        const result = await agent.run({
            input: {
                message: 'how much did I spend on food this month?',
            },
            actor,
            trustedMcps: [
                /**
                 * A server that acts on behalf of the user: the caller writes the token of that user in the header.
                 */
                {
                    name: 'budget',
                    url: 'https://budget.example.com/mcp',
                    headers: { Authorization: `Bearer ${sessionToken}` },
                },
                /**
                 * A server with a service account, for data that does not depend on the user.
                 */
                {
                    name: 'catalog',
                    url: 'https://catalog.example.com/mcp',
                    headers: { Authorization: `Bearer ${process.env.CATALOG_SERVICE_TOKEN}` },
                },
            ],
        })

        logger.debug(result, '[Demo] Result')
    } catch (error: any) {
        logger.error(error, '[Demo] Error')
    }
}

runAgentWithTrustedMcps(process.env.SESSION_TOKEN ?? '')
