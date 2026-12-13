export interface Passage {
    offset: number
    section?: string
    text: string
}

interface Block {
    start: number
    end: number
}

const MAX_PASSAGE_CHARS = 1200
const SHORT_PASSAGE_CHARS = 200
const PARAGRAPH_BREAK = /\n[ \t]*\n/g
const HEADING = /^#{1,6} .+$/gm
const BREAKS = ['\n', '. ', ' ']

function startsNewSection (passage: string, next: string): boolean {
    return /^#{1,6} /.test(next) && passage.split('\n').some(line => line.trim() && !/^#{1,6} /.test(line))
}

function cut (text: string, from: number, to: number): number {
    const limit = from + MAX_PASSAGE_CHARS
    if (to <= limit) return to

    for (const mark of BREAKS) {
        const position = text.lastIndexOf(mark, limit - mark.length)
        if (position > from + MAX_PASSAGE_CHARS / 2) return position + mark.length
    }

    return limit
}

function blocksOf (text: string): Block[] {
    const blocks: Block[] = []
    let start = 0

    const add = (end: number) => {
        for (let from = start; from < end;) {
            const to = cut(text, from, end)
            if (text.slice(from, to).trim()) blocks.push({ start: from, end: to })
            from = to
        }
    }

    for (const match of text.matchAll(PARAGRAPH_BREAK)) {
        add(match.index)
        start = match.index + match[0].length
    }

    add(text.length)

    return blocks
}

function tableHeader (text: string, start: number): string | undefined {
    if (text[start] !== '|') return undefined

    let first = start

    while (first > 0) {
        const previous = text.lastIndexOf('\n', first - 2) + 1
        if (text[previous] !== '|') break
        first = previous
    }

    if (first === start) return undefined

    return text.slice(first, text.indexOf('\n', first))
}

export function findPassages (text: string, matches: (passage: string) => boolean, words: string[]): Passage[] {
    const blocks = blocksOf(text)
    const slice = (from: number, to: number = from) => text.slice(blocks[from].start, blocks[to].end)

    let found = blocks.map((_, index) => [index, index]).filter(([index]) => matches(slice(index)))

    if (!found.length) found = blocks.slice(1).map((_, index) => [index, index + 1]).filter(([from, to]) => matches(slice(from, to)))

    if (!found.length) {
        found = blocks.map((_, index) => [index, index]).filter(([index]) => words.some(word => slice(index).toLowerCase().includes(word)))
    }

    const headings = [...text.matchAll(HEADING)].map(match => ({ position: match.index, title: match[0].replace(/^#+ /, '') }))
    const passages: Passage[] = []
    let covered = -1

    for (const [from, last] of found) {
        if (last <= covered) continue

        let to = last
        while (to + 1 < blocks.length && slice(from, to).length < SHORT_PASSAGE_CHARS && slice(from, to + 1).length <= MAX_PASSAGE_CHARS && !startsNewSection(slice(from, to), slice(to + 1))) to++
        covered = to

        const offset = blocks[from].start
        const section = headings.filter(heading => heading.position <= offset).at(-1)?.title
        const header = tableHeader(text, offset)

        passages.push({ offset, ...(section ? { section } : {}), text: header ? `${header}\n${slice(from, to)}` : slice(from, to) })
    }

    return passages
}
