import { BaseEntity, BaseEntityProps } from 'nanosaas/common'

export enum LLMSnapshotKind {
    SYSTEM = 'system',
    TOOLS = 'tools',
}

export interface LLMSnapshotProps extends BaseEntityProps {
    hash?: string
    kind?: LLMSnapshotKind
    content?: string
}

export class LLMSnapshot extends BaseEntity {
    static fromJSON (props: LLMSnapshotProps): LLMSnapshot {
        return new LLMSnapshot(props, props.hash, props.kind, props.content)
    }

    constructor (
        private readonly props: LLMSnapshotProps,
        public hash?: string,
        public kind?: LLMSnapshotKind,
        public content?: string,
    ) {
        super(props)
    }

    toJSON (): LLMSnapshotProps {
        return {
            ...super.toJSON(),
            hash: this.hash,
            kind: this.kind,
            content: this.content,
        }
    }
}
