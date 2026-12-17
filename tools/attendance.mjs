import {availableCards} from '../src/catalog.js';
import {drawStarterSquad} from '../src/starter-squad.js';
import {prepareFirstLoginPacks} from './first-login-packs.mjs';
import {randomBytes,randomInt} from 'node:crypto';
import {EXCHANGES_PER_POSITION,ODDS,POSITIONS,packFor} from '../src/game.js';

const random=()=>randomInt(4294967296)/4294967296;

// Seat ownership and sealed packs belong to an account forever. The active
// roster, not the number of old personal pack collections, caps admissions.
export async function prepareVacancies(db,config,needed){
  const deck=availableCards(config),n=Number(config.seasonId.slice(1));
  const stock=[n,n+1].map(num=>db.doc('seasonPackStock/s'+num));
  const free=db.collection('invites').where('ownerUid','==','').limit(10);
  let created=0;
  for(;;){
    const count=await db.runTransaction(async tx=>{
      const [now,seats,...markers]=await Promise.all([tx.get(db.doc('system/league')),tx.get(free),...stock.map(s=>tx.get(s))]);
      if(now.get('seasonId')!==config.seasonId)return 0;
      const count=Math.min(5,needed-seats.size);
      for(let j=0;j<count;j++){
        const ref=db.doc('invites/'+randomBytes(16).toString('hex'));
        tx.create(ref,{ownerUid:'',startingIds:drawStarterSquad(deck,random),...(config.choicePacksV2?{chooseFifth:true}:{})});
        if(config.firstLoginPackIds?.length)prepareFirstLoginPacks(tx,ref,deck,random,!!config.choicePacksV2);
        for(const marker of markers)if(marker.exists){
          for(const position of POSITIONS)for(let i=0;i<EXCHANGES_PER_POSITION;i++)
            tx.create(ref.collection('packs').doc('p-'+marker.id+'-'+position+'-'+i),
              {kind:'position',seasonId:marker.id,position,cards:packFor(deck,random,position,ODDS)});
        }
      }
      return count;
    });
    if(count<=0)return created;
    created+=count;
    if(count<5)return created;
  }
}

export async function maintainParticipants(db,config){
  if(!config.attendanceFrom)return;
  const sid=config.seasonId,marker=db.doc('participantChecks/'+sid);
  if((await marker.get()).exists)return;
  const [roster,season]=await db.getAll(db.doc('system/roster'),db.doc('seasons/'+sid));
  const active=roster.get('members');
  const previous=season.get('previousId');
  if(previous){
    const teams=(await db.doc('seasons/'+previous).get()).get('teams')||[];
    for(const {id} of teams)if(!active[id])await db.runTransaction(async tx=>{
      const c=db.doc('clubs/'+id);
      const [club,registered]=await tx.getAll(c,roster.ref);
      if(registered.get('members')[id])return;
      const locks=Object.values(club.get('faListings')||{});
      if(!locks.length)return;
      const sales=await tx.getAll(...locks.map(key=>db.doc('faSales/'+key)));
      for(const sale of sales)if(sale.get('seller')===id&&sale.get('status')==='open')
        tx.update(sale.ref,{status:'cancelled',ended:new Date()});
      tx.update(c,{faListings:{}});
    });
  }
  await prepareVacancies(db,config,Math.min(10,12-Object.keys(active).length));
  await marker.set({checkedAt:new Date()});
}
