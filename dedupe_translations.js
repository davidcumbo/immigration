const fs = require('fs');
const path = 'src/lib/LanguageContext.tsx';
const content = fs.readFileSync(path, 'utf8');

const startMarker = 'export const translations: Translations = {';
const endMarker = '};';

const startIndex = content.indexOf(startMarker);
const endIndex = content.lastIndexOf(endMarker);

if (startIndex === -1 || endIndex === -1) {
  console.error('Could not find translations object');
  process.exit(1);
}

const translationsContent = content.substring(startIndex + startMarker.length, endIndex);
const lines = translationsContent.split('\n');

const seenKeys = new Set();
const newLines = [];

for (const line of lines) {
  const match = line.match(/^\s*([a-zA-Z0-9_-]+|'[^']+'|"[^"]+"):/);
  if (match) {
    const key = match[1].replace(/['"]/g, '');
    if (seenKeys.has(key)) {
      console.log(`Removing duplicate key: ${key}`);
      continue;
    }
    seenKeys.add(key);
  }
  newLines.push(line);
}

const newContent = content.substring(0, startIndex + startMarker.length) + 
                   newLines.join('\n') + 
                   content.substring(endIndex);

fs.writeFileSync(path, newContent);
console.log('Deduplication complete');
