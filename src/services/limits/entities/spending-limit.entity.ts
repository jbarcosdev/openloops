import { BaseEntity, BaseEntityProps } from 'nanosaas/common'

export enum LimitMode {
    PERSON = 'person',
    SHARED = 'shared',
}

export enum LimitTargetType {
    EVERYONE = 'everyone',
    PLAN = 'plan',
    GROUP = 'group',
    USER = 'user',
    ORGANIZATION = 'organization',
}

export enum LimitWindowType {
    HOURS = 'hours',
    DAY = 'day',
    WEEK = 'week',
    MONTH = 'month',
    ONCE = 'once',
}

export interface LimitTarget {
    type: LimitTargetType
    id?: string
    organizationId?: string
}

export interface LimitWindow {
    type: LimitWindowType
    hours?: number
    expiresInDays?: number
}

export interface SpendingLimitProps extends BaseEntityProps {
    name?: string
    mode?: LimitMode
    target?: LimitTarget
    amount?: number
    currency?: string
    window?: LimitWindow
    enabled?: boolean
}

export class SpendingLimit extends BaseEntity {
    static fromJSON (props: SpendingLimitProps): SpendingLimit {
        return new SpendingLimit(props, props.name!, props.mode!, props.target!, Number(props.amount), props.currency!, props.window!, props.enabled ?? true)
    }

    constructor (
        props: SpendingLimitProps,
        public name: string,
        public mode: LimitMode,
        public target: LimitTarget,
        public amount: number,
        public currency: string,
        public window: LimitWindow,
        public enabled = true,
    ) {
        super(props)
    }

    toJSON (): SpendingLimitProps {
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
