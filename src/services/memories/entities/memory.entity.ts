import { BaseEntity, BaseEntityProps } from 'nanosaas/common'

export enum MemoryType {
    PREFERENCE = 'preference',
    FACT = 'fact',
    REMINDER = 'reminder',
}

export enum ReminderStatus {
    PENDING = 'pending',
    DONE = 'done',
}

export interface MemoryProps extends BaseEntityProps {
    type?: MemoryType
    key?: string
    content?: string
    rememberAt?: string
    status?: ReminderStatus
    remindedOn?: string
}

export class Memory extends BaseEntity {
    static fromJSON (props: MemoryProps): Memory {
        return new Memory(
            props,
            props.type,
            props.key,
            props.content,
            props.rememberAt,
            props.status,
            props.remindedOn,
        )
    }

    constructor (
        props: MemoryProps,
        public type?: MemoryType,
        public key?: string,
        public content?: string,
        public rememberAt?: string,
        public status?: ReminderStatus,
        public remindedOn?: string,
    ) {
        super(props)
    }

    toJSON (): MemoryProps {
        return {
            ...super.toJSON(),
            type: this.type,
            key: this.key,
            content: this.content,
            rememberAt: this.rememberAt,
            status: this.status,
            remindedOn: this.remindedOn,
        }
    }
}
