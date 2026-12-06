import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root = new URL('..',import.meta.url);
const base = await readFile(new URL('index.html',root),'utf8');
const css = await readFile(new URL('src/style.css',root),'utf8');
const bundle = await build({
  entryPoints:[fileURLToPath(new URL('src/app.js',root))],
  bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',minify:true,
  legalComments:'inline',
});
const executable=bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const html=base
  .replace('<link rel="stylesheet" href="./src/style.css">',()=>'<style>\n'+css+'\n</style>')
  .replace('<script type="module" src="./src/app.js"></script>',()=>'<script>\n'+executable+'\n</script>');
await mkdir(new URL('dist/',root),{recursive:true});
await writeFile(new URL('dist/index.html',root),html,'utf8');
console.log('dist/index.html · '+Math.round(Buffer.byteLength(html)/1024)+' KB');
