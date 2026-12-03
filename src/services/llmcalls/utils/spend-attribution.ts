import { AsyncLocalStorage } from 'node:async_hooks'

const storage = new AsyncLocalStorage<() => string | undefined>()

export function runWithSpendOrganization<T> (organization: () => string | undefined, task: () => T): T {
    return storage.run(organization, task)
}

export function spendOrganization (): string | undefined {
    return storage.getStore()?.()
}
