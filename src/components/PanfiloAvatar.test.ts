import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('Panfilo.ai\'s avatar is the chosen portrait, light and in one place', () => {
  it('one small square WebP, used by every place that shows Panfilo.ai', () => {
    const file = path.join(process.cwd(), 'src/assets/images/panfilo-avatar.webp');
    const bytes = fs.readFileSync(file);
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('ascii')).toBe('WEBP');
    expect(bytes.length).toBeLessThanOrEqual(16 * 1024);
    expect(fs.existsSync(path.join(process.cwd(), 'src/assets/images/panfilo-avatar.svg'))).toBe(false);
    expect(readSource('src/components/PanfiloAvatar.tsx')).toContain("import panfiloAvatarSrc from '../assets/images/panfilo-avatar.webp';");
  });
});
