export interface FileUploadUrl {
    url: string
    headers: Record<string, string>
    expiresAt: Date
}

export interface FileUploadRequest {
    mimeType: string
    size: number
    expiresInSeconds: number
}

export enum FileDisposition {
    INLINE = 'inline',
    ATTACHMENT = 'attachment',
}

export interface FileDownloadRequest {
    fileName: string
    mimeType: string
    disposition: FileDisposition
    expiresInSeconds: number
}

export interface FileDownloadUrl {
    url: string
    expiresAt: Date
}

export interface FileStorage {
    put (key: string, data: Uint8Array, options?: { mimeType?: string }): Promise<void>
    get (key: string): Promise<Uint8Array>
    delete (key: string): Promise<void>
    // `checksum` is the MD5 of the content in hex, when the storage knows it without reading the object
    stat (key: string): Promise<{ size: number, checksum?: string } | undefined>
    createUploadUrl? (key: string, request: FileUploadRequest): Promise<FileUploadUrl>
    createDownloadUrl? (key: string, request: FileDownloadRequest): Promise<FileDownloadUrl>
}
