import test from 'node:test';
import assert from 'node:assert/strict';
import {briefRows,changes,presetLineup} from '../src/manager-desk.js';
import {createStarter,defaultLineup} from '../src/game.js';
import {dataset} from '../src/catalog.js';
import {packCredit,ticketInfo,welcomeOptions,WELCOME} from '../src/squad-rewards.js';

import {nextPause} from '../src/firestore-usage.js';
test('한도 대기는 탭의 동시 실패로 늘지 않고 오래된 제한은 초기화한다',()=>{
  const first=nextPause(null,0);
  assert.equal(first.until,30000);
  assert.equal(nextPause(first,1),first);
  const second=nextPause(first,30000);
  assert.equal(second.delay,120000);
  assert.equal(nextPause(second,150000).delay,300000);
  assert.equal(nextPause(second,800000).delay,30000);
});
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

import {GRID,PRESETS,allowed,gridSlot,gridRoles,upgradeGrid,shapeName,shapeInfo,adjacentCell} from '../src/grid.js';
import {resetShape} from '../src/game.js';
test('자유 배치 판정, 자리 교환과 기본형 복원',()=>{
  const cards=new MatchCards(dataset.cards.map(c=>[c.id,c])),ids=createStarter(dataset.cards);
  const l={...upgradeGrid(defaultLineup(ids,cards,'4-4-2')),grid:3};
  for(const formation of Object.keys(PRESETS)){
    const v=resetShape(l,formation,cards);
    assert.equal(shapeName(v),formation);
    assert.equal(shapeInfo(v).custom,false);
    assert.deepEqual(new Set(v.ids),new Set(l.ids));
    assert.equal(v.ids[0],l.ids[0]);
    assert.ok(validLayout(v));
    assert.equal(legalCells(v,1).length,63);
    assert.equal(moveLineupSlot(v,0,1),null);
    assert.equal(moveLineupSlot(v,1,63),null);
    assert.equal(moveLineupSlot(v,1,v.cells[1]),null);
    assert.ok(!validLayout({...v,cells:v.cells.with(1,v.cells[2])}));
    const swap=moveLineupSlot(v,1,v.cells[10]);
    assert.equal(swap.cells[10],v.cells[1]);
    assert.deepEqual(swap.ids,v.ids);
    assert.ok(validLayout(swap));
  }
  assert.equal(adjacentCell(8,1),null);
  const moved=moveLineupSlot(l,6,0);
  assert.equal(shapeName(moved),'4-3-3');
  assert.equal(shapeName(moveLineupSlot(l,1,31)),'3-5-2');
  const auto=detailedAutoLineup(moved,ids,cards,new Set([moved.ids[6]]));
  assert.deepEqual(auto.cells,moved.cells);
  assert.equal(auto.ids[6],moved.ids[6]);
});
import {FORMATIONS,legalCells,lineupSlots,moveLineupSlot,validLayout} from '../src/formation.js';
import {MatchCards,TEMP_IDS} from '../src/reserves.js';
import {contractLineupFor} from '../src/economy.js';
import {detailedAutoLineup,simulateMatch} from '../src/game.js';
import {tacticalEdit,opponentAdvice} from '../src/manager-advice.js';
import {positionSkills} from '../src/player-positions.js';

test('9개 기본형의 63칸 이동, 역할, 복원과 고정 선발',()=>{
  const cards=new MatchCards(dataset.cards.map(c=>[c.id,c])),ids=createStarter(dataset.cards);
  assert.equal(GRID.length,64);
  for(let i=0;i<64;i++)assert.ok(positionSkills(gridSlot(i)).length);
  for(const [formation,old] of Object.entries(FORMATIONS)){
    const source={...defaultLineup(ids,cards,formation),cells:old};
    const v=upgradeGrid(source,old);
    assert.deepEqual(v.cells,PRESETS[formation]);
    assert.equal(source.cells[0],35);
    assert.equal(v.cells[0],63);
    assert.ok(validLayout(v));
    for(let i=1;i<11;i++){
      v.roles=v.cells.map(n=>gridRoles(n).at(-1));
      for(const c of legalCells(v,i)){
        const m=moveLineupSlot(v,i,c);
        assert.ok(validLayout(m));
        assert.equal(lineupSlots(m)[i].detail,GRID[c]);
        assert.ok(legalCells(m,i).every(n=>allowed(v.cells[i]).includes(n)));
      }
    }
    assert.ok(!validLayout({...v,cells:v.cells.with(2,v.cells[1])}));
    assert.equal(moveLineupSlot(v,1,63),null);
    const after=detailedAutoLineup(v,ids,cards,new Set([v.ids[1]]));
    assert.equal(v.ids[1],after.ids[1]);assert.deepEqual(after.cells,v.cells);
  }
});
test('임시 0·1·7·11명 충원과 계약 보존 및 도감 제외',()=>{
  const cards=new MatchCards(dataset.cards.map(c=>[c.id,c]));
  const l=upgradeGrid(defaultLineup(createStarter(dataset.cards),cards));
  for(const count of [0,1,7,11]){
    const players=Object.fromEntries(l.ids.slice(0,count).map(id=>[id,{remaining:0}]));
    const wallet={players},copy=structuredClone(wallet);
    const {lineup,loans}=contractLineupFor(l,l.ids,cards,wallet,TEMP_IDS);
    assert.equal(loans.length,count);
    assert.equal(new Set(lineup.ids).size,11);
    assert.equal(cards.get(lineup.ids[0]).position,'GK');
    assert.ok(loans.every(id=>!cards.has(id)&&cards.get(id).overall===57));
    assert.deepEqual(wallet,copy);
  }
});
test('같은 전술은 수동·코치 적용이 같고 세부 위치 한 칸은 움직임을 바꾼다',()=>{
  const cards=new MatchCards(dataset.cards.map(c=>[c.id,c]));
  const l=upgradeGrid(defaultLineup(createStarter(dataset.cards),cards));
  const rival={...l,mentality:'공격적'};
  const season={id:'practice-sandbox',practicePair:true,seed:801,engine:'5',movementVersion:2,tacticalVersion:2,balanceVersion:2};
  const match=(lineup,opponent=rival,growth)=>simulateMatch(season,{id:'x',home:'a',away:'b',kickoff:1},lineup,opponent,cards,growth);
  const high={...l,grid:3,cells:[63,0,1,2,3,4,5,6,7,8,9]};
  const low={...high,cells:[63,53,54,55,56,57,58,59,60,61,62]};
  assert.ok(shapeInfo(high).warning&&shapeInfo(low).warning);
  assert.ok(match(high,low).moves);
  const advice=opponentAdvice(rival,l,k=>cards.get(k),true,k=>cards.get(k));
  const edited=tacticalEdit(advice,l).lineup;
  const manual={...l,tactic:edited.tactic,mentality:edited.mentality,instructions:edited.instructions};
  assert.equal(match(edited).moves,match(manual).moves);
  assert.notEqual(match(l).moves,match(moveLineupSlot(l,1,37)).moves);
  assert.notEqual(match(l).moves,match({...l,tactic:'다이렉트'}).moves);
  assert.notEqual(match(l).moves,match(l,{...rival,mentality:'수비적'}).moves);
  assert.notEqual(match(l).moves,match(l,rival,[Object.fromEntries(l.ids.map(k=>[k,{acceleration:3,speed:3}])),{}]).moves);
});

import {positionsOf,matchesPosition,positionFit,legacyPositionFit,POSITION_DETAIL,lineupRating} from '../src/player-positions.js';

test('라인업 원은 배치한 자리만 반영하고 이동과 복귀 시 원래 수치를 유지한다',()=>{
  const player={overall:90,position:'MF',positions:'CM,CDM|LM|V0'};
  const slot=detail=>({detail,pos:'MF'});
  const at=detail=>lineupRating(player,slot(detail));
  assert.deepEqual(['CM','CDM','LM','RM','ST','CM'].map(r=>at(r).value),[90,90,86,81,75,90]);
  assert.equal(at('RM').text,'낯선 자리 · 90 → 81 (−9) · 적응도 90%');
  assert.equal(at('CM').reduced,false);
  assert.equal(at('LM').reduced,true);
  assert.equal(lineupRating({...player,overall:85},slot('RM')).value,77);
  assert.equal(lineupRating(player,{pos:'GK',detail:'GK'}).value,null);
  assert.equal(lineupRating(null,slot('CM')).value,null);
  assert.equal(lineupRating(player,slot('CM'),{factor:.83,label:'기존 판정'}).value,75);
  assert.equal(player.overall,90);
});
test('시즌 카드 전부와 임시 선수의 허용 칸 판정 및 필터',()=>{
  const cards=new MatchCards(dataset.cards.map(c=>[c.id,c]));
  const all=[...cards.values(),...TEMP_IDS.map(k=>cards.get(k))];
  const slots=GRID.map((_,i)=>gridSlot(i));
  assert.equal(all.length,15711);
  for(const card of all){
    const {main,other,origin}=positionsOf(card);
    assert.ok(origin&&main.length,card.id);
    assert.equal(new Set([...main,...other]).size,main.length+other.length);
    for(const p of main){
      assert.ok(POSITION_DETAIL[p]&&matchesPosition(card,'main-'+p),card.id);
      assert.equal(positionFit(card,{detail:p,pos:card.position}).factor,1);
    }
    for(const p of other){
      assert.ok(POSITION_DETAIL[p]&&matchesPosition(card,p)&&!matchesPosition(card,'main-'+p));
      assert.equal(positionFit(card,{detail:p,pos:card.position}).factor,.96);
    }
    for(const spot of slots){
      const fit=positionFit(card,spot);
      if((card.position==='GK')!==(spot.pos==='GK'))assert.equal(fit.factor,0);
      else assert.ok([1,.96,.9,.83].includes(fit.factor)&&fit.label!=='미확인',card.id);
    }
  }
});
test('멀티 주 포지션, 좌우 구분, 기존 경기와 새 경기 버전',()=>{
  const cards=new MatchCards(dataset.cards.map(c=>[c.id,c]));
  const son=cards.get('euro-2016-17-q439722');
  assert.equal(positionFit(son,gridSlot(1)).factor,1);
  assert.equal(positionFit(son,gridSlot(4)).factor,1);
  assert.equal(positionFit(son,gridSlot(7)).factor,.96);
  assert.equal(legacyPositionFit(son,gridSlot(7)).label,'미확인');
  const cm={positions:'CM,LM|RM|R20',position:'MF'};
  assert.equal(positionFit(cm,gridSlot(30)).factor,1);
  assert.equal(positionFit(cm,gridSlot(34)).factor,.96);
  assert.equal(positionFit(cm,gridSlot(4)).factor,.83);
  const lineup=upgradeGrid(defaultLineup(createStarter(dataset.cards),cards));
  const run=v=>simulateMatch({engine:'5',id:'x',seed:9,positionVersion:v,tacticalVersion:2,balanceVersion:2},
    {id:'f',kickoff:1,home:'a',away:'b'},lineup,lineup,cards);
  assert.equal(run().moves,run(1).moves);
  assert.equal(run(2).positionVersion,2);
  assert.notEqual(run(2).moves,run(1).moves);
});

import {duplicateSlots,indexPeople,person} from '../src/player-identity.js';
import {autoLineup,validateLineup} from '../src/game.js';
import {gameSide} from '../src/device-game.js';
test('한글 이름과 식별자를 함께 판정하고 누락값은 서로 구별한다',()=>{
  const group=[{nameKo:'가 · 나',sourceQid:'Q1'},{nameKo:'가나',sourceQid:'Q2'},{nameKo:'별칭',sourceQid:'Q2'},{nameKo:'가나다'},{},{}];
  indexPeople(group);
  assert.equal(new Set(group.map(person)).size,4);
  assert.equal(person(group[0]),person(group[2]));
  assert.equal(dataset.cards.every(c=>Number.isInteger(c.personIndex)),true);
});
test('손흥민 시즌 중복은 선발과 전술에서 제외하고 원본 명단을 보존한다',()=>{
  const cards=new MatchCards(dataset.cards.map(c=>[c.id,c])),starter=createStarter(dataset.cards);
  const a='euro-2010-11-p2401',b='euro-2011-12-q439722',owned=[...starter,a,b];
  const team=defaultLineup(starter,cards);
  team.ids.splice(9,2,a,b);
  const copy=structuredClone(team);
  assert.deepEqual(duplicateSlots(team.ids,cards),[[9,10]]);
  assert.ok(!validateLineup(team,owned,cards));
  for(const choose of [autoLineup,detailedAutoLineup]){
    const next=choose(team,owned,cards,new Set([b]));
    assert.equal(next.ids[10],b);
    assert.ok(!next.ids.includes(a)&&validateLineup(next,owned,cards));
    assert.deepEqual(next,choose(team,owned.toReversed(),cards,new Set([b])));
  }
  assert.equal(presetLineup(team,team,owned,new Set([b]),cards,false).ids[9],null);
  assert.ok(validateLineup(presetLineup(team,team,owned,new Set([b]),cards,true),owned,cards));
  const side=gameSide(team,{owned,players:{}},[],cards,TEMP_IDS);
  assert.ok(validateLineup(side.lineup,owned,cards));
  assert.equal(side.duplicates.length,1);
  assert.equal(side.loans.length,0);
  const short=contractLineupFor(team,team.ids,cards,{players:{[team.ids[0]]:{remaining:0}}},TEMP_IDS);
  assert.equal(short.loans.length,2);
  assert.ok(short.lineup.ids[0].startsWith('loan-GK'));
  assert.deepEqual(duplicateSlots(short.lineup.ids,cards),[]);
  assert.deepEqual(team,copy);
});
