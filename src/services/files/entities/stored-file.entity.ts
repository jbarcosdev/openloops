import { BaseEntity, BaseEntityProps } from 'nanosaas/common'

export enum StoredFileStatus {
    PENDING = 'pending',
    READY = 'ready',
}

export interface StoredFileTranscript {
    text: string
    model: string
    version: string
    at: Date | string
}

export interface StoredFileThumbnail {
    storageKey: string
    mimeType: string
    size: number
}

export interface StoredFileProps extends BaseEntityProps {
    name?: string
    mimeType?: string
    size?: number
    sha256?: string
    storageKey?: string
    status?: StoredFileStatus
    expiresAt?: Date | string
    transcript?: StoredFileTranscript
    thumbnail?: StoredFileThumbnail
    timezone?: string
    checksum?: string
}

export class StoredFile extends BaseEntity {
    public clearedFields: Record<string, ''> = {}

    static fromJSON (props: StoredFileProps): StoredFile {
        return new StoredFile(
            props,
            BaseEntity.toText(props.name),
            BaseEntity.toText(props.mimeType),
            BaseEntity.toNumber(props.size),
            BaseEntity.toText(props.sha256),
            BaseEntity.toText(props.storageKey),
            BaseEntity.toEnum(StoredFileStatus, props.status),
            BaseEntity.toDate(props.expiresAt),
            props.transcript,
            props.thumbnail,
            BaseEntity.toText(props.timezone),
            BaseEntity.toText(props.checksum),
        )
    }

    constructor (
        props: StoredFileProps,
        public name?: string,
        public mimeType?: string,
        public size?: number,
        public sha256?: string,
        public storageKey?: string,
        public status?: StoredFileStatus,
        public expiresAt?: Date,
        public transcript?: StoredFileTranscript,
        public thumbnail?: StoredFileThumbnail,
        public timezone?: string,
        public checksum?: string,
    ) {
        super(props)
    }

    toJSON (): StoredFileProps {
        return {
            ...super.toJSON(),
            name: this.name,
            mimeType: this.mimeType,
            size: this.size,
            sha256: this.sha256,
            storageKey: this.storageKey,
            status: this.status,
            expiresAt: this.expiresAt,
            transcript: this.transcript,
            thumbnail: this.thumbnail,
            timezone: this.timezone,
            checksum: this.checksum,
        }
    }
}
