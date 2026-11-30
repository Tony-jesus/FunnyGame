#!/usr/bin/env python3
"""FunnyGame 화면 흐름 확인 (Playwright)

로컬 미리보기 서버(tools/dev-server.mjs, 메모리 DB)를 직접 띄우고
  선점자 → 부족 사유 → 전체 멤버 현황 → 다시 신청
  → 이번 주/지난주 정산(반납·돌려받음) → 사용 이력 주별 상세
를 실제 클릭으로 확인한 뒤 서버를 끕니다. 실제 D1 에는 아무것도 쓰지 않습니다.

  PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers LD_LIBRARY_PATH=/workspace/tmp/libs \
  python3 tools/ux-check.py
"""
import os
import re
import subprocess
import sys
import time
import urllib.request
from datetime import date, timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
NODE = os.environ.get('NODE_BIN', '/workspace/tmp/nodejs/bin/node')
PORT = int(os.environ.get('PORT', '8796'))
BASE = 'http://127.0.0.1:%d' % PORT
OUT = Path('/workspace/downloads')
OUT.mkdir(parents=True, exist_ok=True)
CREDIT = 'Produced by 정헌수 (Tony Jesus Jung) in 2026 · 7underbar@gmail.com'

errors = []
STAMP = re.compile(r'\d{2}/\d{2} \d{2}:\d{2}')


def log(msg):
    print('· ' + msg, flush=True)


def wait_server(timeout=90):
    start = time.time()
    while time.time() - start < timeout:
        try:
            with urllib.request.urlopen(BASE + '/index.html', timeout=3) as res:
                if res.status == 200:
                    return True
        except Exception:
            time.sleep(0.4)
    return False


def switch_member(page, name):
    page.click('#meButton')
    page.wait_for_timeout(400)
    page.click('#meMenu [data-action="switch-member"]:has-text("%s")' % name)
    page.wait_for_timeout(1800)


def open_needs(page):
    """전체 보유 현황 → 오른쪽 위 '필요 신청 · 매칭' (보유 현황 안 하위 보기)"""
    page.click('#tabbar .tab[data-tab="holds"]')
    page.wait_for_selector('[data-action="holds-needs"]', timeout=15000)
    page.click('[data-action="holds-needs"]')
    page.wait_for_selector('#needGameInput', timeout=15000)


def submit_need(page, game, qty, use_date):
    """필요 신청 폼 작성 → 신청 → 매칭 창이 뜨면 그대로 둡니다."""
    page.fill('#needGameInput', game)
    page.wait_for_timeout(1000)
    page.click('#needComboList .combo-item')
    page.fill('#needQty', str(qty))
    page.fill('#needDate', use_date)
    page.dispatch_event('#needDate', 'change')
    page.click('#needForm button[type=submit]')
    page.wait_for_selector('.modal', timeout=15000)


def choose_owner(page, picks):
    """매칭 창에서 (멤버, 수량)만 남기고 나머지는 0으로."""
    others = page.locator('.modal [data-cand-qty]')
    for i in range(others.count()):
        el = others.nth(i)
        mid = el.get_attribute('data-cand-qty')
        if str(mid) not in [str(k) for k in picks]:
            el.fill('0')
    for mid, qty in picks.items():
        page.fill('[data-cand-qty="%s"]' % mid, str(qty))
    page.wait_for_timeout(200)
    page.click('.modal [data-action="manual-match"]')
    page.wait_for_timeout(1500)


server = subprocess.Popen(
    [NODE, '--experimental-sqlite', 'tools/dev-server.mjs'],
    cwd=str(ROOT),
    env=dict(os.environ, PORT=str(PORT)),
    stdout=subprocess.DEVNULL,
    stderr=subprocess.STDOUT,
)

try:
    if not wait_server():
        raise SystemExit('로컬 서버가 뜨지 않았습니다.')

    today = date.today()
    use_date = today.isoformat()
    last_week = (today - timedelta(days=7)).isoformat()

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=1.5)
        page.on('dialog', lambda d: d.accept())
        page.on('pageerror', lambda exc: errors.append('[pageerror] %s' % exc))
        page.on('console', lambda m: errors.append('[console.%s] %s' % (m.type, m.text)) if m.type == 'error' else None)

        page.goto(BASE, wait_until='networkidle')
        assert CREDIT in page.inner_text('#loginView'), '입장 화면 푸터'
        assert '처음에는' not in page.inner_text('#loginView'), '기본 코드 안내 없음'
        page.screenshot(path=str(OUT / 'boardgame_login_footer.png'))
        page.fill('#codeInput', '1234')
        page.click('#enterForm button[type=submit]')
        page.wait_for_selector('#memberPicker .member-card', timeout=60000)
        assert CREDIT in page.inner_text('#memberView'), '본인 선택 화면 푸터'
        page.click('#memberPicker .member-card:has-text("윤정연")')
        page.wait_for_selector('table.grid tbody tr', timeout=60000)
        tabs = page.locator('#tabbar .tab .lbl-long').all_inner_texts()
        assert tabs == ['필요 신청 · 매칭', '이번 주 대여·반납', '내 대여 관리', '이력', '설정'], tabs
        assert '필요 신청 · 매칭' in page.inner_text('#tabbar .tab.active')
        assert '전체 보유 게임 현황 (추가 가능)' in page.inner_text('.page-title')
        assert page.inner_text('#logoutButton').strip() != '', '로그아웃 버튼'
        assert CREDIT in page.inner_text('.app-credit'), '본 화면 고정 푸터'
        log('입장 → 1번 탭(필요 신청 · 매칭) 기본 화면 = 전체 보유 현황 표, 5개 탭·로그아웃·푸터 확인')
        page.click('[data-action="holds-needs"]')
        page.wait_for_selector('#needGameInput', timeout=15000)
        assert page.evaluate('location.hash') == '#needs'
        assert '← 보유 게임 표 보기' in page.inner_text('.page-head')
        log('보유 현황 → 필요 신청 · 매칭 (새 필요 신청 + 내 신청 현황)')
        page.click('[data-action="holds-table"]')
        page.wait_for_selector('table.grid tbody tr', timeout=15000)
        assert page.evaluate('location.hash') == '#holds'

        # 윤정연이 서펜티나 2개를 먼저 신청 → 강신미 화면에 선점으로 표시
        open_needs(page)
        submit_need(page, '서펜티나', 2, use_date)
        page.click('.modal [data-action="close-modal"]')
        page.wait_for_timeout(1200)
        log('윤정연이 서펜티나 2개를 먼저 신청(오늘)')

        switch_member(page, '강신미')
        page.click('#tabbar .tab[data-tab="holds"]')
        page.wait_for_selector('table.grid tbody tr', timeout=15000)
        assert '전체 보유 게임 현황 (추가 가능)' in page.inner_text('.page-title')
        page.fill('#gameSearch', '서펜티나')
        page.wait_for_timeout(1000)
        row_text = page.locator('table.grid tbody tr').first.inner_text()
        assert '선점' in row_text and '윤정연' in row_text, row_text
        assert STAMP.search(row_text), row_text
        log('보유 목록 — ' + [l for l in row_text.split('\n') if '선점' in l][0])

        # 신청 → 매칭 창(선점 현황) → 이민아에게서 1개 받기 → 1개 부족
        page.locator('table.grid tbody tr').first.locator('[data-action="need-game"]').click()
        page.wait_for_selector('#needGameInput', timeout=15000)
        page.fill('#needQty', '6')
        page.wait_for_timeout(300)
        page.click('#needForm button[type=submit]')
        page.wait_for_selector('.modal .claim-box', timeout=15000)
        claim_box = page.inner_text('.modal .claim-box')
        assert '선점 현황' in claim_box and '윤정연' in claim_box, claim_box
        assert STAMP.search(claim_box), claim_box
        page.screenshot(path=str(OUT / 'boardgame_need_modal_claims.png'), full_page=True)
        log('단건 신청 모달 선점 현황 — ' + claim_box.replace('\n', ' ')[:110])
        choose_owner(page, {3: 1})   # 이민아 1개
        needs_text = page.inner_text('#needList')
        assert '부족 1개' in needs_text, needs_text[:300]
        log('이민아에게서 1개 매칭 → 내 신청 카드에 부족 1개')

        # 부족 사유 모달
        page.click('#needList [data-action="shortage"]')
        page.wait_for_selector('#shortageBody .reason', timeout=15000)
        reason_text = page.inner_text('#shortageBody')
        assert '수량 이동 내역' in reason_text and '소유자별 보유 수량' in reason_text, reason_text[:400]
        assert '윤정연' in reason_text and '부족' in reason_text
        page.screenshot(path=str(OUT / 'boardgame_shortage_reason.png'), full_page=True)
        log('부족 사유 모달 — 소유자별 보유·이동 내역·사유')
        page.click('.modal [data-action="close-modal"]')
        page.wait_for_timeout(600)

        # 채워진 카드(초록) 하나 더
        submit_need(page, '개구리 뒤집기', 1, use_date)
        page.click('.modal [data-action="close-modal"]')
        page.wait_for_timeout(1200)
        assert '수량 채움' in page.inner_text('#needList')
        page.screenshot(path=str(OUT / 'boardgame_my_needs.png'), full_page=True)
        log('내 신청 현황 — 채움(초록)·부족(흰색) 카드 구분')

        # 전체 멤버 현황 — 전체 보유 현황 상단 버튼으로 이동
        page.click('#tabbar .tab[data-tab="holds"]')
        page.wait_for_selector('[data-action="holds-board"]', timeout=15000)
        page.click('[data-action="holds-board"]')
        page.wait_for_selector('.board-member', timeout=20000)
        page.wait_for_timeout(1000)
        board = page.inner_text('#boardGroups')
        assert '강신미' in board and '윤정연' in board, board[:300]
        assert '이민아' in board and '내 보유' in board, board[:400]
        assert '신청 없음' in board
        assert STAMP.search(board), '전체 현황 신청 시각'
        page.screenshot(path=str(OUT / 'boardgame_needs_board.png'), full_page=True)
        log('전체 멤버 현황 — 멤버별 신청·내 보유·빌린 사람·부족·신청 시각')
        page.click('[data-action="board-member"]:has-text("강신미")')
        page.wait_for_timeout(600)
        assert page.locator('.board-member').count() == 1
        page.click('[data-action="board-member"]:has-text("전체")')
        page.wait_for_timeout(600)
        page.click('[data-action="board-range"][data-range="next"]')
        page.wait_for_timeout(1200)
        assert '이 기간에 올라온 신청이 없습니다' in page.inner_text('#boardGroups')
        page.click('[data-action="board-range"][data-range="all"]')
        page.wait_for_timeout(1200)

        # 다시 신청 — 보유 표로 돌아간 뒤 필요 신청 화면
        page.click('[data-action="holds-table"]')
        page.wait_for_selector('table.grid tbody tr', timeout=20000)
        open_needs(page)
        page.wait_for_selector('#needList', timeout=15000)
        page.wait_for_timeout(600)
        card = page.locator('#needList .need-card').first
        assert '개구리 뒤집기' in card.inner_text(), card.inner_text()[:200]
        card.locator('[data-action="cancel-need"]').click()
        page.wait_for_timeout(1600)
        card = page.locator('#needList .need-card').first
        assert '다시 신청' in card.inner_text()
        card.locator('[data-action="re-need"]').click()
        page.wait_for_timeout(1600)
        if page.query_selector('.modal'):
            page.click('.modal [data-action="close-modal"]')
            page.wait_for_timeout(600)
        needs_text = page.inner_text('#needList')
        assert needs_text.count('개구리 뒤집기') >= 2
        page.screenshot(path=str(OUT / 'boardgame_reneed.png'), full_page=True)
        log('취소한 신청 → 다시 신청 (같은 내용으로 새 신청)')

        # --- 이번 주 대여 및 반납: 사용할 예정 / 사용 완료 + 전달·수령·반납·회수 ---
        # 강신미가 지난주 날짜로 서펜티나 5개 신청(내 4 + 이민아 1) → 반납 예정 오늘
        open_needs(page)
        submit_need(page, '서펜티나', 5, last_week)
        choose_owner(page, {3: 1})
        # 강신미가 새 게임을 만들고, 윤정연이 지난주 날짜로 빌려 오늘 반납 예정
        page.click('#tabbar .tab[data-tab="holds"]')
        page.wait_for_timeout(800)
        page.click('[data-action="add-game"]')
        page.wait_for_selector('#agName', timeout=10000)
        page.fill('#agName', 'E2E 대여게임')
        page.fill('#agQty', '1')
        page.click('#addGameForm button[type=submit]')
        page.wait_for_timeout(1500)
        switch_member(page, '윤정연')
        open_needs(page)
        submit_need(page, 'E2E 대여게임', 1, last_week)
        page.click('.modal [data-action="manual-match"]')
        page.wait_for_timeout(1500)
        log('지난주 대여 2건 준비 (오늘 반납 예정)')

        switch_member(page, '강신미')
        page.click('#tabbar .tab[data-tab="week"]')
        page.wait_for_selector('.week-card', timeout=15000)
        page.wait_for_timeout(1200)
        week_text = page.inner_text('.week-grid')
        assert '사용할 예정' in week_text and '사용 완료' in week_text, week_text[:400]
        assert '반납 완료' in week_text, week_text[:600]
        assert '전달 완료' in week_text or '수령 완료' in week_text, week_text[:600]
        assert '돌려받았음' in week_text, week_text
        page.screenshot(path=str(OUT / 'boardgame_week_stamps.png'), full_page=True)
        log('이번 주 대여 및 반납 — 사용할 예정/사용 완료 배지 + 전달·수령·반납·돌려받음')
        give_btn = page.locator('[data-action="week-return"][data-label="반납 완료"]')
        assert give_btn.count() == 1
        give_btn.first.click()
        page.wait_for_selector('#returnForm', timeout=10000)
        assert '반납 완료' in page.inner_text('.modal-head')
        page.fill('#returnMemo', '이상 없음')
        page.click('#returnForm button[type=submit]')
        page.wait_for_timeout(1800)
        assert page.locator('[data-action="week-return"][data-label="반납 완료"]').count() == 0
        log('반납 완료 — 메모 모달 저장 후 주간 목록에서 사라짐')
        get_btn = page.locator('[data-action="week-return"][data-label="돌려받았음"]')
        assert get_btn.count() == 1
        get_btn.first.click()
        page.wait_for_selector('#returnForm', timeout=10000)
        assert '돌려받았음' in page.inner_text('.modal-head')
        page.click('#returnForm button[type=submit]')
        page.wait_for_timeout(1800)
        assert page.locator('[data-action="week-return"][data-label="돌려받았음"]').count() == 0
        log('돌려받았음 — 저장 후 주간 목록에서 사라짐')

        # 사용 이력 — 주별 상세
        page.click('#tabbar .tab[data-tab="history"]')
        page.wait_for_selector('.week-detail', timeout=20000)
        page.wait_for_timeout(1200)
        hist = '\n'.join(page.locator('.week-detail').all_inner_texts())
        assert '님 소유' in hist, hist[:400]
        page.screenshot(path=str(OUT / 'boardgame_history_weeks.png'), full_page=True)
        log('사용 이력 — 주별 칸에 게임명·날짜·대여 소유자 표시')

        browser.close()
finally:
    server.terminate()
    try:
        server.wait(timeout=10)
    except Exception:
        server.kill()

if errors:
    print('브라우저 오류:')
    for e in errors:
        print('  ' + e)
    sys.exit(1)
print('\n선점자 · 부족 사유 · 전체 현황 · 다시 신청 · 주간 정산 · 이력 상세 확인 완료 — 브라우저 오류 없음')
