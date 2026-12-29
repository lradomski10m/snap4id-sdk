// What the portal does when Snap4ID reports something, whichever way it is on the page. Nothing here decides that a
// photo is paid: the server asks Snap4ID.

const HEADERS = { 'Content-Type': 'application/json', 'X-Snap4ID-Embed': '1' };
/** After these the job can't be continued. */
const DEAD_JOB = ['job_not_found', 'processing_failed'];

export const isDeadJob = (code) => DEAD_JOB.includes(code);

/** Tells our server about the job; tries again when the server or Snap4ID is briefly away. */
async function reportJob(body, attempts = 3) {
  const request = { method: 'POST', headers: HEADERS, body: JSON.stringify(body) };
  const response = await fetch('/api/photo/jobs', request).catch(() => null);
  if ((!response || response.status >= 500) && attempts > 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await reportJob(body, attempts - 1);
  }
}

export async function refresh() {
  const photoStatus = document.getElementById('photo-status');
  const response = await fetch('/student/photo', { redirect: 'error' }).catch(() => null);
  if (!response?.ok) return;
  const html = await response.text();
  // Our own server's escaped HTML. Only touched when changed, so that focus stays where it is.
  if (html !== photoStatus.dataset.html) {
    photoStatus.innerHTML = html;
    photoStatus.dataset.html = html;
  }
}

export function jobCreated({ jobId }) {
  return reportJob({ jobId });
}

export async function completed({ jobId }) {
  await reportJob({ jobId });
  await refresh();
}

export async function failed({ code, jobId }) {
  if (jobId && isDeadJob(code)) await reportJob({ jobId, gone: true });
}

// The office may approve, and the webhook may arrive, at any time.
setInterval(refresh, 5000);
