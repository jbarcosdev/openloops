type Token = string | 'missing' | 'revoked'

class FakeNanosaas {
    memberships = new Map<string, string[]>()
    groups = new Map<string, string[]>()
    tokens = new Map<string, Token>()
    organizationFails = false
    groupsFail = false
    lookups = { groups: 0, organization: 0, tokens: [] as string[] }

    reset (): void {
        this.memberships.clear()
        this.groups.clear()
        this.tokens.clear()
        this.organizationFails = false
        this.groupsFail = false
        this.lookups = { groups: 0, organization: 0, tokens: [] }
    }

    join (userId: string, organizationId: string, groupIds: string[] = []): void {
        this.memberships.set(userId, [...new Set([...(this.memberships.get(userId) ?? []), organizationId])])
        this.groups.set(`${organizationId}:${userId}`, groupIds)
    }

    connect (key: { service?: string, integrationId?: string, userId?: string }, token: Token = 'token'): void {
        this.tokens.set(key.integrationId ? `id:${key.integrationId}` : `service:${key.service}:${key.userId}`, token)
    }

    async firstMembership (userId: string): Promise<{ organizationId: string } | null> {
        this.lookups.organization++
        if (this.organizationFails) throw new Error('organizations are down')

        const organizationId = this.memberships.get(userId)?.[0]

        return organizationId ? { organizationId } : null
    }

    async resolveOrganization (params: { actor: any, organizationId: string }): Promise<any> {
        if (!this.memberships.get(params.actor.userId)?.includes(params.organizationId)) throw Object.assign(new Error('not a member'), { statusCode: 404 })

        return Object.assign(Object.create(Object.getPrototypeOf(params.actor)), params.actor, { activeOrganizationId: params.organizationId, activeOrganizationRole: 'member' })
    }

    async listGroupsOfUser (params: { actor: any, organizationId: string }): Promise<{ _id: string }[]> {
        this.lookups.groups++
        if (this.groupsFail) throw new Error('groups are down')

        return (this.groups.get(`${params.organizationId}:${params.actor.userId}`) ?? []).map(_id => ({ _id }))
    }

    async getIntegrationAccessToken (params: { id?: string, service?: string, actor?: any }): Promise<{ accessToken: string }> {
        const key = params.id ? `id:${params.id}` : `service:${params.service}:${params.actor?.userId}`
        this.lookups.tokens.push(key)

        const token = this.tokens.get(key) ?? 'missing'

        if (token === 'missing') throw Object.assign(new Error('not connected'), { statusCode: 404 })
        if (token === 'revoked') throw Object.assign(new Error('revoked'), { statusCode: 409 })

        return { accessToken: token }
    }
}

export const fakeNano = new FakeNanosaas()
