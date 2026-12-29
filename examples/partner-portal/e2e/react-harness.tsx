/**
 * The React component used in ways the portal's own React view does not use it: a `consent` prop that changes, a
 * `jobId` prop that follows the events in the inline view, and two buttons on one page.
 */
import { Snap4ID } from '@snap4id-sdk/web-embed/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

export interface ConsentWindow {
  /** Changes the prop from the test: the open window is modal, so nothing on the page behind can be clicked. */
  setStatistics(statistics: boolean): void;
}

const PARTNER = { partnerId: 'test-web-partner', unlockUrl: '/api/photo/unlock' };

/** The portal's part of `onJobCreated`: its unlock endpoint only serves jobs it knows. */
const report = (jobId: string) =>
  void fetch('/api/photo/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Snap4ID-Embed': '1' },
    body: JSON.stringify({ jobId }),
  });

function Consent({ origin, display }: { origin: string; display: 'modal' | 'inline' }) {
  const [statistics, setStatistics] = useState(false);
  useEffect(() => {
    (window as unknown as ConsentWindow).setStatistics = setStatistics;
  }, []);
  return <Snap4ID {...PARTNER} origin={origin} display={display} consent={{ statistics }} label="Take photo" />;
}

/** What the docs tell a site to do: save the id from `onJobCreated`, clear it in `onCompleted`. */
function SavedJob({ origin }: { origin: string }) {
  const [jobId, setJobId] = useState<string>();
  return (
    <>
      <p id="saved">{jobId ?? 'nothing saved'}</p>
      <Snap4ID
        {...PARTNER}
        origin={origin}
        display="inline"
        {...(jobId && { jobId })}
        onJobCreated={(event) => {
          setJobId(event.jobId);
          report(event.jobId);
        }}
        onCompleted={() => setJobId(undefined)}
      />
    </>
  );
}

/** Two photos on one page, say of two children. */
function TwoButtons({ origin }: { origin: string }) {
  return (
    <>
      {['First photo', 'Second photo'].map((label) => (
        <Snap4ID key={label} {...PARTNER} origin={origin} label={label} onJobCreated={(event) => report(event.jobId)} />
      ))}
    </>
  );
}

const element = document.getElementById('harness')!;
const origin = element.dataset.origin!;
const page = element.dataset.page;
createRoot(element).render(
  page === 'saved-job' ? (
    <SavedJob origin={origin} />
  ) : page === 'two-buttons' ? (
    <TwoButtons origin={origin} />
  ) : (
    <Consent origin={origin} display={page === 'inline' ? 'inline' : 'modal'} />
  ),
);
