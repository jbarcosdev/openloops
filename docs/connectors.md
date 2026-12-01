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
        organizationId,
        groupIds: [financeId],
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
- `name` and `url` are required (a web address), `type` is always `http`, `environment` is optional and `enabled` defaults to `true`. A disabled connector is not loaded. The name is unique (409).
- **Who sees it.** Without `organizationId` every user sees it. With one, only the members of that organization, and a chat is held in one organization (see [the organization of a chat](chats.md#the-organization-of-a-chat)), so a connector of one organization never shows up in a chat of another. With `groupIds`, only the members of one of those groups of the organization (see `nanosaas/groups`); groups need an organization (400). `listConnectors` takes `organizationId` to list the ones of one organization.
- **How it authenticates.** `auth` is one of:
    - `none`: nothing is sent but the `headers`.
    - `shared`: one secret for everybody, such as the key of a service account. It goes in `headers`, which are [encrypted](mcp-servers.md#encrypted-headers), and the agent sends the id of the user in `X-User-Id` so the server knows who asks.
    - `api_key`: each person pastes their own key, saved as an integration of the `service` of the connector.
    - `oauth`: each person connects their own account. The connector carries the client of its app (`oauth`: the two endpoints, `clientId`, `clientSecret` that is encrypted, `scopes`, an optional `userInfoEndpoint` and `authorizationParams`), so every company can have its own app: one connector per company and provider, such as `slack-conauto` and `slack-ecuaquimica`, each visible only in its organization.

  `api_key` and `oauth` need a `service` (a lowercase word, `slack`), the type of service that the person connects to. The integration of the person is saved with that `service` and with the id of the connector as its `appId`, so the same person can connect two Slack accounts from two connectors and each one is used only by its own connector. The integration belongs to the person and not to an organization: it works from any organization of theirs, and the organization of the connector only decides who sees the connector. The agent asks the integration for an access token when it opens the connection, not before, and sends it as `Authorization: Bearer <token>` over any `Authorization` header in `headers`. The token is never stored.
- **Secrets never come back.** `headers` and `oauth.clientSecret` are returned masked (`CONNECTOR_SECRET_MASK`). Send the same mask back, or leave the field out, to keep the stored value, and send a new value to change it.
- **The same in a chat and in an automation.** An automation runs as its owner, so it uses the integration of its owner, exactly as a chat does. If the owner did not connect, or the connection was revoked, the connector is unavailable for that run, the agent writes a trace with the reason and the run continues without it.
- **Pinning the tools.** `approveConnector` connects to the connector, with the authentication of the admin (the admin has to connect their own account first when it is `api_key` or `oauth`), and pins the manifest it reads: `trust: 'approved'` and `approvedHash`. From then on the agent uses it only while its tools are the approved ones. If they change, it is unavailable for everybody, nobody is asked, a trace says so and the error reporter is told, until an administrator approves it again. Changing the address, the authentication, the service or the client of a pinned connector locks it again (`trust: 'locked'`, also unavailable). Renaming it or changing its headers does not.
- **Turning one off.** The connector is checked when the run starts and again, for that person, when the agent opens the connection, which is the first time the model needs it. Disabling it, deleting it or taking the person out of the group stops any connection that was not open yet. A call that is already running finishes.
- If a server of a user has the same name as a connector, the one of the user is ignored for that run, so nobody can impersonate a connector.
- Deleting is permanent. The integrations that people made with it stay in their accounts, and deleting them is up to your code.
- Run `ensureIndexes` after updating: it creates the indexes of the `connectors` collection.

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
