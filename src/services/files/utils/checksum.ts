import { createHash } from 'node:crypto'

const MD5_HEX = /^[0-9a-f]{32}$/

// MD5 because it is what a bucket gives for free: it tells whether two files are the same, it is not a proof against someone who forges one
export const checksumOf = (data: Uint8Array): string => createHash('md5').update(data).digest('hex')

// The ETag of an object sent in one PUT is the MD5 of its content, in quotes. The one of a multipart object is not, and has another shape
export const checksumFromEtag = (etag: string | undefined): string | undefined => {
    const value = etag?.replace(/"/g, '').toLowerCase()

    return value && MD5_HEX.test(value) ? value : undefined
}
