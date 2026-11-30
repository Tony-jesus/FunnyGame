#!/usr/bin/env python3
"""FunnyGame 화면 동작 확인 (Playwright) — 로컬 서버를 먼저 띄우고 실행합니다."""
import sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787'
errors = []
log = []

def step(msg):
    log.append(msg)
    print('·', msg)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1280, 'height': 900})
    page.on('pageerror', lambda exc: errors.append(f'[pageerror] {exc}'))
    page.on('console', lambda m: errors.append(f'[console.{m.type}] {m.text}') if m.type == 'error' else None)

    page.goto(BASE, wait_until='networkidle')
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=10000)
    step('입장 코드 통과 → 본인 선택 화면')

    page.click('#memberPicker .member-card:has-text("강신미")')
    page.wait_for_selector('table.grid tbody tr', timeout=10000)
    step('강신미로 입장 → 보유 목록 표시')

    # 신청 + 직접 매칭
    page.fill('#gameSearch', '서펜티나')
    page.wait_for_timeout(800)
    page.click('table.grid tbody tr:first-child [data-action="need-game"]')
    page.wait_for_selector('#needGameInput', timeout=8000)
    page.fill('#needQty', '5')
    page.click('#needForm button[type=submit]')
    page.wait_for_selector('.modal', timeout=8000)
    summary = page.inner_text('.summary-line')
    assert '4개' in summary and '1개' in summary, summary
    step('신청 결과: ' + summary.replace('\n', ' '))

    page.click('[data-action="manual-match"]')
    page.wait_for_timeout(1600)
    assert page.query_selector('.modal') is None, '모달이 닫혀야 함'
    need_text = page.inner_text('#needList')
    assert '수량 채움' in need_text and '님 소유' in need_text and '→' in need_text, need_text
    step('선택한 사람(최세현)에게 1개 매칭 → 수량 채움')

    # 대여 관리 — 받았어요 → 연장 → 반납
    page.click('#tabbar .tab[data-tab="rentals"]')
    page.wait_for_selector('table.grid tbody tr', timeout=8000)
    page.wait_for_timeout(400)
    row_sel = 'table.grid tbody tr:has-text("최세현")'
    page.click(row_sel + ' [data-action="alloc-activate"]')
    page.wait_for_timeout(1200)
    assert '대여 중' in page.inner_text(row_sel), page.inner_text(row_sel)
    assert '님 소유' in page.inner_text(row_sel), page.inner_text(row_sel)
    step('받았어요 → 대여 중 (소유자 표시)')

    page.click(row_sel + ' [data-action="alloc-extend"]')
    page.wait_for_selector('#extDate', timeout=6000)
    page.fill('#extDate', '2026-12-20')
    page.click('#extendForm button[type=submit]')
    page.wait_for_timeout(1200)
    assert '1회' in page.inner_text(row_sel), page.inner_text(row_sel)
    step('기간 연장 → 연장 1회')

    page.click(row_sel + ' [data-action="alloc-return"]')
    page.wait_for_selector('#returnMemo', timeout=6000)
    page.fill('#returnMemo', '이상 없음')
    page.click('#returnForm button[type=submit]')
    page.wait_for_timeout(1400)
    assert '반납 완료' in page.inner_text(row_sel), page.inner_text(row_sel)
    step('반납 완료 → 가용 수량 복구')

    # 이번 주 대여 및 반납
    page.click('#tabbar .tab[data-tab="week"]')
    page.wait_for_timeout(1200)
    week_text = page.inner_text('#main')
    assert '이번 주 대여 및 반납' in week_text
    if '대여받을 게임이 없습니다' not in week_text:
        assert '님 소유' in week_text and '→' in week_text, week_text[:300]
    step('이번 주 대여 및 반납 화면 표시')

    # 이력 — 월별 상세
    page.click('#tabbar .tab[data-tab="history"]')
    page.wait_for_timeout(1500)
    txt = page.inner_text('#main')
    assert '월별 사용' in txt and '월 기록' in txt, '이력 월 상세'
    step('이력 화면 — 연간/월별/주별 표시')

    # 설정 — 코드 변경 후 복구
    page.click('#meButton')
    page.click('[data-action="tab"][data-tab="settings"]')
    page.wait_for_selector('#codeForm', timeout=6000)
    page.fill('#curCode', '1234')
    page.fill('#newCode', 'ui5678')
    page.fill('#newCode2', 'ui5678')
    page.click('#codeForm button[type=submit]')
    page.wait_for_timeout(1200)
    assert '바꿨습니다' in page.inner_text('#toast'), page.inner_text('#toast')
    step('입장 코드 변경 (1234 → ui5678)')

    page.fill('#curCode', 'ui5678')
    page.fill('#newCode', '1234')
    page.fill('#newCode2', '1234')
    page.click('#codeForm button[type=submit]')
    page.wait_for_timeout(1000)

    # 본인 전환
    page.click('#meButton')
    page.click('#meMenuMembers .member-row:has-text("윤정연")')
    page.wait_for_timeout(1200)
    assert page.inner_text('#meName') == '윤정연', page.inner_text('#meName')
    step('상단에서 본인 전환 (강신미 → 윤정연)')

    # 로그아웃 → 다시 입장
    page.click('#meButton')
    page.click('#meMenu [data-action="logout"]')
    page.wait_for_selector('#loginView:not(.hidden)', timeout=5000)
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=10000)
    step('로그아웃 → 1234로 다시 입장')

    browser.close()

print()
if errors:
    print('오류:')
    for e in errors:
        print(' ', e)
    sys.exit(1)
print('화면 동작 확인 완료 — 오류 없음')
