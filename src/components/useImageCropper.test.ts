import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Owner lock (2026-12-09): "Organizar & Cortar Imagem" only for profile avatar
 * and profile cover. Every other upload must skip the modal at the shared hook.
 */
describe('useImageCropper profile-only gate', () => {
  const hook = readSource('src/components/useImageCropper.tsx');
  const upload = readSource('src/components/ImageUpload.tsx');
  const profile = readSource('src/pages/ProfileEditPage.tsx');

  it('skips the modal unless the preset is a profile crop name', () => {
    expect(hook).toContain('isProfileCropPreset');
    expect(hook).toMatch(/if\s*\(\s*!isProfileCropPreset\(preset\)\s*\)\s*\{[\s\S]*?resolve\(file\)/);
  });

  it('keeps profile edit on avatar + poster presets', () => {
    expect(profile).toMatch(
      /requestCrop\(file,\s*kind\s*===\s*'avatar'\s*\?\s*'avatar'\s*:\s*'poster'\)/,
    );
  });

  it('generic ImageUpload never mounts the cropper', () => {
    expect(upload).not.toMatch(/from ['"]\.\/useImageCropper['"]/);
    expect(upload).not.toContain('requestCrop');
    expect(upload).not.toContain('{cropper}');
  });
});
