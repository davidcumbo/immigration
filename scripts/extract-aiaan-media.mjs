import fs from 'node:fs';

for (const f of ['C:/tmp/aiaan-sobre.html', 'C:/tmp/aiaan-gallery.html', 'C:/tmp/aiaan-home.html']) {
  if (!fs.existsSync(f)) {
    console.log('missing', f);
    continue;
  }
  const html = fs.readFileSync(f, 'utf8');
  const urls = [...html.matchAll(/(?:src|href|content|url\()["'(]?([^"'()\s>]+\.(?:jpe?g|png|webp|mp4|webm|avif))/gi)]
    .map((m) => m[1])
    .filter((u, i, a) => a.indexOf(u) === i);
  console.log('\n==', f, 'bytes', html.length);
  for (const u of urls.slice(0, 50)) console.log(u);
}
