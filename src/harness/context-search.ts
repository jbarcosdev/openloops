import { ObjectId, Scope } from 'nanosaas/db'
import type { ActorLike } from 'nanosaas/common'
import { ChatRepository } from '@services/chats/repositories'
import { WorkspaceItemRepository } from '@services/workspaces/repositories'
import type { WorkspaceItemProps } from '@services/workspaces/entities'
import type { ChatProps } from '@services/chats/entities/chat.entity'
import { MemoryRepository } from '@services/memories/repositories'
import { searchDocuments, SearchDocument, SearchMatch } from './utils/search-content'

export enum ContextSearchScope {
    CHAT = 'chat',
    ALL = 'all',
}

export enum ContextSource {
    MESSAGE = 'message',
    FILE = 'file',
    NOTE = 'note',
    MEMORY = 'memory',
}

export interface ContextSearchOptions {
    recencyWeight?: number
    halfLifeDays?: number
    maxChats?: number
}

export interface ContextSearchArgs {
    query: string
    scope?: ContextSearchScope
    from?: string
    to?: string
    source?: ContextSource
}

export interface ContextSearchParams {
    actor: ActorLike
    chatId: string
    organizationId?: string
    currentMessageId?: string
    memory?: boolean
    options?: ContextSearchOptions
    fileLink?: (fileId: string) => string | undefined
}

interface ContextEntry {
    source: ContextSource
    chat_id?: string
    chat_title?: string
    key?: string
    status?: string
    date: string
    role?: string
    name?: string
    link?: string
}

export type ContextMatch = ContextEntry & Omit<SearchMatch, 'path' | 'partial'> & { partial?: boolean }

export interface ContextSearchResult {
    matches: ContextMatch[]
    incomplete: boolean
}

const DEFAULT_RECENCY_WEIGHT = 0.3
const DEFAULT_HALF_LIFE_DAYS = 30
const DEFAULT_MAX_CHATS = 200
const MAX_ITEMS = 100
const MAX_SEARCH_CHARS = 5_000_000
const DAY_MS = 86_400_000
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const ITEM_KINDS = [ContextSource.FILE, ContextSource.NOTE]

function toDate (value: string | undefined, endOfDay: boolean): number | undefined {
    if (!value) return undefined

    const time = Date.parse(value)
    if (Number.isNaN(time)) throw new Error(`"${value}" is not a date: write it as YYYY-MM-DD`)

    return endOfDay && DATE_ONLY.test(value) ? time + DAY_MS - 1 : time
}

const createdAt = (entry: { createdAt?: Date | string; _id?: unknown }): Date => entry.createdAt
    ? new Date(entry.createdAt)
    : new ObjectId(String(entry._id)).getTimestamp()

async function chatsOf (params: ContextSearchParams, scope: ContextSearchScope, limit: number): Promise<ChatProps[]> {
    const ownerId = new ObjectId(params.actor.userId)
    const where = scope === ContextSearchScope.CHAT
        ? { _id: new ObjectId(params.chatId), ownerId }
        : { ownerId, organizationId: params.organizationId ? new ObjectId(params.organizationId) : null }

    return new ChatRepository().findForSearch(where, limit, Scope.canView(params.actor))
}

async function memoriesOf (params: ContextSearchParams) {
    if (!params.memory) return []

    const organizationId = params.organizationId ? new ObjectId(params.organizationId) : null

    return new MemoryRepository().findByOwner(new ObjectId(params.actor.userId), organizationId, Scope.canView(params.actor))
}

export async function searchInContext (params: ContextSearchParams, args: ContextSearchArgs): Promise<ContextSearchResult> {
    if (args.source === ContextSource.MEMORY) {
        const memories = await memoriesOf(params)

        return {
            matches: memories.map(memory => ({
                source: ContextSource.MEMORY,
                key: memory.key,
                record: memory.content,
                date: memory.rememberAt ?? createdAt(memory).toISOString().slice(0, 10),
                ...(memory.status ? { status: memory.status } : {}),
            })),
            incomplete: false,
        }
    }

    const { recencyWeight = DEFAULT_RECENCY_WEIGHT, halfLifeDays = DEFAULT_HALF_LIFE_DAYS, maxChats = DEFAULT_MAX_CHATS } = params.options ?? {}
    const scope = args.scope === ContextSearchScope.CHAT ? ContextSearchScope.CHAT : ContextSearchScope.ALL
    const from = toDate(args.from, false)
    const to = toDate(args.to, true)

    const chats = await chatsOf(params, scope, maxChats)
    const titles = new Map(chats.map(chat => [String(chat._id), chat.title]))

    const items: WorkspaceItemProps[] = chats.length
        ? await new WorkspaceItemRepository().findMany(
            { ownerId: new ObjectId(params.actor.userId), chatId: { $in: chats.map(chat => new ObjectId(String(chat._id))) }, kind: { $in: ITEM_KINDS } },
            Scope.canView(params.actor),
            undefined,
            { limit: MAX_ITEMS, sortBy: { _id: -1 } },
        )
        : []

    const found: { content: unknown; date: Date; meta: ContextEntry }[] = []
    const linkOf = (item: WorkspaceItemProps) => {
        const link = item.fileId ? params.fileLink?.(String(item.fileId)) : undefined
        return link ? { link } : {}
    }

    const add = (content: unknown, date: Date, entry: Omit<ContextEntry, 'date' | 'chat_title'>) => {
        if (from !== undefined && date.getTime() < from) return
        if (to !== undefined && date.getTime() > to) return

        const title = entry.chat_id ? titles.get(entry.chat_id) : undefined
        found.push({ content, date, meta: { ...entry, ...(title ? { chat_title: title } : {}), date: date.toISOString().slice(0, 10) } })
    }

    for (const chat of chats) {
        for (const message of chat.messages ?? []) {
            if (message.excludeFromContext || !message.content || String(message._id) === params.currentMessageId) continue
            add(message.content, createdAt(message), { source: ContextSource.MESSAGE, chat_id: String(chat._id), role: message.role })
        }
    }

    for (const item of items) {
        add(item.content ?? [item.name, item.description].filter(Boolean).join(' '), createdAt(item), { source: item.kind as ContextSource, chat_id: String(item.chatId), name: item.name, ...linkOf(item) })
    }

    if (scope === ContextSearchScope.ALL) {
        for (const memory of await memoriesOf(params)) {
            add(memory.content, createdAt(memory), { source: ContextSource.MEMORY, key: memory.key, ...(memory.status ? { status: memory.status } : {}) })
        }
    }

    const documents: SearchDocument<ContextEntry>[] = []
    let size = 0
    let incomplete = chats.length >= maxChats || items.length >= MAX_ITEMS

    for (const { content, date, meta } of found.sort((a, b) => b.date.getTime() - a.date.getTime())) {
        size += (typeof content === 'string' ? content : JSON.stringify(content) ?? '').length
        if (size > MAX_SEARCH_CHARS) {
            incomplete = true
            break
        }

        const age = Math.max(Date.now() - date.getTime(), 0) / DAY_MS
        documents.push({ content, meta, boost: 1 + recencyWeight * 0.5 ** (age / halfLifeDays) })
    }

    const result = searchDocuments(documents, args.query)

    return {
        matches: result.matches.map(({ path, meta, ...match }) => ({ ...meta, ...match })),
        incomplete: incomplete || result.incomplete,
    }
}

export async function readContextItem (params: ContextSearchParams, chatId: string, name: string): Promise<WorkspaceItemProps | undefined> {
    if (!ObjectId.isValid(chatId)) return undefined

    const ownerId = new ObjectId(params.actor.userId)
    const organizationId = params.organizationId ? new ObjectId(params.organizationId) : null
    const where = chatId === params.chatId ? { _id: new ObjectId(chatId), ownerId } : { _id: new ObjectId(chatId), ownerId, organizationId }
    const [chat] = await new ChatRepository().findForSearch(where, 1, Scope.canView(params.actor))
    if (!chat) return undefined

    const [item] = await new WorkspaceItemRepository().findMany(
        { ownerId, chatId: new ObjectId(chatId), kind: { $in: ITEM_KINDS }, name },
        Scope.canView(params.actor),
        undefined,
        { limit: 1, sortBy: { _id: -1 } },
    )

    return item
}
