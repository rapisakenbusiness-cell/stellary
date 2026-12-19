import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const docsDir = path.join(rootDir, 'docs');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('dist/index.html not found. Run `npm run build` first.');
}

let html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');

// Inline stylesheet tags emitted by Vite
html = html.replace(
  /<link\s+rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/g,
  (_match, relPath) => {
    const cssPath = path.join(distDir, relPath);
    if (!fs.existsSync(cssPath)) return _match;
    const css = fs.readFileSync(cssPath, 'utf8');
    return `<style>\n${css}\n</style>`;
  },
);

// Inline module script tags emitted by Vite (escape </script inside JS safely)
html = html.replace(
  /<script\s+type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/g,
  (_match, relPath) => {
    const jsPath = path.join(distDir, relPath);
    if (!fs.existsSync(jsPath)) return _match;
    const js = fs
      .readFileSync(jsPath, 'utf8')
      .replace(/<\/script/gi, '<\\/script');
    return `<script type="module">\n${js}\n</script>`;
  },
);

fs.mkdirSync(docsDir, { recursive: true });
fs.writeFileSync(path.join(docsDir, 'index.html'), html, 'utf8');

// Copy static public assets (logo/favicon) so ./assets/... works in /docs too
const distStaticAssets = path.join(distDir, 'assets', 'aistudio');
const docsStaticAssets = path.join(docsDir, 'assets', 'aistudio');
if (fs.existsSync(distStaticAssets)) {
  fs.mkdirSync(docsStaticAssets, { recursive: true });
  fs.cpSync(distStaticAssets, docsStaticAssets, { recursive: true, force: true });
}

console.log('Generated standalone GitHub Pages bundle at docs/index.html');
