import { Actor, ActorLike } from 'nanosaas/common'
import { profileOf } from 'nanosaas/users'

export async function withProfile (actor: ActorLike): Promise<ActorLike> {
	if (actor.profile) return actor

	return Actor.from(actor).withProfile(await profileOf(actor))
}
