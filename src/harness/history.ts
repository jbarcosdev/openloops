import { ChatMessage } from '@services/chats/entities/chat-message.entity'
import type { Chat } from '@services/chats/entities/chat.entity'

export interface CompactionOptions {
    enabled?: boolean
    triggerTokens?: number
    keepTokens?: number
    model?: { provider: string, model: string }
}

export type CompactionSettings = Required<Omit<CompactionOptions, 'model'>>

export const DEFAULT_COMPACTION: CompactionSettings = { enabled: true, triggerTokens: 20_000, keepTokens: 8_000 }

export interface CompactionPlan {
    older: ChatMessage[]
    upTo: string
}

export const CHARS_PER_TOKEN = 4
const MESSAGE_TOKENS = 10
const MIN_KEPT_MESSAGES = 2
const SUMMARIZED_TRIGGERS = 3
const UNSPACED_CHAR = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}]/gu
const DEFAULT_LANGUAGE = 'en'
const COMPACTION_ACTIVITIES: Record<string, string> = {
    en: 'Summarizing the conversation so far',
    es: 'Resumiendo la conversación anterior',
    fr: 'Résumé de la conversation en cours',
    it: 'Riassumendo la conversazione',
    pt: 'Resumindo a conversa anterior',
    de: 'Das bisherige Gespräch wird zusammengefasst',
    ru: 'Составляю краткое содержание беседы',
    uk: 'Підсумовую попередню розмову',
    zh: '正在总结之前的对话',
    ja: 'これまでの会話を要約しています',
}

export const compactionActivity = (language?: string): string => COMPACTION_ACTIVITIES[language?.slice(0, 2).toLowerCase() ?? ''] ?? COMPACTION_ACTIVITIES[DEFAULT_LANGUAGE]

export function estimateTokens (text: string): number {
    const unspaced = text.match(UNSPACED_CHAR)?.length ?? 0

    return unspaced + Math.ceil((text.length - unspaced) / CHARS_PER_TOKEN)
}

const messageTokens = (message: ChatMessage): number => MESSAGE_TOKENS
    + estimateTokens(message.content ?? '')
    + (message.attachments?.length ? estimateTokens(JSON.stringify(message.attachments)) : 0)

function priorMessages (chat: Chat): ChatMessage[] {
    const messages = chat.messages ?? []
    const upTo = chat.summary?.upTo
    const covered = upTo ? messages.findIndex(message => String(message._id) === String(upTo)) : -1

    return messages.slice(covered + 1).filter(message => !message.excludeFromContext).slice(0, -1)
}

function newestWithin (messages: ChatMessage[], budget: number, minimum: number): ChatMessage[] {
    let used = 0
    let start = messages.length

    while (start > 0) {
        used += messageTokens(messages[start - 1])
        if (used > budget && messages.length - start >= minimum) break
        start--
    }

    return messages.slice(start)
}

export function capMessage (message: ChatMessage, maxChars: number): ChatMessage {
    if ((message.content?.length ?? 0) <= maxChars) return message

    return ChatMessage.factory({ ...message.toJSON(), content: `${message.content!.slice(0, maxChars)} [cut: harness_search_in_context finds the rest]` })
}

export function historyOf (chat: Chat, settings: CompactionSettings): ChatMessage[] | undefined {
    if (!settings.enabled) return chat.lastHistoryMessages()

    return newestWithin(priorMessages(chat), settings.triggerTokens, MIN_KEPT_MESSAGES)
        .map(message => capMessage(message, settings.keepTokens * CHARS_PER_TOKEN))
}

export function planCompaction (chat: Chat, settings: CompactionSettings): CompactionPlan | undefined {
    if (!settings.enabled) return undefined

    const messages = priorMessages(chat)
    if (messages.reduce((total, message) => total + messageTokens(message), 0) <= settings.triggerTokens) return undefined

    const kept = newestWithin(messages, settings.keepTokens, MIN_KEPT_MESSAGES)
    const older = messages.slice(0, messages.length - kept.length)
    if (!older.length) return undefined

    return {
        older: newestWithin(older, settings.triggerTokens * SUMMARIZED_TRIGGERS, MIN_KEPT_MESSAGES).map(message => capMessage(message, settings.keepTokens * CHARS_PER_TOKEN)),
        upTo: String(older.at(-1)!._id),
    }
}
