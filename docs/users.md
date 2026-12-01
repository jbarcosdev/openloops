# Users and identity

`openloops` does not manage users. It works with the user and authentication modules of [`nanosaas`](https://www.npmjs.com/package/nanosaas), which is a peer dependency: install it at the exact version that `openloops` asks for, and call `configure` once when your process starts (`openloops` never calls it for you):

```typescript
import { configure } from 'nanosaas/common'

configure({ appName: 'openloops', dbUri: process.env.OPENLOOPS_DB_URI })
```

To create, get, list, update and delete users, and to log them in, use `nanosaas/users` and `nanosaas/authentication` (see [authentication](authentication.md)). The users of an agent are plain users: they do not need an organization (`personalOrganization: false` in `configure`, or `OPENLOOPS_PERSONAL_ORGANIZATION=false`).

## `Actor`

Every call into `openloops`, whether running an agent, managing MCP servers or checking usage, needs an `actor`. It is built from the claims of the token, with no read of the database:

```typescript
import { Actor } from 'nanosaas/common'

const actor = Actor.fromClaims({ userId })
```

The agent reads the stored profile of the user once per run (`profileOf` of `nanosaas/users`), and uses it for the default model, the language and the time zone. If you already have the profile, hand it over with `actor.withProfile(profile)` and nothing is read. `actor.isAdmin()` tells if the user is an operator of the platform, and only operators can use `Scope.asAdmin`. See [authorization](authorization.md).

The administrator of an agent is not a user of its database: it is the actor of a delegated token (`verifyDelegatedToken` of `nanosaas/authentication`), which the connector admin functions of `openloops/connectors/admin` accept as `actor`.

## Default model

A user can have a preferred model, which is used for the chats they start when no model is chosen in the run. It is a preference that `openloops` adds to the user: call `registerDefaultModelExtension()` once, before the first use case runs, and change it with `setDefaultModel`.

```typescript
import { registerDefaultModelExtension, setDefaultModel } from 'openloops/core'

registerDefaultModelExtension()

await setDefaultModel({ id: userId, model: { provider: 'anthropic', model: 'claude-haiku-5-5' }, actor })

await setDefaultModel({ id: userId, model: null, actor })
```

- The provider and the model are required together, and the model must exist in the catalog of providers. Otherwise the call fails with an error that says why.
- Only the user, or an operator, can set it. It is not a field that a client can write with `updateUser`.
- It does not change the other preferences of the user.
- Sending `null` removes it.
- It only applies to chats that start afterwards, because every chat saves the model it uses. See [configuration](configuration.md#which-model-a-chat-uses).
