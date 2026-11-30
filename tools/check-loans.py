#!/usr/bin/env python3
"""📦 대여 중 현황 — 반납 후 건수가 즉시 줄어드는지 확인 (Playwright)"""
import sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8793'

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={'width': 1440, 'height': 1000})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    page.goto(BASE, wait_until='networkidle')
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=15000)
    page.click('#memberPicker .member-card:has-text("강신미")')
    page.wait_for_selector('#loanBar .loan-tab', timeout=20000)
    page.wait_for_timeout(1500)
    before = ' '.join(page.inner_text('#loanBar .loan-tab').split())
    print('1) 처음 버튼:', before)

    page.click('#loanBar .loan-tab')
    page.wait_for_selector('#loanPanel .loan-panel', timeout=15000)
    page.wait_for_timeout(800)
    print('2) 펼친 내역 줄:', page.locator('#loanPanel .loan-row').count())

    # 내 대여 관리 → 빌린 것 하나 반납
    page.click('#tabbar .tab[data-tab="rentals"]')
    page.wait_for_selector('#main table.grid tbody tr', timeout=15000)
    page.wait_for_timeout(600)
    btn = page.locator('#main tbody button:has-text("반납 완료")').first
    if btn.count() == 0:
        print('반납할 빌린 건이 없습니다.')
    else:
        btn.click()
        page.wait_for_selector('#returnForm', timeout=8000)
        page.click('#returnForm .btn.filled')
        page.wait_for_timeout(1500)
        print('3) 반납 완료 처리')

    page.click('#tabbar .tab[data-tab="holds"]')
    page.wait_for_selector('#loanBar .loan-tab', timeout=15000)
    page.wait_for_timeout(1500)
    after = ' '.join(page.inner_text('#loanBar .loan-tab').split())
    print('4) 반납 후 버튼:', after)
    assert page.locator('#loanPanel .loan-panel').count() == 0, '탭 이동 후에는 접힌 기본 화면이어야 합니다'
    print('5) 탭 이동 후에는 접힌 기본 화면 ✓')

    # 검색어 입력해도 버튼 수가 유지되는지
    page.fill('#gameSearch', '카탄')
    page.wait_for_timeout(1200)
    print('6) 검색 후 버튼:', ' '.join(page.inner_text('#loanBar .loan-tab').split()))
    print('오류:', errors if errors else '없음')
    b.close()
