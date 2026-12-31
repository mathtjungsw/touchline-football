import os
"""Run with Python Playwright and Chromium against npm run dev (practice only)."""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(channel=os.getenv('TL_BROWSER_CHANNEL') or None)
    t=b.new_page(viewport={'width':390,'height':844})
    t.set_default_timeout(10000)
    errors=[]
    t.on('pageerror',errors.append)
    t.goto('http://127.0.0.1:4201/?practice=1')
    t.wait_for_timeout(1200)
    if t.locator('#tl-overlay').is_visible():t.locator('#tl-overlay button').first.click()
    t.fill('[name=name]','testclub')
    t.fill('[name=owner]','testname')
    t.click('button[type=submit]')
    t.wait_for_timeout(800)
    t.evaluate("""()=>{let k='touchline-local-v1',x=JSON.parse(localStorage.getItem(k));x.wallet.balance=500;localStorage.setItem(k,JSON.stringify(x))}""")
    t.reload()
    t.wait_for_timeout(1200)
    t.click('[data-action=pick][data-index="9"]')
    t.click('[data-action=money-lineup-renew]')

    if t.locator('[data-action=money-renew]').count():t.click('[data-action=money-renew]')
    t.click('[data-action=money-review-renew]')
    assert '30 → 40경기' in t.locator('#tl-overlay').inner_text()
    t.click('[data-action=money-commit]')
    t.wait_for_timeout(500)
    assert t.evaluate("JSON.parse(localStorage.getItem('touchline-local-v1')).wallet.balance") < 500
    assert not errors, errors
    print('Mobile renewal OK')
