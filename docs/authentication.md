# Authentication

`openloops` does not log users in. Users, sessions, password reset and the tokens come from [`nanosaas`](https://www.npmjs.com/package/nanosaas), the package that `openloops` has as a peer dependency. Use its `authentication` module for `register`, `login`, `refreshSession`, `logout`, `recoverPassword` and `resetPassword`, and read its documentation for the rate limit, the sessions and the key rotation.

What `openloops` asks from your backend is an `actor` on every call. It reads the access token and builds it, without reading the database:

```typescript
import { verifySessionToken } from 'nanosaas/authentication'
import { Actor } from 'nanosaas/common'

const claims = verifySessionToken(token)
const actor = Actor.fromClaims({ userId: claims.sub, sessionId: claims.sid })
```

`verifySessionToken` throws a `TokenError` whose `reason` is `invalid` or `expired`. It refuses a token of another audience, so a reset token or an event token cannot be used as a session. See [users](users.md) for what the agent does with the `actor`.

## The tokens

Every token is a JWT signed with `HS256` and `JWT_SECRET` (`JWT_SECRET_V<n>` to rotate it), and carries the same claims. The issuer is the one you set with `configure({ appName })` (or `tokenIssuer`), so every product that uses the same name accepts the same tokens.

| Claim | Value |
| --- | --- |
| `iss` | The issuer of your solution. A token without it, or with another one, is refused. |
| `aud` | What the token is for: `session`, `password-reset` or `automation-event`. A token is only valid for its own audience. |
| `sub` | The id of the user, or the id of the automation for an event token. |
| `jti` | A unique id, only in the tokens that can be revoked one by one: reset and event tokens. |
| `exp` | When it stops working. |

The access token of a session carries no personal data. If your client needs the name or the email, ask your backend for the profile of the user.

The tokens of [event automations](automations.md#the-token) are issued and revoked by `openloops` with the functions of `nanosaas/authentication`, with the audience `automation-event`.

## Revoked tokens

A signed token cannot be taken back, so a list keeps the ids (`jti`) of the tokens that must stop working, in the collection `revoked_tokens` of `nanosaas`. Event tokens use it through `revokeAutomationEventToken`, and reset tokens use it so they work once. The access token of a session has no `jti`: to cut a session, close it with `logout` or `revokeUserSessions`.

The indexes of `refresh_tokens` and `revoked_tokens` are `AUTH_INDEXES` of `nanosaas/authentication`. Apply them with the indexes of `openloops` (see [configuration](configuration.md#indexes)).
