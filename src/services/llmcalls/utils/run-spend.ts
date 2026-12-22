import { AsyncLocalStorage } from 'node:async_hooks'

const storage = new AsyncLocalStorage<{ costInUsd: number }>()

export function runWithRunSpend<T> (task: () => T): T {
    return storage.run({ costInUsd: 0 }, task)
}

export function addRunSpend (costInUsd?: number): void {
    const store = storage.getStore()

    if (store && Number.isFinite(costInUsd)) store.costInUsd += costInUsd!
}

export function runSpend (): number {
    return storage.getStore()?.costInUsd ?? 0
}
