// Production is already on the second standings format. Keep historic
// creation/migration tests in the emulator without shipping retired writes.
import fs from 'node:fs';
let rules=fs.readFileSync('firestore.rules','utf8').replaceAll('\r\n','\n');
function cut(a,b,repl=''){
  const i=rules.indexOf(a),j=rules.indexOf(b,i+1);
  if(i<0||j<=i)throw Error(a);
  rules=rules.slice(0,i)+repl+rules.slice(j);
}
cut('      function slot(at)','      function sides(');
cut('      function uniqueTeams','      function included(');
cut('      function roundTeams','      function onlineSlot(');
cut('      function decemberRow','      function openingTeams');
cut("c.get('tableFormat',1)!=old.get('tableFormat',1) ? validDecemberUpgrade", "c.published==old.published", "c.get('tableFormat',1)==old.get('tableFormat',1) && (");
cut(' : appendPlayoff(c,old)));','\n',' : appendPlayoff(c,old))));');
cut('      allow create: if member() && validFirst','      match /fixtures/{mid}',`      allow update: if member() && current(sid) && resource.data.get('format',1) in [2,3] &&
        onlineSeasonUpdate(request.resource.data,resource.data);
`);
// Production only accepts device-engine results. Retain read access for old replays.
cut('      match /leases/{mid}', '      match /deviceControl/lease', '      match /leases/{mid} { allow get: if member(); }\n');
cut('        function validReplay(c)', '      match /table/{uid}', '        allow read: if member();\n      }\n');
cut('    function lease(sid,mid)', '\n');
cut('      match /economyQueue/{mid}', '      match /deviceControl/lease');
// Archived tables and old schedules are read-only. The live league uses format 3.
cut('      function completeCount(', '      function openingTeams');
cut("          (sid!='s1' || old.firstKickoff", "          changes(['published'", "          old.format==3 && (old.published==0 ? at>=old.nextAt : at==old.nextAt) &&\n");
cut('          (old.format==3 ? opponentAccounting', '          c.counts.diff', '          opponentAccounting(c,old,at) &&\n');
cut('        function increment(mid)', '\n      }', '        allow get: if member();');
cut("            (f.get('playoff',0)>0 || season.get('tableFormat'", '\n        }', "            season.get('tableFormat',1)==2;");
// Auctions before sealed bidding have already closed. Keep release of old
// losing holds, but retire pre-sealed client awards from the live rules.
cut('      let first=r.token==b.token;', '    function boxRef(id)', `      return id==string(b.day) && r.token!=b.token &&
        ('closed' in r || !b.get('sealed',false)) && c.owned==old.owned &&
        getAfter(wallet(u)).data.bids=={} && getAfter(wallet(u)).data.balance==w.balance;
    }
`);
cut(' : newBid(id,resource.data,request.resource.data) ||', '\n    }', ' : newBid(id,resource.data,request.resource.data));');
// v2 and v3 share the same cells. The current editor upgrades v2 to v3
// before submission. Keep archived layouts readable, never accept v2 writes.
cut('    function gridMoves(f)', '    function gridRoles(r,c)');
cut("        l.get('grid',1)==2 ? l.cells", "        (!('cells' in l)", "        l.get('grid',1)!=2 &&\n");
cut('    function legacyInstructions(i)', '    function replayRoles(r)');
cut('            (strict ? legacyInstructions', '\n', '            l.instructions.size()<=6));');
// The retired real-time, material-card renewal flow is emulator only.
// Preserve receipt reads and all current match-count / point renewals.
cut('      function worth(tiers,materials,i)', '      allow get: if signed() && (!exists(contractLog(id))');
cut('      allow create: if own(request.resource.data.uid) && contractsEnabled() && purchase(', '\n');
cut('      function renew(old,c)', '      function applyName(c)');
rules=rules.replace('(renew(resource.data,request.resource.data) || lineupHead(request.resource.data))','lineupHead(request.resource.data)');
// Compact private function symbols only. Leave field names, paths and methods intact.
const names=new Map(),used=new Set(rules.match(/\b[A-Z]{2}\b/g));
let index=0;
for(const [,name] of rules.matchAll(/function (\w{5,})\(/g)){
  if(names.has(name))continue;
  let symbol;
  do{
    if(index>=676)throw Error('rule symbol limit');
    symbol=String.fromCharCode(65+Math.floor(index/26),65+index%26);
    index++;
  }while(used.has(symbol));
  names.set(name,symbol);
}
rules=rules.replace(/(?<![.\w])\w+(?=\()/g,name=>names.get(name)||name);
fs.writeFileSync('firestore.live.rules',rules);
