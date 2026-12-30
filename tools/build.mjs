import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {basename} from 'node:path';
import {build} from 'esbuild';
import {allCardSeasons as cardSeasons,originalSeason} from '../src/catalog.js';

const root = new URL('..',import.meta.url);
const markup = await readFile(new URL('index.html',root),'utf8');
const layers=/<link rel="stylesheet" href="\.\/(src\/[a-z-]+\.css)" data-layer>/g;
const base = markup.replace(layers,'');
const css = (await Promise.all(['src/style.css',...Array.from(markup.matchAll(layers),m=>m[1])].map(name=>
  readFile(new URL(name,root),'utf8')))).join('\n');
import koreaRatings from '../data/korea-ratings.json' with {type:'json'};
const korean=cardSeasons.flatMap(s=>s.cards.filter(c=>c.scouting?.country==='KR'));
if(korean.length!==Object.keys(koreaRatings).length||korean.some(c=>!c.previousRatings||koreaRatings[c.id]?.name!==c.nameKo))
  throw Error('한국 선수 시즌 카드와 능력치 표가 일치하지 않습니다.');
const packDetails=cardSeasons.map(data=>{
  const previous={...data,cards:data.cards.map(({previousRatings,...card})=>previousRatings?{...card,...previousRatings}:card)};
  return [data,previous].map(data=>{
  const summaries=data.cards.map(({attributes,starts,appearances,sourceLang,sourceRevision,personIndex,...card})=>card);
  const leagues=Object.fromEntries(Object.keys(data.leagues).map(league=>[league,{
    cards:summaries.filter(card=>card.league===league),
    attributes:Object.fromEntries(data.cards.filter(card=>card.league===league).map(card=>[card.id,card.attributes])),
  }]));
  const draw=summaries.map(({id,tier,position,legacyTier})=>({id,tier,position,legacyTier}));
  const detailVersion=createHash('sha256').update(JSON.stringify(leagues)).update(JSON.stringify(draw)).digest('hex').slice(0,16);
  return {data,leagues,detailVersion,draw};
  });
});
const embedded=(data,league)=>data.season===originalSeason && league==='ENG-PL';
const onlineData=packDetails.map(([{data,detailVersion}])=>({...data,detailVersion,
  cards:data.cards.map(({id,league,position,starts,appearances,sourceLang,sourceRevision,...card})=>
    embedded(data,league)?{id,league,position,...card}:{id,league,position,personIndex:card.personIndex,extraTeam:card.clubId,extraTier:card.tier,
      extraKorean:card.country==='KR'||card.scouting?.country==='KR'})}));
const practiceData=cardSeasons.map(data=>({...data,cards:data.cards.map(({starts,appearances,sourceLang,sourceRevision,...card})=>card)}));
const adminData=onlineData.map(({season,detailVersion,cards})=>({season,detailVersion,cards:cards.map(({id,league,position})=>({id,league,position})),clubs:[]}));
const compactCatalog=datasets=>({
  name:'touchline-catalog',
  setup(build) {
    const byFile=new Map(datasets.map(data=>['players-'+data.season+'.json',data]));
    build.onLoad({filter:/awards\.json$/},()=>({contents:'{"cards":{}}',loader:'json'}));
    build.onLoad({filter:/(scouting|positions-v2)\.json$/},()=>({contents:'{}',loader:'json'}));
    build.onLoad({filter:/players-\d{4}-\d{2}\.json$/},({path})=>{
      const data=byFile.get(basename(path));
      if(!data)return;
      if(datasets===practiceData)return {contents:JSON.stringify(data),loader:'json'};
      const {cards,...header}=data,groups=[],full=[];
      const rows=cards.map(card=>{
        if(card.nameKo){full.push(card);return '!';}
        const split=card.id.lastIndexOf('-')+1;
        const group=[card.id.slice(0,split),card.league,card.position,card.extraTeam,card.extraTier,card.extraKorean];
        let index=groups.findIndex(g=>g.every((value,i)=>value===group[i]));
        if(index<0){index=groups.length;groups.push(group);}
        return index.toString(36)+'.'+(card.personIndex??0).toString(36)+'.'+card.id.slice(split);
      });
      const contents='const groups='+JSON.stringify(groups)+',full='+JSON.stringify(full)+';let next=0;'+
        'const cards='+JSON.stringify(rows.join(','))+'.split(",").map(row=>{if(row==="!")return full[next++];'+
        'const at=row.indexOf("."),end=row.indexOf(".",at+1),[prefix,league,position,extraTeam,extraTier,extraKorean]=groups[parseInt(row.slice(0,at),36)];return {id:prefix+row.slice(end+1),personIndex:parseInt(row.slice(at+1,end),36),league,position,extraTeam,extraTier,extraKorean};});'+
        'export default {...'+JSON.stringify(header)+',cards};';
      return {contents,loader:'js'};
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
const onlineCode=bundle.outputFiles[0].text.replaceAll('device-worker.js',workerName);
const appName='touchline-'+createHash('sha256').update(onlineCode).digest('hex').slice(0,16)+'.js';
const cssName='touchline-'+createHash('sha256').update(css).digest('hex').slice(0,16)+'.css';
const html=base.replace('./src/style.css','./'+cssName).replace('./src/app.js','./'+appName);
await mkdir(new URL('dist/admin/',root),{recursive:true});
const adminPage=await readFile(new URL('admin/index.html',root),'utf8');
await Promise.all([
  writeFile(new URL('dist/'+appName,root),onlineCode),
  writeFile(new URL('dist/'+cssName,root),css),
  cp(new URL('public/matchday.webp',root),new URL('dist/matchday.webp',root)),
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
  ...packDetails.flat().map(async({data,leagues,detailVersion,draw})=>{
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
const series={};
for(const [{data,detailVersion,leagues}] of packDetails.slice(9)){
  const files=['draw.json',...Object.keys(leagues).flatMap(k=>[k+'.json',k+'-summary.json'])];
  series[data.season]={version:detailVersion,hashes:{}};
  for(const file of files)series[data.season].hashes[file]=createHash('sha256')
    .update(await readFile(new URL('dist/cards/'+detailVersion+'/'+file,root))).digest('hex');
}
await writeFile(new URL('dist/series.json',root),JSON.stringify(series));
console.log('dist/index.html · '+Math.round(Buffer.byteLength(html)/1024)+' KB');
