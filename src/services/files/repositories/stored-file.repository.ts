import { MongoRepository, QueryOptions, QueryParams, Scope } from 'nanosaas/db'
import { entityPatch, getDatabaseName } from 'nanosaas/common'
import { StoredFile, StoredFileProps, StoredFileStatus } from '../entities'

const isObjectId = (value: string): boolean => /^[0-9a-f]{24}$/i.test(String(value))

export class StoredFileRepository {
    public readonly _ = new MongoRepository<StoredFileProps>({
        database: getDatabaseName,
        collection: 'files',
        scoped: true,
        organizationContext: true,
    })

    public async create (file: StoredFile, scope: Scope): Promise<StoredFile> {
        const { _id, ownerId, createdAt, createdBy } = await this._.createOne({ payload: file.toJSON(), scope })
        Object.assign(file, { _id, ownerId, createdAt, createdBy })
        if (file.organizationId) await this.setOrganization(String(_id), String(file.organizationId))
        return file
    }

    public async setOrganization (id: string, organizationId: string): Promise<void> {
        await this._.patchOne({
            scope: Scope.system('Remember the organization in which a file was uploaded, which the owner of the file cannot write'),
            where: { _id: this._.parseId(id), organizationId: null } as any,
            set: { organizationId: this._.parseId(organizationId) },
        })
    }

    public async update (file: StoredFile, scope: Scope): Promise<StoredFileProps | null> {
        return await this._.patchOne({ scope, where: { _id: file._id }, ...entityPatch(file) })
    }

    public async findById (id: string, scope: Scope, select?: QueryParams<StoredFileProps>['select']): Promise<StoredFileProps | null> {
        if (!isObjectId(id)) return null
        return await this._.findOne({ scope, where: { _id: this._.parseId(id) }, select })
    }

    public async findReadyPage (ownerId: string, organizationId: string | null, now: Date, options: QueryOptions, scope: Scope): Promise<{ items: StoredFileProps[], hasMore: boolean }> {
        const result = await this._.findManyPaginated({
            scope,
            where: {
                ownerId: this._.parseId(ownerId),
                organizationId: organizationId ? this._.parseId(organizationId) : null,
                status: StoredFileStatus.READY,
                $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
            } as any,
            select: { name: 1, mimeType: 1, size: 1, status: 1, expiresAt: 1, organizationId: 1, createdAt: 1, ownerId: 1, thumbnail: 1, timezone: 1, checksum: 1 } as any,
            options: { ...options, sortBy: { _id: -1 } },
        })

        return { items: result?.items ?? [], hasMore: result?.hasMore ?? false }
    }

    // Uploads still waiting count, their room is taken as soon as they are announced
    public async totalSize ({ userIds, organizationId }: { userIds?: string[], organizationId?: string }, now: Date): Promise<number> {
        const pipeline = [
            {
                $match: {
                    deletedAt: null,
                    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
                    ...(userIds ? { ownerId: { $in: userIds.map(id => this._.parseId(id)) } } : {}),
                    ...(organizationId ? { organizationId: this._.parseId(organizationId) } : {}),
                },
            },
            { $group: { _id: null, total: { $sum: '$size' } } },
        ]

        const [found] = await this._.aggregate(pipeline, Scope.system('Add up the space that counts for a storage quota')) as unknown as { total: number }[]

        return found?.total ?? 0
    }

    public async countPending (ownerId: string, scope: Scope): Promise<number> {
        return await this._.count({ scope, where: { ownerId: this._.parseId(ownerId), status: StoredFileStatus.PENDING } as any })
    }

    public async findPurgeable (now: Date, pendingBefore: Date, limit: number, scope: Scope): Promise<StoredFileProps[]> {
        return await this._.findMany({
            scope,
            where: {
                $or: [
                    { expiresAt: { $lte: now } },
                    { status: StoredFileStatus.PENDING, createdAt: { $lte: pendingBefore } },
                ],
            } as any,
            select: { storageKey: 1, status: 1, expiresAt: 1 } as any,
            options: { limit },
        })
    }

    public async setTranscript (id: string, transcript: StoredFileProps['transcript'], scope: Scope): Promise<StoredFileProps | null> {
        if (!isObjectId(id)) return null
        return await this._.patchOne({ scope, where: { _id: this._.parseId(id) }, set: { transcript }, unset: {} })
    }

    public async softDeleteById (id: string, scope: Scope): Promise<StoredFileProps | null> {
        if (!isObjectId(id)) return null
        return await this._.softDelete({ scope, where: { _id: this._.parseId(id) }, unset: { transcript: 1 } })
    }
}
