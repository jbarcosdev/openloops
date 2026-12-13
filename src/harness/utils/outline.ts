import { csvHeader, csvRows, linesOf } from './search-content'

export interface Outline {
    columns?: string[]
    rows?: number
    pages?: number
}

const MAX_COLUMNS = 30
const MAX_COLUMN_CHARS = 80
const HEADING = /^#{1,6} +(.+)/
const PAGE_TITLE = /^Page \d+$/
const TABLE_DIVIDER = /^[|\-: \t]+$/

const cellsOf = (row: string, delimiter: string): string[] => row
    .split(delimiter)
    .map(cell => cell.trim().slice(0, MAX_COLUMN_CHARS))
    .filter(Boolean)
    .slice(0, MAX_COLUMNS)

export function outlineOf (text: string): Outline | undefined {
    const csv = csvHeader(text)
    if (csv) return { columns: cellsOf(csv.header, csv.delimiter), rows: csvRows(text).length - 1 }

    const titles: string[] = []
    const tables: string[][] = []
    let inTable = false

    for (const line of linesOf(text)) {
        const title = HEADING.exec(line.text)?.[1]
        if (title) titles.push(title.trim())

        const row = line.text.startsWith('|')
        if (row && !inTable) tables.push([])
        if (row && !TABLE_DIVIDER.test(line.text)) tables.at(-1)!.push(line.text)
        inTable = row
    }

    if (titles.length && titles.every(title => PAGE_TITLE.test(title))) return { pages: titles.length }
    if (titles.length > 1 || tables.length !== 1) return undefined

    const [header, ...rows] = tables[0]

    return { columns: cellsOf(header, '|'), rows: rows.length }
}
