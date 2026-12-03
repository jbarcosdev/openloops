import { normalizeCurrency } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { LimitMode, LimitTarget, LimitTargetType, LimitWindow, LimitWindowType, SpendingLimitProps } from '../entities'

export type SpendingLimitInput = Pick<SpendingLimitProps, 'name' | 'mode' | 'target' | 'amount' | 'currency' | 'window' | 'enabled'>

const MAX_NAME_LENGTH = 80

const MAX_PLAN_LENGTH = 64

const MAX_HOURS = 720

const MAX_EXPIRY_DAYS = 3650

const ID_FORMAT = /^[a-f0-9]{24}$/i

const TARGETS: Record<LimitMode, LimitTargetType[]> = {
    [LimitMode.PERSON]: [LimitTargetType.EVERYONE, LimitTargetType.PLAN, LimitTargetType.GROUP, LimitTargetType.USER],
    [LimitMode.SHARED]: [LimitTargetType.EVERYONE, LimitTargetType.GROUP, LimitTargetType.ORGANIZATION],
}

type Fail = (message: string) => never

const wholeUpTo = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= max

const cleanTarget = (mode: LimitMode, target: LimitTarget | undefined, fail: Fail): LimitTarget => {
    const type = target?.type

    if (!type || !TARGETS[mode].includes(type)) return fail(`A ${mode} limit can apply to: ${TARGETS[mode].join(', ')}`)
    if (type === LimitTargetType.EVERYONE) return { type }

    const id = String(target?.id ?? '').trim()

    if (type === LimitTargetType.PLAN) return id && id.length <= MAX_PLAN_LENGTH ? { type, id } : fail(`The plan needs an identifier of up to ${MAX_PLAN_LENGTH} characters`)
    if (!ID_FORMAT.test(id)) return fail(`The ${type} of the limit needs a valid id`)
    if (type !== LimitTargetType.GROUP) return { type, id }

    const organizationId = String(target?.organizationId ?? '').trim()

    return ID_FORMAT.test(organizationId) ? { type, id, organizationId } : fail('The group of the limit needs the id of its organization')
}

const cleanWindow = (window: LimitWindow | undefined, fail: Fail): LimitWindow => {
    const type = window?.type

    if (!type || !Object.values(LimitWindowType).includes(type)) return fail(`window.type must be one of ${Object.values(LimitWindowType).join(', ')}`)
    if (type === LimitWindowType.HOURS) return wholeUpTo(window.hours, MAX_HOURS) ? { type, hours: window.hours } : fail(`window.hours must be a whole number between 1 and ${MAX_HOURS}`)
    if (type !== LimitWindowType.ONCE || window.expiresInDays === undefined || window.expiresInDays === null) return { type }

    return wholeUpTo(window.expiresInDays, MAX_EXPIRY_DAYS) ? { type, expiresInDays: window.expiresInDays } : fail(`window.expiresInDays must be a whole number between 1 and ${MAX_EXPIRY_DAYS}`)
}

export function cleanSpendingLimit (input: SpendingLimitInput, fail: Fail): SpendingLimitProps {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const mode = input.mode as LimitMode
    let currency = ''

    if (!name || name.length > MAX_NAME_LENGTH) fail(`The limit needs a name of up to ${MAX_NAME_LENGTH} characters`)
    if (!Object.values(LimitMode).includes(mode)) fail(`mode must be one of ${Object.values(LimitMode).join(', ')}`)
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
