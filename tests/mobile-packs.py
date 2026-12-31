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
    import json
    from pathlib import Path
    cards=json.loads((Path(__file__).resolve().parents[1]/'data/players-2018-19.json').read_text('utf8'))['cards']
    ids=[next(c['id'] for c in cards if c['tier']==tier) for tier in 'SBC']
    t.evaluate("""ids=>{const k='touchline-local-v1',x=JSON.parse(localStorage.getItem(k));
      x.club.owned=x.club.owned.filter(id=>!ids.includes(id));
      x.wallet.balance=500;
      x.club.pastPacks=['shop-test1','shop-test2'];
      x.pointPacks={'shop-test1':ids,'shop-test2':[ids[0],ids[2],ids[2]]};
      localStorage.setItem(k,JSON.stringify(x))}""",ids)
    for n,width in enumerate([360,390]):
        t.set_viewport_size({'width':width,'height':800})
        t.reload(wait_until='domcontentloaded')
        t.click('[data-phone-page=packs]:visible',timeout=10000)
        t.wait_for_selector('#tl-pack-source')
        for key in ['fast','B','C']:
            box=t.locator('[data-pack-pref='+key+']')
            if n==0:
                assert not box.is_checked()
                box.click()
            assert box.is_checked()
        print(t.inner_text('#tl-pack-source'),errors,flush=True)
        t.select_option('#tl-pack-source',label='포인트 구매 팩 · '+str(2-n)+'개')
        t.click('#tl-pack-actions [data-action=open-pack][data-id=shop-test'+str(1+n)+']')
        t.wait_for_selector('.tl-pack-outcome',timeout=6000)
        t.wait_for_timeout(450)
        print(t.inner_text('#tl-pack-summary'),t.inner_text('#tl-pack-status'),errors)
        assert t.locator('.tl-s-burst').count()==1
        assert not t.locator('.tl-pack-back').count()
        x=t.evaluate("JSON.parse(localStorage.getItem('touchline-local-v1'))")
        assert x['wallet']['balance']==504+n,x['wallet']['balance']
        assert [id in x['club']['owned'] for id in ids]==[True,False,False]
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors
    b.close()
