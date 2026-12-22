import { Agent } from 'openloops/core'
import { AgiLoop } from 'openloops/loops'
import { createForkRunner } from 'openloops/forks'
import { webSearchTool } from 'openloops/tools'

/**
 * One process that serves the chat and runs the forks. The agent that talks to the user has the fork tools; the runner executes each fork in its own chat and wakes the parent when there is something to read.
 *
 * Limits here are examples: with Stripe as the system the forks call, three at a time keeps well under its rate limit.
 */
const runner = createForkRunner({
    agent: { tools: [webSearchTool], maxIterations: 30 },
    run: async ({ actor }) => ({
        trustedMcps: [{ name: 'stripe', url: 'https://mcp.stripe.com', headers: { Authorization: `Bearer ${process.env.STRIPE_SERVICE_TOKEN}`, 'X-User-Id': String(actor.userId) } }],
    }),
    maxConcurrent: 3,
    maxCostUsd: 0.5,
    maxGroupCostUsd: 20,
})

export const agent = new Agent({
    loop: new AgiLoop(),
    tools: [webSearchTool],
    forks: { onStarted: () => runner.nudge() },
})

runner.start()

process.on('SIGTERM', async () => {
    await runner.stop()
    process.exit(0)
})
