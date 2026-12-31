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
    if t.locator('#tl-overlay').is_visible():t.locator('#tl-overlay button').first.click()
    t.fill('[name=name]','testclub')
    t.fill('[name=owner]','testname')
    t.click('button[type=submit]')
    t.wait_for_timeout(800)
    t.evaluate("""()=>{
        const key='touchline-local-v1',x=JSON.parse(localStorage.getItem(key)),season=x.seasons.at(-1);
        const l=structuredClone(season.teams.find(v=>v.id==='local').lineup);
        const add=['euro-2010-11-p2401','euro-2011-12-q439722'];
        x.club.owned=[...new Set([...x.club.owned,...add])];
        l.ids.splice(9,2,...add);
        x.lineups[season.id]=[{at:Date.now()-500,lineup:l}];
        localStorage.setItem(key,JSON.stringify(x));
    }""")
    t.reload()
    t.wait_for_selector('#tl-duplicate')
    assert t.is_disabled('[data-action=submit]')
    for width in [360,390]:
        t.set_viewport_size({'width':width,'height':820})
        assert t.locator('.tl-token.tl-duplicate').count()==2
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    t.click('#tl-duplicate')
    t.click('[data-action=duplicate-apply]')
    assert t.is_hidden('#tl-duplicate')
    assert t.is_enabled('[data-action=submit]')
    t.click('[data-action=submit]')
    t.wait_for_timeout(700)
    t.reload()
    t.wait_for_selector('.tl-token')
    assert t.is_hidden('#tl-duplicate')
    t.click('[data-action=pick][data-index="6"]')
    alt=t.locator('[data-action=swap]').filter(has_text='손흥민').first
    assert '선발 중' in alt.inner_text()
    alt.click()
    t.click('[data-action=duplicate-locate]')
    alt=t.locator('[data-action=swap]').filter(has_text='손흥민').first
    assert '선발 중' not in alt.inner_text()
    alt.click()
    assert t.is_hidden('#tl-duplicate')
    assert t.is_enabled('[data-action=submit]')
    assert not errors,errors
    print('Mobile duplicate prevention OK')
