/** The last unfinished job per element or `open` target: in memory only, because school computers are shared. */
import type { ResumeKey } from './internal';

const byObject = new WeakMap<object, string>();
const byName = new Map<string, string>();
const jobs = (key: ResumeKey) => (typeof key === 'string' ? byName : byObject) as Map<ResumeKey, string>;

export const recall = (key: ResumeKey): string | undefined => jobs(key).get(key);

/** No job = forget. */
export function remember(key: ResumeKey, jobId: string | undefined): void {
  if (jobId) jobs(key).set(key, jobId);
  else jobs(key).delete(key);
}

/** Jobs that the page has given up: opening them again, also by an explicit id, leads nowhere. */
const dead = new Set<string>();
export const isDead = (jobId: string): boolean => dead.has(jobId);
export const markDead = (jobId: string): void => void dead.add(jobId);

const scopedKeys = new WeakMap<object, Record<string, object>>();

/** The key of `open`: the partner plus its unlock address, for each `scope` (owner or `unlock` function) apart. */
export function openKey(partnerId: string, unlockUrl: string | undefined, scope: object | undefined): ResumeKey {
  const name = `${partnerId} ${unlockUrl ?? ''}`;
  if (!scope) return name;
  const keys = scopedKeys.get(scope) ?? {};
  scopedKeys.set(scope, keys);
  return (keys[name] ??= {});
}
