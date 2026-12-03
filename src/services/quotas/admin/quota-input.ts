import { normalizeCurrency } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { QuotaMode, QuotaTarget, QuotaTargetType, QuotaWindow, QuotaWindowType, SpendingQuotaProps } from '../entities'

export type SpendingQuotaInput = Pick<SpendingQuotaProps, 'name' | 'mode' | 'target' | 'amount' | 'currency' | 'window' | 'enabled'>

const MAX_NAME_LENGTH = 80

const MAX_PLAN_LENGTH = 64

const MAX_HOURS = 720

const MAX_EXPIRY_DAYS = 3650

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

export function cleanSpendingQuota (input: SpendingQuotaInput, fail: Fail): SpendingQuotaProps {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const mode = input.mode as QuotaMode
    let currency = ''

    if (!name || name.length > MAX_NAME_LENGTH) fail(`The quota needs a name of up to ${MAX_NAME_LENGTH} characters`)
    if (!Object.values(QuotaMode).includes(mode)) fail(`mode must be one of ${Object.values(QuotaMode).join(', ')}`)
    if (typeof input.amount !== 'number' || !Number.isFinite(input.amount) || input.amount <= 0) fail('amount must be a number greater than 0')

    try {
        currency = normalizeCurrency(input.currency!)
    } catch {
        fail('currency must be a three letter currency code')
    }

    return {
        name,
        mode,
        target: cleanTarget(mode, input.target, fail),
        amount: input.amount,
        currency,
        window: cleanWindow(input.window, fail),
        enabled: input.enabled !== false,
    }
}
