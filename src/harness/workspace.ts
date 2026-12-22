import { ActorLike } from 'nanosaas/common'
import {
    saveWorkspaceItem,
    getWorkspaceItem,
    listWorkspaceItems,
    searchWorkspaceItems,
    deleteWorkspaceItem,
    WorkspaceItemProps,
    WorkspaceItemKind,
} from '@services/workspaces'

export interface WorkspaceSaveInput {
    name: string
    content: any
    kind?: WorkspaceItemKind
    description?: string
    taskId?: string
    source?: string
    truncated?: boolean
    size?: number
    fileId?: string
}

export interface WorkspaceFilters {
    taskId?: string
    kind?: WorkspaceItemKind
    limit?: number
}

export interface Workspace {
    save: (input: WorkspaceSaveInput) => Promise<WorkspaceItemProps>
    get: (name: string, opts?: { taskId?: string; includeContent?: boolean }) => Promise<WorkspaceItemProps | null>
    list: (filters?: WorkspaceFilters) => Promise<WorkspaceItemProps[]>
    search: (query: string, filters?: WorkspaceFilters) => Promise<WorkspaceItemProps[]>
    remove: (name: string, opts?: { taskId?: string }) => Promise<number>
}

export class AgentWorkspace implements Workspace {
    constructor (
        private readonly chatId: string,
        private readonly actor: ActorLike,
        private readonly answerId?: string,
        private readonly textOf?: (fileId: string) => Promise<string>,
    ) {}

    async save (input: WorkspaceSaveInput): Promise<WorkspaceItemProps> {
        const data = await saveWorkspaceItem({
            payload: {
                chatId: this.chatId,
                taskId: input.taskId,
                kind: input.kind ?? 'note',
                name: input.name,
                description: input.description,
                content: input.content,
                source: input.source,
                truncated: input.truncated,
                size: input.size,
                fileId: input.fileId,
                answerId: this.answerId,
            },
            actor: this.actor,
        })

        return data
    }

    async get (name: string, opts?: { taskId?: string; includeContent?: boolean }): Promise<WorkspaceItemProps | null> {
        const data = await getWorkspaceItem({
            chatId: this.chatId,
            name,
            taskId: opts?.taskId,
            includeContent: opts?.includeContent,
            actor: this.actor,
        })

        return opts?.includeContent === false ? data : await this.withContent(data)
    }

    async withContent (item: WorkspaceItemProps | null | undefined): Promise<WorkspaceItemProps | null> {
        if (!item) return null
        if (!item.fileId || item.content !== undefined || !this.textOf) return item

        return { ...item, content: await this.textOf(String(item.fileId)) }
    }

    async list (filters?: WorkspaceFilters): Promise<WorkspaceItemProps[]> {
        const { items } = await listWorkspaceItems({
            chatId: this.chatId,
            taskId: filters?.taskId,
            kind: filters?.kind,
            options: filters?.limit ? { limit: filters.limit } : undefined,
            actor: this.actor,
        })

        return items
    }

    async search (query: string, filters?: WorkspaceFilters): Promise<WorkspaceItemProps[]> {
        const { items } = await searchWorkspaceItems({
            chatId: this.chatId,
            query,
            taskId: filters?.taskId,
            kind: filters?.kind,
            options: filters?.limit ? { limit: filters.limit } : undefined,
            actor: this.actor,
        })

        return items
    }

    async remove (name: string, opts?: { taskId?: string }): Promise<number> {
        const data = await deleteWorkspaceItem({
            chatId: this.chatId,
            name,
            taskId: opts?.taskId,
            actor: this.actor,
        })

        return data.deletedCount
    }
}
