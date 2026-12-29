/** Once per run: what the fake page serves, the website script included, built as a partner would get it. */
import { execFileSync } from 'node:child_process';
import { FAKE_PAGE_DIR } from './stack';

export default function build(): void {
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: FAKE_PAGE_DIR, stdio: 'inherit' });
}
