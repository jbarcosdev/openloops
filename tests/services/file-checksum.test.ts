import { checksumFromEtag, checksumOf } from '@services/files/utils/checksum'

describe('the checksum of a file', () => {
    it('is the MD5 of the content, the same that an ETag of one PUT carries', () => {
        expect(checksumOf(Buffer.from('rent: 1200 USD'))).toMatch(/^[0-9a-f]{32}$/)
        expect(checksumFromEtag(`"${checksumOf(Buffer.from('a'))}"`)).toBe(checksumOf(Buffer.from('a')))
    })

    it('is unknown with the ETag of a multipart object or without one', () => {
        expect(checksumFromEtag('"d41d8cd98f00b204e9800998ecf8427e-2"')).toBeUndefined()
        expect(checksumFromEtag(undefined)).toBeUndefined()
    })
})
