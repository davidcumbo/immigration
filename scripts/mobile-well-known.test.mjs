import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ID, NOT_A_SCREEN, appleAppSiteAssociation, assetLinks, wellKnownFiles, writeWellKnown } from './mobile-well-known.mjs';
import { NOT_A_SCREEN as APP_NOT_A_SCREEN } from '../src/native/paths.ts';

// fileURLToPath, not URL.pathname: on Windows the latter is "/C:/…" and joins into "C:\C:\…".
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FINGERPRINT = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');

describe('the association files', () => {
  it('name the same app as capacitor.config.ts', () => {
    const config = fs.readFileSync(path.join(ROOT, 'capacitor.config.ts'), 'utf8');
    expect(config).toContain(`appId: '${APP_ID}'`);
  });

  it('exclude exactly the paths the app itself refuses', () => {
    expect([...NOT_A_SCREEN]).toEqual([...APP_NOT_A_SCREEN]);
  });

  it('write Apple\'s file for every path but the excluded ones, with the Team ID', () => {
    const file = appleAppSiteAssociation('ABCDE12345');
    const detail = file.applinks.details[0];
    expect(detail.appIDs).toEqual(['ABCDE12345.com.immitrip.himmih']);
    expect(detail.components.at(-1)).toEqual({ '/': '/*' });
    expect(detail.components).toContainEqual({ '/': '/api/*', exclude: true });
    expect(detail.components).toContainEqual({ '/': '/auth/*', exclude: true });
    expect(detail.components).toContainEqual({ '/': '/ads-sso*', exclude: true });
    expect(file.webcredentials.apps).toEqual(['ABCDE12345.com.immitrip.himmih']);
  });

  it('write Google\'s file with the certificate fingerprints', () => {
    expect(assetLinks([FINGERPRINT])).toEqual([
      { relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: [FINGERPRINT] } },
    ]);
  });
});

describe('wellKnownFiles', () => {
  it('writes nothing without the owner\'s identifiers', () => {
    expect(wellKnownFiles({})).toEqual({ files: {}, skipped: ['apple-app-site-association (APPLE_TEAM_ID unset)', 'assetlinks.json (ANDROID_CERT_SHA256 unset)'] });
  });

  it('writes each file for its identifier, several fingerprints allowed', () => {
    const { files, skipped } = wellKnownFiles({ APPLE_TEAM_ID: ' abcde12345 ', ANDROID_CERT_SHA256: `${FINGERPRINT}, ${FINGERPRINT.toLowerCase()}` });
    expect(Object.keys(files).sort()).toEqual(['apple-app-site-association', 'assetlinks.json']);
    expect(files['assetlinks.json'][0].target.sha256_cert_fingerprints).toEqual([FINGERPRINT, FINGERPRINT]);
    expect(skipped).toEqual([]);
  });

  it('refuses an identifier that is not one', () => {
    expect(() => wellKnownFiles({ APPLE_TEAM_ID: 'team' })).toThrow(/Team ID/);
    expect(() => wellKnownFiles({ ANDROID_CERT_SHA256: 'AA:BB' })).toThrow(/fingerprint/);
  });

  it('lands in dist/.well-known', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'well-known-'));
    const { written } = writeWellKnown(dir, { APPLE_TEAM_ID: 'ABCDE12345' });
    expect(written).toEqual(['apple-app-site-association']);
    const text = fs.readFileSync(path.join(dir, '.well-known', 'apple-app-site-association'), 'utf8');
    expect(JSON.parse(text).applinks.details[0].appIDs).toEqual(['ABCDE12345.com.immitrip.himmih']);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
