/**
 * `GET /api/v1/partner/jobs/{id}`: the partner's view of a job. Pure; signing and
 * routing stay in `app.ts`. A missing job and another partner's job are the same `undefined` (no existence oracle).
 */
import type { PartnerJob } from '@snap4id-sdk/partner-api';
import { JobStatus, type ArtifactDef, type StoredJob } from './jobs';

const extensionOf = (filename: string): string => {
  const dot = filename.lastIndexOf('.');
  return dot < 0 ? '' : filename.slice(dot);
};

/** `snap4id-{order_code}-{code}{ext}`, the contract's partner-facing artifact filename. */
export const partnerFilename = (job: StoredJob, artifact: ArtifactDef): string =>
  `snap4id-${job.orderCode}-${artifact.code}${extensionOf(artifact.filename)}`;

/**
 * The `PartnerJob` of `job` for `partnerId`. Artifacts only when paid: each deliverable with its link (`fileUrl`, the
 * fake page's own signed file link) and the job's `expires_at`.
 */
export function partnerJobOf(
  job: StoredJob | undefined,
  partnerId: string,
  fileUrl: (job: StoredJob, artifact: ArtifactDef) => string,
): PartnerJob | undefined {
  if (!job || job.partnerId !== partnerId) return undefined;
  const base = { job_id: job.jobId, status: job.status, order_code: job.orderCode };
  if (job.status !== JobStatus.paid) return { ...base, paid: false };
  return {
    ...base,
    paid: true,
    artifacts: job.artifacts.map((artifact) => ({
      code: artifact.code,
      title: artifact.title,
      mime_type: artifact.mimeType,
      filename: partnerFilename(job, artifact),
      url: fileUrl(job, artifact),
      expires_at: job.expiresAt,
    })),
  };
}
