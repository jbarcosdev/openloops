import { UserExtensionLocation, userExtensions } from 'nanosaas/users'
import { DefaultModel, registerDefaultModelExtension } from '@harness/default-model'

describe('registerDefaultModelExtension', () => {
    beforeEach(() => userExtensions.clear())

    it('registers the default model as a preference the client can write', () => {
        registerDefaultModelExtension()

        const extension = userExtensions.list(UserExtensionLocation.PREFERENCES).find(item => item.key === 'defaultModel')

        expect(extension).toBeDefined()
                expect(extension?.clientWritable).toBe(true)
    })

    it('reads and writes the provider and the model', () => {
        const model = DefaultModel.fromJSON({ provider: 'openai', model: 'gpt-4o-mini' })

        expect(model.toJSON()).toEqual({ provider: 'openai', model: 'gpt-4o-mini' })
    })
})
