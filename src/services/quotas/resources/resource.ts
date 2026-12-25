import { QuotaLimit } from '../entities'

// Who a quota adds up: nobody means everybody of the tenant
export interface Counted {
    userIds?: string[]
    organizationId?: string
}

export interface Period {
    from?: Date
    to?: Date
    now: Date
}

// What a resource that can be capped has to say. A new resource is a new one of these: saving, inheriting and reporting do not change
export interface ResourceDefinition {
    windowed: boolean
    currency: boolean
    code: string
    userMessage: (limit: number) => string
    // How many units of what is compared are one unit of the amount of the limit
    rateOf: (limit: QuotaLimit) => Promise<number>
    // What is used, in the units that are compared
    used: (counted: Counted, period: Period) => Promise<number>
}
