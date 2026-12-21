import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
const read = (path) => readFile(path, 'utf8');
const bundle = await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
});
const js = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const dataStyles = await read('src/style.css');
const html = (await read('src/index.html'))
  .replace('<!-- STYLE -->', () => '<style>' + dataStyles + '</style>')
  .replace('<!-- APP -->', () => '<script>' + js + '</script>');
await writeFile(
  'claims-dashboard.html',
  html + '\n<!-- fflate\n' + (await read('node_modules/fflate/LICENSE')) + '\n-->\n',
);
