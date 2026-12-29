/**
 * Constructable style sheets only: they work under `style-src 'self'`, where a `<style>` element or a `style` attribute
 * would be refused. The light-DOM rules use `:where`, which has no specificity, so any rule of the portal wins.
 */
const COMMON = `
:where(.snap4id-button){box-sizing:border-box;min-height:44px;padding:10px 20px;border:0;border-radius:8px;background:#2563eb;color:#fff;font:600 16px/1.4 system-ui,sans-serif;cursor:pointer}
:where(.snap4id-plain){background:transparent;color:inherit;box-shadow:inset 0 0 0 1px currentColor}
:where(.snap4id-button:focus-visible){outline:2px solid #60a5fa;outline-offset:2px}
:where(.snap4id-panel){box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:32px 24px;text-align:center}
:where(.snap4id-panel>p){margin:0;max-width:32em}
`;

/** For the portal's own tree: the start button, and the inline iframe and panel. */
export const PAGE_CSS = `${COMMON}
:where([data-snap4id-inline]>iframe){display:block;width:100%;height:720px;min-height:600px;border:0}
`;

/**
 * For the modal's shadow root. `!important` in `:host` beats even the portal's `!important`. The phone width is `100vw`:
 * on a portal that is wider than the screen, `100%` would be that wider width, with Close beyond the edge.
 */
export const MODAL_CSS = `${COMMON}
:host{all:initial!important;display:contents!important}
dialog{box-sizing:border-box;position:fixed;inset:0;margin:auto;padding:0;border:0;border-radius:12px;width:min(960px,100vw - 48px);height:min(900px,100vh - 48px);height:min(900px,100dvh - 48px);max-width:none;max-height:none;overflow:hidden;overscroll-behavior:contain;background:#0f172a;color:#f8fafc;font:16px/1.4 system-ui,sans-serif}
dialog[open]{display:flex;flex-direction:column}
dialog::backdrop{background:rgba(2,6,23,.75)}
.bar{display:flex;flex:none;align-items:center;justify-content:space-between;gap:8px;padding:4px 4px 4px 16px;border-bottom:1px solid #334155;touch-action:none}
h2{margin:0;font-size:16px;font-weight:600;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.bar button{flex:none;width:44px;height:44px;padding:0;border:0;border-radius:8px;background:none;color:inherit;font:28px/1 system-ui,sans-serif;cursor:pointer}
.bar button:focus-visible{outline:2px solid #60a5fa;outline-offset:-2px}
.body{display:flex;flex:1;flex-direction:column;min-height:0}
iframe{display:block;flex:1;width:100%;min-height:0;border:0}
.snap4id-panel{flex:1;overflow:auto}
@media (max-width:639.98px){dialog{margin:0;width:100vw;height:100vh;height:100dvh;border-radius:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}}
`;

const sheets = new WeakMap<Document, Map<string, CSSStyleSheet>>();

/** Adds the sheet to the tree once. Does nothing in a browser without constructable sheets (below the floor). */
export function adopt(root: Node, css: string): void {
  const tree = ('adoptedStyleSheets' in root ? root : root.ownerDocument) as Document | ShadowRoot;
  const document = (tree.ownerDocument ?? tree) as Document;
  try {
    let own = sheets.get(document);
    if (!own) sheets.set(document, (own = new Map()));
    let sheet = own.get(css);
    if (!sheet) {
      sheet = new (document.defaultView as Window & typeof globalThis).CSSStyleSheet();
      sheet.replaceSync(css);
      own.set(css, sheet);
    }
    if (!tree.adoptedStyleSheets.includes(sheet)) tree.adoptedStyleSheets = [...tree.adoptedStyleSheets, sheet];
  } catch {
    // The only thing such a browser shows is the "too old" panel, which is readable without styles.
  }
}
