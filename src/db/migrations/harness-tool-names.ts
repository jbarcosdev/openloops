import { Db } from 'nanosaas/db'
import { HarnessTool } from '../../tools/harness-tool'

export interface HarnessToolNamesMigrationOptions {
	dryRun?: boolean
}

export interface HarnessToolNamesMigrationReport {
	dryRun: boolean
	actions: number
	workspaceItems: number
}

export const LEGACY_HARNESS_TOOL_NAMES: Record<string, HarnessTool> = {
	search_tools: HarnessTool.SEARCH_TOOLS,
	read_context: HarnessTool.READ_CONTEXT,
	search_in_context: HarnessTool.SEARCH_IN_CONTEXT,
	save_context: HarnessTool.SAVE_CONTEXT,
	ask_user: HarnessTool.ASK_USER,
	respond: HarnessTool.RESPOND,
	start_forks: HarnessTool.START_FORKS,
	check_forks: HarnessTool.CHECK_FORKS,
	reply_to_fork: HarnessTool.REPLY_TO_FORK,
	cancel_forks: HarnessTool.CANCEL_FORKS,
	list_files: HarnessTool.LIST_FILES,
	read_file: HarnessTool.READ_FILE,
}

// The tools that older versions of the harness did not have are renamed only in what was saved after the version that added them (the date of its tag), because before that a tool of the consumer could have had the same name: the forks in 0.43.0 and the files in 0.44.0
const ADDED_AT: Record<string, Date> = {
	start_forks: new Date('2026-12-22T18:33:43Z'),
	check_forks: new Date('2026-12-22T18:33:43Z'),
	reply_to_fork: new Date('2026-12-22T18:33:43Z'),
	cancel_forks: new Date('2026-12-22T18:33:43Z'),
	list_files: new Date('2026-12-23T19:14:57Z'),
	read_file: new Date('2026-12-23T19:14:57Z'),
}

async function rename (db: Db, collection: string, fields: string[], dryRun: boolean): Promise<number> {
	const target = db.collection(collection)
	let changed = 0

	for (const field of fields) {
		for (const [legacy, current] of Object.entries(LEGACY_HARNESS_TOOL_NAMES)) {
			const filter = { [field]: legacy, ...(ADDED_AT[legacy] ? { createdAt: { $gte: ADDED_AT[legacy] } } : {}) }

			if (dryRun) changed += await target.countDocuments(filter)
			else changed += (await target.updateMany(filter, { $set: { [field]: current } })).modifiedCount
		}
	}

	return changed
}

export async function migrateHarnessToolNames (db: Db, options: HarnessToolNamesMigrationOptions = {}): Promise<HarnessToolNamesMigrationReport> {
	const dryRun = Boolean(options.dryRun)

	return {
		dryRun,
		actions: await rename(db, 'agent_actions', ['name', 'requestedName'], dryRun),
		workspaceItems: await rename(db, 'workspace_items', ['source'], dryRun),
	}
}
