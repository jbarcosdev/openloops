import { LLMImage, ImageMimeType } from '@clients/llm/llm-types'

const startsWith = (data: Uint8Array, bytes: number[], offset = 0): boolean => bytes.every((byte, index) => data[offset + index] === byte)

const ascii = (text: string): number[] => Array.from(text, char => char.charCodeAt(0))

// The first bytes that every file of each format starts with (PNG, JPEG, GIF, and RIFF....WEBP)
export function imageMimeType (data: Uint8Array): ImageMimeType | undefined {
    if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return ImageMimeType.PNG
    if (startsWith(data, [0xff, 0xd8, 0xff])) return ImageMimeType.JPEG
    if (startsWith(data, ascii('GIF87a')) || startsWith(data, ascii('GIF89a'))) return ImageMimeType.GIF
    if (startsWith(data, ascii('RIFF')) && startsWith(data, ascii('WEBP'), 8)) return ImageMimeType.WEBP

    return undefined
}

export function toImage (data: Uint8Array): LLMImage | undefined {
    const mimeType = imageMimeType(data)
    return mimeType ? { mimeType, data: Buffer.from(data).toString('base64') } : undefined
}
