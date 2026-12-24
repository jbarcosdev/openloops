import { AsyncLocalStorage } from 'node:async_hooks'

export interface ModelRequest {
    provider: string
    model: string
    api: string
    payload: Record<string, unknown>
}

export type TransformModelRequest = (request: ModelRequest) => Record<string, unknown> | undefined | Promise<Record<string, unknown> | undefined>

const storage = new AsyncLocalStorage<TransformModelRequest | undefined>()

export function runWithModelRequestTransform<T> (transform: TransformModelRequest | undefined, task: () => T): T {
    return storage.run(transform, task)
}

export function modelRequestTransform (): TransformModelRequest | undefined {
    return storage.getStore()
}
