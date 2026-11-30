#!/usr/bin/env python3
"""FunnyGame 화면 미리보기 스크린샷 (Playwright/Chromium)

로컬 서버(tools/dev-server.mjs)를 먼저 띄운 뒤 실행합니다.
  python3 tools/screenshot.py http://localhost:8791
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787'
OUT = Path('/workspace/downloads')
OUT.mkdir(parents=True, exist_ok=True)

errors = []

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1440, 'height': 960}, device_scale_factor=1.5)
    page.on('console', lambda msg: errors.append(f'[console.{msg.type}] {msg.text}') if msg.type in ('error', 'warning') else None)
    page.on('pageerror', lambda exc: errors.append(f'[pageerror] {exc}'))

    page.goto(BASE, wait_until='networkidle')
    page.wait_for_timeout(400)
    page.screenshot(path=str(OUT / 'boardgame_preview_1_login.png'))
    print('1) 로그인 화면 저장')

    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=8000)
    page.wait_for_timeout(300)
    page.screenshot(path=str(OUT / 'boardgame_preview_2_member.png'))
    print('2) 본인 선택 화면 저장')

    page.click('#memberPicker .member-card:has-text("강신미")')
    page.wait_for_timeout(800)
    page.click('#tabbar .tab[data-tab="holds"]')
    page.wait_for_selector('table.grid tbody tr', timeout=10000)
    page.wait_for_timeout(600)
    page.screenshot(path=str(OUT / 'boardgame_preview_3_holds.png'))
    print('3) 보유 게임 화면 저장')

    # 검색
    page.fill('#gameSearch', '서펜티나')
    page.wait_for_timeout(900)
    page.screenshot(path=str(OUT / 'boardgame_preview_4_search.png'))
    print('4) 검색 화면 저장')

    # 신청 → 매칭 모달
    page.click('table.grid tbody tr:first-child [data-action="need-game"]')
    page.wait_for_selector('#needGameInput', timeout=8000)
    page.fill('#needQty', '5')
    page.wait_for_timeout(200)
    page.click('#needForm button[type=submit]')
    page.wait_for_selector('.modal', timeout=8000)
    page.wait_for_timeout(700)
    page.screenshot(path=str(OUT / 'boardgame_preview_5_match.png'))
    print('5) 매칭 모달 저장')

    # 자동 매칭 실행 → 신청 현황 확인
    auto = page.query_selector('[data-action="auto-match"]')
    if auto:
        auto.click()
        page.wait_for_timeout(1400)
    close_btn = page.query_selector('.modal-head [data-action="close-modal"]')
    if close_btn:
        close_btn.click()
        page.wait_for_timeout(800)
    page.screenshot(path=str(OUT / 'boardgame_preview_6_needs.png'))
    print('6) 신청 현황 저장')

    # 이번 주 대여 및 반납
    page.click('#tabbar .tab[data-tab="week"]')
    page.wait_for_timeout(1200)
    page.screenshot(path=str(OUT / 'boardgame_preview_7_week.png'))
    print('7) 이번 주 대여 및 반납 저장')

    # 이력
    page.click('#tabbar .tab[data-tab="history"]')
    page.wait_for_timeout(1400)
    page.screenshot(path=str(OUT / 'boardgame_preview_8_history.png'), full_page=True)
    print('8) 이력 화면 저장')

    # 모바일 화면
    mobile = browser.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    mobile.goto(BASE, wait_until='networkidle')
    mobile.wait_for_timeout(300)
    mobile.screenshot(path=str(OUT / 'boardgame_preview_9_mobile_login.png'))
    mobile.fill('#codeInput', '1234')
    mobile.click('#enterForm button[type=submit]')
    mobile.wait_for_selector('#memberPicker .member-card', timeout=8000)
    mobile.click('#memberPicker .member-card:has-text("강신미")')
    mobile.wait_for_selector('table.grid tbody tr', timeout=10000)
    mobile.wait_for_timeout(800)
    mobile.screenshot(path=str(OUT / 'boardgame_preview_10_mobile_holds.png'))
    print('9-10) 모바일 화면 저장')

    browser.close()

if errors:
    print('\n콘솔 오류/경고:')
    for e in errors:
        print(' ', e)
else:
    print('\n콘솔 오류 없음')
