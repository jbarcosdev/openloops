import { BaseEntity, BaseEntityProps } from 'nanosaas/common'
import { ObjectId } from 'nanosaas/db'

export enum ForkStatus {
    PENDING = 'pending',
    RUNNING = 'running',
    AWAITING_PARENT = 'awaiting_parent',
    COMPLETED = 'completed',
    FAILED = 'failed',
    CANCELLED = 'cancelled',
}

export const ACTIVE_FORK_STATUSES = [ForkStatus.PENDING, ForkStatus.RUNNING, ForkStatus.AWAITING_PARENT]

export interface ForkError {
    code: string
    message: string
}

export interface ForkProps extends BaseEntityProps {
    parentChatId?: ObjectId | string
    groupId?: ObjectId | string
    chatId?: ObjectId | string
    key?: string
    message?: string
    fileIds?: (ObjectId | string)[]
    approvedTools?: string[]
    depth?: number
    status?: ForkStatus
    attempts?: number
    answers?: number
    slot?: number
    lockedBy?: string
    lockedUntil?: Date
    costUsd?: number
    result?: string
    error?: ForkError
    question?: string
    reply?: string
    startedAt?: Date
    finishedAt?: Date
    reportedAt?: Date
}

export class Fork extends BaseEntity {
    static fromJSON (props: ForkProps): Fork {
        return new Fork(
            props,
            BaseEntity.toObjectId(props.parentChatId),
            BaseEntity.toObjectId(props.groupId),
            BaseEntity.toObjectId(props.chatId),
            props.key,
            props.message,
            props.fileIds?.map(id => String(id)),
            props.approvedTools,
            props.depth ?? 1,
            props.status ?? ForkStatus.PENDING,
            props.attempts ?? 0,
            props.answers ?? 0,
            props.slot,
            props.lockedBy,
            props.lockedUntil,
            props.costUsd,
            props.result,
            props.error,
            props.question,
            props.reply,
            props.startedAt,
            props.finishedAt,
            props.reportedAt,
        )
    }

    constructor (
        props: ForkProps,
        public parentChatId?: ObjectId,
        public groupId?: ObjectId,
        public chatId?: ObjectId,
        public key?: string,
        public message?: string,
        public fileIds?: string[],
        public approvedTools?: string[],
        public depth: number = 1,
        public status: ForkStatus = ForkStatus.PENDING,
        public attempts: number = 0,
        public answers: number = 0,
        public slot?: number,
        public lockedBy?: string,
        public lockedUntil?: Date,
        public costUsd?: number,
        public result?: string,
        public error?: ForkError,
        public question?: string,
        public reply?: string,
        public startedAt?: Date,
        public finishedAt?: Date,
        public reportedAt?: Date,
    ) {
        super(props)
    }

    toJSON (): ForkProps {
        return {
            ...super.toJSON(),
            parentChatId: this.parentChatId,
            groupId: this.groupId,
            chatId: this.chatId,
            key: this.key,
            message: this.message,
            fileIds: this.fileIds,
            approvedTools: this.approvedTools,
            depth: this.depth,
            status: this.status,
            attempts: this.attempts,
            answers: this.answers,
            slot: this.slot,
            lockedBy: this.lockedBy,
            lockedUntil: this.lockedUntil,
            costUsd: this.costUsd,
            result: this.result,
            error: this.error,
            question: this.question,
            reply: this.reply,
            startedAt: this.startedAt,
            finishedAt: this.finishedAt,
            reportedAt: this.reportedAt,
        }
    }
}
