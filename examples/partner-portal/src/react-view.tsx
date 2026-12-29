/**
 * The same photo button in React, with the npm package instead of `v1.js`. It runs in the browser: the server bundles
 * this file (see `server.ts`).
 */
import { Snap4ID } from '@snap4id-sdk/web-embed/react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
// @ts-expect-error plain JavaScript, shared with the pages without React
import * as portal from '../public/events.js';

interface Props {
  partnerId: string;
  /** Only for testing: by itself the npm package uses https://snap4.id. */
  origin: string;
  unlockUrl: string | undefined;
  jobId: string | undefined;
  label: string;
}

function PhotoButton({ jobId: unfinished, unlockUrl, ...props }: Props) {
  const [jobId, setJobId] = useState(unfinished);
  return (
    <Snap4ID
      {...props}
      {...(unlockUrl && { unlockUrl })}
      {...(jobId && { jobId })}
      onJobCreated={(event) => {
        setJobId(event.jobId);
        void portal.jobCreated(event);
      }}
      onCompleted={(event) => {
        setJobId(undefined);
        void portal.completed(event);
      }}
      onError={(event) => {
        if (portal.isDeadJob(event.code)) setJobId(undefined);
        void portal.failed(event);
      }}
      onClose={() => void portal.refresh()}
    />
  );
}

const element = document.getElementById('react-photo')!;
const { partner, origin, unlockUrl, jobId, label } = element.dataset;
createRoot(element).render(
  <PhotoButton partnerId={partner!} origin={origin!} unlockUrl={unlockUrl} jobId={jobId} label={label!} />,
);
