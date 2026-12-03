import { LimitMode, LimitTarget, LimitWindow } from './entities'

export interface SpendingLimitStatus {
    id: string
    name: string
    mode: LimitMode
    target: LimitTarget
    window: LimitWindow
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
