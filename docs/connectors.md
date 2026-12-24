# Connectors

A connector is an MCP server that belongs to your solution, not to the user. The user never registers it: an administrator adds it to a catalog, the people who may use it see it in their agent, and the agent queries it behind the scenes. They are stored in their own collection, `connectors`, apart from the [MCP servers](mcp-servers.md) that each user adds, and they live in their own entry points, so the screens of the users never import them:

```typescript
import {
    createConnector,
    updateConnector,
    getConnectorById,
    listConnectors,
    deleteConnector,
    approveConnector,
} from 'openloops/connectors/admin'

const slack = await createConnector({
    payload: {
        name: 'slack-conauto',
        url: 'https://mcp.slack.example/mcp',
        sharedWith: [{ type: 'organization', id: organizationId }],
        auth: 'oauth',
        service: 'slack',
        oauth: {
            authorizationEndpoint: 'https://slack.com/oauth/v2/authorize',
            tokenEndpoint: 'https://slack.com/api/oauth.v2.access',
            clientId,
            clientSecret,
            scopes: ['chat:write'],
        },
    },
    actor: admin,
})

await approveConnector({ id: slack._id, actor: admin })
```

Connectors are trusted: the user is not asked to approve them, their tools are not marked as written by a third party, and a tool with `destructiveHint` still asks before it runs.

- Every function needs an admin as `actor` and answers 403 otherwise. The sub-route separates the code, the permission is what protects it.
- `name` and `url` are required (a web address), `description` is optional (up to 300 characters, an empty text removes it) and is what the model reads next to the name to choose the connector, `type` is always `http`, `environment` is optional and `enabled` defaults to `true`. A disabled connector is not loaded. The name is unique (409).
- **Who sees it.** `sharedWith` is a list of `{ type, id }` with the type `organization`, `group` or `user` (stored with the permission `read`, the only one a connector needs). An organization reaches its members, a group (see `nanosaas/groups`) the people that are in it and a user that person. A chat is held in one organization (see [the organization of a chat](chats.md#the-organization-of-a-chat)), so a connector shared with one organization, or with a group of it, never shows up in a chat of another. A connector with an empty `sharedWith` is open: everybody sees it. Except for `user_session` (the product decides what each token can do), that is only allowed while the tenant has no organizations (the ones that your app created, not the personal ones): once there is one, creating or editing a connector without recipients is refused (400), so a connector that stands for a company is never left open by mistake. A connector shared with an organization that was deleted is seen by nobody, it does not become open. `listConnectors` takes `organizationId` to list the ones shared with an organization.
- <a id="managed-by-the-application"></a>**Connections given by your application.** An `oauth` connector without `authorizationEndpoint` is for people who are already signed in to your product: there is no screen to authorize, your server gives their refresh token with `saveApplicationConnection({ actor, connector, refreshToken })`, where `connector` is its name (404 when there is no such connector, 400 without a token), and openloops renews the access token against `tokenEndpoint` as for any OAuth connection, so it also works in automations and forks. Calling it again replaces the token. `listConnectorsOfPerson` marks it `managed: true`, `connectConnector` and `disconnectConnector` answer 403, it can be left without recipients, and like `user_session` it is not pinned. Give openloops a refresh token of its own: a provider that rotates them on every use would end the session that shares it. Send `authorizationEndpoint: ''` to turn an existing connector into one of these.
- <a id="how-it-authenticates"></a>**How it authenticates.** `auth` is one of:
    - `none`: nothing is sent but the `headers`.
    - `shared`: one secret for everybody, such as the key of a service account. It goes in `headers`, which are [encrypted](mcp-servers.md#encrypted-headers), and the agent sends the id of the user in `X-User-Id` so the server knows who asks.
    - `api_key`: each person pastes their own key, saved as an integration of the `service` of the connector.
    - `oauth`: each person connects their own account. The connector carries the client of its app (`oauth`: the two endpoints, `clientId`, `clientSecret` that is encrypted, `scopes`, an optional `userInfoEndpoint`, `claims` (the names of the fields of the account in its answer), `authorizationParams`, `scopeParameter` (the parameter that carries the scopes, `scope` by default, `user_scope` for the user tokens of Slack) and `codeTokenPath` (where the answer of the code exchange keeps the tokens, such as `authed_user`)), so every company can have its own app: one connector per company and provider, such as `slack-conauto` and `slack-ecuaquimica`, each visible only in its organization.

    - `user_session`: the person is already logged in to your product and the server of the connector is the API of that product. Nobody connects anything: your application gives the token of the session in [every run](#the-session-of-the-user).

  `api_key` and `oauth` need a `service` (a lowercase word, `slack`), the type of service that the person connects to. The integration of the person is saved with that `service` and with the id of the connector as its `appId`, so the same person can connect two Slack accounts from two connectors and each one is used only by its own connector. The integration belongs to the person and not to an organization: it works from any organization of theirs, and the organization of the connector only decides who sees the connector. The agent asks the integration for an access token when it opens the connection, not before, and sends it as `Authorization: Bearer <token>` over any `Authorization` header in `headers`. The token is never stored.
- **Secrets never come back.** `headers` and `oauth.clientSecret` are returned masked (`CONNECTOR_SECRET_MASK`). Send the same mask back, or leave the field out, to keep the stored value, and send a new value to change it.
- **The same in a chat and in an automation.** An automation runs as its owner, so it uses the integration of its owner, exactly as a chat does. If the owner did not connect, or the connection was revoked, the connector is unavailable for that run, the agent writes a trace with the reason and the run continues without it.
- **Pinning the tools.** `approveConnector` connects to the connector, with the authentication of the admin (the admin has to connect their own account first when it is `api_key` or `oauth`), and pins the manifest it reads: `trust: 'approved'` and `approvedHash`. From then on the agent uses it only while its tools are the approved ones. If they change, it is unavailable for everybody, nobody is asked, a trace says so and the error reporter is told, until an administrator approves it again. Changing the address, the authentication, the service or the client of a pinned connector locks it again (`trust: 'locked'`, also unavailable). Renaming it or changing its headers does not.
- A `user_session` connector is not pinned: the tools of a product depend on who asks and change with its releases, so the agent follows them and `approveConnector` answers 400.
- **Turning one off.** The connector is checked when the run starts and again, for that person, when the agent opens the connection, which is the first time the model needs it. Disabling it, deleting it or taking the person out of the group stops any connection that was not open yet. A call that is already running finishes.
- If a server of a user has the same name as a connector, the one of the user is ignored for that run, so nobody can impersonate a connector.
- Deleting is permanent. The integrations that people made with it stay in their accounts, and deleting them is up to your code.
- Run `ensureIndexes` after updating: it creates the indexes of the `connectors` collection.

## The session of the user

```typescript
await agent.run({
    input: { message: 'cancel the order I am looking at', chatId },
    actor,
    connectorTokens: { flowdesk: sessionToken },
    appContext: 'Workspace "Atlassian" (id ws_31). The person is on the page of the order 4521.',
})
```

- `connectorTokens` is keyed by the name of the connector, so a token only reaches the server it belongs to. Names are compared without case, accents, spaces or signs (`flow-desk`, `Flow Desk` and `flowdesk` are the same connector), so two connectors cannot differ only in that. It is sent as `Authorization: Bearer <token>`, masked in the errors that are logged and never saved: give it in every run, also when a chat resumes after a confirmation.
- Without a token for it, as in an automation, the connector is unavailable for that run, the agent writes a trace and the run continues.
- `appContext` is optional (up to 4000 characters) and is not tied to connectors. The agent reads it as data to understand what the person refers to. It is kept with the task, so never put secrets in it. Your server still decides what the token can do: the context is not a permission.

## What each person does

The functions of `openloops/connectors` are for the person, not the administrator, and they work with the integration of that person (it belongs to them, not to an organization):

- `listConnectorsOfPerson({ actor, organizationId })` lists what the person sees in that organization (or none) with the state of their connection: `ready` (nothing to connect), `connected`, `needs_connection` or `needs_reconnection` (`ConnectorStatus`).
- `connectConnector({ actor, connectorId, organizationId, requestContext, returnPath, apiKey })` answers `{ authorizationUrl }` for an `oauth` connector, with the client of its own app, and `{ connected: true }` after saving the key of an `api_key` one. A connector that the person does not see answers 404, and one that nobody connects, or a missing key, 400.
- `disconnectConnector({ actor, connectorId, organizationId })` removes the connection (404 when there is none).
- `testConnector({ actor, connectorId, organizationId })` opens the server with the credential of the person and answers `{ ok, tools, failure? }`: the names and descriptions of the tools that the connection gives, or `failure` (`ConnectorTestFailure`: `needs_connection`, `needs_session` for a `user_session` one without `sessionToken`, `revoked` or `unreachable`). It never answers the error of the server, which can carry secrets, and it does not save anything (404 when the person does not see the connector).
- `connectorVisibility(actor, organizationId)` is what the agent uses to know what a person sees: their id, the organization and their groups in it.

## Services and providers of the connectors

The integrations module of `nanosaas` needs to know what a `service` is and how to talk to its provider. Give it both from the connectors of the tenant, once at start:

```typescript
import { integrationServices } from 'nanosaas/integrations'
import { oauthProviders } from 'nanosaas/oauth'
import { connectorProviders, connectorServices } from 'openloops/connectors'

integrationServices.setSource(connectorServices())
oauthProviders.setSource(connectorProviders())
```

`connectorServices` answers every `service` of an `api_key` or `oauth` connector as a service of kind `connector` that belongs to each person, and `connectorProviders` builds the OAuth provider of the app of a connector (its endpoints and its client) when `startAuthorization` is given the `appId` of that connector, with the `service` as the provider. Start the authorization with `payload: { purpose: 'integration', service: 'slack', appId: connectorId }`.

## Trusted MCPs of a run

A server that is not part of the catalog is given in the run, already built. See [trusted MCPs of a run](mcp-servers.md#trusted-mcps-of-a-run).
