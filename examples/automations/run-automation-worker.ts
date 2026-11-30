import { Logger } from 'nanosaas/common'
import { createAutomationRunner } from 'openloops/automations'
import { webSearchTool } from 'openloops/tools'
import { inputGuards } from 'openloops/guardrails'

async function notifyOwner (message: string) {
    const logger = new Logger()
    logger.info({ message }, '[Notification Service] Sending notification to the owner...')
}

/**
 * Worker that runs the automations. Start it in its own process: it looks for due schedules and queued events and runs each one in autonomous mode.
 *
 * The internal MCP servers of the catalog work as in a chat, with the integration of the owner of the automation. `run` is asked for every automation and gives what is specific to that run: here, one trusted MCP with a service account of your own.
 *
 * `onRunFinished` is where you notify the owner when a run fails, is paused or is skipped.
 */
const runner = createAutomationRunner({
    agent: {
        tools: [webSearchTool],
        guards: [inputGuards.blockCard],
        maxIterations: 30,
    },
    run: async ({ actor }) => ({
        trustedMcps: [{ name: 'crm', url: 'https://crm.example.com/mcp', headers: { Authorization: `Bearer ${process.env.CRM_SERVICE_TOKEN}`, 'X-User-Id': String(actor.userId) } }],
    }),
    onRunFinished: async ({ automation, run }) => {
        if (run.status === 'failed') await notifyOwner(`The automation "${automation.name}" failed: ${run.error?.message}`)
        if (run.status === 'paused') await notifyOwner(`The automation "${automation.name}" is waiting for you`)
        if (run.status === 'skipped') await notifyOwner(`The automation "${automation.name}" was skipped: ${run.skipReason}`)
    },
})

runner.start()

process.on('SIGTERM', async () => {
    await runner.stop()
    process.exit(0)
})
