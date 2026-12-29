/** Stops the portal's page from scrolling; the returned function puts the styles and, if told, the position back. */
export function lockScroll(document: Document): (position: boolean) => void {
  const window = document.defaultView as Window;
  const { scrollX, scrollY } = window;
  const { body, documentElement } = document;
  const locked = [documentElement];
  // Some portals scroll `<body>` instead of the page.
  if (body && body.scrollHeight > body.clientHeight && /auto|scroll/.test(window.getComputedStyle(body).overflowY)) {
    locked.push(body);
  }
  const restore = locked.map((element) => {
    const { style } = element;
    const had = element.hasAttribute('style');
    const before = ['overflow-x', 'overflow-y'].map(
      (name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)] as const,
    );
    style.setProperty('overflow', 'hidden', 'important');
    return () => {
      style.removeProperty('overflow');
      for (const [name, value, priority] of before) if (value) style.setProperty(name, value, priority);
      // `hasAttribute` first: Chromium writes the attribute lazily, and removing it unwritten leaves `style=""`.
      if (!had && !style.length && element.hasAttribute('style')) element.removeAttribute('style');
    };
  });
  return (position) => {
    for (const undo of restore) undo();
    // `instant`: the portal may scroll smoothly by default.
    if (position && (window.scrollX !== scrollX || window.scrollY !== scrollY)) {
      window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
    }
  };
}
