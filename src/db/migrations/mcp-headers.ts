import { Db } from 'nanosaas/db'
import { CipherPurpose, dataContext, encrypt } from 'nanosaas/crypto'

const COLLECTION = 'mcp_servers'
const BATCH_SIZE = 100

export interface McpHeadersMigrationOptions {
	dryRun?: boolean
}

export interface McpHeadersMigrationReport {
	dryRun: boolean
	encrypted: number
	conflicts: number
}

export async function migrateMcpHeaders (db: Db, options: McpHeadersMigrationOptions = {}): Promise<McpHeadersMigrationReport> {
	const dryRun = Boolean(options.dryRun)
	const report: McpHeadersMigrationReport = { dryRun, encrypted: 0, conflicts: 0 }
	const target = db.collection(COLLECTION)
	const plain = { headers: { $exists: true }, headersCipher: { $exists: false } }
	let last: unknown

	for (;;) {
		const documents = await target.find({ ...plain, ...(last ? { _id: { $gt: last } } : {}) } as any).sort({ _id: 1 }).limit(BATCH_SIZE).toArray()
		if (!documents.length) break

		for (const document of documents) {
			last = document._id

			const headers = document.headers
			const filled = headers && typeof headers === 'object' && Object.keys(headers).length > 0

			if (dryRun) {
				report.encrypted++
				continue
			}

			const update = filled
				? { $set: { headersCipher: encrypt(JSON.stringify(headers), { purpose: CipherPurpose.DATA, context: dataContext(COLLECTION, document._id, 'headersCipher') }) }, $unset: { headers: '' } }
				: { $unset: { headers: '' } }

			const result = await target.updateOne({ _id: document._id, ...plain } as any, update as any)

			if (result.matchedCount) report.encrypted++
			else report.conflicts++
		}
	}

	return report
}
