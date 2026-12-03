import { BaseEntityProps } from 'nanosaas/common'

export interface QuotaWindowStateProps extends BaseEntityProps {
    quotaId?: string
    subject?: string
    startedAt?: Date
}
