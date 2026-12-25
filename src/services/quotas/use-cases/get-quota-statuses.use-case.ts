import { listGroupsOfUser } from 'nanosaas/groups'
import { getUserById } from 'nanosaas/users'
import { Scope } from 'nanosaas/db'
import { resolveTimezone } from '@services/llmcalls/utils/usage-periods'
import { limitKey, Quota, QuotaMode, QuotaResource, QuotaTargetType } from '../entities'
import { QuotaRepository } from '../repositories'
import { RESOURCES } from '../resources'
import { QuotaStatus } from '../quota-status'
import { AppliedLimit, MeasureContext, QuotaMeter } from '../utils/measure-quota'

const SCOPE_REASON = 'Know which quotas apply to a person'

export interface Params {
    userId: string
    plan?: string
    organizationId?: string
    resource?: QuotaResource
    now?: Date
}

export type Output = QuotaStatus[]

interface Person extends Params {
    groupIds: string[]
}

export class GetQuotaStatusesUseCase {
    constructor (
        private readonly repository = new QuotaRepository(),
        private readonly meter = new QuotaMeter(),
    ) {}

    async execute (params: Params): Promise<Output> {
        const { applied, context } = await this.applicable(params)

        return (await this.meter.measure(applied, context)).map(measured => measured.status)
    }

    // Each resource is resolved on its own: a quota of a person that only limits spending leaves their storage to the next level
    async applicable (params: Params): Promise<{ applied: AppliedLimit[], context: MeasureContext }> {
        if (!params.userId) throw new Error('[Quota] userId is required')

        const quotas = (await this.repository.findEnabled()).map(item => Quota.fromJSON(item))
        const none = { applied: [], context: { userId: params.userId, timezone: 'UTC', now: params.now ?? new Date() } }

        if (!quotas.length) return none

        const person: Person = { ...params, groupIds: await this.groupsOf(params, quotas) }
        const resources = params.resource ? [params.resource] : Object.values(QuotaResource)
        const applied: AppliedLimit[] = []

        for (const resource of resources) {
            const limits = quotas.flatMap(quota => quota.limits.filter(limit => limit.resource === resource).map(limit => ({ quota, limit })))

            applied.push(...await this.personal(limits, person), ...limits.filter(({ quota }) => this.shares(quota, person)))
        }

        if (!applied.length) return none

        return { applied, context: { ...none.context, timezone: await this.timezoneOf(person.userId) } }
    }

    private async groupsOf ({ userId, organizationId }: Params, quotas: Quota[]): Promise<string[]> {
        if (!organizationId || !quotas.some(quota => quota.target.type === QuotaTargetType.GROUP)) return []

        const groups = await listGroupsOfUser({ organizationId, userId, scope: Scope.system(SCOPE_REASON) })

        return groups.map(group => String(group._id))
    }

    private async timezoneOf (userId: string): Promise<string> {
        const user = await getUserById({ id: userId, scope: Scope.system(SCOPE_REASON) })

        return resolveTimezone(user?.preferences?.timezone?.ianaIdentifier)
    }

    private async personal (limits: AppliedLimit[], person: Person): Promise<AppliedLimit[]> {
        const own = limits.filter(({ quota }) => quota.mode === QuotaMode.PERSON)
        const of = (type: QuotaTargetType, matches: (id: string) => boolean) => own.filter(({ quota }) => quota.target.type === type && matches(quota.target.id!))

        const user = of(QuotaTargetType.USER, id => id === person.userId)
        if (user.length) return user

        const groups = of(QuotaTargetType.GROUP, id => person.groupIds.includes(id))
        if (groups.length) return this.highest(groups)

        const plan = of(QuotaTargetType.PLAN, id => id === person.plan)
        if (plan.length) return plan

        return own.filter(({ quota }) => quota.target.type === QuotaTargetType.EVERYONE)
    }

    // Of the limits of several groups, the highest of each window
    private async highest (limits: AppliedLimit[]): Promise<AppliedLimit[]> {
        const highest = new Map<string, { applied: AppliedLimit, value: number }>()

        for (const applied of limits) {
            const key = limitKey(applied.limit)
            const value = applied.limit.amount * await RESOURCES[applied.limit.resource].rateOf(applied.limit)
            const best = highest.get(key)

            if (!best || value > best.value) highest.set(key, { applied, value })
        }

        return [...highest.values()].map(item => item.applied)
    }

    private shares (quota: Quota, person: Person): boolean {
        return quota.mode === QuotaMode.SHARED && (
            quota.target.type === QuotaTargetType.EVERYONE
            || (quota.target.type === QuotaTargetType.ORGANIZATION && quota.target.id === person.organizationId)
            || (quota.target.type === QuotaTargetType.GROUP && person.groupIds.includes(quota.target.id!))
        )
    }
}
