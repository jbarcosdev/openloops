import { Agent } from '@harness/index'
import { AgiLoop } from '@loops/agi/loop'
import { fastResponder } from '@loops/shared/skills'
import { modelRequestTransform, TransformModelRequest } from '@clients/llm/request-transform'
import { useHarness } from '../support'

describe('transformModelRequest of the agent', () => {
    const env = useHarness()

    const seenByRun = async (transformModelRequest?: TransformModelRequest) => {
        const seen: (TransformModelRequest | undefined)[] = []

        jest.spyOn(fastResponder as any, 'run').mockImplementation(async () => {
            seen.push(modelRequestTransform())

            return { can_answer: true, answer: 'done', detected_language: 'en' }
        })

        await env.send(new Agent({ loop: new AgiLoop(), transformModelRequest }), 'hello')

        return seen
    }

    it('reaches the model calls of the run', async () => {
        const transform: TransformModelRequest = ({ payload }) => payload

        expect(await seenByRun(transform)).toEqual([transform])
        expect(modelRequestTransform()).toBeUndefined()
    })

    it('is empty in the run of an agent without the option', async () => {
        expect(await seenByRun()).toEqual([undefined])
    })
})
