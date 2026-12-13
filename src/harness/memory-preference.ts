import { ErrorMessage, HttpError, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import type { ScopeUser } from 'nanosaas/db'
import { User, UserExtensionLocation, UserProps, UserRepository, registerUserExtension, updateUser } from 'nanosaas/users'

export interface MemoryPreferenceProps {
    enabled?: boolean
}

export class MemoryPreference {
    constructor (public enabled?: boolean) {}

    static fromJSON (props: MemoryPreferenceProps): MemoryPreference {
        return new MemoryPreference(typeof props.enabled === 'boolean' ? props.enabled : undefined)
    }

    toJSON (): MemoryPreferenceProps {
        return { enabled: this.enabled }
    }
}

export const registerMemoryExtension = (): void => registerUserExtension({
    key: 'memory',
    location: UserExtensionLocation.PREFERENCES,
    clientWritable: false,
    fromJSON: (props: MemoryPreferenceProps) => MemoryPreference.fromJSON(props),
    toJSON: (value: MemoryPreference) => value.toJSON(),
})

export interface SetMemoryPreferenceParams {
    id: string
    enabled: boolean | null
    actor: ScopeUser
}

export async function setMemoryPreference (params: SetMemoryPreferenceParams): Promise<UserProps> {
    const { id, enabled, actor } = params

    if (!actor?.userId || (actor.userId !== id && !actor.isAdmin())) throw new HttpError({ statusCode: HttpStatus.FORBIDDEN, errorMessage: ErrorMessage.FORBIDDEN })

    const scope = Scope.system('set the memory preference of a user after checking who asks')

    if (enabled === null) {
        const user = await User.create({ _id: id })
        user.clearedFields['preferences.memory'] = ''
        const result = await new UserRepository().update(user, scope)
        if (!result) throw new HttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

        return result
    }

    if (typeof enabled !== 'boolean') throw new Error('enabled must be true, false, or null to remove the preference')

    return updateUser({ id, payload: { preferences: { memory: { enabled } } } as UserProps, scope })
}
