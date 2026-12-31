import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {allCardSeasons} from '../src/catalog.js';
import {validate} from './series.mjs';
const ids=new Set();
assert.equal(allCardSeasons.length,16);
for(const [i,s] of allCardSeasons.entries()){
  assert.equal(s.season,(2010+i)+'-'+(11+i));
  assert.equal(s.clubs.length,i<13?98:96);
  for(const t of s.clubs){
    const team=s.cards.filter(c=>c.clubId===t.id);
    assert.equal(team.length,20,t.name);
    assert.equal(team.filter(c=>c.squadRole==='starter').length,11,t.name);
  }
  for(const c of s.cards){
    assert(!ids.has(c.id),c.id);
    ids.add(c.id);
  }
  if(i>=9)validate(s);
}
assert.equal(ids.size,31240);
for(const page of ['index.html','admin/index.html','practice.html']){
  const html=readFileSync('dist/'+page,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,t=>t.slice(0,t.indexOf('>')+1));
  for(const [,f] of html.matchAll(/(?:src|href)="(\.\.?\/[^"?#]+)"/g)){
    if(!f.endsWith('/'))assert(statSync('dist/'+(page.startsWith('admin/')?'admin/':'')+f).isFile(),f);
  }
}
for(const file of ['firestore.live.rules','dist/sw.js'])assert(statSync(file).size>100);
console.log('Cloud check passed: 16 editions, '+ids.size+' unique cards and web entry points.');
