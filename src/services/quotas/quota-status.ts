import { QuotaMode, QuotaResource, QuotaTarget, QuotaWindow } from './entities'

// One per limit, so a quota with several gives several with the same id
export interface QuotaStatus {
    id: string
    name: string
    mode: QuotaMode
    target: QuotaTarget
    resource: QuotaResource
    window?: QuotaWindow
    currency?: string
    limit: number
    used: number
    percentage: number
    exhausted: boolean
    expired: boolean
    resetsAt?: Date
}
