# Changing the requests sent to the model

Providers add parameters faster than any library can name them, and some only make sense for your account: an identifier of the person for abuse monitoring, an access program your organization was approved for, a routing or retention setting. `transformModelRequest` lets you add or change them without waiting for `openloops` to support each one.

```ts
import { Agent } from 'openloops/core'
import { AgiLoop } from 'openloops/loops'

const agent = new Agent({
    loop: new AgiLoop(),
    transformModelRequest: ({ provider, payload }) => provider === 'openai' ? { ...payload, safety_identifier: hashedUserId } : undefined,
})
```

The function is called right before each request leaves, and receives:

| Field | What it is |
| --- | --- |
| `provider` | The provider of the call: `anthropic`, `openai`, `google`... |
| `model` | The id of the model. |
| `api` | The wire format of the request, such as `openai-responses`, `anthropic-messages` or `google-generative-ai`. |
| `payload` | The body about to be sent, in the format of that `api`. |

Return the new body to replace it, or `undefined` to send it as it is. It can be `async`. The return value is the whole body, so spread `payload` to keep the rest.

## What it covers

Every model call of a run of that agent: the reasoning, the fast answer, the reading of images and the summaries of long conversations. [Automations](automations.md) and [forks](forks.md) use it when the agents you build for them have the option. Calls that you make outside `agent.run` are not affected, and an agent that runs inside a tool of another one uses its own option, or none.

## Things to know

- The names and values are those of the provider, and `openloops` does not check them. A parameter that the model does not accept makes the call fail with the error of the provider, so filter by `model` when only some models take it.
- An error thrown by your function fails the call.
- Do not change the messages or the tools here: the harness records and replays them, and [the prompt cache](harness.md) depends on them staying stable.

## An access program

Some providers ask for a parameter to use a program that your organization was approved for. For example, OpenAI [Daybreak](https://developers.openai.com/api/docs/guides/daybreak) is selected per request with `access_programs.cyber`, only on the models that support it:

```ts
const DAYBREAK_MODELS = new Set(['gpt-6-sol', 'gpt-6-luna'])

const agent = new Agent({
    loop: new AgiLoop(),
    transformModelRequest: ({ model, payload }) => DAYBREAK_MODELS.has(model) ? { ...payload, access_programs: { cyber: 'daybreak_blue' } } : undefined,
})
```

The list of models and the requirements of the program, such as approval, the project of the key and the allowed IP addresses, are the provider's and can change, so check its documentation. A complete script is in [`examples/run-agent/run-agent-with-request-transform.ts`](../examples/run-agent/run-agent-with-request-transform.ts).
