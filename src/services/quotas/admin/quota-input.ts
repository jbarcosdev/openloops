import { normalizeCurrency } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { limitKey, QuotaLimit, QuotaMode, QuotaProps, QuotaResource, QuotaTarget, QuotaTargetType, QuotaWindow, QuotaWindowType } from '../entities'
import { RESOURCES } from '../resources'

export type QuotaInput = Pick<QuotaProps, 'name' | 'mode' | 'target' | 'limits' | 'enabled'>

const MAX_NAME_LENGTH = 80

const MAX_PLAN_LENGTH = 64

const MAX_HOURS = 720

const MAX_EXPIRY_DAYS = 3650

// The five calendar and one time windows and storage, plus some rolling ones: every limit is measured on each run
const MAX_LIMITS = 10

const ID_FORMAT = /^[a-f0-9]{24}$/i

const TARGETS: Record<QuotaMode, QuotaTargetType[]> = {
    [QuotaMode.PERSON]: [QuotaTargetType.EVERYONE, QuotaTargetType.PLAN, QuotaTargetType.GROUP, QuotaTargetType.USER],
    [QuotaMode.SHARED]: [QuotaTargetType.EVERYONE, QuotaTargetType.GROUP, QuotaTargetType.ORGANIZATION],
}

type Fail = (message: string) => never

const wholeUpTo = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= max

const cleanTarget = (mode: QuotaMode, target: QuotaTarget | undefined, fail: Fail): QuotaTarget => {
    const type = target?.type

    if (!type || !TARGETS[mode].includes(type)) return fail(`A ${mode} quota can apply to: ${TARGETS[mode].join(', ')}`)
    if (type === QuotaTargetType.EVERYONE) return { type }

    const id = String(target?.id ?? '').trim()

    if (type === QuotaTargetType.PLAN) return id && id.length <= MAX_PLAN_LENGTH ? { type, id } : fail(`The plan needs an identifier of up to ${MAX_PLAN_LENGTH} characters`)
    if (!ID_FORMAT.test(id)) return fail(`The ${type} of the quota needs a valid id`)
    if (type !== QuotaTargetType.GROUP) return { type, id }

    const organizationId = String(target?.organizationId ?? '').trim()

    return ID_FORMAT.test(organizationId) ? { type, id, organizationId } : fail('The group of the quota needs the id of its organization')
}

const cleanWindow = (window: QuotaWindow | undefined, fail: Fail): QuotaWindow => {
    const type = window?.type

    if (!type || !Object.values(QuotaWindowType).includes(type)) return fail(`window.type must be one of ${Object.values(QuotaWindowType).join(', ')}`)
    if (type === QuotaWindowType.HOURS) return wholeUpTo(window.hours, MAX_HOURS) ? { type, hours: window.hours } : fail(`window.hours must be a whole number between 1 and ${MAX_HOURS}`)
    if (type !== QuotaWindowType.ONCE || window.expiresInDays === undefined || window.expiresInDays === null) return { type }

    return wholeUpTo(window.expiresInDays, MAX_EXPIRY_DAYS) ? { type, expiresInDays: window.expiresInDays } : fail(`window.expiresInDays must be a whole number between 1 and ${MAX_EXPIRY_DAYS}`)
}

const cleanCurrency = (currency: unknown, fail: Fail): string => {
    try {
        return normalizeCurrency(currency as string)
    } catch {
        return fail('The currency must be a three letter code')
    }
}

const cleanLimit = (limit: QuotaLimit, fail: Fail): QuotaLimit => {
    const resource = limit?.resource

    if (!Object.values(QuotaResource).includes(resource)) return fail(`resource must be one of ${Object.values(QuotaResource).join(', ')}`)

    const { windowed, currency } = RESOURCES[resource]
    const { amount } = limit

    // Without a currency the unit of a resource cannot be split
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || (!currency && !Number.isSafeInteger(amount))) return fail(`The amount of a ${resource} limit must be a ${currency ? '' : 'whole '}number, 0 or more`)

    return { resource, amount, ...(currency ? { currency: cleanCurrency(limit.currency, fail) } : {}), ...(windowed ? { window: cleanWindow(limit.window, fail) } : {}) }
}

export function cleanQuota (input: QuotaInput, fail: Fail): QuotaProps {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const mode = input.mode as QuotaMode

    if (!name || name.length > MAX_NAME_LENGTH) fail(`The quota needs a name of up to ${MAX_NAME_LENGTH} characters`)
    if (!Object.values(QuotaMode).includes(mode)) fail(`mode must be one of ${Object.values(QuotaMode).join(', ')}`)
    if (!Array.isArray(input.limits) || !input.limits.length || input.limits.length > MAX_LIMITS) fail(`A quota needs between 1 and ${MAX_LIMITS} limits`)

    const target = cleanTarget(mode, input.target, fail)
    const limits = input.limits!.map(limit => cleanLimit(limit, fail))

    if (new Set(limits.map(limitKey)).size !== limits.length) fail('A quota can have one limit for each resource and window')

    return { name, mode, target, limits, enabled: input.enabled !== false }
}
