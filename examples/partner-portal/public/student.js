// The portal's own side of the integration on the student's page, without React. The Snap4ID script (`v1.js`) does the
// rest.
import * as portal from './events.js';

const widget = document.querySelector('[data-snap4id], #open-photo');

// Opening again, also after a reload of this page, continues the unfinished photo.
function jobCreated(detail) {
  widget.dataset.jobId = detail.jobId;
  return portal.jobCreated(detail);
}
function completed(detail) {
  delete widget.dataset.jobId;
  return portal.completed(detail);
}
function failed(detail) {
  if (portal.isDeadJob(detail.code)) delete widget.dataset.jobId;
  return portal.failed(detail);
}

// HTML setup: the script fires DOM events on the element.
document.addEventListener('snap4id:job-created', (event) => jobCreated(event.detail));
document.addEventListener('snap4id:completed', (event) => completed(event.detail));
document.addEventListener('snap4id:error', (event) => failed(event.detail));
document.addEventListener('snap4id:close', () => portal.refresh());

// JavaScript API: the same, with callbacks.
document.getElementById('open-photo')?.addEventListener('click', () => {
  const { partner, unlockUrl, jobId } = widget.dataset;
  window.Snap4ID?.open({
    partnerId: partner,
    ...(unlockUrl && { unlockUrl }),
    ...(jobId && { jobId }),
    onJobCreated: jobCreated,
    onCompleted: completed,
    onError: failed,
    onClose: portal.refresh,
  });
});
