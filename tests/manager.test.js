import test from 'node:test';
import assert from 'node:assert/strict';
import {briefRows,changes,presetLineup} from '../src/manager-desk.js';
import {createStarter,defaultLineup} from '../src/game.js';
import {dataset} from '../src/catalog.js';
import {packCredit,ticketInfo,welcomeOptions,WELCOME} from '../src/squad-rewards.js';

test('이미 본 경기, 진행 중 경기와 미확정 결과는 브리핑에 넣지 않는다',()=>{
  const now=1_800_000_000_000;
  const fixtures=['late','seen','unsettled','live'].map((id,n)=>({id,home:'a',away:'b',kickoff:now-3600000*(4-n)}));
  const result={home:'a',away:'b',homeGoals:1,awayGoals:0,broadcastAt:now-600000};
  const data={late:result,seen:result,live:{...result,broadcastAt:now-1000}};
  assert.deepEqual(briefRows({fixtures},data,'a',now,{ids:['seen']}).map(r=>r.id),['late']);
  assert.deepEqual(briefRows({fixtures},data,'c',now),[]);
});
test('저장한 전술을 적용할 때 고정 선발은 유지하고 팔린 선수를 후보로 보완한다',()=>{
  const cards=new Map(dataset.cards.map(c=>[c.id,c])),ids=createStarter(dataset.cards);
  const current=defaultLineup(ids,cards),pins=new Set([current.ids[1]]);
  const copy=structuredClone(current);
  [copy.ids[1],copy.ids[2]]=[copy.ids[2],copy.ids[1]];
  copy.instructions={direction:'왼쪽 집중'};
  const eligible=ids.filter(id=>id!==current.ids[3]);
  assert.equal(presetLineup(copy,current,eligible,pins,cards,false).ids.filter(v=>!v).length,2);
  const filled=presetLineup(copy,current,eligible,pins,cards,true);
  assert.equal(filled.ids[1],current.ids[1]);assert.ok(filled.ids.every(id=>eligible.includes(id)));
  assert.equal(new Set(filled.ids).size,11);
  assert.equal(changes(current,copy,true).edits,1);
  assert.equal(changes(current,copy,false).edits,0);
});
test('교환권 보너스는 일반팩 확정 시 한 번만 누적하고 기존 다섯 번째 팩을 보존한다',()=>{
  const base={tickets:3,openedStandard:9,owned:[],receiptIds:WELCOME.slice(0,4)};
  assert.equal(welcomeOptions(base,WELCOME).firstIds.length,5);
  assert.equal(welcomeOptions({...base,chooseFifth:true},WELCOME).active,true);
  const after=packCredit(base,[],2,true);
  assert.equal(after.fields.tickets,6);assert.equal(after.bonus,1);
  assert.equal(packCredit(base,[],1,false).fields.tickets,4);
  const caps=['GK','DF','MF','FW'].flatMap(p=>Array.from({length:8},(_,i)=>'p-s3-'+p+'-'+i));
  assert.equal(ticketInfo({...base,tickets:12,receiptIds:caps},{id:'s3'}).exchanges,0);
  assert.equal(ticketInfo({...base,tickets:12,receiptIds:caps},{id:'s4'}).exchanges,3);
});
