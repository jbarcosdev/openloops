import { listGroupMembers } from 'nanosaas/groups'
import { Scope } from 'nanosaas/db'
import { round } from '@services/llmcalls/utils/usage-totals'
import { limitKey, Quota, QuotaLimit, QuotaMode, QuotaTargetType, QuotaWindowStateProps } from '../entities'
import { QuotaWindowRepository } from '../repositories'
import { Counted, RESOURCES } from '../resources'
import { QuotaStatus } from '../quota-status'
import { resolveWindowRange, WindowRange } from './window-range'

const SHARED_SUBJECT = 'shared'

const SHARED_TIMEZONE = 'UTC'

export interface MeasureContext {
    userId?: string
    timezone: string
    now: Date
}

export interface AppliedLimit {
    quota: Quota
    limit: QuotaLimit
}

export interface MeasuredLimit {
    status: QuotaStatus
    pendingStart?: () => Promise<void>
}

export class QuotaMeter {
    constructor (private readonly windows = new QuotaWindowRepository()) {}

    async measure (applied: AppliedLimit[], context: MeasureContext): Promise<MeasuredLimit[]> {
        const states = new Map<Quota, Promise<QuotaWindowStateProps | null>>()
        const stateOf = (quota: Quota) => {
            if (!states.has(quota)) states.set(quota, this.windows.find(String(quota._id), this.subjectOf(quota, context)))

            return states.get(quota)!
        }

        return Promise.all(applied.map(async ({ quota, limit }) => this.measureLimit(quota, limit, context, limit.window ? await stateOf(quota) : null)))
    }

    private subjectOf (quota: Quota, context: MeasureContext): string {
        return quota.mode === QuotaMode.PERSON ? context.userId! : SHARED_SUBJECT
    }

    private async measureLimit (quota: Quota, limit: QuotaLimit, context: MeasureContext, state: QuotaWindowStateProps | null): Promise<MeasuredLimit> {
        const id = String(quota._id)
        const resource = RESOURCES[limit.resource]
        const key = limitKey(limit)
        const startedAt = state?.starts?.[key]
        const timezone = quota.mode === QuotaMode.PERSON ? context.timezone : SHARED_TIMEZONE
        const range: WindowRange = limit.window ? resolveWindowRange(limit.window, startedAt ? new Date(startedAt) : undefined, timezone, context.now) : {}
        const rate = await resource.rateOf(limit)
        const comparable = round(limit.amount * rate)
        const counted = !resource.windowed || range.from ? await this.countedBy(quota, context.userId) : null
        const used = counted ? round(await resource.used(counted, { from: range.from, to: range.to, now: context.now })) : 0
        const expired = range.expired ?? false
        const starts = range.starts

        return {
            status: {
                id,
                name: quota.name,
                mode: quota.mode,
                target: quota.target,
                resource: limit.resource,
                ...(limit.window ? { window: limit.window } : {}),
                ...(limit.currency ? { currency: limit.currency } : {}),
                limit: limit.amount,
                used: rate ? round(used / rate) : 0,
                percentage: expired || !comparable ? 100 : Math.min(100, round(used / comparable * 100, 2)),
                exhausted: expired || used >= comparable,
                expired,
                ...(range.resetsAt ? { resetsAt: range.resetsAt } : {}),
            },
            ...(starts ? { pendingStart: () => this.windows.start(id, this.subjectOf(quota, context), key, starts) } : {}),
        }
    }

    private async countedBy (quota: Quota, userId?: string): Promise<Counted | null> {
        if (quota.mode === QuotaMode.PERSON) return { userIds: [userId!] }
        if (quota.target.type === QuotaTargetType.ORGANIZATION) return { organizationId: quota.target.id }

        if (quota.target.type === QuotaTargetType.GROUP) {
            const members = await listGroupMembers({ organizationId: quota.target.organizationId, groupId: quota.target.id, scope: Scope.system('Add up what the members of a group use') })

            return members.length ? { organizationId: quota.target.organizationId, userIds: members.map(member => member.userId) } : null
        }

        return {}
    }
}
