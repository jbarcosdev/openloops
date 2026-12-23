import { ActorLike } from 'nanosaas/common'
import { Tool } from '@tools/tool'
import { listFiles } from '@services/files'

export const LIST_FILES = 'list_files'

/** Files in one page of `list_files`. Each entry is about 250 characters (id, name, type, size, date and link), so a page is about 5000 characters, a twentieth of what the harness offloads to the workspace (`DEFAULT_OFFLOAD_THRESHOLD_CHARS`, 100000). */
const FILES_PER_PAGE = 20

export interface FileToolsContext {
    actor: () => ActorLike
    organizationId: () => Promise<string | undefined>
    link: (fileId: string) => string | undefined
}

export function createFileTools (context: FileToolsContext): Tool[] {
    return [
        new Tool({
            name: LIST_FILES,
            description: 'List the files the user has stored, the newest first, each with its file_id, name, type, size and date, and a link when there is one. Use it when the user asks what files or documents they have, or to find one by looking at the list. It does not read the content of a file. Results come in pages.',
            parameters: {
                type: 'object',
                properties: {
                    page: { type: 'integer', description: 'Page of the list, starting at 1' },
                },
                required: [],
            },
            handler: async (params: Record<string, any>) => {
                const { items, hasMore } = await listFiles({ organizationId: await context.organizationId(), options: { page: Number(params.page) || 1, limit: FILES_PER_PAGE }, actor: context.actor() })

                return {
                    data: {
                        files: items.map(file => ({
                            file_id: String(file._id),
                            name: file.name,
                            type: file.mimeType,
                            size: file.size,
                            created_at: file.createdAt,
                            ...(context.link(String(file._id)) ? { link: context.link(String(file._id)) } : {}),
                        })),
                        has_more: hasMore,
                    },
                }
            },
        }),
    ]
}
