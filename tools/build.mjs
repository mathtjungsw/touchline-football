import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {basename} from 'node:path';
import {build} from 'esbuild';
import {cardSeasons,originalSeason} from '../src/catalog.js';

const root = new URL('..',import.meta.url);
const base = await readFile(new URL('index.html',root),'utf8');
const css = await readFile(new URL('src/style.css',root),'utf8');
const packDetails=cardSeasons.map(data=>{
  const summaries=data.cards.map(({attributes,starts,appearances,sourceLang,sourceRevision,...card})=>card);
  const leagues=Object.fromEntries(Object.keys(data.leagues).map(league=>[league,{
    cards:summaries.filter(card=>card.league===league),
    attributes:Object.fromEntries(data.cards.filter(card=>card.league===league).map(card=>[card.id,card.attributes])),
  }]));
  const draw=summaries.map(({id,tier,position,legacyTier})=>({id,tier,position,legacyTier}));
  const detailVersion=createHash('sha256').update(JSON.stringify(leagues)).update(JSON.stringify(draw)).digest('hex').slice(0,16);
  return {data,leagues,detailVersion,draw};
});
const embedded=(data,league)=>data.season===originalSeason && league==='ENG-PL';
const onlineData=packDetails.map(({data,detailVersion})=>({...data,detailVersion,
  cards:data.cards.map(({id,league,position,starts,appearances,sourceLang,sourceRevision,...card})=>
    embedded(data,league)?{id,league,position,...card}:{id,league,position})}));
const practiceData=cardSeasons.map(data=>({...data,cards:data.cards.map(({starts,appearances,sourceLang,sourceRevision,...card})=>card)}));
const adminData=onlineData.map(({season,detailVersion,cards})=>({season,detailVersion,cards:cards.map(({id,league,position})=>({id,league,position})),clubs:[]}));
const compactCatalog=datasets=>({
  name:'touchline-catalog',
  setup(build) {
    const byFile=new Map(datasets.map(data=>['players-'+data.season+'.json',data]));
    build.onLoad({filter:/scouting\.json$/},()=>({contents:'{}',loader:'json'}));
    build.onLoad({filter:/players-\d{4}-\d{2}\.json$/},({path})=>{
      const data=byFile.get(basename(path));
      if (data) return {contents:JSON.stringify(data),loader:'json'};
    });
  },
});
const bundleOptions={
  bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',minify:true,
  legalComments:'inline',
};
const [bundle,practice,admin]=await Promise.all([
  ['app',onlineData],['app',practiceData],['admin',adminData],
].map(([name,data])=>build({
  ...bundleOptions,entryPoints:[fileURLToPath(new URL('src/'+name+'.js',root))],plugins:[compactCatalog(data)],
})));
const matchWorker=await build({...bundleOptions,entryPoints:[fileURLToPath(new URL('src/device-worker.js',root))]});
const workerName='device-worker-'+createHash('sha256').update(matchWorker.outputFiles[0].text).digest('hex').slice(0,16)+'.js';
const gameHtml=output=>base
  .replace('<link rel="stylesheet" href="./src/style.css">',()=>'<style>\n'+css+'\n</style>')
  .replace('<script type="module" src="./src/app.js"></script>',
    ()=>'<script>\n'+output.outputFiles[0].text.replaceAll('device-worker.js',workerName).replace(/<\/script/gi,'<\\/script')+'\n</script>');
const html=gameHtml(bundle);
await mkdir(new URL('dist/admin/',root),{recursive:true});
const adminPage=await readFile(new URL('admin/index.html',root),'utf8');
await Promise.all([
  writeFile(new URL('dist/'+workerName,root),matchWorker.outputFiles[0].text),
  ...['icons','manifest.webmanifest','offline.html'].map(name=>cp(new URL('public/'+name,root),new URL('dist/'+name,root),{recursive:true})),
  writeFile(new URL('dist/sw.js',root),(await readFile(new URL('public/sw.js',root),'utf8')).replace('__BUILD__',createHash('sha256').update(html).digest('hex').slice(0,16))),
  writeFile(new URL('dist/index.html',root),html,'utf8'),
  writeFile(new URL('dist/practice.html',root),gameHtml(practice),'utf8'),
  cp(new URL('public/pack-shop.webp',root),new URL('dist/pack-shop.webp',root)),
  writeFile(new URL('dist/admin/index.html',root),adminPage.replace(
    '<script type="module" src="../src/admin.js"></script>','<script defer src="./app.js"></script>'),'utf8'),
  writeFile(new URL('dist/admin/app.js',root),admin.outputFiles[0].text,'utf8'),
  cp(new URL('admin/style.css',root),new URL('dist/admin/style.css',root)),
  cp(new URL('public/portraits/',root),new URL('dist/portraits/',root),{recursive:true}),
  ...packDetails.map(async({data,leagues,detailVersion,draw})=>{
    const directory=new URL('dist/cards/'+detailVersion+'/',root);
    await mkdir(directory,{recursive:true});
    await Promise.all([
      writeFile(new URL('draw.json',directory),JSON.stringify(draw),'utf8'),
      ...Object.entries(leagues).flatMap(([league,details])=>[
        writeFile(new URL(league+'.json',directory),JSON.stringify(details.attributes),'utf8'),
        writeFile(new URL(league+'-summary.json',directory),JSON.stringify(details.cards),'utf8'),
      ]),
    ]);
    if(data.season<='2012-13'){
      const previous=Object.fromEntries(Object.entries(leagues).map(([league,entry])=>[league,entry.attributes]));
      const legacyHash=createHash('sha256').update(JSON.stringify(previous)).digest('hex').slice(0,16);
      const previousDirectory=new URL('dist/cards/'+legacyHash+'/',root);
      await mkdir(previousDirectory,{recursive:true});
      await Promise.all(Object.entries(previous).filter(([league])=>!embedded(data,league)).map(([league,attributes])=>
        writeFile(new URL(league+'.json',previousDirectory),JSON.stringify(attributes),'utf8')));
    }
  }),
]);
console.log('dist/index.html · '+Math.round(Buffer.byteLength(html)/1024)+' KB');
