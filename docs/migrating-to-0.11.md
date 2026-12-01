# Migrating to 0.11

These steps take you from any 0.10.x to the latest 0.11.x (0.11.0 introduced the changes, 0.11.1 and 0.11.2 dropped dependencies and the `SENTRY_DSN` reporting, and moved to the stable `nanosaas` 0.1.0). Follow the page as it is: it describes the final state, with no intermediate steps.

0.11 is a breaking release. `openloops` no longer ships its own users, authentication, repository base, secrets and logger: they come from [`nanosaas`](https://www.npmjs.com/package/nanosaas), which is now a peer dependency. The agent, the chats, the tools, the MCP servers, the automations and their collections are the same.

**Do you have to run a data migration?** Not for the data of `openloops`: `chats`, `llm_calls`, `agent_tasks`, `agent_actions`, `agent_traces`, `workspace_items`, `mcp_servers`, `automations` and `automation_runs` keep their shape. You have to do three things with data, and only if they apply to you:

1. Re-encrypt the values that you store as `ENC:` (the encryption format changed, and the old one is not read). See [Encrypted values](#7-encrypted-values).
2. Apply the indexes of `nanosaas` (a unique index on `users.email` is new). See [Indexes](#8-indexes).
3. Check the `role` of your users (`nanosaas` knows `admin` and `user`). See [Users and roles](#9-users-and-roles).

Everything else is code and configuration. Follow the steps in order and run your tests after each one.

## 1. Install

```bash
yarn add openloops@0.11 nanosaas@^0.1.0
```

`nanosaas` is a peer dependency: install a version in the range that `openloops` asks for (`peerDependencies` of its `package.json`). Do not install a second copy under another name: the registries (extensions, activity types, OAuth providers) and the configuration context live in the copy that is installed, and two copies fail without a word.

`nanosaas` brings the libraries it is built on, so you can remove `mongodb`, `jsonwebtoken`, `bcryptjs`, `pino` and `iso-data` from your own dependencies if you only had them for `openloops`. Import `ObjectId` and the MongoDB types (`Db`, `Document`, `IndexDescription`, `AnyBulkWriteOperation`, `MongoCollection`) from `nanosaas/db`, and `jwt` (the `jsonwebtoken` that signs the tokens) from `nanosaas/authentication`. `@sentry/node` is no longer a peer dependency.

## 2. Configure once

`openloops` never configures `nanosaas` for you. Do it when your process starts, before any use case runs:

```ts
import { configure } from 'nanosaas/common'

configure({ appName: 'openloops', dbUri: process.env.OPENLOOPS_DB_URI })
```

`appName` gives the prefix of the variables (`OPENLOOPS_`), the default database (`openloops`), the issuer of the tokens (`openloops`) and the source of the error reports. Keep `appName: 'openloops'` if you want the variables, the database and **the tokens that are already issued** to keep working. If your variables had another prefix, set `envPrefix`, `dbName` and `tokenIssuer` instead of renaming them.

If the users of your database are not members of an organization (the end users of an agent, for example), also set `personalOrganization: false`, or `OPENLOOPS_PERSONAL_ORGANIZATION=false`. Without it, `register` creates a personal organization for every new user.

## 3. Imports

| 0.10 | 0.11 |
| --- | --- |
| `openloops/base`: `Scope` | `nanosaas/db`: `Scope` |
| `openloops/base`: `CurrentUser`, `CurrentSession` | `nanosaas/common`: `Actor`, `RequestContext` |
| `openloops/common`: `Logger`, `setErrorReporter`, `runWithConfigs`, `SecretManager` | `nanosaas/common` (also `runWithTenant`, `encryptConfigValue`, `decryptConfigValue`, `reencrypt`, `generateEncryptionKey`) |
| `openloops/users`: `createUser`, `getUserById`, `updateUser`, `deleteUser`, `ListUsersByProps`, `changePassword`, `UserRole` | `nanosaas/users` |
| `openloops/authentication`: `login`, `refreshSession`, `logout`, `issuePasswordResetToken`, `resetPassword`, `revokeUserSessions`, `revokeToken`, `isTokenRevoked`, `signToken`, `verifyToken`, `verifySessionToken`, `TokenError` | `nanosaas/authentication` |
| `mongodb`: `ObjectId` and types | `nanosaas/db` |
| `ctx.currentUser` and `ctx.currentSession` in the routes of `nanosaas`, and `readCurrentSession` | `ctx.actor`, `ctx.requestContext` and `readRequestContext` |

The subpaths `openloops/base`, `openloops/common`, `openloops/authentication` and `openloops/users` no longer exist. A search and replace of the import paths does most of it.

## 4. `currentUser` and `currentSession`

Every function and use case takes `actor` instead of `currentUser`, and `requestContext` instead of `currentSession`:

```ts
// 0.10
const currentUser = await CurrentUser.asyncFromDB(userId)
await agent.run({ input: { message }, currentUser, currentSession })

// 0.11
const actor = Actor.fromClaims({ userId })
await agent.run({ input: { message }, actor, requestContext })
```

- The `Actor` is built from the claims of the token and **does not read the database**. The agent reads the stored profile of the user (`profileOf` of `nanosaas/users`) once per run, for the default model, the language and the time zone. If you already have the profile, `actor.withProfile(profile)` avoids that read.
- What used to be on the user, such as `currentUser.preferences` or `currentUser.email`, is now `actor.profile?.preferences` and `actor.profile?.email`.
- The use cases of `openloops` that you instantiate yourself (`new CreateChatUseCase()`) accept only the new names. `nanosaas` 0.1.0 does not accept the old names either, in its functions or in its routes (see [what else changed in `nanosaas`](#11-what-else-changed-in-nanosaas-010)).
- `RequestContext` has three parts, `client` (the app and the device), `situation` (time zone, country, locale, theme) and `request` (id, path, ip, user agent), instead of the flat `CurrentSession`. Read it from the `x-client-context` header with `RequestContext.fromHeader(raw, observed)`. A header in the old flat format is still understood.
- The context that skills hand to the model now separates where the person lives (the stored preferences) from where they are now (the situation of the request), and says when they are away from home. `session_details.current_location` gained `away_from_home`, and `user_details` gained `residence_timezone`.

## 5. Users and authentication

They are the ones of `nanosaas`, with these differences:

- `login` takes `{ payload: { email, password }, ipAddress, rateLimit: true }`. The field `emailOrUsername` is now `email` (`openloops` never stored a username). The rate limit is built in and is on when you pass `rateLimit: true`; before, it was yours to write. It uses the collection `rate_limits`.
- The access token no longer carries `email`, `firstName` and `lastName`. Ask your backend for the profile (`getUserById`) instead of reading them from the token.
- Tokens have a key id (`kid`). `JWT_SECRET` is version 1 and `JWT_SECRET_V<n>` the next ones, so tokens issued before the update keep verifying.
- `register` and `recoverPassword` are new in this package; they send nothing by themselves (`setEmailProvider` of `nanosaas/common`).
- Passwords are hashed the same way, so the stored hashes keep working.

## 6. Environment variables

| 0.10 | 0.11 |
| --- | --- |
| `OPENLOOPS_DB_URI`, `OPENLOOPS_DB_NAME`, `OPENLOOPS_MONGO_MAX_POOL_SIZE` | The same, with `appName: 'openloops'` |
| `JWT_SECRET` | The same (version 1 of the signing keys) |
| `SECRET_MANAGER_KEY`, `SECRET_MANAGER_KEY_V<N>` | **Gone.** `OPENLOOPS_ENCRYPTION_KEY_V<N>`, random and 32 characters or more (`generateEncryptionKey()` makes one) |
| `SENTRY_DSN` | **Gone.** Register one function with `setErrorReporter` (see [reporting errors](error-reporting.md)) |

Nothing loads `.env` for you: do it in your app.

## 7. Encrypted values

The earlier formats (`ENC:` and `ENC:v<N>:`, from the old `SecretManager`) are **not read**. A value in that format fails to open with `legacy_format`. Migrate once, **before** you deploy 0.11, with a backup of the database:

1. Keep the old keys (`SECRET_MANAGER_KEY*`) available to the migration only, and add the new `OPENLOOPS_ENCRYPTION_KEY_V1`.
2. For the values you keep in a database (the credentials of your users, for example), re-encrypt them with the function that opens the old ones:

```ts
import Cryptr from 'cryptr'
import { MongoClient } from 'nanosaas/db'
import { reencrypt } from 'nanosaas/crypto'

const VERSIONED = /^ENC:v(\d+):/

const cryptrOf = (version?: number) => new Cryptr(process.env[version ? `SECRET_MANAGER_KEY_V${version}` : 'SECRET_MANAGER_KEY'] as string, { pbkdf2Iterations: 1_000, saltLength: 16 })

const decryptOld = (value: string): string => {
    const versioned = VERSIONED.exec(value)

    return versioned ? cryptrOf(Number(versioned[1])).decrypt(value.slice(versioned[0].length)) : cryptrOf().decrypt(value.replace(/^ENC:/, ''))
}

const client = new MongoClient(process.env.OPENLOOPS_DB_URI as string)
const db = await client.db('openloops')

const report = await reencrypt({ db, collection: 'my_collection', paths: ['credentials.apiKey'], decrypt: decryptOld, dryRun: true })
console.log(report)
```

Run it as a dry run first (the default), then with `dryRun: false`. Run it again: the report must say `changed: 0` and `failed: []`. The new values are bound to the collection, the document id and the path, so they only open where they were made.

3. For the values you keep in environment variables or in the configuration of an agent, decrypt them with the old key and write them again with `encryptConfigValue(name, value)`. The name must be exactly the one that the code reads. In a multi tenant runtime, add the tenant: `encryptConfigValue(name, value, { tenantId })`, and run each request with `runWithTenant(tenantId, configs, fn)`. A value copied to another tenant stops opening, on purpose.
4. When nothing is left on the old keys, remove them.

`encryptConfigValue` and `SecretManager.encrypt` are not the same: `SecretManager.encrypt` is gone.

## 8. Indexes

Apply the indexes from a deploy step, never from a request:

```ts
import { ensureIndexes } from 'nanosaas/db'
import { USER_INDEXES } from 'nanosaas/users'
import { AUTH_INDEXES } from 'nanosaas/authentication'
import { RATE_LIMITS_INDEXES } from 'nanosaas/rate-limit'
import { ensureIndexes as ensureOpenloopsIndexes } from 'openloops/db'

await ensureIndexes(db, [...USER_INDEXES, ...AUTH_INDEXES, ...RATE_LIMITS_INDEXES])
await ensureOpenloopsIndexes(db)
```

- The indexes of `refresh_tokens` and `revoked_tokens` are the same as before, and now come from `AUTH_INDEXES`. `ensureIndexes` of `openloops/db` no longer creates them.
- `USER_INDEXES` adds a **unique index on `users.email`**, which did not exist. If two users share an email (watch for different capital letters), creating it fails: fix the duplicates first.
- `RATE_LIMITS_INDEXES` creates the TTL index of the new collection `rate_limits`.
- Indexes are only created, never dropped: an old index that you no longer need stays until you remove it.

## 9. Users and roles

- The `users` collection is the same one, and the documents are readable as they are. `marketing` and `acquisition` are no longer fields of the package: if you use them, register them with `registerUserExtension` (see the extensions page of `nanosaas`).
- `nanosaas` knows the roles `admin` and `user`. If your users have another role (`agent`, `guest`), register it before the first use case runs, with `userRoles.register('agent', 'guest')` from `nanosaas/users`, or convert them.
- `UserRole.ADMIN` is only the operator of the platform. The administrator of an agent is the actor of a delegated token (`verifyDelegatedToken`), and the connector admin functions of `openloops/connectors/admin` accept it as `actor`.
- `defaultModel` is no longer a field of the user in the package. Call `registerDefaultModelExtension()` once when your process starts, and set it with `setDefaultModel` (it checks that the model exists, and only the user or an operator can set it). It is not writable with `updateUser`. The stored value stays where it was, in `preferences.defaultModel`.

## 10. Tests

Mocks of `@common/...` paths of `openloops` do not exist any more. To run use cases against a fake MongoDB client, plug it into `nanosaas` once in your test setup:

```ts
import { setMongoDBClientProvider } from 'nanosaas/db'

setMongoDBClientProvider(() => fakeMongo as any)
```

Call it with no argument to restore the default. `configure({ appName: 'openloops' })` goes in the setup too, because the issuer of the tokens depends on it.

## 11. What else changed in `nanosaas` 0.1.0

If you used `nanosaas` through `openloops` 0.10, these are the breaking changes of the stable `nanosaas` 0.1.0 that you may hit, on top of the ones above:

- **The old names are gone.** The parameters `currentUser` and `currentSession` (in every function of the modules and in the use cases), `ctx.currentUser` and `ctx.currentSession` in the routes, and the classes `CurrentUser` and `CurrentSession`, with `readCurrentSession` and `normalizeParams`. Use `actor`, `requestContext`, `Actor`, `RequestContext` and `readRequestContext`. A call that still sends `currentUser` fails to compile, and in plain JavaScript it runs without an actor and answers 401.
- **The flat session header is still read.** A client that sends the old flat format in `x-current-session` keeps working: `RequestContext.fromHeader` understands it, and its type is `LegacyClientContext` (it was `CurrentSessionProps`).
- **`CurrentUser.asyncFromDB(userId)` is gone.** Build an `Actor` from the claims, and read the profile with `profileOf` only where you need it.

New in `nanosaas` 0.1.0, and optional:

- `changePassword` can ask for the current password and limit the wrong attempts (`requireCurrentPassword`, `currentPassword`, `rateLimit`), and it publishes `AuthEventType.PASSWORD_CHANGED` and `PASSWORD_CHANGE_FAILED`.
- `updateUser` takes `unset`, a list of paths to remove, because a field that arrives empty or `null` is not removed.
- `BaseEntity.toEnum` takes any string as the error message.
- `nanosaas/db` exports `ObjectId` and the MongoDB types, `nanosaas/common` the country, currency, language and timezone lookups, and `nanosaas/authentication` the `jwt` that signs the tokens.

## Checklist

- [ ] `nanosaas` installed in the range of the peer dependency (`^0.1.0`), and no second copy.
- [ ] `configure` called once at startup, with `personalOrganization: false` if your users have no organization.
- [ ] Imports changed, and `currentUser`, `currentSession`, `CurrentUser`, `CurrentSession` and `readCurrentSession` searched and gone, also in the routes of `nanosaas`.
- [ ] `SECRET_MANAGER_KEY*` removed, `OPENLOOPS_ENCRYPTION_KEY_V1` set, and every `ENC:` value re-encrypted (`reencrypt` dry run says `changed: 0` and `failed: []`).
- [ ] Indexes applied, with no duplicated emails.
- [ ] Roles of your users known to `nanosaas`.
- [ ] `defaultModel` extension registered, if you use it.
- [ ] An error reporter registered with `setErrorReporter`, if you used `SENTRY_DSN`.
- [ ] A real user can register, log in, refresh, log out, recover the password and run the agent, against a copy of your data.
