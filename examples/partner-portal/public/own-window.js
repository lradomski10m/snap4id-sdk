// Snap4ID inside the portal's own window: the school's `<dialog>`, header and close button. `Snap4ID.mount` shows the
// page in the dialog, and the portal looks after everything around it.
import * as portal from './events.js';

const button = document.getElementById('open-photo');
const dialog = document.getElementById('photo-dialog');
const { partner, unlockUrl } = button.dataset;

// The unfinished photo. `destroy()` forgets it, so the portal remembers it and opens it again.
let jobId = button.dataset.jobId;
let snap4id;

button.addEventListener('click', () => {
  if (!window.Snap4ID) return; // the script is still loading
  dialog.showModal(); // first, so that Snap4ID has its size from the start
  snap4id = window.Snap4ID.mount(document.getElementById('photo'), {
    partnerId: partner,
    ...(unlockUrl && { unlockUrl }),
    ...(jobId && { jobId }),
    onJobCreated: (detail) => {
      jobId = detail.jobId;
      void portal.jobCreated(detail);
    },
    onCompleted: (detail) => {
      jobId = undefined;
      void portal.completed(detail);
    },
    onError: (detail) => {
      if (portal.isDeadJob(detail.code)) jobId = undefined;
      void portal.failed(detail);
    },
    // The user pressed "back" on the Snap4ID page.
    onClose: () => dialog.close(),
  });
});

document.getElementById('close-photo').addEventListener('click', () => dialog.close());

// However the dialog closed (its button, Esc, or the page): remove the iframe, which also stops the camera.
dialog.addEventListener('close', () => {
  snap4id?.destroy();
  snap4id = undefined;
  button.focus(); // Safari does not focus a button on click, so the dialog can't bring the focus back by itself
  void portal.refresh();
});
