import { IntegrationServiceSource, ServiceDefinition } from 'nanosaas/integrations'
import { GenericOAuthProvider, OAuthProviderSource } from 'nanosaas/oauth'
import { ConnectorAuth } from './entities'
import { ConnectorRepository } from './repositories'

export const CONNECTOR_KIND = 'connector'

const definitionOf = (service: string): ServiceDefinition => ({ service, kind: CONNECTOR_KIND, provider: service })

export const connectorServices = (repository = new ConnectorRepository()): IntegrationServiceSource => ({
    async find (service: string) {
        return await repository.findForIntegration({ service }) ? definitionOf(service) : undefined
    },
    async list () {
        return (await repository.listServices()).map(definitionOf)
    },
})

export const connectorProviders = (repository = new ConnectorRepository()): OAuthProviderSource => ({
    async find (provider: string, appId?: string) {
        if (!appId) return undefined

        const connector = await repository.findForIntegration({ id: appId }).catch(() => null)
        const { oauth, service } = connector ?? {}

        if (connector?.auth !== ConnectorAuth.OAUTH || !oauth?.authorizationEndpoint || !oauth.tokenEndpoint || !oauth.clientId || !oauth.clientSecret || !service || service !== provider) return undefined

        return new GenericOAuthProvider({
            provider: service,
            authorizationEndpoint: oauth.authorizationEndpoint,
            tokenEndpoint: oauth.tokenEndpoint,
            clientId: oauth.clientId,
            clientSecret: oauth.clientSecret,
            services: { [service]: { scopes: oauth.scopes ?? [], required: [] } },
            ...(oauth.authorizationParams ? { authorizationParams: oauth.authorizationParams } : {}),
            ...(oauth.userInfoEndpoint ? { userInfoEndpoint: oauth.userInfoEndpoint } : {}),
            ...(oauth.scopeParameter ? { scopeParameter: oauth.scopeParameter } : {}),
            ...(oauth.codeTokenPath ? { codeTokenPath: oauth.codeTokenPath } : {}),
            ...(oauth.claims ? { claims: oauth.claims } : {}),
        })
    },
})
