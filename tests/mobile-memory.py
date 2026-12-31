import os
"""Run with Python Playwright and Chromium against npm run dev (practice only)."""
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(channel=os.getenv('TL_BROWSER_CHANNEL') or None)
    t=b.new_page(service_workers='block',viewport={'width':390,'height':844})
    t.set_default_timeout(60000)
    errors=[]
    t.on('pageerror',errors.append)
    t.on('pageerror',lambda e:print(e,flush=True))
    t.on('requestfailed',lambda r:print(r.url,r.failure,flush=True) if 'cards/' in r.url else None)
    t.goto((sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:4201/')+'?practice=1')
    t.wait_for_selector('[name=name]',timeout=15000)
    if t.locator('#tl-overlay').is_visible():t.locator('#tl-overlay button').first.click()
    t.fill('[name=name]','testclub')
    t.fill('[name=owner]','testname')
    t.click('button[type=submit]')
    t.wait_for_timeout(800)
    t.click('#tl-phone-nav [data-phone-page=roster]')
    t.click('[data-action=roster-view][data-id=list]')
    def change(key,value):
        t.evaluate("""([key,value])=>{const c=document.querySelector('#tl-roster-'+key);
            c.value=value;c.dispatchEvent(new Event(key==='search'?'input':'change',{bubbles:true}))}""",[key,value])
    def reload():
        t.reload()
        t.wait_for_selector('[data-page=roster]',timeout=15000)
        t.wait_for_timeout(500)
        assert t.locator('[data-page=roster]').is_visible(),errors
    change('sort','low')
    change('tier','C')
    change('search','테스트')
    reload()
    assert t.input_value('#tl-roster-search')=='테스트'
    assert t.input_value('#tl-roster-tier')=='C'
    assert t.input_value('#tl-roster-sort')=='low'
    t.click('[data-action=roster-clear]')
    assert t.input_value('#tl-roster-search')==''
    change('sort','low')
    top="document.querySelector('.tl-main').scrollTop"
    before=t.evaluate(top+'=450')
    t.wait_for_timeout(300)
    before=t.evaluate(top)
    assert before>100
    reload()
    assert t.locator('#tl-roster-list').is_visible()
    assert abs(t.evaluate(top)-before)<5,(before,t.evaluate(top))
    t.click('#tl-phone-nav [data-phone-page=lineup]')
    t.click('#tl-phone-nav [data-phone-page=roster]')
    t.wait_for_timeout(250)
    assert abs(t.evaluate(top)-before)<5,(before,t.evaluate(top))
    t.click('[data-action=roster-mode][data-id=starters]')
    reload()
    assert t.locator('#tl-starter-contracts').is_visible()
    t.click('[data-action=roster-mode][data-id=all]')
    t.click('[data-action=roster-view][data-id=cards]')
    change('sort','ability')
    change('first','workRate')
    second=t.locator('#tl-roster-second option:not(:disabled)').nth(1).get_attribute('value')
    change('second',second)
    reload()
    assert t.input_value('#tl-roster-second')==second
    assert t.locator('#tl-roster-cards').is_visible()
    t.click('[data-action=roster-select]')
    t.locator('.tl-card-detail').first.click()
    assert t.locator('.tl-squad-card[data-selected=true]').count()==1
    reload()
    assert t.locator('.tl-squad-card[data-selected=true]').count()==0
    assert t.locator('[data-action=roster-select]').get_attribute('aria-pressed')=='false'
    t.add_init_script("localStorage.setItem(Object.keys(localStorage).find(k=>k.startsWith('touchline:roster:v1:')),'{')")
    t.reload()
    t.wait_for_selector('[data-page=lineup]')
    t.click('#tl-phone-nav [data-phone-page=roster]')
    assert t.input_value('#tl-roster-sort')=='high'
    assert not errors,errors
    print('Roster preferences OK',before)
