// Embeds the Google Fonts an exported draw.io SVG uses, so the SVG looks the same
// in an <img> and on machines without the font. Run by export-diagrams.sh.
//   node embed-fonts.mjs <file.svg> <Font Family>...
// Each font is cut down to the characters the SVG contains (Google Fonts `text=`),
// so it adds a few KB per weight instead of the whole font.
import fs from 'node:fs';

const [file, ...families] = process.argv.slice(2);
if (!file || families.length === 0) {
  console.error('usage: node embed-fonts.mjs <file.svg> <Font Family>...');
  process.exit(1);
}

let svg = fs.readFileSync(file, 'utf8');
const decode = (s) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
// every character between tags, plus ASCII so small edits never fall back to another font
const chars = new Set(decode(svg.replace(/<[^>]*>/g, '')).replace(/\s/g, ''));
for (let c = 0x20; c < 0x7f; c++) chars.add(String.fromCharCode(c));
const text = encodeURIComponent([...chars].sort().join(''));

// a browser user agent, or Google sends TTF instead of WOFF2
const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' };
const faces = [];
for (const family of families) {
  const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;700&text=${text}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${family}: Google Fonts answered ${res.status}`);
  let css = await res.text();
  for (const [, src] of css.matchAll(/url\((https:[^)]+)\)/g)) {
    const font = await fetch(src, { headers });
    if (!font.ok) throw new Error(`${family}: ${src} answered ${font.status}`);
    const b64 = Buffer.from(await font.arrayBuffer()).toString('base64');
    css = css.replace(src, `data:font/woff2;base64,${b64}`);
  }
  faces.push(css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim());
}

// drop an @import draw.io may have written, then put the fonts first in <defs>
svg = svg.replace(/<style type="text\/css">@import url\([^)]*\);?(&#xa;)?<\/style>/g, '');
const style = `<style type="text/css">${faces.join(' ')}</style>`;
svg = svg.includes('<defs>') ? svg.replace('<defs>', `<defs>${style}`) : svg.replace(/(<svg[^>]*>)/, `$1<defs>${style}</defs>`);
fs.writeFileSync(file, svg);
console.log(`${file}: embedded ${families.join(', ')} (${chars.size} characters)`);
