const COMBINING_MARKS = /\p{M}/gu
const NOT_LETTERS_NOR_NUMBERS = /[^\p{L}\p{N}]+/gu

export const connectorKey = (name: string): string => name.normalize('NFKD').replace(COMBINING_MARKS, '').toLowerCase().replace(NOT_LETTERS_NOR_NUMBERS, '') || name
