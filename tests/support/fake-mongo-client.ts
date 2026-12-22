import { ObjectId } from 'nanosaas/db'
import { indexes } from '../../src/db/indexes'

type Doc = Record<string, any>

function clone<T> (value: T): T {
    if (value instanceof ObjectId) return new ObjectId(value.toHexString()) as T
    if (value instanceof Date) return new Date(value.getTime()) as T
    if (Array.isArray(value)) return value.map(item => clone(item)) as T
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)])) as T
    return value
}

function withoutUndefined<T> (value: T): T {
    if (value instanceof ObjectId || value instanceof Date) return value
    if (Array.isArray(value)) return value.map(item => withoutUndefined(item)) as T
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, withoutUndefined(item)])) as T
    return value
}

const comparable = (value: any): any => value instanceof Date ? value.getTime() : value instanceof ObjectId ? value.toHexString() : value

function isOperators (value: any): boolean {
    return Boolean(value) && typeof value === 'object' && !(value instanceof Date) && !(value instanceof ObjectId) && Object.keys(value).length > 0 && Object.keys(value).every(key => key.startsWith('$'))
}

function matchesValue (actual: any, wanted: any): boolean {
    if (isOperators(wanted)) {
        return Object.entries(wanted).every(([operator, expected]: [string, any]) => {
            const present = actual !== undefined && actual !== null

            switch (operator) {
                case '$exists': return expected ? actual !== undefined : actual === undefined
                case '$ne': return comparable(actual) !== comparable(expected)
                case '$lte': return present && comparable(actual) <= comparable(expected)
                case '$lt': return present && comparable(actual) < comparable(expected)
                case '$gte': return present && comparable(actual) >= comparable(expected)
                case '$gt': return present && comparable(actual) > comparable(expected)
                case '$elemMatch': return Array.isArray(actual) && actual.some(item => matches(item, expected as Doc))
                case '$nin': return !(expected as any[]).some(item => (Array.isArray(actual) ? actual : [actual]).some(value => String(comparable(item)) === String(comparable(value))))
                case '$in': return (expected as any[]).some(item => (Array.isArray(actual) ? actual : [actual]).some(value => String(comparable(item)) === String(comparable(value))))
                default: throw new Error(`The fake mongo client does not support ${operator}`)
            }
        })
    }

    return wanted === null ? actual == null : String(comparable(actual)) === String(comparable(wanted))
}

function getPath (source: Doc, path: string): any {
    return path.split('.').reduce((node: any, part) => node?.[part], source)
}

function matches (doc: Doc, filter: Doc): boolean {
    return Object.entries(filter).every(([key, wanted]) => {
        if (key === '$or') return (wanted as Doc[]).some(branch => matches(doc, branch))
        if (key === '$and') return (wanted as Doc[]).every(branch => matches(doc, branch))
        return matchesValue(getPath(doc, key), wanted)
    })
}

function setPath (target: Doc, path: string, value: any): void {
    const parts = path.split('.')
    let cursor = target
    for (const part of parts.slice(0, -1)) cursor = cursor[part] ??= {}
    cursor[parts[parts.length - 1]] = value
}

function deletePath (target: Doc, path: string): void {
    const parts = path.split('.')
    let cursor: any = target
    for (const part of parts.slice(0, -1)) {
        cursor = cursor?.[part]
        if (!cursor || typeof cursor !== 'object') return
    }
    delete cursor[parts[parts.length - 1]]
}

class FakeCollection {
    docs: Doc[] = []
    beforeUpdate?: () => void

    constructor (private readonly name = '') {}

    private assertUnique (candidate: Doc, ignore?: Doc): void {
        for (const index of indexes[this.name] ?? []) {
            if (!index.unique) continue

            const fields = Object.keys(index.key)
            const covered = (doc: Doc) => !index.partialFilterExpression || matches(doc, index.partialFilterExpression as Doc)

            if (!covered(candidate)) continue

            const clash = this.docs.find(doc => doc !== ignore && covered(doc) && fields.every(field => String(comparable(getPath(doc, field))) === String(comparable(getPath(candidate, field)))))

            if (clash) throw Object.assign(new Error(`E11000 duplicate key error on ${this.name}`), { code: 11000 })
        }
    }

    async insertOne (doc: Doc) {
        const stored = clone({ _id: new ObjectId(), ...withoutUndefined(doc) })
        this.assertUnique(stored)
        this.docs.push(stored)
        return { insertedId: stored._id }
    }

    async findOne (filter: Doc) {
        const found = this.docs.find(doc => matches(doc, filter))
        return found ? clone(found) : null
    }

    find (filter: Doc) {
        let found = this.docs.filter(doc => matches(doc, filter)).map(doc => clone(doc))
        const cursor = {
            skip: (count: number) => {
                found = found.slice(count)
                return cursor
            },
            limit: (count: number) => {
                found = found.slice(0, count)
                return cursor
            },
            sort: (spec: Record<string, 1 | -1>) => {
                found = found.sort((a, b) => {
                    for (const [key, direction] of Object.entries(spec)) {
                        const left = comparable(getPath(a, key)) ?? ''
                        const right = comparable(getPath(b, key)) ?? ''
                        if (left !== right) return (left < right ? -1 : 1) * direction
                    }
                    return 0
                })
                return cursor
            },
            toArray: async () => found,
        }
        return cursor
    }

    async insertMany (docs: Doc[]) {
        const insertedIds: Record<number, ObjectId> = {}

        docs.forEach((doc, index) => {
            const stored = clone({ _id: new ObjectId(), ...withoutUndefined(doc) })

            this.assertUnique(stored)
            this.docs.push(stored)
            insertedIds[index] = stored._id
        })

        return { insertedIds }
    }

    aggregate (pipeline: Doc[]) {
        let rows = this.docs.map(doc => clone(doc))

        for (const stage of pipeline) {
            if (stage.$match) rows = rows.filter(doc => matches(doc, stage.$match))
            else if (stage.$group) {
                const groups = new Map<string, Doc>()

                for (const doc of rows) {
                    const id = stage.$group._id === null ? null : getPath(doc, String(stage.$group._id).slice(1))
                    const key = String(comparable(id))
                    const group = groups.get(key) ?? { _id: id }

                    for (const [field, spec] of Object.entries(stage.$group) as [string, Doc][]) {
                        if (field === '_id') continue

                        const amount = spec.$sum === 1 ? 1 : Number(getPath(doc, String(spec.$sum).slice(1)) ?? 0)

                        group[field] = (group[field] ?? 0) + amount
                    }

                    groups.set(key, group)
                }

                rows = [...groups.values()]
            } else throw new Error('The fake mongo client does not support this stage of an aggregation')
        }

        return { toArray: async () => rows }
    }

    async distinct (field: string, filter: Doc = {}) {
        const seen = new Map<string, any>()

        for (const doc of this.docs.filter(candidate => matches(candidate, filter))) {
            const value = getPath(doc, field)

            if (value !== undefined) seen.set(String(comparable(value)), value)
        }

        return [...seen.values()]
    }

    async countDocuments (filter: Doc) {
        return this.docs.filter(doc => matches(doc, filter)).length
    }

    async deleteOne (filter: Doc) {
        const index = this.docs.findIndex(doc => matches(doc, filter))
        if (index === -1) return { deletedCount: 0 }

        this.docs.splice(index, 1)
        return { deletedCount: 1 }
    }

    async deleteMany (filter: Doc) {
        const kept = this.docs.filter(doc => !matches(doc, filter))
        const deletedCount = this.docs.length - kept.length
        this.docs = kept
        return { deletedCount }
    }

    async findOneAndUpdate (filter: Doc, update: { $set?: Doc, $unset?: Doc, $inc?: Record<string, number> }, options: { returnDocument?: 'before' | 'after' } = {}) {
        this.beforeUpdate?.()

        const doc = this.docs.find(candidate => matches(candidate, filter))
        if (!doc) return null

        const before = clone(doc)
        const after = clone(doc)

        this.apply(after, update)
        this.assertUnique(after, doc)
        this.apply(doc, update)

        return options.returnDocument === 'before' ? before : clone(doc)
    }

    async updateMany (filter: Doc, update: { $set?: Doc, $unset?: Doc, $inc?: Record<string, number> }) {
        const found = this.docs.filter(candidate => matches(candidate, filter))

        for (const doc of found) this.apply(doc, update)

        return { modifiedCount: found.length }
    }

    private apply (doc: Doc, update: { $set?: Doc, $unset?: Doc, $inc?: Record<string, number> }) {
        for (const [path, value] of Object.entries(update.$set ?? {})) setPath(doc, path, clone(value))
        for (const path of Object.keys(update.$unset ?? {})) deletePath(doc, path)
        for (const [path, amount] of Object.entries(update.$inc ?? {})) doc[path] = (doc[path] ?? 0) + amount
    }
}

class FakeMongoClient {
    private readonly collections = new Map<string, FakeCollection>()

    reset (): void {
        this.collections.clear()
    }

    collection (name: string): FakeCollection {
        if (!this.collections.has(name)) this.collections.set(name, new FakeCollection(name))
        return this.collections.get(name)!
    }

    async db () {
        return { collection: (name: string) => this.collection(name) }
    }
}

export const fakeMongo = new FakeMongoClient()
