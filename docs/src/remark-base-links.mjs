// Pages link site-absolute (`/guides/testing/`) so they read the same in every deployment; this prefixes the
// configured `base` (e.g. a GitHub Pages project path) to those links at build time. External links, in-page anchors
// and relative links are left alone.
export function remarkBaseLinks(base) {
  const prefix = base.replace(/\/+$/, '');
  return () => (tree) => {
    if (!prefix) return;
    const visit = (node) => {
      if (
        (node.type === 'link' || node.type === 'definition') &&
        node.url.startsWith('/') &&
        !node.url.startsWith('//')
      ) {
        if (node.url !== prefix && !node.url.startsWith(prefix + '/')) node.url = prefix + node.url;
      }
      for (const child of node.children ?? []) visit(child);
    };
    visit(tree);
  };
}
