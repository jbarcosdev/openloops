# Upgrading to 0.51

0.51 moves the MCP client to version 2 of the official TypeScript SDK, `@modelcontextprotocol/client`, in place of `@modelcontextprotocol/sdk`. **This breaks your code only if it shares an MCP `Client` with openloops.** If you register MCP servers and let the agent use them, update the package and you are done.

## Why

Version 1 of the SDK receives bug fixes and security updates for at least six months after the release of version 2 on 27 July 2026, and it will not support the 2026-07-28 revision of the protocol. Version 2 also splits the client from the server, so installing openloops no longer brings an HTTP server with it.

## What does not change

- The client negotiates the protocol as before (the 2025 handshake), so the servers you already use keep working.
- The hash of a manifest is the same, so approved servers stay approved. No data has to be migrated.

## If you use `Tool.fromMcp` or `McpServer.connect`

Take the `Client` and the transport from the new package:

```ts
// before
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

// after
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
```

On a client of your own, `callTool` takes the options as its second argument (the result schema is gone) and a request that times out throws an `SdkError` with `SdkErrorCode.RequestTimeout` in place of the code `-32001`. `listTools()` without a cursor returns every page. The rest is in the [migration guide of the SDK](https://ts.sdk.modelcontextprotocol.io/v2/migration/upgrade-to-v2).
