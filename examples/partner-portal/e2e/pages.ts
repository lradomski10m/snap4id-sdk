/**
 * Pages the portal itself has no reason to have, served by the test proxy:
 *
 * - `bare`: an embedding page without the portal's protective headers;
 * - `sandboxed`: the same in a CSP sandbox, so its origin is `null`;
 * - `framing-bare`, `framing-student`: another site putting one of the portal's pages in a frame;
 * - `react-…`: `react-harness.tsx`.
 *
 * Served rather than faked with `page.route`: a browser counts a faked page as public and keeps it from `localhost`.
 */
interface Origins {
  snap4id: string;
  portal: string;
}

const HTML = { 'content-type': 'text/html; charset=utf-8' };

const document = (body: string, lang = 'en') =>
  `<!doctype html><html lang="${lang}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>test</title>${body}`;

export function testPage(path: string, { snap4id, portal }: Origins, reactHarness: string) {
  const widget = `<div data-snap4id="test-web-partner" data-unlock-url="/api/photo/unlock"></div>
<script src="${snap4id}/web-embed/v1.js" async></script>`;
  const frame = (src: string) =>
    `<iframe src="${src}" title="framed" width="900" height="900" allow="camera"></iframe>`;
  // In Polish, as the portal is, so that the window's own texts are the same in every test.
  const harness = (name: string) =>
    document(
      `<div id="harness" data-origin="${snap4id}" data-page="${name}"></div>\n<script src="/__e2e/react.js"></script>`,
      'pl',
    );
  switch (path) {
    case '/__e2e/bare':
      return { headers: HTML, body: document(widget) };
    case '/__e2e/sandboxed':
      return { headers: { ...HTML, 'content-security-policy': 'sandbox allow-scripts' }, body: document(widget) };
    case '/__e2e/framing-bare':
      return { headers: HTML, body: document(frame(`${portal}/__e2e/bare`)) };
    case '/__e2e/framing-student':
      return { headers: HTML, body: document(frame(`${portal}/`)) };
    case '/__e2e/react-modal':
      return { headers: HTML, body: harness('modal') };
    case '/__e2e/react-inline':
      return { headers: HTML, body: harness('inline') };
    case '/__e2e/react-saved-job':
      return { headers: HTML, body: harness('saved-job') };
    case '/__e2e/react-two-buttons':
      return { headers: HTML, body: harness('two-buttons') };
    case '/__e2e/react.js':
      return { headers: { 'content-type': 'text/javascript; charset=utf-8' }, body: reactHarness };
    default:
      return undefined;
  }
}
