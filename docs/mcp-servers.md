# MCP servers

Each user can register their own [MCP](https://modelcontextprotocol.io) servers. `openloops` connects to them when the agent needs them and converts their tools into regular `Tool` instances. Your loop never needs to know MCP exists.

MCP servers are third parties and can change their tools at any time, so every server goes through a trust flow before the agent is allowed to run any of its tools. Trust is per user: a server that one user approves is not approved for anyone else.

```typescript
import {
    createMcpServer,
    getMcpServerById,
    listMcpServersByUser,
    listAllMcpServersByUser,
    updateMcpServer,
    deleteMcpServer,
    verifyMcpServerConnection,
    decideMcpServerTrust,
} from 'openloops/mcps'
```

## Registering a server

```typescript
const result = await createMcpServer({
    payload: {
        name: 'my-mcp',
        type: 'http',
        url: 'https://example.dev/api/mcp',
        headers: {
            Authorization: 'Bearer ...',
        },
    },
    actor,
})
```

Only `type: 'http'` is supported. `stdio` (which would mean running an arbitrary local process on your server) is intentionally not allowed.

`headers` is a plain key-value map, so you're not limited to `Authorization`.

Creating a server connects to it once to read its manifest (tools and instructions) and returns the result of that check. The new server starts as `locked`: nothing runs until the user approves it.

## The server record

| Field | Meaning |
| --- | --- |
| `name`, `url`, `type`, `headers` | What you registered. |
| `environment` | Optional free text that says which environment the server belongs to (for example `staging` or `production`). It is only a label: the agent does not use it. A blank text removes it. |
| `trust` | `locked` (never approved, also the value of old records without one), `approved` or `blocked`. |
| `approvedHash` | Hash of the manifest the user approved. |
| `history` | The last 5 manifests the server has shown, newest first. The approved one is never dropped. |
| `status` | `ok`, `error` or `unknown`, from the last connection check. Use it for a green or red dot. |
| `lastError` | Sanitized message of the last failed check, without header values or the url. |

The latest manifest is `history[0]`. The approved manifest is the entry of `history` whose hash equals `approvedHash`. What changed between them is computed when it is needed and is never stored.

`headers` and `history` are returned in the clear. The headers are stored encrypted (see [encrypted headers](#encrypted-headers)), but the records that the functions return carry the values so the agent can connect. If your API exposes these records to a client, mask the header values and leave out `history` in your controller.

## Listing a user's servers

```typescript
const page = await listMcpServersByUser({
    options: { page: 1, limit: 10 },
    actor,
})

const all = await listAllMcpServersByUser({ actor })
```

`listMcpServersByUser` is paginated (page 1, 10 per page by default) and sorted by last update, newest first. Use it for a management screen.

`listAllMcpServersByUser` returns every server of the user, oldest first. This is what the agent uses, so a user can have any number of servers.

## Getting one by id

```typescript
const result = await getMcpServerById({ id: mcpServerId, actor })
```

## Updating a server

```typescript
const result = await updateMcpServer({
    id: mcpServerId,
    payload: {
        name: 'my-mcp-updated',
        headers: { Authorization: 'Bearer <new-token>' },
        __v: current.__v,
    },
    actor,
})
```

- `trust`, `approvedHash`, `status`, `lastError` and `history` in the payload are ignored. They only change through the trust decision and the connection check, so you can send a whole record back without overwriting an approval.
- Changing `url` or `type` locks the server again (`trust` is `locked` and `approvedHash` is cleared) and checks the connection. The history is kept for traceability.
- Changing `headers` checks the connection again and keeps the approval. If the server answers with a different manifest, the agent treats it as a change and asks.
- If you send `__v` and the record was modified in the meantime, the update fails with a `VersionConflictError` (code `VERSION_CONFLICT`, status 409). Reload and try again.

## Deleting a server

```typescript
await deleteMcpServer({ id: mcpServerId, actor })

await deleteMcpServer({ id: mcpServerId, hardDelete: true, actor })
```

The first one is a soft delete. A hard delete is for admins only.

## Checking the connection

```typescript
const result = await verifyMcpServerConnection({ id: mcpServerId, actor })
```

Connects, reads the manifest and stores it in `history` if it is new, or stores a sanitized error and `status: 'error'`. The agent calls it by itself when it sees that a server changed. You can call it from a "test connection" button.

## Approving or blocking a server

```typescript
await decideMcpServerTrust({
    id: mcpServerId,
    decision: 'approve',
    manifestHash: result.history[0].hash,
    actor,
})

await decideMcpServerTrust({ id: mcpServerId, decision: 'block', actor })
```

- Approving requires the hash of the manifest the user reviewed, and it must be the latest one in `history`. If the server changed since the user looked at it, the call fails and the user has to review again.
- A blocked server can be approved again the same way, which unblocks it.
- The agent makes the same call when the user answers yes or no in the chat, so a screen in your app and the chat are two ways of reaching the same decision.

## How the agent uses the servers

1. At the start of a turn the model sees an index of the user's servers: `name`, an optional `description` (the server's instructions, truncated) and a `state`: `approved`, `not_approved` or `blocked`. Nothing is connected yet.
2. When the model needs a capability, it lists the tools of a server with `search_tools` (with the `server` argument) or searches across all of them. Listing needs no approval. A blocked server cannot be listed.
3. The agent connects to a server the first time it is needed in a run. It compares the manifest the server shows now with the approved one and stores it if it is new.
4. Approval is asked when a tool is about to run, never before:
   - First use of a server: always asks.
   - The server changed after being approved: asks if a tool was added, a parameter or annotation changed, or the instructions changed. A review skill decides the harmless cases (a description rewritten, a tool removed) and approves them on behalf of the user. With `strictMode: true` it always asks.
5. The question is written from what changed, not from the whole server. A yes approves the manifest the user was shown, once per server and version, not once per tool. A no blocks the server.

A server that cannot be reached after a few retries is reported as unavailable for that run and the others keep working. A tool that does not answer within `MCP_TOOL_TIMEOUT_MS` (60 seconds by default, restarted by progress notifications) fails without being repeated, and the model is told that the result is unknown. See [configuration](configuration.md#timeouts).

Connections are closed at the end of every turn, including when the turn fails.

## Internal MCP servers

An internal MCP server belongs to your solution, not to the user. The user never registers it: an administrator adds it to a catalog, the people who may use it see it in their agent, and the agent queries it behind the scenes. Internal servers are trusted: the user is not asked to approve them, their tools are not marked as written by a third party, and a tool with `destructiveHint` still asks before it runs.

There are two ways to give the agent an internal server. They are never mixed in one place: the catalog is stored and managed, and the trusted MCPs of a run are given by the code that calls `run`.

### The catalog

Internal servers are stored in the same collection as the servers of the users, with `internal: true`, and are managed from a back office, with no deploy. They live in their own entry point, so the screens of the users never import them:

```typescript
import {
    createInternalMcp,
    updateInternalMcp,
    getInternalMcpById,
    listInternalMcps,
    deleteInternalMcp,
    approveInternalMcp,
} from 'openloops/mcps/admin'

const hubspot = await createInternalMcp({
    payload: {
        name: 'hubspot',
        url: 'https://mcp.hubspot.example/mcp',
        organizationId,
        groupIds: [marketingId, salesId],
        credential: { service: 'hubspot' },
    },
    actor: admin,
})

await approveInternalMcp({ id: hubspot._id, actor: admin })
```

- Every function needs an admin as `actor` and answers 403 otherwise. The sub-route separates the code, the permission is what protects it.
- `name` and `url` are required, `type` is always `http`, `environment` is optional and `enabled` defaults to `true`. A disabled server is not loaded. The name must be unique among the internal servers (409).
- **Who sees it.** Without `organizationId` every user sees it. With one, only the members of that organization (the organization of the run is the one the caller gives, the active one of the actor or, failing both, the first one of the user). With `groupIds`, only the members of one of those groups of the organization (see `nanosaas/groups`); groups need an organization (400). A server of another organization is never loaded. `listInternalMcps` takes `organizationId` to list the ones of one organization.
- **How it authenticates, by reference.** `credential` is `{ service }`, the integration of each person with that service (every person connects their own account; see [OAuth and integrations](https://github.com/jbarcosdev/nanosaas/blob/main/docs/oauth-and-integrations.md)), or `{ integrationId }`, one integration of the organization that everybody shares (an API key of a service account or an OAuth account), in which case the agent sends the id of the user in the header `X-User-Id` so the server knows who asks. Never both. The agent asks the integration for an access token when it opens the connection, not before, and sends it as `Authorization: Bearer <token>` over any `Authorization` header in `headers`. The token is never stored. `headers` keep only what is not a secret, and what is, is [encrypted](#encrypted-headers).
- **The same in a chat and in an automation.** An automation runs as its owner, so it uses the integration of its owner, exactly as a chat does. There is no token of the session and no service account behind: if the owner did not connect, or the connection was revoked, the server is unavailable for that run, the agent writes a trace with the reason and the run continues without it.
- **Pinning the tools.** `approveInternalMcp` connects to the server, with its credential (a server with a personal service is read with the integration of the admin, so the admin has to connect first), and pins the manifest it reads: `trust: 'approved'` and `approvedHash`. From then on the agent uses the server only while its tools are the approved ones. If they change, the server is unavailable for everybody, nobody is asked, a trace says so and the error reporter is told, until an administrator approves it again. Changing the address or the credential of a pinned server locks it again (`trust: 'locked'`, also unavailable). A server that was never approved has no trust state and is used as it is.
- **Turning one off.** The server is checked when the run starts and again, for that person, when the agent opens the connection, which is the first time the model needs it. Disabling it, deleting it or taking the person out of the group stops any connection that was not open yet. A call that is already running finishes. An action that was waiting for the confirmation of the user on a server that is not visible anymore cannot run.
- The normal functions (`getMcpServerById`, `updateMcpServer`, `deleteMcpServer`, `decideMcpServerTrust`, and the lists) never see them, not even for an admin, and `internal`, `enabled`, `groupIds` and `credential` in the payload of a user are ignored.
- Deleting is permanent. Internal servers have no owner, so they are not listed to any user.
- If a server of a user has the same name as an internal one, the one of the user is ignored for that run, so nobody can impersonate an internal server.
- `headers` and `credential` come back as they are stored. Mask the headers in your controller before sending a record to a client.
- Run `ensureIndexes` after updating: it adds the unique index of the names of the internal servers.

### Trusted MCPs of a run

When the server is not part of a catalog (a solution that uses `openloops` without accounts, a service account that everybody in the tenant must reach, a test), give it in the run, already built:

```typescript
await agent.run({
    input: { message: 'how much did I spend on food this month?' },
    actor,
    trustedMcps: [
        {
            name: 'budget',
            url: 'https://budget.example.com/mcp',
            headers: { Authorization: `Bearer ${sessionToken}`, 'X-App': 'budget-agent' },
        },
    ],
})
```

- `name` and `url` are required and the name must be unique among the trusted MCPs of the run. `headers` is optional and is sent exactly as it is: building the token is the work of the code that calls `run`. There is no placeholder, no name map of tokens and no token for automations.
- They are trusted and have no visibility rule: whoever calls `run` decides who gets them. Do not put a token in `options`, which is saved in the chat; nothing of a trusted MCP is saved, so give it again in every run, also when a chat resumes after a confirmation.
- A trusted MCP replaces a server of the catalog with the same name for that run, headers and address included. A server of the user with the same name is ignored.
- Every value of the headers is masked in the errors that the agent logs.
- In the runner of the automations, give them with the `run` option, which is asked for every automation and answers the options of that run:

```typescript
const runner = createAutomationRunner({
    run: async ({ automation, actor }) => ({
        organizationId: await organizationOf(actor),
        trustedMcps: [{ name: 'budget', url: 'https://budget.example.com/mcp', headers: { Authorization: `Bearer ${await serviceTokenFor(actor)}` } }],
    }),
})
```

`organizationId` is optional: without it the agent uses the active organization of the actor or the first one of the person, which is what an automation of a person with one organization needs.

## Encrypted headers

The headers of every MCP server, the ones of the users and the internal ones, are stored encrypted with the data key of `nanosaas` (the master key is `<PREFIX>_ENCRYPTION_KEY_V1`, `OPENLOOPS_ENCRYPTION_KEY_V1` by default). The record keeps them in one encrypted field and the functions return them as the `headers` map, so nothing changes for the code that calls them. A record saved by an earlier version still has its headers in plain text: it is read as it is and it is encrypted the next time the server is saved.

**Encrypt the existing records once per database when you update**, so no secret stays in plain text. `migrateMcpHeaders` encrypts the headers of every server that still has them in the clear, and it can be run again without changing anything:

```typescript
import { migrateMcpHeaders } from 'openloops/db'

const report = await migrateMcpHeaders(db, { dryRun: true })
```

1. **Run it with `dryRun: true`** and read the report: `encrypted` is how many records would change.
2. **Run it for real**, with `dryRun: false` or without the option. `conflicts` counts the records that changed while the migration was running; run it again to pick them up. In a checkout of this repository you can use `yarn migrate:mcp-headers --dry-run` and `yarn migrate:mcp-headers`, which read `OPENLOOPS_DB_URI`, `OPENLOOPS_DB_NAME` and the encryption key.

Update the code first and run the migration afterwards: the new code reads both formats, the old code cannot read the encrypted one.

## Tools of MCP servers

Their names are prefixed with the server name, and they are marked as external so the model treats their descriptions as data. A tool is destructive when the server marks it with `destructiveHint`. A tool without that annotation is not treated as destructive, so rely on the server's approval and on your own review of what the server exposes.
