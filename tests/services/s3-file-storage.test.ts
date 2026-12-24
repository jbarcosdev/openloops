import { S3Client } from '@aws-sdk/client-s3'
import { S3FileStorage } from '@services/files/s3'

describe('S3FileStorage', () => {
    const sent: any[] = []
    let respond: (command: any) => unknown

    const fake = { send: async (command: any) => { sent.push(command); return respond(command) } } as unknown as S3Client

    beforeEach(() => {
        sent.length = 0
        respond = () => ({})
    })

    it('puts an object with its type and size', async () => {
        await new S3FileStorage({ bucket: 'invoices', client: fake }).put('u/2026-12/f1', Buffer.from('hello'), { mimeType: 'text/plain' })

        expect(sent[0].constructor.name).toBe('PutObjectCommand')
        expect(sent[0].input).toMatchObject({ Bucket: 'invoices', Key: 'u/2026-12/f1', ContentType: 'text/plain', ContentLength: 5 })
    })

    it('reads the bytes of an object', async () => {
        respond = () => ({ Body: { transformToByteArray: async () => new Uint8Array([104, 105]) } })

        const data = await new S3FileStorage({ bucket: 'invoices', client: fake }).get('u/f1')

        expect(Buffer.from(data).toString()).toBe('hi')
        expect(sent[0].input).toEqual({ Bucket: 'invoices', Key: 'u/f1' })
    })

    it('fails when the object has no content', async () => {
        await expect(new S3FileStorage({ bucket: 'invoices', client: fake }).get('u/f1')).rejects.toThrow('no content')
    })

    it('deletes an object', async () => {
        await new S3FileStorage({ bucket: 'invoices', client: fake }).delete('u/f1')

        expect(sent[0].constructor.name).toBe('DeleteObjectCommand')
    })

    it('says the size of an object', async () => {
        respond = () => ({ ContentLength: 42, ETag: '"5D41402ABC4B2A76B9719D911017C592"' })

        expect(await new S3FileStorage({ bucket: 'invoices', client: fake }).stat('u/f1')).toEqual({ size: 42, checksum: '5d41402abc4b2a76b9719d911017c592' })
    })

    it('says nothing when the object is not there, and fails on any other error', async () => {
        const storage = new S3FileStorage({ bucket: 'invoices', client: fake })

        respond = () => { throw Object.assign(new Error('missing'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } }) }
        expect(await storage.stat('u/f1')).toBeUndefined()

        respond = () => { throw Object.assign(new Error('denied'), { name: 'Forbidden', $metadata: { httpStatusCode: 403 } }) }
        await expect(storage.stat('u/f1')).rejects.toThrow('denied')
    })

    it('needs a bucket', () => {
        expect(() => new S3FileStorage({ bucket: '' })).toThrow('bucket')
    })

    describe('upload urls', () => {
        const storage = new S3FileStorage({
            bucket: 'invoices',
            region: 'us-east-1',
            accessKeyId: 'AKIAEXAMPLE',
            secretAccessKey: 'secret',
            sessionToken: 'token',
        })

        it('signs the key, the type and the expiration with no request to the bucket', async () => {
            const { url, headers, expiresAt } = await storage.createUploadUrl('u/2026-12/f1', { mimeType: 'application/pdf', size: 10, expiresInSeconds: 900 })
            const parsed = new URL(url)

            expect(parsed.host).toBe('invoices.s3.us-east-1.amazonaws.com')
            expect(parsed.pathname).toBe('/u/2026-12/f1')
            expect(parsed.searchParams.get('X-Amz-Expires')).toBe('900')
            expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/)
            expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toContain('content-type')
            expect(parsed.searchParams.get('X-Amz-Security-Token')).toBe('token')
            expect(headers).toEqual({ 'Content-Type': 'application/pdf' })
            expect(expiresAt.getTime()).toBeGreaterThan(Date.now())
        })

        it('does not sign a checksum that the browser could not match', async () => {
            const up = new URL((await storage.createUploadUrl('u/f1', { mimeType: 'application/pdf', size: 10, expiresInSeconds: 900 })).url)
            const down = new URL((await storage.createDownloadUrl('u/f1', { fileName: 'a.pdf', mimeType: 'application/pdf', disposition: 'attachment' as any, expiresInSeconds: 120 })).url)

            for (const url of [up, down]) expect(Array.from(url.searchParams.keys()).filter(key => key.toLowerCase().includes('checksum'))).toEqual([])
        })

        it('writes the name of the file as RFC 5987 asks', async () => {
            const { url } = await storage.createDownloadUrl('u/f1', { fileName: "Bob's (1)*.pdf", mimeType: 'application/pdf', disposition: 'attachment' as any, expiresInSeconds: 120 })

            expect(new URL(url).searchParams.get('response-content-disposition')).toBe("attachment; filename*=UTF-8''Bob%27s%20%281%29%2A.pdf")
        })

        it('signs a link to read the object in the browser, with the name of the file', async () => {
            const { url, expiresAt } = await storage.createDownloadUrl('u/2026-12/f1', { fileName: 'budget 2026.xlsx', mimeType: 'application/vnd.ms-excel', disposition: 'inline' as any, expiresInSeconds: 120 })
            const parsed = new URL(url)

            expect(parsed.pathname).toBe('/u/2026-12/f1')
            expect(parsed.searchParams.get('X-Amz-Expires')).toBe('120')
            expect(parsed.searchParams.get('response-content-type')).toBe('application/vnd.ms-excel')
            expect(parsed.searchParams.get('response-content-disposition')).toBe("inline; filename*=UTF-8''budget%202026.xlsx")
            expect(expiresAt.getTime()).toBeGreaterThan(Date.now())
        })

        it('signs for an endpoint of another provider, such as R2', async () => {
            const r2 = new S3FileStorage({
                bucket: 'invoices',
                region: 'auto',
                endpoint: 'https://account123.r2.cloudflarestorage.com',
                accessKeyId: 'key',
                secretAccessKey: 'secret',
            })

            const { url } = await r2.createUploadUrl('u/f1', { mimeType: 'image/png', size: 10, expiresInSeconds: 600 })

            expect(new URL(url).host).toBe('invoices.account123.r2.cloudflarestorage.com')
            expect(new URL(url).searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256')
        })
    })
})
