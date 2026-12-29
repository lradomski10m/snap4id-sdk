/** What the page does the same way in a host app and on a website. */
import {
  parseHostCopy,
  statisticsAllowed,
  type Artifact,
  type Consent,
  type HostCopy,
  type HostTheme,
} from '@snap4id-sdk/embed-protocol';

export const JobStatus = { created: 'created', processed: 'processed', payment: 'payment', paid: 'paid' } as const;
export const MAIN_ARTIFACT_CODE = 'photo-main';
export const DEFAULT_POLL_MS = 500;
export const DEFAULT_POLL_ATTEMPTS = 120;

export interface PageOptions {
  window: object;
  document: Document;
  fetch: typeof fetch;
  pathname: string;
  search: string;
  pollMs?: number;
  pollAttempts?: number;
}

export interface JobView {
  jobId: string;
  partnerId?: string;
  surface?: string;
  status: string;
  orderCode: string;
  expiresAt?: string;
  artifacts: Partial<Artifact>[];
  payment?: unknown;
}

export type ApiBody = Record<string, unknown>;

/** The error code of an API error body: `{ error: { code } }` (or a bare string). */
export function errorCodeOf(body: ApiBody): string | undefined {
  const error = body.error;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') return (error as { code?: string }).code;
  return undefined;
}

export function createApi(fetchFn: typeof fetch) {
  return async (path: string, init?: { method: string; body?: unknown; headers?: Record<string, string> }) => {
    const response = await fetchFn(path, {
      method: init?.method ?? 'GET',
      headers: { 'content-type': 'application/json', ...init?.headers },
      ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const body = (await response.json().catch(() => ({}))) as ApiBody;
    return { status: response.status, ok: response.ok, body };
  };
}
export type Api = ReturnType<typeof createApi>;

interface LaunchRoute {
  partnerId: string;
  jobId?: string;
}

const EMBED_PATH = /^\/embed\/([\w-]+)(?:\/job\/([\w-]+))?\/?$/;

export function parseLaunchRoute(pathname: string): LaunchRoute {
  const match = EMBED_PATH.exec(pathname);
  if (!match) return { partnerId: 'unknown' };
  return { partnerId: match[1] as string, ...(match[2] ? { jobId: match[2] } : {}) };
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The deliverables, only once every one has a link and the job's expiry; polls the job until then. */
export async function waitForLinks(
  api: Api,
  first: JobView,
  pollMs: number,
  pollAttempts: number,
): Promise<Artifact[] | null> {
  let job = first;
  for (let attempt = 0; attempt < pollAttempts; attempt++) {
    const list = job.artifacts ?? [];
    const expiresAt = job.expiresAt;
    const complete =
      list.length > 0 && list.every((a) => a.url && a.expiresAt && (!expiresAt || a.expiresAt === expiresAt));
    if (complete) return list as Artifact[];
    await sleep(pollMs);
    const response = await api(`/api/jobs/${first.jobId}`);
    if (!response.ok) return null;
    job = response.body as unknown as JobView;
  }
  return null;
}

/**
 * Echo of the host overrides for the test host flows: the theme keys with their values and the copy ids
 * the real page would accept, with their texts (as text). The fake page applies neither.
 */
export function hostOverridesText(hello: { theme?: HostTheme | undefined; copy?: HostCopy | undefined }): string {
  const theme = Object.entries(hello.theme ?? {}).map(([key, value]) => `${key}=${value}`);
  const { copy, issues } = parseHostCopy(hello.copy);
  const texts = Object.entries(copy).map(
    ([id, locales]) =>
      `${id}: ${Object.entries(locales ?? {})
        .map(([l, t]) => `${l} "${t}"`)
        .join(', ')}`,
  );
  return [
    `Host theme: ${theme.length > 0 ? theme.join(', ') : 'none'}`,
    `Host copy: ${texts.length > 0 ? texts.join('; ') : 'none'}`,
    ...(issues.length > 0 ? [`dropped: ${issues.map((i) => `${i.id ?? 'copy'} ${i.code}`).join(', ')}`] : []),
  ].join(' · ');
}

/** Statistics shown on only when the host explicitly granted it; marketing is always off in embed mode. */
export function consentText(consent?: Consent): string {
  return `Consent: statistics ${statisticsAllowed(consent) ? 'on' : 'off'}, marketing off`;
}
