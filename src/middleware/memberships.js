import { getFromIdentity } from './users.js';

export class MembershipCheckUnavailableError extends Error {}

const MAX_ENTRIES = 10_000;

export const createMembershipChecker = ({ ttlMs, ...identity }) => {
  const cache = new Map();

  // The user is known by now, so a 404 means a missing endpoint, not "no member": unavailable
  const lookup = async (userId, tenantId, requestId) => {
    const body = await getFromIdentity(identity, `/v1/internal/memberships/check?${new URLSearchParams({ userId, tenantId })}`,
      requestId, MembershipCheckUnavailableError);
    if (typeof body?.active !== 'boolean') throw new MembershipCheckUnavailableError('identity answered without "active"');
    return body.active;
  };

  return {
    async isMember(userId, tenantId, requestId) {
      const key = `${userId}:${tenantId}`;
      const hit = cache.get(key);
      if (hit && hit.expiresAt > Date.now()) return hit.active;
      const active = await lookup(userId, tenantId, requestId);
      if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
      cache.set(key, { active, expiresAt: Date.now() + ttlMs });
      return active;
    },
  };
};
