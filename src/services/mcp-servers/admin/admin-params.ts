import { BaseUseCaseParams } from 'nanosaas/common'
import { ScopeUser } from 'nanosaas/db'

export interface AdminParams extends Omit<BaseUseCaseParams, 'actor'> {
    actor?: ScopeUser
}
