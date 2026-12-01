import { createHash } from 'node:crypto'

const NAMESPACE_MAX_CHARS = 24
const UNNAMED_NAMESPACE = 'server'
const HASH_CHARS = 6
const COMBINING_MARKS = /[̀-ͯ]/g
const OUTSIDE_NAMESPACE = /[^a-z0-9]+/g
const EDGE_SEPARATORS = /^_+|_+$/g

export function toolNamespace (name: string): string {
    const slug = name
        .normalize('NFKD')
        .replace(COMBINING_MARKS, '')
        .toLowerCase()
        .replace(OUTSIDE_NAMESPACE, '_')
        .replace(EDGE_SEPARATORS, '')
        .slice(0, NAMESPACE_MAX_CHARS)
        .replace(EDGE_SEPARATORS, '')

    return slug || `${UNNAMED_NAMESPACE}_${createHash('sha1').update(name).digest('hex').slice(0, HASH_CHARS)}`
}

export function uniqueToolNamespace (namespace: string, taken: Set<string>): string {
    if (!taken.has(namespace)) return namespace

    for (let attempt = 2; ; attempt++) {
        const suffix = `_${attempt}`
        const candidate = `${namespace.slice(0, NAMESPACE_MAX_CHARS - suffix.length).replace(EDGE_SEPARATORS, '')}${suffix}`

        if (!taken.has(candidate)) return candidate
    }
}
