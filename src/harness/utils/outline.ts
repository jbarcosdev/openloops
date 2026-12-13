import { csvHeader, csvRows, isTitleRow, linesOf, splitRow, tableCells } from './search-content'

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

const columnsOf = (cells: string[]): string[] => cells
    .map(cell => cell.slice(0, MAX_COLUMN_CHARS))
    .filter(Boolean)
    .slice(0, MAX_COLUMNS)

export function outlineOf (text: string): Outline | undefined {
    const csv = csvHeader(text)
    if (csv) return { columns: columnsOf(splitRow(csv.header, csv.delimiter)), rows: csvRows(text).filter(row => row.start > csv.start).length }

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

    const rows = tables[0].map(tableCells)
    while (rows.length > 1 && isTitleRow(rows[0], rows[1])) rows.shift()

    return { columns: columnsOf(rows[0]), rows: rows.length - 1 }
}
