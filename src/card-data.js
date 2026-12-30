import {MatchCards} from './reserves.js';
import {cardSeason,activateEditions,allCardSeasons as cardSeasons,catalogRelease,dataset} from './catalog.js';

export {dataset};
export const cards=new MatchCards(dataset.cards.map(card=>[card.id,card]));

export function syncEditions(config){
  for(const edition of activateEditions(config?.cardSeasons)){
    for(const card of edition.cards)cards.set(card.id,card);
  }
}

const requests=new Map();
const drawPools=new Map();
const seasons=new Map(cardSeasons.map(season=>[season.season,season]));
let releaseActive=true;
let assetBase;

export function setCardAssetBase(base) {
  assetBase=new URL(base,document.baseURI);
}

function applyCardRelease(card) {
  if(!card.legacyTier||card.ssBefore)return;
  card.tier=releaseActive?'S':card.legacyTier;
  card.scouting.trait=releaseActive?(card.sourceQid==='Q50603'?'two-hearts':'quick-support'):card.legacyTrait;
}

export function useCardRelease(active) {
  if(releaseActive===active)return;
  releaseActive=active;
  for(const card of cards.values())applyCardRelease(card);
}

export function needsCardSummaries(ids) {
  return ids.some(id=>cards.has(id) && !cards.get(id).nameKo);
}

function readAsset(path,apply=value=>value) {
  if(!requests.has(path)){
    const request=fetch(new URL(path,assetBase||document.baseURI)).then(response=>{
      if(!response.ok)throw Error('선수 자료를 불러오지 못했습니다.');
      return response.json();
    }).then(apply).catch(error=>{
      requests.delete(path);
      throw error;
    });
    requests.set(path,request);
  }
  return requests.get(path);
}

function cardFiles(ids,missing) {
  const files=new Map();
  for(const id of ids){
    const card=cards.get(id);
    if(card && missing(card)){
      const season=seasons.get(cardSeason(card));
      files.set('cards/'+season.detailVersion+'/'+card.league,{season,league:card.league});
    }
  }
  return files;
}

export async function loadCardSummaries(ids) {
  await Promise.all([...cardFiles(ids,card=>!card.nameKo)].map(([path,{season,league}])=>
    readAsset(path+'-summary.json',entries=>{
      const known=new Map(entries.map(card=>[card.id,card]));
      const group=season.cards.filter(card=>card.league===league);
      if(group.some(card=>!known.has(card.id)))throw Error('선수 명단을 확인하지 못했습니다.');
      for(const card of group){
        Object.assign(card,known.get(card.id));
        applyCardRelease(card);
      }
    })));
}

export function loadPackPool(config) {
  const enabled=config?.cardSeasons || [cardSeasons[0].season];
  if(enabled.some(year=>!seasons.has(year)))return Promise.reject(Error("새 시즌을 받으려면 터치라인 로고를 눌러 새로고침해 주세요."));
  const current=config?.catalogRelease===catalogRelease;
  const key=JSON.stringify([enabled,current]);
  if(!drawPools.has(key)){
    const load=Promise.all(cardSeasons.filter(season=>enabled.includes(season.season)).map(season=>
      season.detailVersion ? readAsset('cards/'+season.detailVersion+'/draw.json') : season.cards))
      .then(lists=>{
        const pool=lists.flat();
        return current ? pool : pool.map(card=>card.legacyTier ? {...card,tier:card.legacyTier} : card);
      }).catch(error=>{
        drawPools.delete(key);
        throw error;
      });
    drawPools.set(key,load);
  }
  return drawPools.get(key);
}

export function needsCardDetails(ids) {
  return ids.some(id=>cards.has(id) && !cards.get(id).attributes);
}

export async function loadCardDetails(ids) {
  await Promise.all([loadCardSummaries(ids),...Array.from(cardFiles(ids,card=>!card.attributes),([path,{season,league}])=>
    readAsset(path+'.json',attributes=>{
      const entries=season.cards.filter(card=>card.league===league);
      if(entries.some(card=>!attributes[card.id]))throw Error('선수 능력치를 확인하지 못했습니다.');
      for(const card of entries)card.attributes=attributes[card.id];
    }))]);
}
