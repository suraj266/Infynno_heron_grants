/** Who has which application open, shared by all API copies through Redis. */
import type { NamedRecord } from '@heron/shared';
import type { Redis } from 'ioredis';
import type { Clock } from '../../infrastructure/clock.js';

/** One page that shows an application. The same person can have more of them. */
export interface View {
  applicationId: number;
  pageId: string;
  person: NamedRecord;
}

export interface Viewers {
  /** Says that a page shows an application. Has to be repeated, or it is forgotten. */
  keep(view: View): Promise<void>;
  remove(view: View): Promise<void>;
  /** Everyone who has the application open, each person once, by name. */
  list(applicationId: number): Promise<NamedRecord[]>;
}

/**
 * Keeps the pages of each application in a sorted set, by the time until which they count. A
 * laptop that is closed, or an API copy that dies, then disappears by itself.
 */
export function createViewers(redis: Redis, clock: Clock, keepForMs: number): Viewers {
  return {
    async keep(view) {
      const now = clock().getTime();
      const key = keyOf(view.applicationId);
      await redis
        .multi()
        .zadd(key, now + keepForMs, toMember(view))
        .zremrangebyscore(key, '-inf', now)
        .pexpire(key, keepForMs)
        .exec();
    },

    async remove(view) {
      await redis.zrem(keyOf(view.applicationId), toMember(view));
    },

    async list(applicationId) {
      const now = clock().getTime();
      const members = await redis.zrangebyscore(keyOf(applicationId), now, '+inf');
      const people = new Map(members.map(toPerson).map((person) => [person.id, person]));
      return [...people.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    },
  };
}

function keyOf(applicationId: number): string {
  return `viewers:${applicationId}`;
}

function toMember({ pageId, person }: View): string {
  return JSON.stringify([pageId, person.id, person.name]);
}

function toPerson(member: string): NamedRecord {
  const [, id, name] = JSON.parse(member) as [string, number, string];
  return { id, name };
}
