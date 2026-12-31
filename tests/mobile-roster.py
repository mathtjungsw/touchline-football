import os
"""Run with Python Playwright and Chromium against npm run dev (practice only)."""
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(channel=os.getenv('TL_BROWSER_CHANNEL') or None)
    t=b.new_page(viewport={'width':390,'height':844})
    t.set_default_timeout(10000)
    errors=[]
    t.on('pageerror',errors.append)
    t.goto((sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:4201/')+'?practice=1')
    t.wait_for_timeout(1200)
    if t.locator('#tl-overlay').is_visible():t.locator('#tl-overlay button').first.click()
    t.fill('[name=name]','testclub')
    t.fill('[name=owner]','testname')
    t.click('button[type=submit]')
    t.wait_for_timeout(800)
    t.evaluate("""()=>{let k='touchline-local-v1',x=JSON.parse(localStorage.getItem(k));
      x.club.owned.forEach((id,i)=>x.wallet.players[id]={remaining:i?13:1,level:0,failures:0,renewalCount:3,lastRenewalPrice:6,renewalBasePrice:4});
      localStorage.setItem(k,JSON.stringify(x))}""")
    t.reload()
    t.wait_for_timeout(1700)
    assert t.locator('.tl-token .tl-marker').count()>=11,errors
    assert '…' not in t.locator('.tl-token .tl-marker').all_text_contents(),errors
    t.get_by_text('선수단',exact=True).last.click()
    t.click('[data-action=roster-view][data-id=list]')
    counts=t.locator('#tl-roster-list .tl-renew-count')
    assert counts.count()==15 and set(counts.all_text_contents())=={'연장 3회'},errors
    t.get_by_text('주전 보기',exact=True).last.click()
    for w in [360,390]:
        t.set_viewport_size({'width':w,'height':800})
        assert t.locator('#tl-starter-contracts').inner_text().count('연장 3회')==11
        assert t.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert not errors,errors
    print('Mobile ratings and renewal counts OK')
