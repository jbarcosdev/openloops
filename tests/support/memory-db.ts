import { ObjectId } from 'nanosaas/db'
import { entityPatch } from 'nanosaas/common'
import { ChatRepository } from '@services/chats/repositories'
import { AgentTaskRepository, AgentActionRepository } from '@services/tasks/repositories'
import { WorkspaceItemRepository } from '@services/workspaces/repositories'
import { AgentTraceRepository } from '@services/traces/repositories'
import { LLMSnapshotRepository } from '@services/llmcalls/repositories/llm-snapshot.repository'
import { MemoryRepository } from '@services/memories/repositories'
import { StoredFileRepository } from '@services/files/repositories'
import { ForkRepository } from '@services/forks/repositories'

type Doc = Record<string, any>

function provide (repository: { prototype: object }, methods: Record<string, (...args: any[]) => unknown>): void {
    for (const [name, implementation] of Object.entries(methods)) {
        jest.spyOn(repository.prototype as any, name).mockImplementation(implementation as any)
    }
}

const PROTECTED = ['__v', 'ownerId', 'sharedWith', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'deletedAt', 'deletedBy', 'archivedAt', 'archivedBy']

function actorOf (scope: any): ObjectId | undefined {
    return scope?.kind !== 'system' && scope?.userId ? new ObjectId(scope.userId) : undefined
}

function stampCreate (doc: Doc, scope: any): Doc {
    if (!scope) return doc

    const actor = actorOf(scope)
    const base = scope.trusted ? doc : Object.fromEntries(Object.entries(doc).filter(([key]) => !PROTECTED.includes(key)))
    return { ...base, ...(scope.trusted ? {} : { ownerId: actor }), createdAt: new Date(), ...(actor ? { createdBy: actor } : {}) }
}

function stampUpdate (doc: Doc, scope: any): Doc {
    if (!scope) return doc

    const actor = actorOf(scope)
    const base = scope.trusted ? doc : Object.fromEntries(Object.entries(doc).filter(([key]) => !PROTECTED.includes(key)))
    return { ...base, updatedAt: new Date(), ...(actor ? { updatedBy: actor } : {}) }
}

function clone<T> (value: T): T {
    if (value instanceof ObjectId) return new ObjectId(value.toHexString()) as T
    if (value instanceof Date) return new Date(value.getTime()) as T
    if (Array.isArray(value)) return value.map(item => clone(item)) as T
    if (value && typeof value === 'object') {
        const out: Doc = {}
        for (const [key, item] of Object.entries(value)) out[key] = clone(item)
        return out as T
    }
    return value
}

function same (left: any, right: any): boolean {
    if (left instanceof ObjectId || right instanceof ObjectId) return String(left) === String(right)
    return left === right
}

function setPath (target: Doc, path: string, value: any): void {
    const parts = path.split('.')
    let cursor = target
    parts.slice(0, -1).forEach((part, index) => {
        if (!cursor[part] || typeof cursor[part] !== 'object') cursor[part] = /^\d+$/.test(parts[index + 1]) ? [] : {}
        cursor = cursor[part]
    })
    cursor[parts[parts.length - 1]] = value
}

function isPlain (value: unknown): value is Doc {
    return Boolean(value) && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
}

function unsetPath (target: Doc, path: string): void {
    const parts = path.split('.')
    let node: any = target
    for (const part of parts.slice(0, -1)) {
        node = node?.[part]
        if (node === undefined || node === null) return
    }
    delete node[parts[parts.length - 1]]
}

function mergeDeep (target: Doc, source: Doc): void {
    for (const [key, value] of Object.entries(source)) {
        if (value === undefined) continue
        if (isPlain(value) && isPlain(target[key])) mergeDeep(target[key], value)
        else target[key] = clone(value)
    }
}

function matches (doc: Doc, where: Doc): boolean {
    return Object.entries(where).every(([key, expected]) => {
        if (key === '$or') return (expected as Doc[]).some(branch => matches(doc, branch))
        if (expected === undefined) return true
        const actual = doc[key]
        if (expected && typeof expected === 'object' && '$in' in expected) {
            return (expected.$in as any[]).some(option => same(actual, option))
        }
        if (expected && typeof expected === 'object' && '$regex' in expected) {
            return new RegExp(expected.$regex, expected.$options).test(String(actual ?? ''))
        }
        if (expected === null) return actual === undefined || actual === null
        return same(actual, expected)
    })
}

function project (doc: Doc, select?: Doc): Doc {
    if (!select) return clone(doc)
    const entries = Object.entries(select)
    const excluding = entries.every(([, flag]) => flag === 0)
    const out: Doc = {}
    for (const [key, value] of Object.entries(doc)) {
        const listed = entries.some(([field]) => field === key)
        if (excluding ? !listed : listed || key === '_id') out[key] = clone(value)
    }
    return out
}

export class MemoryCollection {
    private readonly docs = new Map<string, Doc>()
    writes = 0

    clear (): void {
        this.docs.clear()
        this.writes = 0
    }

    all (): Doc[] {
        return [...this.docs.values()].map(doc => clone(doc))
    }

    insert (doc: Doc): ObjectId {
        const id = doc._id ? new ObjectId(String(doc._id)) : new ObjectId()
        this.docs.set(id.toHexString(), clone({ ...doc, _id: id }))
        return id
    }

    patch (id: ObjectId | string | undefined, doc: Doc, unset: string[] = [], options: { merge?: boolean } = {}): Doc | null {
        const current = id ? this.docs.get(String(id)) : undefined
        if (!current) return null

        this.writes++

        for (const [key, value] of Object.entries(doc)) {
            if (key === 'toUnset' || key === '_id' || value === undefined) continue
            if (key.includes('.')) setPath(current, key, clone(value))
            else if (options.merge && isPlain(value) && isPlain(current[key])) mergeDeep(current[key], value)
            else current[key] = clone(value)
        }

        for (const key of unset) unsetPath(current, key)

        return clone(current)
    }

    mutateQuietly (id: ObjectId | string | undefined, change: (doc: Doc) => boolean): boolean {
        const current = id ? this.docs.get(String(id)) : undefined

        return current ? change(current) : false
    }

    findById (id: string | ObjectId | undefined, select?: Doc): Doc | null {
        const hit = id ? this.docs.get(String(id)) : undefined
        return hit ? project(hit, select) : null
    }

    find (where: Doc, select?: Doc, options?: Doc): Doc[] {
        let rows = [...this.docs.values()].filter(doc => matches(doc, where))
        const sortBy = options?.sortBy as Record<string, number> | undefined
        if (sortBy) {
            const [field, direction] = Object.entries(sortBy)[0] ?? []
            if (field) {
                rows = rows.sort((a, b) => {
                    const left = String(a[field] ?? '')
                    const right = String(b[field] ?? '')
                    return (left < right ? -1 : left > right ? 1 : 0) * (direction as number)
                })
            }
        }
        if (options?.limit) rows = rows.slice(0, options.limit)
        return rows.map(doc => project(doc, select))
    }

    remove (id: string | ObjectId | undefined): number {
        return id && this.docs.delete(String(id)) ? 1 : 0
    }
}

export class MemoryDb {
    readonly chats = new MemoryCollection()
    readonly tasks = new MemoryCollection()
    readonly actions = new MemoryCollection()
    readonly workspace = new MemoryCollection()
    readonly traces = new MemoryCollection()
    readonly snapshots = new MemoryCollection()
    readonly memories = new MemoryCollection()
    readonly files = new MemoryCollection()
    readonly forks = new MemoryCollection()

    reset (): void {
        this.chats.clear()
        this.tasks.clear()
        this.actions.clear()
        this.workspace.clear()
        this.traces.clear()
        this.snapshots.clear()
        this.memories.clear()
        this.files.clear()
        this.forks.clear()
    }

    install (): this {
        const db = this

        provide(ChatRepository, {
            async create (chat: any, scope: any) {
                chat._id = db.chats.insert(stampCreate(chat.toJSON(), scope))
                return chat
            },
            async update (chat: any, scope: any) {
                const json = stampUpdate(chat.toJSON(), scope)
                return db.chats.patch(chat._id, json, Object.keys(entityPatch(chat).unset), { merge: true })
            },
            async claimRun ({ id, holder, now, leaseMs }: any) {
                return db.chats.mutateQuietly(id, doc => {
                    const lock = doc.runLock

                    if (lock && lock.holder !== holder && new Date(lock.until).getTime() > now.getTime()) return false

                    doc.runLock = { holder, until: new Date(now.getTime() + leaseMs) }

                    return true
                })
            },
            async renewRun ({ id, holder, now, leaseMs }: any) {
                return db.chats.mutateQuietly(id, doc => {
                    if (doc.runLock?.holder !== holder) return false

                    doc.runLock.until = new Date(now.getTime() + leaseMs)

                    return true
                })
            },
            async releaseRun ({ id, holder }: any) {
                db.chats.mutateQuietly(id, doc => {
                    if (doc.runLock?.holder === holder) delete doc.runLock

                    return true
                })
            },
            async findById (id: string, _scope: any, select?: Doc) {
                return db.chats.findById(id, select)
            },
            async setOrganization (id: string, organizationId: string) {
                db.chats.patch(id, { organizationId }, [], { merge: true })
            },
            async deleteById (id: string, _scope: any) {
                return db.chats.remove(id)
            },
            async findForSearch (where: Doc, limit: number) {
                return db.chats.find(where, undefined, { limit })
            },
            async findByProps (where: Doc, options: Doc, _scope: any) {
                return { items: db.chats.find(where, undefined, options), hasMore: false }
            },
        })

        provide(AgentTaskRepository, {
            async create (task: any, scope: any) {
                task._id = db.tasks.insert(stampCreate(task.toJSON(), scope))
                return task
            },
            async update (task: any, scope: any) {
                return db.tasks.patch(task._id, stampUpdate(task.toJSON(), scope), Object.keys(task.clearedFields))
            },
            async findById (id: string, _scope: any, select?: Doc) {
                return db.tasks.findById(id, select)
            },
            async findByProps (where: Doc, options: Doc, _scope: any) {
                return { items: db.tasks.find(where, undefined, options), hasMore: false }
            },
        })

        provide(AgentActionRepository, {
            async create (action: any, scope: any) {
                action._id = db.actions.insert(stampCreate(action.toJSON(), scope))
                return action
            },
            async update (action: any, scope: any) {
                return db.actions.patch(action._id, stampUpdate(action.toJSON(), scope), Object.keys(action.clearedFields))
            },
            async findByProps (where: Doc, options: Doc, _scope: any) {
                return { items: db.actions.find(where, undefined, options), hasMore: false }
            },
        })

        provide(WorkspaceItemRepository, {
            async create (item: any, scope: any) {
                item._id = db.workspace.insert(stampCreate(item.toJSON(), scope))
                return item
            },
            async update (item: any, scope: any) {
                return db.workspace.patch(item._id, stampUpdate(item.toJSON(), scope))
            },
            async findById (id: string, _scope: any, select?: Doc) {
                return db.workspace.findById(id, select)
            },
            async findByName (lookup: Doc, _scope: any, select?: Doc) {
                const { ownerId, chatId, taskId, name } = lookup
                const rows = db.workspace.find({ ...(ownerId ? { ownerId } : {}), chatId, taskId: taskId ?? null, name }, select)
                return rows[0] ?? null
            },
            async findMany (where: Doc, _scope: any, select?: Doc, options?: Doc) {
                return db.workspace.find(where, select, options)
            },
            async findManyPaginated (where: Doc, _scope: any, select?: Doc, options?: Doc) {
                return { items: db.workspace.find(where, select, options), hasMore: false }
            },
            async deleteById (id: string, _scope: any) {
                return db.workspace.remove(id)
            },
        })

        provide(MemoryRepository, {
            async create (memory: any, scope: any) {
                memory._id = db.memories.insert(stampCreate(memory.toJSON(), scope))
                return memory
            },
            async update (memory: any, scope: any) {
                return db.memories.patch(memory._id, stampUpdate(memory.toJSON(), scope))
            },
            async findByOwner (ownerId: any, organizationId: any) {
                return db.memories.find({ ownerId, organizationId }, undefined, { sortBy: { _id: -1 } })
            },
            async deleteById (id: string) {
                return db.memories.remove(id)
            },
        })

        provide(ForkRepository, {
            async createMany (forks: any[], scope: any) {
                forks.forEach(fork => { fork._id = db.forks.insert(stampCreate(fork.toJSON(), scope)) })
                return forks.length
            },
            async update (fork: any, scope: any) {
                return db.forks.patch(fork._id, stampUpdate(fork.toJSON(), scope), Object.keys(entityPatch(fork).unset))
            },
            async findById (id: string) {
                return db.forks.findById(id)
            },
            async findByParent (parentChatId: string, filters: any) {
                return db.forks.all()
                    .filter(doc => !doc.deletedAt && String(doc.parentChatId) === String(parentChatId) && (!filters.status || filters.status.includes(doc.status)) && (!filters.groupId || String(doc.groupId) === String(filters.groupId)))
                    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || String(a._id).localeCompare(String(b._id)))
            },
            async findKeys (parentChatId: string, keys: string[]) {
                return db.forks.all().filter(doc => !doc.deletedAt && String(doc.parentChatId) === String(parentChatId) && keys.includes(doc.key)).map(doc => doc.key)
            },
            async countByStatus (parentChatId: string) {
                const counts: Doc = {}
                db.forks.all().filter(doc => !doc.deletedAt && String(doc.parentChatId) === String(parentChatId)).forEach(doc => { counts[doc.status] = (counts[doc.status] ?? 0) + 1 })
                return counts
            },
        })

        provide(StoredFileRepository, {
            async create (file: any, scope: any) {
                file._id = db.files.insert(stampCreate(file.toJSON(), scope))
                return file
            },
            async update (file: any, scope: any) {
                return db.files.patch(file._id, stampUpdate(file.toJSON(), scope))
            },
            async findById (id: string, scope: any, select?: Doc) {
                const doc = db.files.findById(id)
                const owner = actorOf(scope)
                if (!doc || doc.deletedAt || (owner && String(doc.ownerId) !== String(owner))) return null
                return project(doc, select)
            },
            async countPending (ownerId: string) {
                return db.files.all().filter(doc => !doc.deletedAt && doc.status === 'pending' && String(doc.ownerId) === String(ownerId)).length
            },
            async setOrganization (id: string, organizationId: string) {
                db.files.patch(id, { organizationId })
            },
            async findPurgeable (now: Date, pendingBefore: Date, limit: number) {
                return db.files.all()
                    .filter(doc => !doc.deletedAt && ((doc.expiresAt && new Date(doc.expiresAt) <= now) || (doc.status === 'pending' && new Date(doc.createdAt) <= pendingBefore)))
                    .slice(0, limit)
            },
            async setTranscript (id: string, transcript: any) {
                return db.files.patch(id, { transcript })
            },
            async softDeleteById (id: string) {
                return db.files.patch(id, { deletedAt: new Date() }, ['transcript'])
            },
        })

        provide(LLMSnapshotRepository, {
            async saveOnce (snapshot: any) {
                if (!db.snapshots.find({ hash: snapshot.hash }).length) db.snapshots.insert(snapshot.toJSON())
            },
        })

        provide(AgentTraceRepository, {
            async createMany (entries: any[], scope: any) {
                entries.forEach(entry => db.traces.insert(stampCreate(entry.toJSON(), scope)))
                return entries.length
            },
            async findByProps (where: Doc, options: Doc, _scope: any) {
                return { items: db.traces.find(where, undefined, options), hasMore: false }
            },
        })

        return this
    }
}
