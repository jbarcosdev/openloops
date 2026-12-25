import { BaseEntityProps } from 'nanosaas/common'

// One per quota and person, or per quota when it is shared
export interface QuotaWindowStateProps extends BaseEntityProps {
    quotaId?: string
    subject?: string
    // When each window that starts with use began, by the key of its limit
    starts?: Record<string, Date>
}
