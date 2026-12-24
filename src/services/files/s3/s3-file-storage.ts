import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { FileDownloadRequest, FileDownloadUrl, FileStorage, FileUploadRequest, FileUploadUrl } from '../storage'
import { checksumFromEtag } from '../utils/checksum'

export interface S3FileStorageOptions {
    bucket: string
    region?: string
    endpoint?: string
    accessKeyId?: string
    secretAccessKey?: string
    sessionToken?: string
    forcePathStyle?: boolean
    client?: S3Client
}

const NOT_FOUND_STATUS = 404

const encodeRfc5987 = (value: string): string => encodeURIComponent(value).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)

export class S3FileStorage implements FileStorage {
    private readonly bucket: string
    private readonly client: S3Client

    constructor (options: S3FileStorageOptions) {
        if (!options?.bucket) throw new Error('[S3FileStorage] A bucket is required')

        const { accessKeyId, secretAccessKey, sessionToken } = options

        this.bucket = options.bucket
        this.client = options.client ?? new S3Client({
            region: options.region,
            endpoint: options.endpoint,
            forcePathStyle: options.forcePathStyle,
            requestChecksumCalculation: 'WHEN_REQUIRED',
            responseChecksumValidation: 'WHEN_REQUIRED',
            ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey, sessionToken } } : {}),
        })
    }

    async put (key: string, data: Uint8Array, options?: { mimeType?: string }): Promise<void> {
        await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: options?.mimeType, ContentLength: data.length }))
    }

    async get (key: string): Promise<Uint8Array> {
        const { Body } = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
        if (!Body) throw new Error('[S3FileStorage] The object has no content')

        return await Body.transformToByteArray()
    }

    async delete (key: string): Promise<void> {
        await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
    }

    async stat (key: string): Promise<{ size: number, checksum?: string } | undefined> {
        try {
            const { ContentLength, ETag } = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }))
            const checksum = checksumFromEtag(ETag)

            return { size: ContentLength ?? 0, ...(checksum ? { checksum } : {}) }
        } catch (error: any) {
            if (error?.name === 'NotFound' || error?.$metadata?.httpStatusCode === NOT_FOUND_STATUS) return undefined
            throw error
        }
    }

    async createUploadUrl (key: string, request: FileUploadRequest): Promise<FileUploadUrl> {
        const url = await getSignedUrl(
            this.client,
            new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: request.mimeType }),
            { expiresIn: request.expiresInSeconds, signableHeaders: new Set(['content-type']) },
        )

        return {
            url,
            headers: { 'Content-Type': request.mimeType },
            expiresAt: new Date(Date.now() + request.expiresInSeconds * 1000),
        }
    }

    async createDownloadUrl (key: string, request: FileDownloadRequest): Promise<FileDownloadUrl> {
        const url = await getSignedUrl(
            this.client,
            new GetObjectCommand({
                Bucket: this.bucket,
                Key: key,
                ResponseContentType: request.mimeType,
                ResponseContentDisposition: `${request.disposition}; filename*=UTF-8''${encodeRfc5987(request.fileName)}`,
            }),
            { expiresIn: request.expiresInSeconds },
        )

        return { url, expiresAt: new Date(Date.now() + request.expiresInSeconds * 1000) }
    }
}
