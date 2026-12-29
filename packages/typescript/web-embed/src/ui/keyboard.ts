/**
 * A phone's on-screen keyboard covers the lower part of a full-screen dialog without making it smaller (iOS always,
 * Android by default), and the page in the iframe cannot see that. So the dialog is fitted to the visible part, and the
 * page lays itself out again in what is left. Returns the function that stops it.
 */
export function fitAboveKeyboard(window: Window, dialog: HTMLElement): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const fit = () => {
    // Pinch zoom also shrinks the visible part; that must not resize anything.
    const covered =
      window.matchMedia('(max-width: 639.98px)').matches &&
      viewport.scale < 1.01 &&
      window.innerHeight - viewport.height > 100;
    const { style } = dialog;
    style.height = covered ? `${viewport.height}px` : '';
    style.top = covered ? `${viewport.offsetTop}px` : '';
    style.bottom = covered ? 'auto' : '';
    style.paddingBottom = covered ? '0' : '';
  };
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
  fit();
  return () => {
    viewport.removeEventListener('resize', fit);
    viewport.removeEventListener('scroll', fit);
  };
}
