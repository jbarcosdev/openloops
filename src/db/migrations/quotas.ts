import { Db } from 'nanosaas/db'
import { limitKey, QuotaLimit, QuotaResource, QuotaWindow } from '../../services/quotas/entities'
import { quotas as quotaIndexes } from '../indexes/quotas'

export interface QuotasMigrationOptions {
	dryRun?: boolean
}

export interface QuotasMigrationReport {
	dryRun: boolean
	// Quotas written in the new collection
	quotas: number
	// Quotas that were folded into another one of the same people
	merged: number
	windows: number
	// Groups left as they were because there is already a quota for those people in the new collection
	skipped: number
}

const recipientOf = ({ mode, target }: any): string => [mode, target?.type, target?.id ?? ''].join(':')

// A quota before 0.53 was one spending limit
const limitOf = ({ amount, currency, window }: { amount: number, currency: string, window: QuotaWindow }): QuotaLimit => ({ resource: QuotaResource.SPENDING, amount, currency, window })

// Quotas of the same people applied together, so of two limits for the same window the one that rules is the lowest
const mergeLimits = (sources: any[]): QuotaLimit[] => {
	const limits = new Map<string, QuotaLimit>()

	for (const limit of sources.map(limitOf)) {
		const current = limits.get(limitKey(limit))

		if (!current || limit.amount < current.amount) limits.set(limitKey(limit), limit)
	}

	return [...limits.values()]
}

async function moveWindows (db: Db, sources: any[], quotaId: string, dryRun: boolean): Promise<number> {
	const windows = db.collection('quota_windows')
	let moved = 0

	for (const source of sources) {
		const key = limitKey(limitOf(source))
		const states = await windows.find({ quotaId: String(source._id), startedAt: { $exists: true } }).toArray()

		moved += states.length
		if (dryRun) continue

		for (const state of states) {
			await windows.updateOne({ quotaId, subject: state.subject }, { $set: { [`starts.${key}`]: state.startedAt }, $setOnInsert: { createdAt: state.createdAt ?? new Date() } }, { upsert: true })
		}
	}

	return moved
}

// Copies the quotas of `spending_quotas` to `quotas` with the shape of 0.53. The old collection is not touched, and it can run again
export async function migrateQuotas (db: Db, options: QuotasMigrationOptions = {}): Promise<QuotasMigrationReport> {
	const dryRun = Boolean(options.dryRun)
	const report: QuotasMigrationReport = { dryRun, quotas: 0, merged: 0, windows: 0, skipped: 0 }
	const target = db.collection('quotas')
	const legacy = await db.collection('spending_quotas').find({ deletedAt: null }).sort({ createdAt: 1, _id: 1 }).toArray()
	const groups = new Map<string, any[]>()

	for (const quota of legacy) groups.set(recipientOf(quota), [...groups.get(recipientOf(quota)) ?? [], quota])

	if (!dryRun) await target.createIndexes(quotaIndexes)

	for (const group of groups.values()) {
		// The ones that were off stay out unless all of them were
		const enabled = group.filter(quota => quota.enabled !== false)
		const sources = enabled.length ? enabled : group
		const { amount, currency, window, ...first } = sources[0]

		if (await target.findOne({ $or: [{ _id: first._id }, { mode: first.mode, 'target.type': first.target.type, 'target.id': first.target.id ?? null, deletedAt: null }] })) {
			report.skipped += 1
			continue
		}

		if (!dryRun) await target.insertOne({ ...first, limits: mergeLimits(sources), enabled: Boolean(enabled.length) })

		report.quotas += 1
		report.merged += group.length - 1
		report.windows += await moveWindows(db, sources, String(first._id), dryRun)
	}

	return report
}
