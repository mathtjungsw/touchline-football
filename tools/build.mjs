import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';

const root = new URL('..',import.meta.url);
const base = await readFile(new URL('index.html',root),'utf8');
const css = await readFile(new URL('src/style.css',root),'utf8');
const dataset=JSON.parse(await readFile(new URL('data/players-2010-11.json',root),'utf8'));
const leagueAttributes=Object.fromEntries(Object.keys(dataset.leagues).map(league=>[
  league,Object.fromEntries(dataset.cards.filter(card=>card.league===league).map(card=>[card.id,card.attributes])),
]));
const detailVersion=createHash('sha256').update(JSON.stringify(leagueAttributes)).digest('hex').slice(0,16);
const onlineData={...dataset,detailVersion,cards:dataset.cards.map(({attributes,...card})=>
  card.league==='ENG-PL'?{...card,attributes}:card)};
const adminData={leagues:dataset.leagues,cards:dataset.cards.map(({id,name,nameKo,league,tier,position})=>({id,name,nameKo,league,tier,position}))};
const compactCatalog=data=>({
  name:'touchline-catalog',
  setup(build) {
    build.onLoad({filter:/players-2010-11\.json$/},()=>({contents:JSON.stringify(data),loader:'json'}));
  },
});
const bundleOptions={
  bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',minify:true,
  legalComments:'inline',
};
const [bundle,practice,admin]=await Promise.all([
  ['app',onlineData],['app',dataset],['admin',adminData],
].map(([name,data])=>build({
  ...bundleOptions,entryPoints:[fileURLToPath(new URL('src/'+name+'.js',root))],plugins:[compactCatalog(data)],
})));
const gameHtml=output=>base
  .replace('<link rel="stylesheet" href="./src/style.css">',()=>'<style>\n'+css+'\n</style>')
  .replace('<script type="module" src="./src/app.js"></script>',
    ()=>'<script>\n'+output.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'\n</script>');
const html=gameHtml(bundle);
const cardDetails=new URL('dist/cards/'+detailVersion+'/',root);
await Promise.all([mkdir(new URL('dist/admin/',root),{recursive:true}),mkdir(cardDetails,{recursive:true})]);
const adminPage=await readFile(new URL('admin/index.html',root),'utf8');
await Promise.all([
  writeFile(new URL('dist/index.html',root),html,'utf8'),
  writeFile(new URL('dist/practice.html',root),gameHtml(practice),'utf8'),
  cp(new URL('public/pack-shop.webp',root),new URL('dist/pack-shop.webp',root)),
  writeFile(new URL('dist/admin/index.html',root),adminPage.replace(
    '<script type="module" src="../src/admin.js"></script>','<script defer src="./app.js"></script>'),'utf8'),
  writeFile(new URL('dist/admin/app.js',root),admin.outputFiles[0].text,'utf8'),
  cp(new URL('admin/style.css',root),new URL('dist/admin/style.css',root)),
  cp(new URL('public/portraits/',root),new URL('dist/portraits/',root),{recursive:true}),
  ...Object.entries(leagueAttributes).filter(([league])=>league!=='ENG-PL').map(([league,details])=>
    writeFile(new URL(league+'.json',cardDetails),JSON.stringify(details),'utf8')),
]);
console.log('dist/index.html · '+Math.round(Buffer.byteLength(html)/1024)+' KB');
