import { randomUUID } from 'node:crypto'
import type { FileStorage } from '../storage'

export interface FilesConfig {
    storage: FileStorage
    retentionDays?: number
    viewerUrl?: string
    maxFileBytes?: number
    maxThumbnailBytes?: number
    maxPendingUploads?: number
    uploadUrlSeconds?: number
    pendingMinutes?: number
    downloadUrlSeconds?: number
    maxDownloadUrlSeconds?: number
}

export type ResolvedFilesConfig = Required<Omit<FilesConfig, 'retentionDays' | 'viewerUrl'>> & Pick<FilesConfig, 'retentionDays' | 'viewerUrl'>

export const DEFAULT_FILES_CONFIG = {
    // The limit of the extractor of documents (agent-attachments), so a stored document can always be read again
    maxFileBytes: 20_000_000,
    // A preview of a few hundred pixels takes tens of kilobytes in WebP or JPEG, so this leaves room for a PNG of a page of text
    maxThumbnailBytes: 200_000,
    // Five full messages of attachments (5 x 10). Abandoned uploads hold at most 50 x maxFileBytes (1 GB) until the purge removes them
    maxPendingUploads: 50,
    // 15 minutes: sending 20 MB at 1 Mbit/s takes about 160 seconds, so this leaves a wide margin and a leaked url expires soon
    uploadUrlSeconds: 15 * 60,
    // Four times the life of the upload url, so a pending upload is never purged while its url still works
    pendingMinutes: 60,
    // For one click: the page asks for a new url each time the person opens the file, so it does not need to live longer
    downloadUrlSeconds: 5 * 60,
    // An hour is a long reading session. A longer url is a link that works without the session of the user
    maxDownloadUrlSeconds: 60 * 60,
}

// A page of the list of files. 100 records of eight small fields are a few tens of kilobytes, which an endpoint answers and a screen draws without paging inside the page. It is only the ceiling: the consumer asks for fewer with options.limit
export const DEFAULT_LIST_LIMIT = 20
export const MAX_LIST_LIMIT = 100

// 100 years: practically forever, and far from the date that JavaScript cannot represent
export const MAX_RETENTION_DAYS = 36_500

export const DEFAULT_MIME_TYPE = 'application/octet-stream'

const DAY_MS = 24 * 60 * 60 * 1000

// RFC 6838: the type and the subtype are up to 127 characters each, the first one a letter or a digit
const MIME_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/

// Types that a browser shows without running anything. HTML, SVG and XHTML are left out on purpose: they run scripts in the domain that serves them
const INLINE_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'video/mp4', 'video/webm'])

const STORAGE_METHODS = ['put', 'get', 'delete', 'stat']

const INTEGER_FIELDS = ['maxFileBytes', 'maxThumbnailBytes', 'maxPendingUploads', 'uploadUrlSeconds', 'pendingMinutes', 'downloadUrlSeconds', 'maxDownloadUrlSeconds'] as const

// Megabytes of 1,000,000 bytes, as the limits are written
export const megabytes = (bytes: number): string => `${Number((bytes / 1_000_000).toFixed(2))} MB`

export function validateRetentionDays (days: number | undefined): number | undefined {
    if (days === undefined) return undefined
    if (typeof days !== 'number' || !Number.isFinite(days) || days <= 0 || days > MAX_RETENTION_DAYS) throw new Error(`files.retentionDays must be a number greater than 0 and up to ${MAX_RETENTION_DAYS}`)

    return days
}

function cleanViewerUrl (value: string | undefined): string | undefined {
    if (value === undefined) return undefined

    let url: URL

    try {
        url = new URL(value)
    } catch {
        throw new Error('files.viewerUrl must be an http or https address, such as https://app.example.com/files')
    }

    if (url.username || url.password) throw new Error('files.viewerUrl cannot carry a user or a password')
    if (!['http:', 'https:'].includes(url.protocol) || url.search || url.hash) throw new Error('files.viewerUrl must be an http or https address without query or fragment, because the id of the file is added at the end')

    return value.replace(/\/+$/, '')
}

export function resolveFilesConfig (config: FilesConfig | undefined): ResolvedFilesConfig {
    if (!config?.storage || !STORAGE_METHODS.every(method => typeof (config.storage as any)[method] === 'function')) throw new Error(`files.storage needs the methods ${STORAGE_METHODS.join(', ')}`)

    const resolved: ResolvedFilesConfig = {
        ...DEFAULT_FILES_CONFIG,
        storage: config.storage,
        retentionDays: validateRetentionDays(config.retentionDays),
        viewerUrl: cleanViewerUrl(config.viewerUrl),
    }

    for (const field of INTEGER_FIELDS) {
        const value = config[field]
        if (value === undefined) continue
        if (!Number.isInteger(value) || value <= 0) throw new Error(`files.${field} must be a whole number greater than 0`)

        resolved[field] = value
    }

    if (resolved.pendingMinutes * 60 < resolved.uploadUrlSeconds) throw new Error('files.pendingMinutes must last at least as long as files.uploadUrlSeconds, or an upload could be purged while its url still works')
    if (resolved.downloadUrlSeconds > resolved.maxDownloadUrlSeconds) throw new Error('files.downloadUrlSeconds cannot be greater than files.maxDownloadUrlSeconds')

    return resolved
}

export const expiresAtFor = (days: number | undefined, from = new Date()): Date | undefined => days === undefined
    ? undefined
    : new Date(from.getTime() + days * DAY_MS)

export const storageKeyFor = (ownerId: string, at = new Date()): string => `${ownerId}/${at.toISOString().slice(0, 7)}/${randomUUID()}`

export const thumbnailKeyFor = (storageKey: string): string => `${storageKey}.thumbnail`

// Raster images only: an SVG can carry scripts
export const THUMBNAIL_MIME_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png'])

// What is wrong with a declared thumbnail, or nothing when it can be stored
export const thumbnailProblem = (mimeType: string, size: number | undefined, maxBytes: number): string | undefined => {
    if (!THUMBNAIL_MIME_TYPES.has(mimeType)) return 'The thumbnail has to be a WebP, JPEG or PNG image'
    if (!Number.isInteger(size) || size! <= 0 || size! > maxBytes) return `The thumbnail needs a size of at most ${megabytes(maxBytes)}`

    return undefined
}

export const cleanMimeType = (value: string | undefined): string => {
    const mimeType = (value ?? '').split(';')[0].trim().toLowerCase()
    return MIME_TYPE_PATTERN.test(mimeType) ? mimeType : DEFAULT_MIME_TYPE
}

export const isInlineSafe = (mimeType: string): boolean => INLINE_MIME_TYPES.has(mimeType)
