import { Db, IndexDescription } from 'nanosaas/db'
import { llmCalls } from './llm-calls'
import { llmSnapshots } from './llm-snapshots'
import { chats } from './chats'
import { agentTasks } from './agent-tasks'
import { agentActions } from './agent-actions'
import { agentTraces } from './agent-traces'
import { workspaceItems } from './workspace-items'
import { mcpServers } from './mcp-servers'
import { connectors } from './connectors'
import { automations } from './automations'
import { automationRuns } from './automation-runs'
import { exchangeRates } from './exchange-rates'
import { spendingQuotas } from './spending-quotas'
import { quotaWindows } from './quota-windows'
import { memories } from './memories'
import { files } from './files'
import { forks } from './forks'

export const indexes: Record<string, IndexDescription[]> = {
	llm_calls: llmCalls,
	llm_snapshots: llmSnapshots,
	chats,
	agent_tasks: agentTasks,
	agent_actions: agentActions,
	agent_traces: agentTraces,
	workspace_items: workspaceItems,
	mcp_servers: mcpServers,
	connectors,
	automations,
	automation_runs: automationRuns,
	exchange_rates: exchangeRates,
	spending_quotas: spendingQuotas,
	quota_windows: quotaWindows,
	memories,
	files,
	forks,
}

export async function ensureIndexes (db: Db): Promise<Record<string, string[]>> {
	const created: Record<string, string[]> = {}

	for (const [name, definitions] of Object.entries(indexes)) {
		created[name] = await db.collection(name).createIndexes(definitions)
	}

	return created
}
