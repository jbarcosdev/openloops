const SEPARATORS = /[\s<>()[\]{}"'`,;|]+/
const WEB_ADDRESS = /^https?:\/\//i

const webAddress = (value: string): string | undefined => {
    try {
        return new URL(WEB_ADDRESS.test(value) ? value : `https://${value}`).href
    } catch {
        return undefined
    }
}

const name = (value: string): string => value.replace(/^#/, '').toLowerCase()

export function writtenByUser (destination: unknown, messages: string[]): boolean {
    if (typeof destination !== 'string' || !destination.trim()) return false

    const value = destination.trim()
    const normalize = WEB_ADDRESS.test(value) ? webAddress : name
    const wanted = normalize(value)
    if (!wanted) return false

    return messages.some(message => message.split(SEPARATORS).some(token => {
        const word = token.replace(/[.:!?]+$/, '')
        return Boolean(word) && normalize(word) === wanted
    }))
}
