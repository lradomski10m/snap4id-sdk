// What the built files must keep to (spec 4.3). Each check returns the problems it found.
import { gzipSync } from 'node:zlib';
import { relative, resolve, sep } from 'node:path';

/** Compressed sizes, in bytes: the script a partner's page loads, and what the React entry adds to the npm one. */
export const SIZE_LIMITS = { script: 12_000, react: 1_500 };

export const gzipSize = (code) => gzipSync(code, { level: 9 }).length;

export function checkSize(file, code, limit) {
  const size = gzipSize(code);
  return size > limit ? [`${file} is ${size} bytes gzip, over the limit of ${limit}`] : [];
}

/** No third-party code: every bundled file is one of our own two packages'. `inputs` = esbuild's metafile. */
export function checkInputs(file, inputs, cwd, roots) {
  return inputs
    .map((input) => resolve(cwd, input))
    .filter((path) => !roots.some((root) => path.startsWith(root + sep)) || path.split(sep).includes('node_modules'))
    .map((path) => `${file} bundles code from outside the two packages: ${relative(cwd, path)}`);
}

/** No address but those in `allowed`, and no Snap4ID host under any other name. */
export function checkHosts(file, code, allowed) {
  const found = code.match(
    /\b(?:https?|wss?):\/\/[^\s'"`)\\]*|[\w.-]*snap4[\w-]*(?:\.[\w-]+)*\.(?:id|pl|com|app|dev)\b/gi,
  );
  return [...new Set(found ?? [])]
    .filter((address) => !allowed.includes(address))
    .map((address) => `${file} names ${address}`);
}

/** A partner's type check needs nothing but the package itself (and React for `/react`): no Zod, no protocol package. */
export function checkTypes(file, code) {
  const specifiers = [...code.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|types=)['"]([^'"]+)['"]/g)];
  const problems = specifiers
    .map(([, specifier]) => specifier)
    .filter((specifier) => specifier !== 'react' && specifier !== './index.js')
    .map((specifier) => `${file} refers to ${specifier}`);
  return /\bzod\b|\bz\.infer\b|\bZod[A-Z]/.test(code) ? [...problems, `${file} refers to Zod`] : problems;
}
