import { BaseEntityProps } from 'nanosaas/common'

export interface LimitWindowStateProps extends BaseEntityProps {
    limitId?: string
    subject?: string
    startedAt?: Date
}
