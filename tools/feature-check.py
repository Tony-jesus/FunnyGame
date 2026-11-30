#!/usr/bin/env python3
"""FunnyGame — 일괄 등록·멤버 관리·특이사항 화면 점검 + 스크린샷"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787'
OUT = Path('/workspace/downloads')
errors = []

def step(msg):
    print('·', msg)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1440, 'height': 960}, device_scale_factor=1.5)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    page.goto(BASE, wait_until='networkidle')
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=10000)
    page.click('#memberPicker .member-card:has-text("강신미")')
    page.wait_for_selector('table.grid tbody tr', timeout=10000)
    step('입장 · 보유 목록')

    # 1) 텍스트 일괄 등록
    page.click('[data-action="bulk-open"]')
    page.wait_for_selector('#bulkText', timeout=5000)
    page.fill('#bulkText', 'UI테스트게임 2\n서펜티나 1\n가문의왕관, 1')
    page.click('[data-action="bulk-preview"]')
    page.wait_for_selector('#bulkPreview .summary-line', timeout=8000)
    page.wait_for_timeout(500)
    page.screenshot(path=str(OUT / 'boardgame_preview_11_bulk.png'))
    txt = page.inner_text('#bulkPreview')
    assert '새 게임 1종' in txt and '수량 변경' in txt, txt
    step('일괄 등록 미리보기 — ' + txt.split('\n')[0])
    page.click('[data-action="bulk-apply"]')
    page.wait_for_timeout(1400)
    assert page.query_selector('.modal') is None, '적용 후 모달 닫힘'
    page.fill('#gameSearch', 'UI테스트게임')
    page.wait_for_timeout(900)
    row = page.inner_text('table.grid tbody tr')
    assert 'UI테스트게임' in row and '2' in row
    step('일괄 등록 적용 → 검색에서 확인')

    # 2) 멤버 추가
    page.click('#tabbar .tab[data-tab="settings"]')
    page.wait_for_selector('#codeForm', timeout=8000)
    page.click('[data-action="member-add"]')
    page.wait_for_selector('#memName', timeout=5000)
    page.fill('#memName', '박하늘')
    page.fill('#memShort', '하늘')
    page.click('#memberForm button[type=submit]')
    page.wait_for_timeout(1400)
    assert '박하늘' in page.inner_text('.admin-list'), page.inner_text('.admin-list')
    page.screenshot(path=str(OUT / 'boardgame_preview_12_members.png'), full_page=True)
    step('새 멤버 추가 → 설정 목록에 표시')

    page.click('#tabbar .tab[data-tab="holds"]')
    page.wait_for_selector('table.grid thead th', timeout=8000)
    headers = page.inner_text('table.grid thead')
    assert '하늘' in headers, headers
    step('보유 표 6번째 열에 새 멤버 표시')

    # 3) 특이사항 — 서펜티나를 최세현에게서 1개 빌려 반납하며 메모
    page.fill('#gameSearch', '서펜티나')
    page.wait_for_timeout(800)
    page.click('table.grid tbody tr:first-child [data-action="need-game"]')
    page.wait_for_selector('#needGameInput', timeout=6000)
    page.fill('#needQty', '6')
    page.click('#needForm button[type=submit]')
    page.wait_for_selector('.modal', timeout=8000)
    page.click('[data-action="auto-match"]')
    page.wait_for_timeout(1400)
    # 대여 관리로 이동해 받았어요 → 반납(메모)
    page.click('#tabbar .tab[data-tab="rentals"]')
    page.wait_for_selector('table.grid tbody tr', timeout=8000)
    page.wait_for_timeout(400)
    page.screenshot(path=str(OUT / 'boardgame_preview_16_rentals.png'))
    loan_row = 'table.grid tbody tr:has-text("최세현")'
    page.click(loan_row + ' [data-action="alloc-activate"]')
    page.wait_for_timeout(1000)
    page.click(loan_row + ' [data-action="alloc-return"]')
    page.wait_for_selector('#returnMemo', timeout=6000)
    page.fill('#returnMemo', '주사위 1개 분실')
    page.screenshot(path=str(OUT / 'boardgame_preview_13_return.png'))
    page.click('#returnForm button[type=submit]')
    page.wait_for_timeout(1500)
    step('반납 메모 입력 → 특이사항 기록')

    page.click('#tabbar .tab[data-tab="holds"]')
    page.fill('#gameSearch', '서펜티나')
    page.wait_for_timeout(900)
    chip = page.query_selector('.note-chip')
    assert chip is not None, '게임 이름 옆 ⚠ 배지'
    step('보유 목록에 ⚠ 특이사항 배지 표시')
    chip.click()
    page.wait_for_selector('.note-row', timeout=6000)
    page.wait_for_timeout(400)
    page.screenshot(path=str(OUT / 'boardgame_preview_14_notes.png'))
    assert '주사위 1개 분실' in page.inner_text('.note-row')
    # 수정 → 해결
    page.click('[data-action="note-edit"]')
    page.wait_for_selector('#noteEditText', timeout=5000)
    page.fill('#noteEditText', '주사위 1개 분실 (보충 필요)')
    page.click('#noteEditForm button[type=submit]')
    page.wait_for_timeout(1200)
    assert '보충 필요' in page.inner_text('.note-row')
    page.click('[data-action="note-resolve"]')
    page.wait_for_timeout(1200)
    assert '해결됨' in page.inner_text('.note-row')
    page.click('[data-action="close-modal"]')
    page.wait_for_timeout(600)
    assert page.query_selector('.note-chip') is None, '해결 후 배지 사라짐'
    step('특이사항 수정 → 해결 → 배지 사라짐')

    # 4) 멤버 비활성화 (박하늘 — 대여 없음)
    page.click('#tabbar .tab[data-tab="settings"]')
    page.wait_for_selector('.admin-list', timeout=6000)
    page.on('dialog', lambda d: d.accept())
    page.wait_for_timeout(600)
    page.click('.admin-row:has-text("박하늘") [data-action="member-toggle"]')
    page.wait_for_timeout(1400)
    admin = page.inner_text('.admin-list')
    assert '비활성' in admin
    page.screenshot(path=str(OUT / 'boardgame_preview_15_members.png'), full_page=True)
    step('멤버 비활성화 → 목록에 비활성 표시')

    browser.close()

if errors:
    print('\n오류:')
    for e in errors:
        print(' ', e)
    sys.exit(1)
print('\n화면 점검 완료 — 오류 없음')
