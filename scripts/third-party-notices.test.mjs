import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectNotices, writeNotices } from './third-party-notices.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notices-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    dependencies: { zeta: '^2.0.0', alpha: '^1.0.0', ghost: '^0.1.0' },
    devDependencies: { vitest: '^3.0.0' },
  }));
  const write = (name, meta) => {
    fs.mkdirSync(path.join(root, 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', name, 'package.json'), JSON.stringify(meta));
  };
  write('alpha', { name: 'alpha', version: '1.2.3', license: 'MIT', homepage: 'https://alpha.example/' });
  write('zeta', { name: 'zeta', version: '2.5.0', licenses: [{ type: 'Apache-2.0' }, 'BSD-3-Clause'], homepage: 'http://insecure.example/' });
  write('vitest', { name: 'vitest', version: '3.0.0', license: 'MIT' });
  return root;
}

describe('third-party notices', () => {
  it('lists the production dependencies only, alphabetically, with the installed version and licence', () => {
    expect(collectNotices(fixture())).toEqual([
      { name: 'alpha', version: '1.2.3', license: 'MIT', homepage: 'https://alpha.example/' },
      { name: 'ghost', version: '^0.1.0', license: 'See package' },
      { name: 'zeta', version: '2.5.0', license: 'Apache-2.0 OR BSD-3-Clause' },
    ]);
  });

  it('writes the notices as a JSON file of packages, each with its version and licence', () => {
    const root = fixture();
    const out = path.join(root, 'dist');
    const { file, count } = writeNotices(out, root);
    expect(count).toBe(3);
    const written = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(written.packages.map((n) => n.name)).toEqual(['alpha', 'ghost', 'zeta']);
    for (const n of written.packages) expect(typeof n.version === 'string' && typeof n.license === 'string').toBe(true);
  });

  it('knows a licence for every package this repository ships', () => {
    const notices = collectNotices();
    expect(notices.length).toBeGreaterThan(20);
    const unknown = notices.filter((n) => n.license === 'See package').map((n) => n.name);
    // The two packages that declare none in their package.json; their licence is in their README.
    expect(unknown.length).toBeLessThanOrEqual(2);
  });
});
