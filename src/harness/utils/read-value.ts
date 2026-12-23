import { searchContent } from './search-content'

/** Matches in one page of a search inside an item. */
const MAX_FIND_MATCHES = 20

/** Characters in one page of a search: one answer stays well under what the harness offloads to the workspace (`DEFAULT_OFFLOAD_THRESHOLD_CHARS`, 100000). */
const FIND_PAGE_CHARS = 8000

export function paginate<T> (matches: T[]): T[][] {
    const pages: T[][] = []
    let size = 0

    for (const match of matches) {
        const chars = JSON.stringify(match).length
        const page = pages.at(-1)

        if (!page || page.length >= MAX_FIND_MATCHES || size + chars > FIND_PAGE_CHARS) {
            pages.push([match])
            size = chars
        } else {
            page.push(match)
            size += chars
        }
    }

    return pages
}

export interface ReadValueLimits {
    defaultChars: number
    maxChars: number
    truncated?: boolean
}

/** The part of a value that the model asked for: the best matches of `find`, or a window of characters from `offset`. */
export function readValue (value: unknown, args: Record<string, any>, limits: ReadValueLimits): Record<string, any> {
    const truncated = limits.truncated ? { stored_truncated: true } : {}

    if (typeof args.find === 'string' && args.find.trim()) {
        const { matches: found, incomplete } = searchContent(value, args.find)
        const pages = paginate(found)
        const page = Math.max(Math.floor(Number(args.page)) || 1, 1)
        const more = page < pages.length

        return {
            find: args.find,
            total_matches: found.length,
            ...(pages.length > 1 ? { page, pages: pages.length } : {}),
            matches: pages[page - 1] ?? [],
            ...(more ? { note: `Best matches first. For the next ones call again with page ${page + 1}.` } : {}),
            ...(found.length || incomplete ? {} : { hint: 'No entry contains any of these words. Try other words or synonyms, or read the item with a path or an offset.' }),
            ...(incomplete ? { search_incomplete: 'The item is too large and only part of it was searched: do not conclude that something is not there. Search inside a path to cover the rest.' } : {}),
            ...truncated,
        }
    }

    const text = typeof value === 'string' ? value : JSON.stringify(value)
    const offset = Math.max(Number(args.offset) || 0, 0)
    const max = Math.min(Math.max(Number(args.max_chars) || limits.defaultChars, 1), limits.maxChars)

    return {
        total_chars: text.length,
        offset,
        has_more: offset + max < text.length,
        ...truncated,
        content: text.slice(offset, offset + max),
    }
}
