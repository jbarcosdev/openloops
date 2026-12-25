import { ActorLike } from 'nanosaas/common'
import { FilesConfig, StoredFileProps, downloadFile, uploadFile } from '@services/files'
import { setFileTranscript } from '@services/files/transcript'
import { QuotaError } from '@services/quotas/quota-error'
import { ImageFormat } from '@services/chats/entities/chat-message.entity'
import { AttachmentFiles, FileUnavailableError, ImageReader, ResolvedAttachmentsConfig, readUpload } from './attachments'

const NOT_FOUND_STATUS = 404

export interface RunFilesOptions {
    files: FilesConfig
    limits: ResolvedAttachmentsConfig
    actor: () => ActorLike
    organization: () => Promise<string | undefined>
    quotas?: () => { plan?: string } | undefined
    transcriber: () => { model: string, version: string }
    readImage: ImageReader
    link?: (fileId: string) => string | undefined
    report: (error: unknown, details: Record<string, unknown>) => Promise<void>
}

export class RunFiles implements AttachmentFiles {
    private readonly texts = new Map<string, Promise<string>>()

    constructor (private readonly options: RunFilesOptions) {}

    async store (upload: { name: string, mimeType?: string, data: Uint8Array }): Promise<StoredFileProps> {
        const { files } = this.options

        try {
            return await uploadFile({ payload: upload, files, organizationId: await this.options.organization(), actor: this.options.actor(), quotas: this.options.quotas?.() })
        } catch (error) {
            if (error instanceof QuotaError) throw new FileUnavailableError(error.userMessage)

            await this.options.report(error, { stage: 'files' })
            throw new FileUnavailableError('The file could not be saved to the storage')
        }
    }

    async open (id: string): Promise<{ file: StoredFileProps, data: Uint8Array }> {
        try {
            return await downloadFile({ id, files: this.options.files, organizationId: await this.options.organization(), actor: this.options.actor() })
        } catch (error) {
            if ((error as { statusCode?: number })?.statusCode === NOT_FOUND_STATUS) throw new FileUnavailableError('The file does not exist or has expired')

            await this.options.report(error, { stage: 'files' })
            throw new FileUnavailableError('The file could not be read from the storage')
        }
    }

    transcriptOf (file: StoredFileProps): string | undefined {
        return file.transcript && file.transcript.version === this.options.transcriber().version ? file.transcript.text : undefined
    }

    async saveTranscript (id: string, text: string): Promise<void> {
        const { model, version } = this.options.transcriber()

        try {
            await setFileTranscript({ id, transcript: { text, model, version, at: new Date() }, actor: this.options.actor() })
        } catch (error) {
            await this.options.report(error, { stage: 'files' })
        }
    }

    link (id: string): string | undefined {
        return this.options.link?.(id)
    }

    remember (id: string, text: string): void {
        this.keep(id, Promise.resolve(text))
    }

    text (id: string): Promise<string> {
        let text = this.texts.get(id)

        if (text) {
            this.texts.delete(id)
            this.texts.set(id, text)
        } else {
            text = this.read(id)
            this.keep(id, text)
            text.catch(() => this.texts.delete(id))
        }

        return text
    }

    // The texts of a run are kept for the files of one message (maxAttachments, 10 by default), so the model can ask for passages of the same file again without reading it from the storage. A tool that reads many stored files would otherwise hold up to maxTextChars of each of them until the run ends
    private keep (id: string, text: Promise<string>): void {
        this.texts.delete(id)
        this.texts.set(id, text)

        for (const oldest of this.texts.keys()) {
            if (this.texts.size <= this.options.limits.maxAttachments) break
            this.texts.delete(oldest)
        }
    }

    private async read (id: string): Promise<string> {
        const { file, data } = await this.open(id)
        const transcript = this.transcriptOf(file)

        if (transcript !== undefined) return transcript

        const read = await readUpload({ name: file.name ?? 'file', mimeType: file.mimeType, data }, this.options.readImage, this.options.limits)
        if (read.format === ImageFormat.IMAGE) await this.saveTranscript(id, read.content)

        return read.content
    }
}
