// Offline support: read-through caching for GET requests and a durable
// mutation queue for writes that get flushed automatically when connectivity
// returns. Values are stored as JSON strings (the storage helper double-wraps,
// so we serialize/parse manually here to match the rest of the app).
import NetInfo from '@react-native-community/netinfo';

import { storage } from '@/src/utils/storage';

const QUEUE_KEY = 'offline_mutation_queue_v1';

export interface QueuedMutation {
  id: string;
  url: string;
  method: string;
  body: any;
  email: string;
  label: string; // human-readable description for UI/logs
  createdAt: number;
}

export async function getIsOnline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    // Treat unknown reachability as online to avoid false negatives.
    return state.isConnected !== false && state.isInternetReachable !== false;
  } catch {
    return true;
  }
}

/**
 * Fetch JSON from the network and cache it. If the network fails, fall back to
 * the last cached copy. Returns the data plus whether it came from the cache.
 */
export async function cachedGet<T = any>(
  url: string,
  headers: Record<string, string>,
  cacheKey: string,
): Promise<{ data: T; fromCache: boolean }> {
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as T;
    await storage.setItem(`cache_${cacheKey}`, JSON.stringify({ ts: Date.now(), data }));
    return { data, fromCache: false };
  } catch (err) {
    const raw = await storage.getItem(`cache_${cacheKey}`, '');
    if (raw) {
      try {
        const parsed = JSON.parse(raw as string);
        return { data: parsed.data as T, fromCache: true };
      } catch {
        // ignore parse error and rethrow original
      }
    }
    throw err;
  }
}

async function readQueue(): Promise<QueuedMutation[]> {
  const raw = await storage.getItem(QUEUE_KEY, '');
  if (!raw) return [];
  try {
    return JSON.parse(raw as string) as QueuedMutation[];
  } catch {
    return [];
  }
}

async function writeQueue(queue: QueuedMutation[]): Promise<void> {
  await storage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export async function getPendingCount(): Promise<number> {
  return (await readQueue()).length;
}

async function enqueue(m: Omit<QueuedMutation, 'id' | 'createdAt'>): Promise<void> {
  const queue = await readQueue();
  queue.push({
    ...m,
    id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
    createdAt: Date.now(),
  });
  await writeQueue(queue);
}

/**
 * Perform a write. When online it sends immediately; when offline (or the
 * network request throws) it is queued and will be retried automatically.
 * Returns { ok, queued }. `ok` is true when the change was either sent OR
 * safely queued, so the UI can update optimistically.
 */
export async function queuedMutate(
  url: string,
  method: string,
  body: any,
  email: string,
  label: string,
): Promise<{ ok: boolean; queued: boolean }> {
  const online = await getIsOnline();
  if (online) {
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', authorization: email },
        body: JSON.stringify(body),
      });
      if (res.ok) return { ok: true, queued: false };
      // Server rejected (4xx/5xx): don't silently queue bad requests.
      return { ok: false, queued: false };
    } catch {
      // Network error mid-flight -> queue it.
      await enqueue({ url, method, body, email, label });
      return { ok: true, queued: true };
    }
  }
  await enqueue({ url, method, body, email, label });
  return { ok: true, queued: true };
}

/**
 * Try to send every queued mutation. Successfully-sent items are removed;
 * failures stay in the queue for the next attempt. Returns the number flushed.
 */
export async function flushQueue(): Promise<number> {
  if (!(await getIsOnline())) return 0;
  const queue = await readQueue();
  if (queue.length === 0) return 0;

  const remaining: QueuedMutation[] = [];
  let flushed = 0;
  for (const m of queue) {
    try {
      const res = await fetch(m.url, {
        method: m.method,
        headers: { 'Content-Type': 'application/json', authorization: m.email },
        body: JSON.stringify(m.body),
      });
      if (res.ok) {
        flushed += 1;
      } else {
        remaining.push(m);
      }
    } catch {
      remaining.push(m);
    }
  }
  await writeQueue(remaining);
  return flushed;
}
