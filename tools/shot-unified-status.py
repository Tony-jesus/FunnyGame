#!/usr/bin/env python3
"""상태 3단계 통일 화면 스크린샷 (내 대여 관리 선택기 · 3배너 · 주간 카드)
  LD_LIBRARY_PATH=/workspace/tmp/libs python3 tools/shot-unified-status.py http://localhost:8793
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8793'
OUT = Path('/workspace/downloads')
OUT.mkdir(parents=True, exist_ok=True)
errors = []


def make_need(page, keyword, qty):
    if page.locator('#gameSearch').count() == 0:
        page.click('[data-action="holds-table"]')
        page.wait_for_selector('#gameSearch', timeout=15000)
        page.wait_for_timeout(1500)
    page.fill('#gameSearch', keyword)
    page.wait_for_timeout(1400)
    btns = page.locator('table.grid tbody tr [data-action="need-game"]')
    if btns.count() == 0:
        print('  검색 결과 없음:', keyword)
        return False
    btns.first.click()
    page.wait_for_selector('#needQty', timeout=8000)
    page.fill('#needQty', str(qty))
    page.wait_for_timeout(250)
    page.click('#needForm button[type=submit]')
    page.wait_for_selector('.modal', timeout=10000)
    page.wait_for_timeout(700)
    has_btn = page.locator('.modal [data-action="manual-match"]').count()
    if has_btn:
        page.click('.modal [data-action="manual-match"]')
    else:
        page.click('.modal [data-action="close-modal"]')
    page.wait_for_timeout(2800)
    return True


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1320, 'height': 1050}, device_scale_factor=2)
    page.on('pageerror', lambda exc: errors.append('[pageerror] ' + str(exc)))
    page.on('console', lambda m: errors.append('[console.error] ' + m.text) if m.type == 'error' else None)

    page.goto(BASE, wait_until='networkidle')
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=15000)
    page.click('#memberPicker .member-card:has-text("김선정")')
    page.wait_for_selector('#gameSearch', timeout=20000)
    page.wait_for_timeout(2600)

    make_need(page, '13비버', 2)      # 내 보유 1 + 윤정연 1

    # 내가 0개 가진 게임 3종을 찾아 대여 건을 더 만듭니다.
    names = page.evaluate("""async () => {
      const r = await fetch('/api/games?limit=200', { headers: { Authorization: 'Bearer ' + state.token } });
      const d = await r.json();
      const me = state.me.id;
      return (d.games || []).filter(g => !g.qty[me] && Object.values(g.qty).reduce((a, b) => a + b, 0) >= 3)
        .slice(0, 4).map(g => g.name);
    }""")
    print('후보 게임:', names)
    for kw in names:
        page.click('#tabbar .tab[data-tab="rentals"]')
        page.wait_for_timeout(1600)
        if page.locator('table.grid tbody tr', has_text='김선정 님(나)에게').count() >= 3:
            break
        page.click('#tabbar .tab[data-tab="holds"]')
        page.wait_for_timeout(1200)
        make_need(page, kw, 1)

    page.click('#tabbar .tab[data-tab="rentals"]')
    page.wait_for_selector('table.grid tbody tr', timeout=15000)
    page.wait_for_timeout(1500)
    heads = [t.strip() for t in page.locator('table.grid thead th').all_inner_texts()]
    print('열 이름:', heads)
    loan_rows = page.locator('table.grid tbody tr', has_text='김선정 님(나)에게')
    print('빌린 건 행 수:', loan_rows.count())

    def set_state(i, state, label):
        if i >= loan_rows.count():
            print('  행', i, '없음 —', label)
            return
        sel = loan_rows.nth(i).locator('select[data-alloc-state]')
        if sel.input_value() == state:
            print('  행', i, '이미', state)
            return
        sel.select_option(state)
        page.wait_for_timeout(3400)
        print('  행', i, '→', state, '(' + label + ')')

    set_state(0, 'reserved', '대여 요청')
    set_state(1, 'active', '대여 중')
    set_state(2, 'returned', '반납 완료')
    page.wait_for_timeout(1500)
    page.screenshot(path=str(OUT / 'fg_unified_status_rentals.png'))
    print('저장: downloads/fg_unified_status_rentals.png')

    barlines = [t.strip().replace('\n', ' ') for t in page.locator('#loanBar .loan-tab').all_inner_texts()] if page.locator('#loanBar .loan-tab').count() else []
    print('배너(rentals 탭):', barlines)

    # 첫 탭 — 3배너 + 반납 완료 패널
    page.click('#tabbar .tab[data-tab="holds"]')
    page.wait_for_selector('#loanBar .loan-tab', timeout=15000)
    page.wait_for_timeout(3200)
    print('배너:', [t.strip().replace('\n', ' ') for t in page.locator('#loanBar .loan-tab').all_inner_texts()])
    page.fill('#gameSearch', '')
    page.wait_for_timeout(1600)
    page.click('#loanBar .loan-tab.st-returned')
    page.wait_for_selector('#loanPanel .loan-panel', timeout=12000)
    page.wait_for_timeout(2500)
    panel = ' '.join(page.inner_text('#loanPanel').split())
    print('패널:', panel[:320])
    print('패널 내역 줄:', page.locator('#loanPanel .loan-row').count())
    page.screenshot(path=str(OUT / 'fg_unified_status.png'))
    print('저장: downloads/fg_unified_status.png')

    # 이번 주 대여·반납 — 배지만
    page.click('#tabbar .tab[data-tab="week"]')
    page.wait_for_timeout(3200)
    btns = page.locator('#main [data-action="week-return"], #main [data-action="week-activate"]').count()
    print('주간 카드 상태 버튼 수:', btns)
    print('주간 배지:', [t.strip() for t in page.locator('#main .witem .badge').all_inner_texts()][:8])
    page.screenshot(path=str(OUT / 'fg_unified_status_week.png'))
    print('저장: downloads/fg_unified_status_week.png')

    # 필요 신청 화면 — 내 신청 현황 배지
    page.click('#tabbar .tab[data-tab="holds"]')
    page.wait_for_timeout(2500)
    page.click('[data-action="holds-needs"]')
    page.wait_for_timeout(2800)
    print('내 신청 배지:', [t.strip() for t in page.locator('#needList .badge').all_inner_texts()][:12])
    print('내 신청 버튼:', [t.strip() for t in page.locator('#needList .acts .btn').all_inner_texts()][:8])
    page.screenshot(path=str(OUT / 'fg_unified_status_needs.png'))
    print('저장: downloads/fg_unified_status_needs.png')

    browser.close()

print('오류:', errors[:6] if errors else '없음')
