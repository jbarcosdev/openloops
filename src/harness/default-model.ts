import { BaseEntity } from 'nanosaas/common'
import { UserExtensionLocation, registerUserExtension } from 'nanosaas/users'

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
    clientWritable: true,
    fromJSON: (props: DefaultModelProps) => DefaultModel.fromJSON(props),
    toJSON: (value: DefaultModel) => value.toJSON(),
})
