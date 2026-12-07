// Builds www/app.css (Tailwind) and bundles fonts into www/fonts so the app works offline.
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
fs.mkdirSync('www/fonts', { recursive: true });
let css = '';
const faces = [
  ['Hubot Sans', 'hubot-sans', [500, 600, 700, 800]],
  ['Commissioner', 'commissioner', [400, 500, 600, 700]],
  ['Chivo Mono', 'chivo-mono', [400, 500, 600]],
];
for (const [family, pkg, weights] of faces) {
  for (const w of weights) {
    const f = `${pkg}-latin-${w}-normal.woff2`;
    const src = path.join('node_modules/@fontsource', pkg, 'files', f);
    if (!fs.existsSync(src)) { console.warn('missing font', f); continue; }
    fs.copyFileSync(src, path.join('www/fonts', f));
    css += `@font-face{font-family:'${family}';font-style:normal;font-weight:${w};font-display:swap;src:url(fonts/${f}) format('woff2')}\n`;
  }
}
fs.copyFileSync('node_modules/material-symbols/material-symbols-outlined.woff2', 'www/fonts/material-symbols-outlined.woff2');
css += `@font-face{font-family:'Material Symbols Outlined';font-style:normal;font-weight:100 700;font-display:block;src:url(fonts/material-symbols-outlined.woff2) format('woff2')}\n`;
fs.writeFileSync('www/fonts.css', css);
execSync('npx tailwindcss -c tailwind.config.js -i src/app.css -o www/app.css --minify', { stdio: 'inherit' });
console.log('web build done');
