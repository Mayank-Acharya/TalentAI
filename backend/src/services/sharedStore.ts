// Pluggable distributed cache & matchmaking queue adapter.
// Automatically uses Upstash Redis REST when UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN
// are configured in env; falls back cleanly to a bounded TTL in-memory store.

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

const MAX_MEMORY_ENTRIES = 5000;
const memoryStore = new Map<string, MemoryEntry>();

function upstashConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token ? { url, token } : null;
}

export function isRedisConfigured(): boolean {
  return Boolean(upstashConfig());
}

function pruneMemoryStore() {
  const now = Date.now();
  for (const [k, v] of memoryStore.entries()) {
    if (v.expiresAt !== null && v.expiresAt <= now) {
      memoryStore.delete(k);
    }
  }
  while (memoryStore.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryStore.keys().next().value;
    if (oldestKey === undefined) break;
    memoryStore.delete(oldestKey);
  }
}

async function upstashCommand(args: Array<string | number>): Promise<any> {
  const cfg = upstashConfig();
  if (!cfg) return null;
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`Upstash Redis HTTP ${res.status}`);
  const data: any = await res.json();
  return data?.result ?? null;
}

export async function sharedGetJson<T>(key: string): Promise<T | null> {
  if (upstashConfig()) {
    try {
      const raw = await upstashCommand(['GET', key]);
      if (!raw || typeof raw !== 'string') return null;
      return JSON.parse(raw) as T;
    } catch {
      // Fall back safely to memory cache if transient network hiccup occurs
    }
  }
  const hit = memoryStore.get(key);
  if (!hit) return null;
  if (hit.expiresAt !== null && hit.expiresAt <= Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  try {
    return JSON.parse(hit.value) as T;
  } catch {
    return null;
  }
}

export async function sharedSetJson(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
  const serialized = JSON.stringify(value);
  if (upstashConfig()) {
    try {
      if (ttlSeconds && ttlSeconds > 0) {
        await upstashCommand(['SET', key, serialized, 'EX', Math.ceil(ttlSeconds)]);
      } else {
        await upstashCommand(['SET', key, serialized]);
      }
      return;
    } catch {
      // Fall back to memory
    }
  }
  pruneMemoryStore();
  memoryStore.set(key, {
    value: serialized,
    expiresAt: ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
  });
}

export async function sharedIncr(key: string, windowSeconds: number): Promise<number> {
  if (upstashConfig()) {
    try {
      const count = Number(await upstashCommand(['INCR', key]));
      if (count === 1) {
        await upstashCommand(['EXPIRE', key, Math.ceil(windowSeconds)]);
      }
      return Number.isFinite(count) ? count : 1;
    } catch {
      // Fall back to memory
    }
  }
  const now = Date.now();
  const hit = memoryStore.get(key);
  if (!hit || (hit.expiresAt !== null && hit.expiresAt <= now)) {
    pruneMemoryStore();
    memoryStore.set(key, { value: '1', expiresAt: now + windowSeconds * 1000 });
    return 1;
  }
  const next = (parseInt(hit.value, 10) || 0) + 1;
  memoryStore.set(key, { value: String(next), expiresAt: hit.expiresAt });
  return next;
}

// ── Shared Arena Matchmaking Queue Helpers ─────────────────────────────────
export interface ArenaQueueEntry {
  userId: string;
  joinedAt: number;
  mode: 'EASY' | 'MEDIUM' | 'HARD' | 'BLINDFOLD';
}

const ARENA_QUEUE_KEY = 'arena:matchmaking_queue:v1';
const QUEUE_STALE_MS = 90 * 1000;

export async function getArenaQueue(): Promise<ArenaQueueEntry[]> {
  const list = (await sharedGetJson<ArenaQueueEntry[]>(ARENA_QUEUE_KEY)) || [];
  const cutoff = Date.now() - QUEUE_STALE_MS;
  return Array.isArray(list) ? list.filter((e) => e && e.joinedAt >= cutoff) : [];
}

async function saveArenaQueue(list: ArenaQueueEntry[]): Promise<void> {
  await sharedSetJson(ARENA_QUEUE_KEY, list, 180);
}

export async function upsertArenaQueueEntry(entry: ArenaQueueEntry): Promise<ArenaQueueEntry[]> {
  const list = (await getArenaQueue()).filter((q) => q.userId !== entry.userId);
  list.push(entry);
  await saveArenaQueue(list);
  return list;
}

export async function removeArenaQueueEntry(userId: string): Promise<void> {
  const list = await getArenaQueue();
  const next = list.filter((q) => q.userId !== userId);
  if (next.length !== list.length) {
    await saveArenaQueue(next);
  }
}

export async function popArenaMatchCandidate(
  userId: string,
  preferredMode?: ArenaQueueEntry['mode']
): Promise<ArenaQueueEntry | null> {
  const list = await getArenaQueue();
  const sameModeIdx = preferredMode
    ? list.findIndex((q) => q.userId !== userId && q.mode === preferredMode)
    : -1;
  const targetIdx = sameModeIdx !== -1 ? sameModeIdx : list.findIndex((q) => q.userId !== userId);
  if (targetIdx === -1) return null;

  const candidate = list[targetIdx];
  const next = list.filter((q) => q.userId !== userId && q.userId !== candidate.userId);
  await saveArenaQueue(next);
  return candidate;
}
