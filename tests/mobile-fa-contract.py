import os
"""Run with Python Playwright and Chromium against npm run dev (practice only)."""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(channel=os.getenv('TL_BROWSER_CHANNEL') or None)
    t=b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    t.set_default_timeout(6000)
    errors=[]
    t.on('pageerror',errors.append)
    t.goto('http://127.0.0.1:4201/?practice=1',wait_until='domcontentloaded',timeout=30000)
    t.wait_for_timeout(1500)
    if t.locator('#tl-overlay').is_visible():t.locator('#tl-overlay button').first.click()
    t.fill('[name=name]','testclub')
    t.fill('[name=owner]','testname')
    t.click('button[type=submit]')
    t.wait_for_timeout(800)
    t.evaluate("""()=>{let k='touchline-local-v1',x=JSON.parse(localStorage.getItem(k));x.club.owned.forEach((id,i)=>x.wallet.players[id]={remaining:i+1,level:0,failures:0});localStorage.setItem(k,JSON.stringify(x))}""")
    t.reload()
    t.wait_for_timeout(1200)
    t.get_by_text('FA 시장',exact=True).last.click()
    t.click('[data-fa=sales]')
    t.click('[data-fa=list]')
    first=t.inner_text('#fa-contract')
    t.fill('#fa-amount','77')
    t.select_option('#fa-pick',index=1)
    label=t.inner_text('#fa-contract')
    print(first,label,t.locator('#fa-pick option:checked').text_content())
    assert first!=label and label.removeprefix('계약 ') in t.locator('#fa-pick option:checked').text_content()
    assert t.input_value('#fa-amount')=='77'
    assert t.evaluate("document.documentElement.scrollWidth")<=390
    t.click('[data-fa=list-check]')
    assert label.split()[-1] in t.inner_text('#tl-overlay')
    assert not errors,errors
    print('OK')
