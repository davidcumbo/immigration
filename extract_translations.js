
import fs from 'fs';

const content = fs.readFileSync('dist/assets/index-Cf0TSV7G.js', 'utf8');
const match = content.match(/MB=\{([^]*?)\}\};/);
if (match) {
  console.log('MB={' + match[1] + '}');
} else {
  console.log('Not found');
}
