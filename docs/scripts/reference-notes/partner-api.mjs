// Partner API pages (read by generate-reference.mjs): the sidebar tags and the code samples shown beside each
// operation (`x-codeSamples` in the public OpenAPI copy). Every operation needs a tag; a sample for an unknown
// operation fails the generator.

export const TAGS = [
  {
    name: 'Jobs',
    description:
      'Unlock a job after your backend verified the store purchase or, on your website, gave a grant; read a job and its files.',
    operations: ['unlockJob', 'getJob'],
  },
  {
    // starlight-openapi lists the `job.paid` webhook in its own "Webhooks" group; this tag holds the keys endpoint.
    name: 'Webhook keys',
    description: 'The public keys that verify the signed `job.paid` event sent to your webhook URL.',
    operations: ['getWebhookKeys', 'jobPaidWebhook'],
  },
];

const client = `import { createPartnerClient } from '@snap4id-sdk/partner-api';

const snap4id = createPartnerClient({
  baseUrl: 'https://snap4.id',
  partnerId: 'your-partner-id',
  keyId: process.env.SNAP4ID_KEY_ID,
  privateKey: process.env.SNAP4ID_PARTNER_KEY_PEM, // Ed25519 PKCS#8 PEM
});`;

const signedCurl = (
  method,
  path,
  body,
) => `# Signed with your Ed25519 key: build the canonical string and the five headers as described
# in the overview (or use @snap4id-sdk/partner-api, which does it for you).
curl -X ${method} 'https://snap4.id${path}' \\
  -H 'x-partner-id: your-partner-id' \\
  -H 'x-key-id: <your key id>' \\
  -H 'x-timestamp: <unix epoch ms>' \\
  -H 'x-request-id: <fresh UUID v4>' \\
  -H 'x-signature: <base64 Ed25519 signature>'${body ? ` \\\n  -H 'content-type: application/json' \\\n  --data '${body}'` : ''}`;

export const CODE_SAMPLES = {
  unlockJob: [
    {
      lang: 'ts',
      label: 'Node (partner-api)',
      source: `${client}

const { order_code } = await snap4id.unlock('eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42', {
  payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
  platform: 'ios',
  product_id: 'pl.example.app.idphoto',
  transaction_id: '2000000000000001',
  environment: 'production',
  price: { amount_minor: 1999, currency: 'PLN' },
  price_source: 'store',
});`,
    },
    {
      lang: 'sh',
      label: 'curl',
      source: signedCurl(
        'POST',
        '/api/v1/partner/jobs/eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42/unlock',
        '{"payment_ref":"3b241101-e2bb-4255-8caf-4136c566a962","platform":"ios","product_id":"pl.example.app.idphoto","transaction_id":"2000000000000001","environment":"production"}',
      ),
    },
  ],
  getJob: [
    {
      lang: 'ts',
      label: 'Node (partner-api)',
      source: `${client}

const job = await snap4id.getJob('eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42');
if (job.paid) for (const file of job.artifacts ?? []) await copy(file.url, file.filename);`,
    },
    {
      lang: 'sh',
      label: 'curl',
      source: signedCurl('GET', '/api/v1/partner/jobs/eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42'),
    },
  ],
  getWebhookKeys: [
    {
      lang: 'ts',
      label: 'Node (partner-api)',
      source: `import { createWebhookVerifier } from '@snap4id-sdk/partner-api';

// Fetches and caches these keys for you (an unknown key id refetches once).
const verifier = createWebhookVerifier({ keysUrl: 'https://snap4.id/api/v1/partner/webhook-keys' });`,
    },
    { lang: 'sh', label: 'curl', source: `curl 'https://snap4.id/api/v1/partner/webhook-keys'` },
  ],
  jobPaidWebhook: [
    {
      lang: 'ts',
      label: 'Node (express)',
      source: `app.post('/webhooks/snap4id', express.raw({ type: '*/*' }), async (req, res) => {
  const result = await snap4id.verifyWebhook({ headers: req.headers, rawBody: req.body });
  if (!result.ok) return res.status(result.reason === 'keys_unavailable' ? 503 : 401).end(); // never 410 here
  if (await alreadyProcessed(result.event.event_id)) return res.status(200).end();
  await markPaid(result.event.job_id, result.event.payment_ref);
  res.status(200).end();
});`,
    },
  ],
};
