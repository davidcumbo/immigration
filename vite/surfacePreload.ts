import { createHash } from 'node:crypto';
import type { OutputBundle, OutputChunk } from 'rollup';
import type { Plugin } from 'vite';
import { ADS_HOSTNAME_LIST, BUSINESS_HOSTNAME_LIST } from '../src/surface';

/**
 * Restores early preloading after the entry became a host router (src/main.tsx).
 *
 * The entry no longer imports either product statically, so without hints the browser would
 * only discover HIMMIH's code after main.js had downloaded and run — measured at +300-400 ms on
 * a 150 ms-latency cold load. index.html therefore carries static modulepreload hints for
 * HIMMIH (download only; main.tsx decides what executes), and ads.html — the Ads entry, served
 * to ads.immitrip.com by a zone URL rewrite — carries none of them.
 */
export function surfacePreload(): Plugin {
  return {
    name: 'himmih-surface-preload',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle: OutputBundle) {
        const chunks = Object.values(bundle).filter((item): item is OutputChunk => item.type === 'chunk');
        // Dynamic-entry chunks that also carry CSS have no facadeModuleId, so match on the module list.
        const byFacade = (suffix: string) => chunks.find((chunk) => chunk.isDynamicEntry
          && chunk.moduleIds.some((id) => id.replace(/\\/g, '/').endsWith(suffix)));

        const collect = (root: OutputChunk | undefined) => {
          const js = new Set<string>();
          const css = new Set<string>();
          const visit = (chunk: OutputChunk | undefined) => {
            if (!chunk || js.has(chunk.fileName)) return;
            js.add(chunk.fileName);
            const meta = (chunk as OutputChunk & { viteMetadata?: { importedCss: Set<string> } }).viteMetadata;
            meta?.importedCss.forEach((file) => css.add(file));
            for (const name of chunk.imports) visit(bundle[name] as OutputChunk | undefined);
          };
          visit(root);
          return { js: [...js].map((f) => `/${f}`), css: [...css].map((f) => `/${f}`) };
        };

        const social = byFacade('/src/socialMain.tsx');
        const ads = byFacade('/src/ads/main.tsx');
        const business = byFacade('/src/business/main.tsx');
        const html = bundle['index.html'];
        if (!social || !ads || !business || !html || html.type !== 'asset') {
          this.error(`surface-preload: expected socialMain, ads/main, business/main and index.html (found social=${Boolean(social)} ads=${Boolean(ads)} business=${Boolean(business)} html=${Boolean(html)})`);
          return;
        }

        // HIMMIH: static hints in index.html, found by the browser's preload scanner as early as
        // the old static imports were. They only DOWNLOAD — main.tsx decides what executes, so on
        // the Ads host (when it is served index.html at all) none of this code runs.
        const socialFiles = collect(social);
        const htmlSource = String(html.source);
        // Vite already preloads the entry's own static imports; don't list those twice.
        const notInHtml = (file: string) => !htmlSource.includes(`href="${file}"`);
        const staticHints = [
          ...socialFiles.js.filter(notInHtml).map((file) => `<link rel="modulepreload" crossorigin href="${file}">`),
          ...socialFiles.css.filter(notInHtml).map((file) => `<link rel="preload" as="style" crossorigin href="${file}">`),
        ].join('\n    ');

        // Ads and Business, when reached through index.html (no host rewrite configured): an
        // external script (CSP forbids inline) that adds hints only on that product's hostnames.
        // ads.html and business.html need none.
        const byHost: Record<string, { js: string[]; css: string[] }> = {};
        for (const host of ADS_HOSTNAME_LIST) byHost[host] = collect(ads);
        for (const host of BUSINESS_HOSTNAME_LIST) byHost[host] = collect(business);
        const source = `(function(){var m=${JSON.stringify(byHost)},s=m[location.hostname.toLowerCase()];if(!s)return;`
          + `var d=document.head;`
          + `s.js.forEach(function(f){var l=document.createElement('link');l.rel='modulepreload';l.crossOrigin='';l.href=f;d.appendChild(l);});`
          + `s.css.forEach(function(f){var l=document.createElement('link');l.rel='preload';l.as='style';l.crossOrigin='';l.href=f;d.appendChild(l);});})();\n`;
        const hash = createHash('sha256').update(source).digest('hex').slice(0, 10);
        const fileName = `assets/surface-preload-${hash}.js`;
        this.emitFile({ type: 'asset', fileName, source });

        // The tiny entry goes first in document order (it decides the surface and is on the
        // critical path); the hints follow it, and the Ads/Business hint script comes before both.
        const entryTag = htmlSource.match(/<script type="module"[^>]*><\/script>/);
        if (!entryTag) this.error('surface-preload: module entry script not found in index.html');
        html.source = htmlSource.replace(entryTag![0], `<script src="/${fileName}"></script>\n    ${entryTag![0]}\n    ${staticHints}`);
      },
    },
  };
}
