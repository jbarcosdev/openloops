import { BaseEntity, BaseEntityProps } from 'nanosaas/common'

export enum QuotaMode {
    PERSON = 'person',
    SHARED = 'shared',
}

export enum QuotaTargetType {
    EVERYONE = 'everyone',
    PLAN = 'plan',
    GROUP = 'group',
    USER = 'user',
    ORGANIZATION = 'organization',
}

export enum QuotaWindowType {
    HOURS = 'hours',
    DAY = 'day',
    WEEK = 'week',
    MONTH = 'month',
    ONCE = 'once',
}

export enum QuotaResource {
    SPENDING = 'spending',
    STORAGE = 'storage',
}

export interface QuotaTarget {
    type: QuotaTargetType
    id?: string
    organizationId?: string
}

export interface QuotaWindow {
    type: QuotaWindowType
    hours?: number
    expiresInDays?: number
}

// Every resource is capped the same way: an amount, in the unit of the resource, and for some a window and a currency
export interface QuotaLimit {
    resource: QuotaResource
    amount: number
    currency?: string
    window?: QuotaWindow
}

export interface QuotaProps extends BaseEntityProps {
    name?: string
    mode?: QuotaMode
    target?: QuotaTarget
    limits?: QuotaLimit[]
    enabled?: boolean
}

export const windowKey = (window: QuotaWindow): string => window.type === QuotaWindowType.HOURS ? `${window.type}:${window.hours}` : window.type

// What tells a limit apart inside its quota
export const limitKey = ({ resource, window }: QuotaLimit): string => window ? `${resource}:${windowKey(window)}` : resource

export class Quota extends BaseEntity {
    static fromJSON (props: QuotaProps): Quota {
        return new Quota(props, props.name!, props.mode!, props.target!, props.limits ?? [], props.enabled ?? true)
    }

    constructor (
        props: QuotaProps,
        public name: string,
        public mode: QuotaMode,
        public target: QuotaTarget,
        public limits: QuotaLimit[],
        public enabled = true,
    ) {
        super(props)
    }

    toJSON (): QuotaProps {
        return {
            ...super.toJSON(),
            name: this.name,
            mode: this.mode,
            target: this.target,
            limits: this.limits,
            enabled: this.enabled,
        }
    }
}
