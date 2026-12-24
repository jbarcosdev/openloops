import { SdkErrorCode, SdkHttpError } from '@modelcontextprotocol/client'
import { McpServer } from '../../src/services/mcp-servers/entities/mcpserver.entity'

const httpError = (status: number) => new SdkHttpError(SdkErrorCode.ClientHttpNotImplemented, 'Error POSTing to endpoint: secret-token', { status, statusText: '' })

const lastErrorOf = (error: unknown) => McpServer.fromJSON({ headers: { Authorization: 'secret-token' } }).markError(error).lastError

describe('lastError of an MCP server', () => {
    it.each([401, 403])('says that the credentials were rejected with HTTP %i, without the header values', status => {
        expect(lastErrorOf(httpError(status))).toBe(`The server rejected the credentials (HTTP ${status}): Error POSTing to endpoint: ***`)
    })

    it('keeps the message of any other failure', () => {
        expect(lastErrorOf(httpError(500))).toBe('Error POSTing to endpoint: ***')
        expect(lastErrorOf(new Error('Connection timed out'))).toBe('Connection timed out')
    })
})
