#!/usr/bin/env python3
"""📦 현재 대여 중 탭 버튼 스크린샷 (Playwright) — 로컬 dev 서버 필요"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8793'
OUT = Path('/workspace/downloads')
OUT.mkdir(parents=True, exist_ok=True)
errors = []

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=1.5)
    page.on('pageerror', lambda exc: errors.append('[pageerror] ' + str(exc)))
    page.on('console', lambda m: errors.append('[console.error] ' + m.text) if m.type == 'error' else None)

    page.goto(BASE, wait_until='networkidle')
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=15000)
    page.click('#memberPicker .member-card:has-text("강신미")')
    page.wait_for_selector('table.grid tbody tr', timeout=20000)
    page.wait_for_selector('#loanBar .loan-tab', timeout=15000)
    page.wait_for_timeout(3600)   # '전환했습니다' 토스트가 사라진 뒤

    btn = page.inner_text('#loanBar .loan-tab')
    print('버튼 문구:', ' '.join(btn.split()))
    page.screenshot(path=str(OUT / 'fg_active_loans_closed.png'))
    print('닫힘 상태 저장')

    page.click('#loanBar .loan-tab')
    page.wait_for_selector('#loanPanel .loan-panel', timeout=15000)
    page.wait_for_timeout(3800)
    panel = page.inner_text('#loanPanel')
    print('패널 요약:', ' '.join(panel.split())[:260])
    rows = page.locator('#loanPanel .loan-row')
    print('내역 줄 수:', rows.count())
    hint = page.inner_text('#loanHint') if page.locator('#loanHint').count() else ''
    print('표 안내:', ' '.join(hint.split())[:120])
    page.screenshot(path=str(OUT / 'fg_active_loans_tab.png'))
    print('펼친 상태 저장 (fg_active_loans_tab.png)')

    # 같은 버튼 다시 누르면 전체 보기로 복귀
    page.click('#loanBar .loan-tab')
    page.wait_for_timeout(900)
    print('재클릭 후 패널 보임?', page.locator('#loanPanel .loan-panel').count() > 0)
    print('재클릭 후 표 행 수:', page.locator('table.grid tbody tr').count())

    # 모바일 화면
    mobile = browser.new_page(viewport={'width': 390, 'height': 900}, device_scale_factor=2)
    mobile.goto(BASE, wait_until='networkidle')
    mobile.fill('#codeInput', '1234')
    mobile.click('#enterForm button[type=submit]')
    mobile.wait_for_selector('#memberPicker .member-card', timeout=15000)
    mobile.click('#memberPicker .member-card:has-text("강신미")')
    mobile.wait_for_selector('#loanBar .loan-tab', timeout=20000)
    mobile.click('#loanBar .loan-tab')
    mobile.wait_for_selector('#loanPanel .loan-panel', timeout=15000)
    mobile.wait_for_timeout(3800)
    mobile.screenshot(path=str(OUT / 'fg_active_loans_mobile.png'))
    print('모바일 저장')

    browser.close()

print('오류:', errors[:6] if errors else '없음')
