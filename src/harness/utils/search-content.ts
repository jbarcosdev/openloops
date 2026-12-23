export interface SearchMatch {
    path: string
    record: any
    offset?: number
    section?: string
    paragraph?: number
    missing?: string[]
    partial?: boolean
}

export interface SearchResult {
    matches: SearchMatch[]
    incomplete: boolean
}

export interface SearchDocument<T> {
    content: unknown
    meta: T
    boost?: number
}

interface Value {
    path: string
    text: string
    raw?: unknown
}

interface Fragment {
    path: string
    record: any
    offset?: number
    section?: string
    paragraph?: number
    values: Value[]
    labels: string
}

interface Line {
    start: number
    end: number
    text: string
}

const MAX_PASSAGE_CHARS = 1200
const SHORT_PASSAGE_CHARS = 200
const LONG_STRING_CHARS = 600
const MAX_GROUPED_CHARS = 1200
const MAX_RECORD_CHARS = 600
const MAX_NODES = 1_000_000
const MAX_DEPTH = 12
const MAX_TERMS = 20
const MIN_TERM_CHARS = 2
const MIN_PREFIX_TERM_CHARS = 3
const MIN_INNER_TERM_CHARS = 5
const CSV_DELIMITERS = [',', ';', '\t']
const CSV_SAMPLE_ROWS = 20
const CSV_MAX_HEADER_ROW = 4
const CSV_MIN_MATCHING_ROWS = 0.8
const CSV_MAX_HEADER_CHARS = 60
const CSV_MAX_SPACED_HEADER_CHARS = 30
const CSV_MAX_SPACED_HEADER_WORDS = 4
const HEADING = /^#{1,6} +/
const TABLE_DIVIDER = /^[|\-: \t]+$/
const BREAKS = ['\n', '. ', '。', ' ']
const CYRILLIC_SCRIPT = /\p{Script=Cyrillic}/u
const MIN_CYRILLIC_STEM_CHARS = 5
const WRITTEN_BONUS = 0.25
const WRITTEN_WORD = /[\p{L}\p{M}\p{N}]+(?:[-_./][\p{L}\p{M}\p{N}]+)*/gu
const UNSPACED_SCRIPT = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u
const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'word' })

const toWords = (text: string): string => ` ${text.normalize('NFD').replace(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, '$1').normalize('NFC').toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()}`

const squash = (words: string): string => words.replaceAll(' ', '')

const STOP_WORDS = new Set('a al ante con contra de del desde durante e el en entre hacia hasta la las le les lo los mas me mi mis ni nos o para pero por que se segun sin sobre su sus te tras tu tus u un una unas uno unos y ya como cual cuales cuando donde porque pues aunque sino si quien quienes este esta estos estas ese esa esos esas eso esto es son ser fue an and are as at be been but by for from how if in into is it its of on or so than that the their them then there these they this those to was were what when where which who whose why with des du au aux et ou mais donc ne pas qui quoi dont ce cet cette ces ses leur leurs mon mes ta tes nous vous ils elles il elle je dans sous avec sans pour par chez vers est sont été être combien comment quand gli dello della dei degli delle allo alla agli alle dal dalla nel nella nei nelle sul sulla per tra fra che chi cui quanto quale quali sono essere questo questa quello quella suo sua loro ti ci vi non ed od ma di da os um uma uns umas do dos das na nas ao aos pelo pela com sem sob quem qual quais onde são foi essa isto isso seu seus suas não em 什么 多少 是否 如何 怎么 哪些 可以 这个 那个 一个 から まで です ます する した して いる ある こと もの ため よう これ それ あれ どの どう на не что это как по из за от для при или но же ли бы его ее их он она они мы вы то так все уже если чтобы где когда какой какая какие какое кто чем под над без до во со об будет быть был была были есть що це як із від або але чи би його її їх він вона вони ми ви вже якщо щоб де коли який яка які яке хто чим під у зі про буде бути був була були є та'.split(' ').map(word => squash(toWords(word))))

function termsOf (piece: string): string[] {
    if (!UNSPACED_SCRIPT.test(piece)) return [piece]

    const words = [...SEGMENTER.segment(piece)].filter(part => part.isWordLike && part.segment.length >= MIN_TERM_CHARS).map(part => part.segment)

    return words.length ? words : [piece]
}

function wordsOf (query: string): string[] {
    return (query.match(WRITTEN_WORD) ?? []).flatMap(word => /\p{N}/u.test(word) && squash(toWords(word)).length >= MIN_INNER_TERM_CHARS ? [word] : word.split(/[-_./]/))
}

function variantsOf (term: string): string[] {
    if (CYRILLIC_SCRIPT.test(term)) return term.length < MIN_CYRILLIC_STEM_CHARS ? [term] : [term, term.slice(0, term.length > MIN_CYRILLIC_STEM_CHARS ? -2 : -1)]

    const singulars = ['s', 'es'].filter(ending => term.endsWith(ending) && term.length - ending.length >= MIN_PREFIX_TERM_CHARS).map(ending => term.slice(0, -ending.length))

    return [term, ...singulars]
}

export function linesOf (text: string): Line[] {
    const lines: Line[] = []

    for (let start = 0; start < text.length;) {
        const found = text.indexOf('\n', start)
        const end = found < 0 ? text.length : found
        lines.push({ start, end, text: text.slice(start, end) })
        start = end + 1
    }

    return lines
}

export function csvRows (text: string): Line[] {
    const rows: Line[] = []
    let open: Line | undefined

    for (const line of linesOf(text)) {
        open = open ? { start: open.start, end: line.end, text: text.slice(open.start, line.end) } : line
        if (open.text.split('"').length % 2 === 0 && open.text.length < MAX_PASSAGE_CHARS) continue
        if (open.text.trim()) rows.push(open)
        open = undefined
    }

    if (open) rows.push(open)

    return rows
}

function cut (text: string, from: number, to: number): number {
    if (to - from <= MAX_PASSAGE_CHARS) return to

    const window = text.slice(from, from + MAX_PASSAGE_CHARS)

    for (const mark of BREAKS) {
        const position = window.lastIndexOf(mark)
        if (position > MAX_PASSAGE_CHARS / 2) return from + position + mark.length
    }

    return from + MAX_PASSAGE_CHARS
}

function passagesOf (text: string, start: number, end: number): { offset: number; passage: string }[] {
    const passages: { offset: number; passage: string }[] = []

    for (let from = start; from < end;) {
        const to = cut(text, from, end)
        const passage = text.slice(from, to)
        if (passage.trim()) passages.push({ offset: from, passage })
        from = to
    }

    return passages
}

export function splitRow (row: string, delimiter: string): string[] {
    const cells = ['']
    let quoted = false

    for (let index = 0; index < row.length; index++) {
        const char = row[index]
        if (char === '"') quoted = !quoted

        if (char === delimiter && !quoted && row[index - 1] !== '\\') cells.push('')
        else cells[cells.length - 1] += char
    }

    return cells.map(cell => cell.trim())
}

export function tableCells (row: string): string[] {
    return splitRow(row.trim().replace(/^\||\|$/g, ''), '|')
}

export function isTitleRow (cells: string[], next: string[] | undefined): boolean {
    return cells.length > 1 && !!cells[0] && cells.slice(1).every(cell => !cell) && !!next && next.filter(Boolean).length > 1
}

export function csvHeader (text: string): { header: string; delimiter: string; start: number } | undefined {
    const head = text.slice(0, MAX_PASSAGE_CHARS * CSV_SAMPLE_ROWS)
    const read = csvRows(head)
    const sample = read.slice(0, head.length < text.length && read.length <= CSV_SAMPLE_ROWS ? -1 : CSV_SAMPLE_ROWS)

    for (const delimiter of CSV_DELIMITERS) {
        const rows = sample.map(row => splitRow(row.text, delimiter))
        const counts = rows.map(cells => cells.length - 1)
        const frequency = new Map<number, number>()
        for (const count of counts) if (count) frequency.set(count, (frequency.get(count) ?? 0) + 1)

        const expected = [...frequency.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
        if (!expected) continue

        const index = counts.findIndex((count, position) => count === expected && !isTitleRow(rows[position], rows[position + 1]))
        if (index < 0 || index > CSV_MAX_HEADER_ROW) continue

        const header = sample[index].text.trim()
        const cells = rows[index]
        const body = counts.slice(index + 1)
        const matching = body.filter(count => count === expected).length
        const spaced = header.includes(`${delimiter} `)

        if (header.startsWith('|') || matching < 2 || matching < body.length * (expected > 1 ? CSV_MIN_MATCHING_ROWS : 1)) continue
        if (cells.some(cell => cell.length > (spaced ? CSV_MAX_SPACED_HEADER_CHARS : CSV_MAX_HEADER_CHARS))) continue
        if (spaced && (expected < 2 || cells.some(cell => cell.split(/\s+/).length > CSV_MAX_SPACED_HEADER_WORDS) || sample.slice(index).some(row => row.text.trim().endsWith('.')))) continue

        return { header, delimiter, start: sample[index].start }
    }

    return undefined
}

function csvFragments (text: string, path: string): Fragment[] | undefined {
    const found = csvHeader(text)
    if (!found) return undefined

    const { header, start } = found
    const preamble = passagesOf(text, 0, start).map(({ offset, passage }) => ({ path, record: passage, offset, values: [{ path, text: passage }], labels: '' }))

    return [...preamble, ...csvRows(text).filter(row => row.start > start).flatMap(row => {
        const long = row.text.length > MAX_PASSAGE_CHARS
        const parts = long ? passagesOf(text, row.start, row.end) : [{ offset: row.start, passage: row.text }]

        return parts.map(({ offset, passage }) => ({ path, record: `${header}\n${passage.trim()}`, offset, values: [{ path, text: passage }], labels: header }))
    })]
}

function textFragments (text: string, path: string): Fragment[] {
    const fragments: Fragment[] = []
    let section: string | undefined
    let sectionId = 0
    let header: string | undefined
    let block: { start: number; end: number; body: boolean; section?: string; sectionId: number } | undefined

    const paragraphs: { offset: number; number: number; sectionId: number }[] = []
    let previousBlank = true

    const paragraphAt = (offset: number, id: number): number | undefined => {
        let low = 0
        let high = paragraphs.length - 1
        let found: number | undefined

        while (low <= high) {
            const middle = (low + high) >> 1

            if (paragraphs[middle].offset <= offset) {
                found = middle
                low = middle + 1
            } else high = middle - 1
        }

        if (found === undefined) return 1

        return paragraphs[found].sectionId === id ? paragraphs[found].number : 1
    }

    const add = (start: number, record: string, body: string, labels: string, under?: string, paragraph?: number) => {
        fragments.push({ path, record, offset: start, ...(under ? { section: under } : {}), ...(paragraph ? { paragraph } : {}), values: [{ path, text: body }], labels: `${under ?? ''} ${labels}` })
    }

    let lone: Line | undefined

    const addPassages = (start: number, end: number, under?: string, id?: number) => {
        for (const { offset, passage } of passagesOf(text, start, end)) add(offset, passage, passage, '', under, id === undefined ? undefined : paragraphAt(offset, id))
    }

    const flush = () => {
        if (!block) return

        addPassages(block.start, block.end, block.section, block.sectionId)
        block = undefined
    }

    const flushLone = () => {
        if (lone) addPassages(lone.start, lone.end, section)
        lone = undefined
    }

    for (const line of linesOf(text)) {
        const row = line.text.startsWith('|')
        if (!row) {
            header = undefined
            flushLone()
        }

        if (row) {
            flush()
            previousBlank = true
            if (header === undefined) {
                header = line.text
                lone = line
            } else if (lone && !TABLE_DIVIDER.test(line.text) && isTitleRow(tableCells(header), tableCells(line.text))) {
                flushLone()
                header = line.text
                lone = line
            } else if (!TABLE_DIVIDER.test(line.text)) {
                lone = undefined

                if (line.text.length > MAX_PASSAGE_CHARS) addPassages(line.start, line.end, section)
                else add(line.start, `${header}\n${line.text}`, line.text, header, section)
            }

            continue
        }

        const heading = HEADING.test(line.text)
        const blank = !line.text.trim()

        if (block && (heading && block.body || blank && block.end - block.start >= SHORT_PASSAGE_CHARS)) flush()
        if (heading) {
            section = line.text.replace(HEADING, '').trim()
            sectionId++
        }

        if (blank) {
            previousBlank = true
            continue
        }

        if (!heading && previousBlank) paragraphs.push({ offset: line.start, number: (paragraphs.at(-1)?.sectionId === sectionId ? paragraphs.at(-1)!.number : 0) + 1, sectionId })
        previousBlank = heading

        if (!block) block = { start: line.start, end: line.end, body: false, section, sectionId }

        block.end = line.end
        block.body = block.body || !heading
        if (heading) {
            block.section = section
            block.sectionId = sectionId
        }
        if (block.end - block.start >= MAX_PASSAGE_CHARS) flush()
    }

    flush()
    flushLone()

    return fragments
}

function parseJson (text: string): unknown {
    if (!/^\s*[[{]/.test(text)) return undefined

    try {
        return JSON.parse(text)
    } catch {
        return undefined
    }
}

const isScalar = (value: unknown): boolean => ['string', 'number', 'boolean'].includes(typeof value)

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

const holdsList = (value: unknown, depth: number = 0): boolean => depth <= MAX_DEPTH && (Array.isArray(value)
    ? value.some(isObject)
    : isObject(value) && Object.values(value).some(item => holdsList(item, depth + 1)))

function fragmentsOf (root: unknown): { fragments: Fragment[]; incomplete: boolean } {
    const fragments: Fragment[] = []
    let nodes = 0
    let incomplete = false

    const beyondLimit = (depth: number) => {
        const beyond = nodes++ > MAX_NODES || depth > MAX_DEPTH
        incomplete ||= beyond

        return beyond
    }

    const addText = (text: string, path: string) => {
        const parsed = parseJson(text)
        if (parsed !== undefined) return walk(parsed, path, 0)

        for (const fragment of csvFragments(text, path) ?? textFragments(text, path)) fragments.push(fragment)
    }

    const collect = (value: unknown, path: string, values: Value[], keys: string[], depth: number) => {
        if (beyondLimit(depth)) return

        if (typeof value === 'string' && value.length > LONG_STRING_CHARS) addText(value, path)
        else if (isScalar(value)) values.push({ path, text: String(value), raw: value })
        else if (Array.isArray(value)) value.forEach((item, index) => collect(item, `${path}[${index}]`, values, keys, depth + 1))
        else if (isObject(value)) Object.entries(value).forEach(([key, item]) => {
            keys.push(key)
            collect(item, path ? `${path}.${key}` : key, values, keys, depth + 1)
        })
    }

    const walk = (value: unknown, path: string, depth: number) => {
        if (beyondLimit(depth)) return

        if (typeof value === 'string' && value.length > LONG_STRING_CHARS) return addText(value, path)

        if (Array.isArray(value)) return value.forEach((item, index) => walk(item, `${path}[${index}]`, depth + 1))

        const values: Value[] = []
        const keys: string[] = []

        if (isObject(value)) {
            const entries = Object.entries(value)
            const split = holdsList(value) || (entries.some(([, item]) => isObject(item)) && JSON.stringify(value).length > MAX_GROUPED_CHARS)

            for (const [key, item] of entries) {
                const itemPath = path ? `${path}.${key}` : key
                const scalars = Array.isArray(item) && item.every(isScalar)

                if (split && (isObject(item) || (Array.isArray(item) && !scalars))) walk(item, itemPath, depth + 1)
                else {
                    keys.push(key)
                    collect(item, itemPath, values, keys, depth + 1)
                }
            }
        } else if (isScalar(value)) values.push({ path, text: String(value), raw: value })

        if (values.length) fragments.push({ path, record: value, values, labels: keys.join(' ') })
    }

    if (typeof root === 'string') addText(root, '')
    else walk(root, '', 0)

    return { fragments, incomplete }
}

function excerptOf (record: unknown, values: Value[], matched: string[]): { record: unknown; partial?: boolean } {
    if (JSON.stringify(record).length <= MAX_RECORD_CHARS) return { record }

    const excerpt: Record<string, unknown> = {}
    let size = 0

    for (const { path, raw } of [...values.filter(value => matched.includes(value.path)), ...values.filter(value => !matched.includes(value.path))]) {
        const chars = JSON.stringify({ [path]: raw }).length
        if (size && size + chars > MAX_RECORD_CHARS) continue

        excerpt[path] = raw
        size += chars
    }

    return { record: excerpt, partial: true }
}

export function searchContent (content: unknown, query: string): SearchResult {
    const { fragments, incomplete } = fragmentsOf(content)

    return { matches: rank(fragments, query).map(({ match }) => match), incomplete }
}

export function searchDocuments<T> (documents: SearchDocument<T>[], query: string): { matches: (SearchMatch & { meta: T })[]; incomplete: boolean } {
    let incomplete = false

    const fragments = documents.flatMap(({ content, meta, boost = 1 }) => {
        const read = fragmentsOf(content)
        incomplete ||= read.incomplete

        return read.fragments.map(fragment => ({ ...fragment, meta, boost }))
    })

    return { matches: rank(fragments, query).map(({ match, fragment }) => ({ ...match, meta: fragment.meta })), incomplete }
}

/** The paragraph that holds the words, not the one where the passage starts: a passage joins short paragraphs, so the model would count them wrong. A passage that starts with the title of its section does not count the title as a paragraph. */
function hitParagraph (fragment: Fragment, hasAny: (text: string) => boolean): number | undefined {
    if (!fragment.paragraph || typeof fragment.record !== 'string') return fragment.paragraph

    const paragraphs = fragment.record.split(/\n[ \t]*\n/).filter(chunk => chunk.trim() && !(HEADING.test(chunk.trim()) && !chunk.trim().includes('\n')))
    const index = paragraphs.findIndex(hasAny)

    return fragment.paragraph + Math.max(index, 0)
}

function rank<F extends Fragment & { boost?: number }> (fragments: F[], query: string): { match: SearchMatch; fragment: F }[] {
    const written = wordsOf(query).flatMap(termsOf)
    const all = [...new Map(written.map(word => [squash(toWords(word)), word])).entries()].filter(([term]) => term)
    const meaningful = all.filter(([term]) => /\p{N}/u.test(term) || (term.length >= MIN_TERM_CHARS && !STOP_WORDS.has(term)))
    const terms = (meaningful.length ? meaningful : all).slice(0, MAX_TERMS)
    if (!terms.length) return []

    const phrase = squash(toWords(query))
    const has = (words: string, squashed: string, term: string) => {
        if (UNSPACED_SCRIPT.test(term)) return squashed.includes(term)
        if (term.length < MIN_PREFIX_TERM_CHARS) return `${words} `.includes(` ${term} `)
        return variantsOf(term).some(variant => words.includes(` ${variant}`) || (variant.length >= MIN_INNER_TERM_CHARS && squashed.includes(variant)))
    }

    const hasAny = (text: string) => {
        const words = toWords(text)
        const squashed = squash(words)

        return terms.some(([term]) => has(words, squashed, term))
    }

    const scanned = fragments.map(fragment => {
        const values = fragment.values.map(({ path, text, raw }) => {
            const words = toWords(text)
            return { path, raw, text, words, squashed: squash(words) }
        })
        const labels = toWords(fragment.labels)
        const hits = terms.map(([term]) => values.some(value => has(value.words, value.squashed, term)))
        const labelled = terms.map(([term], index) => hits[index] || has(labels, squash(labels), term))
        const written = terms.map(([term]) => values.some(value => value.words.includes(` ${term}`)))
        const exact = values.some(value => value.squashed.includes(phrase))

        return { fragment, values, hits, labelled, written, exact }
    })

    const frequency = terms.map((_, index) => scanned.filter(entry => entry.labelled[index]).length)
    const weights = frequency.map(count => Math.log(1 + (scanned.length - count + 0.5) / (count + 0.5)))
    const total = weights.reduce((sum, weight) => sum + weight, 0)

    return scanned
        .filter(entry => entry.exact || entry.hits.some(Boolean))
        .map(entry => ({ ...entry, score: entry.labelled.reduce((sum, hit, index) => sum + (hit ? weights[index] * (entry.written[index] ? 1 + WRITTEN_BONUS : 1) : 0), entry.exact ? total : 0) * (entry.fragment.boost ?? 1) }))
        .sort((a, b) => b.score - a.score)
        .map(({ fragment, values, labelled, exact }) => {
            const { path, record, offset, section } = fragment
            const paragraph = hitParagraph(fragment, hasAny)
            const hits = values.filter(value => terms.some(([term]) => has(value.words, value.squashed, term)))
            const missing = exact ? [] : terms.filter((_, index) => !labelled[index]).map(([, word]) => word)

            const match: SearchMatch = {
                path: offset === undefined ? hits[0]?.path ?? path : path,
                ...(offset === undefined ? excerptOf(record, values, hits.map(value => value.path)) : { record }),
                ...(offset === undefined ? {} : { offset }),
                ...(section ? { section } : {}),
                ...(paragraph ? { paragraph } : {}),
                ...(missing.length ? { missing } : {}),
            }

            return { match, fragment }
        })
}
