#!/usr/bin/env node
/**
 * The native app's icon and splash sources (docs/mobile-app.md), from the brand files the site
 * already has — one place to regenerate them, never hand-drawn:
 *
 *   resources/mobile/icon-only.png         1024×1024  the app icon: public/icons/icon-512.png
 *   resources/mobile/icon-foreground.png   1024×1024  Android's adaptive foreground: the maskable icon
 *   resources/mobile/icon-background.png   1024×1024  Android's adaptive background: white
 *   resources/mobile/splash.png            2732×2732  the launch screen: the plane mark on black
 *   resources/mobile/splash-dark.png       2732×2732  the same (the app is dark in both themes)
 *
 * Then `npx capacitor-assets generate --assetPath resources/mobile …` (package.json: mobile:assets)
 * writes every size into ios/ and android/. The 512 px icon is upscaled to 1024 for the stores;
 * a 1024 px original from the designer, dropped in public/icons/, would be picked up by rerunning.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'resources', 'mobile');
const ICON = path.join(ROOT, 'public', 'icons', 'icon-512.png');
const MASKABLE = path.join(ROOT, 'public', 'icons', 'icon-maskable-512.png');
const MARK = path.join(ROOT, 'src', 'assets', 'images', 'himmih-icon-hd.png');

const ICON_SIZE = 1024;
const SPLASH_SIZE = 2732;
/** The mark's width on the splash: like the web's launch screen, the mark alone in the centre. */
const SPLASH_MARK_WIDTH = 1100;
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
const BLACK = { r: 0, g: 0, b: 0, alpha: 1 };

fs.mkdirSync(OUT, { recursive: true });

// The stores refuse an icon with transparency: flattened on the brand's white, as the web icon is.
await sharp(ICON).resize(ICON_SIZE, ICON_SIZE, { kernel: 'lanczos3' }).flatten({ background: WHITE }).png().toFile(path.join(OUT, 'icon-only.png'));
await sharp(MASKABLE).resize(ICON_SIZE, ICON_SIZE, { kernel: 'lanczos3' }).flatten({ background: WHITE }).png().toFile(path.join(OUT, 'icon-foreground.png'));
await sharp({ create: { width: ICON_SIZE, height: ICON_SIZE, channels: 4, background: WHITE } }).png().toFile(path.join(OUT, 'icon-background.png'));

const mark = await sharp(MARK).resize({ width: SPLASH_MARK_WIDTH, kernel: 'lanczos3' }).png().toBuffer();
for (const name of ['splash.png', 'splash-dark.png']) {
  await sharp({ create: { width: SPLASH_SIZE, height: SPLASH_SIZE, channels: 4, background: BLACK } })
    .composite([{ input: mark, gravity: 'centre' }])
    .flatten({ background: BLACK })
    .png()
    .toFile(path.join(OUT, name));
}

for (const file of fs.readdirSync(OUT).sort()) {
  const { width, height } = await sharp(path.join(OUT, file)).metadata();
  console.log(`${path.relative(ROOT, path.join(OUT, file))}  ${width}×${height}`);
}
