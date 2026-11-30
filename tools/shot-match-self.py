#!/usr/bin/env python3
"""매칭 모달 내 보유 행 · 내 대여 관리 현 상태 열 · 현 위치 변경 시각 스크린샷
  LD_LIBRARY_PATH=/workspace/tmp/libs python3 tools/shot-match-self.py http://localhost:8793
"""
import re
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8793'
OUT = Path('/workspace/downloads')
OUT.mkdir(parents=True, exist_ok=True)
errors = []
STAMP = re.compile(r'^\d{2}/\d{2} \d{2}:\d{2}$')

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1280, 'height': 1000}, device_scale_factor=2)
    page.on('pageerror', lambda exc: errors.append('[pageerror] ' + str(exc)))
    page.on('console', lambda m: errors.append('[console.error] ' + m.text) if m.type == 'error' else None)

    page.goto(BASE, wait_until='networkidle')
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=15000)
    page.click('#memberPicker .member-card:has-text("김선정")')
    page.wait_for_selector('#gameSearch', timeout=20000)
    page.wait_for_timeout(3000)

    # 13비버의 전설 = 김선정 보유 1개 → 2개 신청하면 내 보유 1 + 1 부족
    page.fill('#gameSearch', '13비버')
    page.wait_for_timeout(1400)
    page.click('table.grid tbody tr:first-child [data-action="need-game"]')
    page.wait_for_selector('#needQty', timeout=8000)
    page.fill('#needQty', '2')
    page.wait_for_timeout(300)
    page.click('#needForm button[type=submit]')
    page.wait_for_selector('.modal .cand.self', timeout=10000)
    page.wait_for_timeout(900)

    modal_text = ' '.join(page.inner_text('.modal').split())
    print('모달:', modal_text[:300])
    print('내 보유 행 수:', page.locator('.modal .cand.self').count())
    print('체크됨:', page.locator('.modal .cand.self input[type=checkbox]').is_checked())
    print('수량칸 값:', page.locator('.modal .cand.self .qty-input').input_value())
    print('첫 줄 class:', page.locator('.modal .cand-list .cand').first.get_attribute('class'))
    print('첫 줄 이름:', ' '.join(page.locator('.modal .cand-list .cand').first.inner_text().split()))
    page.locator('.modal').screenshot(path=str(OUT / 'fg_match_with_self.png'))
    page.screenshot(path=str(OUT / 'fg_match_with_self_page.png'))
    print('저장: downloads/fg_match_with_self.png')

    # 자동 체크된 윤정연 1개로 매칭 완료 → 내 대여 관리에 대여 요청 생김
    page.click('.modal [data-action="manual-match"]')
    page.wait_for_timeout(2500)
    page.click('#tabbar .tab[data-tab="rentals"]')
    page.wait_for_selector('table.grid tbody tr', timeout=15000)
    page.wait_for_timeout(1200)

    heads = [t.strip() for t in page.locator('table.grid thead th').all_inner_texts()]
    print('열 이름:', heads)
    print('마지막 열:', heads[-1])
    page.screenshot(path=str(OUT / 'fg_rentals_actions.png'))
    print('저장: downloads/fg_rentals_actions.png')

    # 받았어요 → 첫 탭에서 📦 대여 중 건수 · 📍 현 위치 시각 확인
    page.locator('[data-action="alloc-activate"]').first.click()
    page.wait_for_timeout(3000)
    page.click('#tabbar .tab[data-tab="holds"]')
    page.wait_for_selector('#loanBar', timeout=15000)
    page.wait_for_timeout(3000)

    bar = ' '.join(page.inner_text('#loanBar').split())
    print('대여 중 버튼:', bar)
    page.fill('#gameSearch', '13비버')
    page.wait_for_timeout(1600)
    row = page.locator('table.grid tbody tr:first-child')
    where = ' '.join(row.inner_text().split())
    print('첫 줄:', where[:220])
    where_lines = page.locator('.where-line')
    print('현 위치 줄 수:', where_lines.count())
    if where_lines.count():
        print('현 위치:', ' '.join(where_lines.first.inner_text().split()))
    row.screenshot(path=str(OUT / 'fg_where_changed_time.png'))
    page.screenshot(path=str(OUT / 'fg_holds_after_activate.png'))
    print('저장: downloads/fg_where_changed_time.png')

    browser.close()

print('오류:', errors[:6] if errors else '없음')
