import { BaseEntity, ErrorMessage, HttpError, HttpStatus } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import type { ScopeUser } from 'nanosaas/db'
import { User, UserExtensionLocation, UserProps, UserRepository, registerUserExtension, updateUser } from 'nanosaas/users'
import { isKnownModel, toModelRef } from '@clients/llm/model-resolution'

export interface DefaultModelProps {
    provider?: string
    model?: string
}

export class DefaultModel {
    constructor (public provider?: string, public model?: string) {}

    static fromJSON (props: DefaultModelProps): DefaultModel {
        return new DefaultModel(BaseEntity.toText(props.provider), BaseEntity.toText(props.model))
    }

    toJSON (): DefaultModelProps {
        return { provider: this.provider, model: this.model }
    }
}

export const registerDefaultModelExtension = (): void => registerUserExtension({
    key: 'defaultModel',
    location: UserExtensionLocation.PREFERENCES,
    clientWritable: false,
    fromJSON: (props: DefaultModelProps) => DefaultModel.fromJSON(props),
    toJSON: (value: DefaultModel) => value.toJSON(),
})

export interface SetDefaultModelParams {
    id: string
    model: DefaultModelProps | null
    actor: ScopeUser
}

export async function setDefaultModel (params: SetDefaultModelParams): Promise<UserProps> {
    const { id, model, actor } = params

    if (!actor?.userId || (actor.userId !== id && !actor.isAdmin())) throw new HttpError({ statusCode: HttpStatus.FORBIDDEN, errorMessage: ErrorMessage.FORBIDDEN })

    const scope = Scope.system('set the default model of a user after checking who asks and that the model exists')

    if (model === null) {
        const user = await User.create({ _id: id })
        user.clearedFields['preferences.defaultModel'] = ''
        const result = await new UserRepository().update(user, scope)
        if (!result) throw new HttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

        return result
    }

    const ref = toModelRef(model as Record<string, unknown>)
    if (!ref) throw new Error('The default model needs a provider and a model, or null to remove it')
    if (!await isKnownModel(ref.provider, ref.model)) throw new Error(`The model "${ref.provider}/${ref.model}" does not exist`)

    return updateUser({ id, payload: { preferences: { defaultModel: { provider: ref.provider, model: ref.model } } } as UserProps, scope })
}
