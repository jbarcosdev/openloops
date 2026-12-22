// Long enough for a descriptive name and short enough to read in a prompt. File systems allow 255
const MAX_NAME_CHARS = 120

export const cleanFileName = (name: string): string => (name.split(/[\\/]/).pop() ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(-MAX_NAME_CHARS) || 'file'
