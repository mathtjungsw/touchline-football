import os
"""Run with Python Playwright and Chromium against npm run dev (practice only)."""
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(channel=os.getenv('TL_BROWSER_CHANNEL') or None)
    t=b.new_page(viewport={'width':390,'height':844})
    t.set_default_timeout(30000)
    errors=[]
    t.on('pageerror',errors.append)
    t.goto((sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:4201/')+'?practice=1')
    t.wait_for_selector('[name=name]')
    t.wait_for_timeout(1200)
    if t.locator('#tl-overlay').is_visible():t.locator('#tl-overlay button').first.click()
    t.fill('[name=name]','testclub')
    t.fill('[name=owner]','testname')
    t.click('button[type=submit]')
    t.wait_for_timeout(800)
    t.evaluate("""()=>{const k='touchline-local-v1',x=JSON.parse(localStorage.getItem(k)),s=x.seasons.at(-1),l=structuredClone(s.teams.find(v=>v.id==='local').lineup);const a='euro-2014-15-q142794';x.club.owned.push(a);l.ids[9]=a;x.lineups[s.id]=[{at:Date.now()-500,lineup:l}];x.wallet.balance=500;x.wallet.players[a]={remaining:15,level:0,failures:3};localStorage.setItem(k,JSON.stringify(x))}""")
    def start(roll):
        t.reload()
        t.wait_for_timeout(1200)
        print(t.locator('body').inner_text()[:90],errors,flush=True)
        t.wait_for_selector('.tl-token',timeout=8000)
        t.evaluate('Math.random=()=>'+str(roll))
        t.click('[data-action=pick][data-index="9"]')
        t.click('[data-action=money-lineup-upgrade]')
        t.click('[data-action=money-auto-start]')
    def result():
        t.get_by_text('자동 강화 종료').wait_for()
        print(t.locator('#tl-overlay').inner_text()[:130])
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
        return t.evaluate("JSON.parse(localStorage.getItem('touchline-local-v1')).wallet")
    start(0.99)
    w=result()
    a='euro-2014-15-q142794'
    assert w['balance']==488 and w['players'][a]['failures']==4
    t.evaluate("""()=>{let k='touchline-local-v1',x=JSON.parse(localStorage.getItem(k));x.wallet.players['euro-2014-15-q142794'].failures=0;localStorage.setItem(k,JSON.stringify(x))}""")
    t.set_viewport_size({'width':360,'height':740})
    start(0.01)
    t.click('[data-action=money-auto-stop]')
    assert result()['balance']==476
    start(0.01)
    w=result()
    assert w['balance']==316 and w['players'][a]['level']==5
    assert not errors,errors
    b.close()
