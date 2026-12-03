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

export interface SpendingQuotaProps extends BaseEntityProps {
    name?: string
    mode?: QuotaMode
    target?: QuotaTarget
    amount?: number
    currency?: string
    window?: QuotaWindow
    enabled?: boolean
}

export class SpendingQuota extends BaseEntity {
    static fromJSON (props: SpendingQuotaProps): SpendingQuota {
        return new SpendingQuota(props, props.name!, props.mode!, props.target!, Number(props.amount), props.currency!, props.window!, props.enabled ?? true)
    }

    constructor (
        props: SpendingQuotaProps,
        public name: string,
        public mode: QuotaMode,
        public target: QuotaTarget,
        public amount: number,
        public currency: string,
        public window: QuotaWindow,
        public enabled = true,
    ) {
        super(props)
    }

    toJSON (): SpendingQuotaProps {
        return {
            ...super.toJSON(),
            name: this.name,
            mode: this.mode,
            target: this.target,
            amount: this.amount,
            currency: this.currency,
            window: this.window,
            enabled: this.enabled,
        }
    }
}
