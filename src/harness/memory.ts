import type { ActorLike } from 'nanosaas/common'
import { deleteMemory, saveMemory } from '@services/memories'
import { MemoryProps, MemoryType, ReminderStatus } from '@services/memories/entities'
import { memoryKey } from '@services/memories/use-cases/save-memory.use-case'
import { resolveTimezone } from '@services/llmcalls/utils/usage-periods'

export interface MemoryOptions {
    enabled?: boolean
    maxChars?: number
}

export interface MemoryOutput {
    remember?: unknown
}

interface MemoryEntry {
    key: string
    value: string
    date?: string
}

export interface MemoryView {
    today: string
    preferences?: MemoryEntry[]
    facts?: MemoryEntry[]
    due_reminders?: MemoryEntry[]
}

export interface MemoryParams {
    actor: ActorLike
    organizationId?: string
}

export const DEFAULT_MEMORY_CHARS = 6000

const MAX_CHANGES = 10

const SAVED_PHRASES: Record<string, string> = {
    en: 'Saving to memory',
    es: 'Guardando en la memoria',
    fr: 'Enregistrement en mémoire',
    it: 'Salvataggio in memoria',
    pt: 'Guardando na memória',
    de: 'Wird im Gedächtnis gespeichert',
    ru: 'Сохраняю в память',
    uk: 'Зберігаю в пам’ять',
    zh: '正在保存到记忆',
    ja: 'メモリに保存しています',
}

export const memoryActivity = (language?: string): string => SAVED_PHRASES[language ?? ''] ?? SAVED_PHRASES.en

export function todayOf (actor: ActorLike, now = new Date()): string {
    const timeZone = resolveTimezone(actor.profile?.preferences?.timezone?.ianaIdentifier)

    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export const isDue = (memory: MemoryProps, today: string): boolean => memory.type === MemoryType.REMINDER
    && memory.status === ReminderStatus.PENDING
    && Boolean(memory.rememberAt) && memory.rememberAt! <= today
    && memory.remindedOn !== today

export function memoryView (memories: MemoryProps[], today: string, opts: { maxChars: number, reminders: boolean }): MemoryView {
    let budget = opts.maxChars

    const entries = (selected: MemoryProps[]) => selected.flatMap(memory => {
        const entry = { key: memory.key!, value: memory.content!, ...(memory.rememberAt ? { date: memory.rememberAt } : {}) }

        budget -= entry.key.length + entry.value.length
        return budget < 0 ? [] : [entry]
    })

    const due = opts.reminders ? entries(memories.filter(memory => isDue(memory, today))) : []
    const preferences = entries(memories.filter(memory => memory.type === MemoryType.PREFERENCE))
    const facts = entries(memories.filter(memory => memory.type === MemoryType.FACT))

    return {
        today,
        ...(preferences.length ? { preferences } : {}),
        ...(facts.length ? { facts } : {}),
        ...(due.length ? { due_reminders: due } : {}),
    }
}

export async function saveChanges (params: MemoryParams, memories: MemoryProps[], changes: unknown, opts: { remindersOnly: boolean }): Promise<{ saved: number, ignored: string[], failed: string[] }> {
    const failed: string[] = []
    const ignored: string[] = []
    let saved = 0

    for (const change of (Array.isArray(changes) ? changes : []).slice(0, MAX_CHANGES)) {
        const key = memoryKey(change?.key)
        if (!key) continue

        const content = typeof change.value === 'string' ? change.value.trim() : ''
        const rememberAt = typeof change.date === 'string' && change.date.trim() ? change.date.trim() : undefined
        const existing = memories.find(memory => memory.key === key && memory.status !== ReminderStatus.DONE)

        const closes = !content && !rememberAt
        const moves = Boolean(rememberAt) && rememberAt !== existing?.rememberAt

        if (opts.remindersOnly && !(existing?.type === MemoryType.REMINDER && (closes || moves))) {
            ignored.push(key)
            continue
        }

        try {
            if (opts.remindersOnly && moves) {
                await saveMemory({ ...params, payload: { key, rememberAt } })
            } else if (content || rememberAt) {
                await saveMemory({ ...params, payload: { key, type: change.type || undefined, content, rememberAt } })
            } else if (!existing) {
                continue
            } else if (existing.type === MemoryType.REMINDER) {
                await saveMemory({ ...params, payload: { key, status: ReminderStatus.DONE } })
            } else {
                await deleteMemory({ ...params, key })
            }

            saved++
        } catch (error: any) {
            failed.push(`${key}: ${error?.message ?? error}`)
        }
    }

    return { saved, ignored, failed }
}

export async function markReminded (params: MemoryParams, keys: string[], today: string): Promise<void> {
    for (const key of keys) await saveMemory({ ...params, payload: { key, remindedOn: today } })
}
