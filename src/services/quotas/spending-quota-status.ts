import { QuotaMode, QuotaTarget, QuotaWindow } from './entities'

export interface SpendingQuotaStatus {
    id: string
    name: string
    mode: QuotaMode
    target: QuotaTarget
    window: QuotaWindow
    currency: string
    limit: number
    used: number
    limitUsd: number
    usedUsd: number
    percentage: number
    exhausted: boolean
    expired: boolean
    resetsAt?: Date
}
