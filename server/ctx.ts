import type { PersonId } from './people.ts';
export type Actor =
  | { kind: 'person'; person: PersonId }
  | { kind: 'agent'; taskId: string; person: PersonId }   // person = task owner
  | { kind: 'system' };
/** `via`: the task whose agent made the request (tools.ts), also in single-user mode where the actor is 'system'; only for
 *  activity rows (activity.ts), never for rights. */
export type Ctx = { person: PersonId | null; actor: Actor; via?: string }; // person null = single-user mode
export const LOCAL_CTX: Ctx = { person: null, actor: { kind: 'system' } };
