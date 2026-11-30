#!/usr/bin/env python3
"""반납 메모 화면 확인 + 스크린샷 (내 대여 관리 → 상태 선택기에서 '반납 완료' → 반납 메모)

  서버를 먼저 띄우고 실행합니다.
    PORT=8795 DB_FILE=.dev/boardgame.sqlite node --experimental-sqlite tools/dev-server.mjs
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 tools/shot-return-memo.py http://localhost:8795
"""
import json
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8795'
OUT = Path('/workspace/downloads')
OUT.mkdir(parents=True, exist_ok=True)
errors = []
log = []


def step(msg):
    log.append(msg)
    print('·', msg)


def today():
    return (datetime.now(timezone.utc) + timedelta(hours=9)).strftime('%Y-%m-%d')


# 프록시 환경에서도 로컬 서버로 바로 붙도록
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def api(path, method='GET', body=None, token=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    req = urllib.request.Request(
        BASE + path, method=method,
        data=None if body is None else json.dumps(body).encode('utf-8'),
        headers=headers
    )
    with OPENER.open(req) as res:
        return json.loads(res.read().decode('utf-8'))


def num(obj, key):
    for k in (key, str(key)):
        if k in obj:
            return obj[k]
    return 0


# ---- 준비: 강신미가 남의 게임 1개를 빌린 '대여 중' 건을 하나 만듭니다. ----
ME = 1
NAMES = {2: '윤정연', 3: '이민아', 4: '김선정', 5: '최세현'}
token = api('/api/enter', 'POST', {'code': '1234'})['token']
token = api('/api/switch', 'POST', {'memberId': ME}, token)['token']
games = api('/api/games?limit=300', token=token)['games']
picked = None
for g in games:
    for owner in (4, 2, 3, 5):
        if owner == ME:
            continue
        if num(g.get('available') or {}, owner) >= 1 and num(g.get('qty') or {}, ME) == 0:
            picked = (g, owner)
            break
    if picked:
        break
if not picked:
    print('대여 건을 만들 게임을 찾지 못했습니다.')
    sys.exit(1)
game, owner = picked
step('준비: %s (%s 님 소유) 1개 대여 건 생성' % (game['name'], NAMES[owner]))
need = api('/api/needs', 'POST', {'gameId': game['id'], 'qty': 1, 'useDate': today()}, token)
alloc = api('/api/needs/%d/allocate' % need['need']['id'], 'POST', {'picks': [{'memberId': owner, 'qty': 1}]}, token)
alloc_id = [a for a in alloc['need']['allocations'] if not a.get('isSelf')][0]['id']
api('/api/allocations/%d' % alloc_id, 'PATCH', {'action': 'status', 'state': 'active'}, token)
step('대여 중 상태로 시작 (대여 번호 %d)' % alloc_id)

ROW = 'table.grid tbody tr:has-text("%s")' % game['name'].replace('"', '')

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1320, 'height': 1000}, device_scale_factor=2)
    page.on('pageerror', lambda exc: errors.append('[pageerror] ' + str(exc)))
    page.on('console', lambda m: errors.append('[console.error] ' + m.text) if m.type == 'error' else None)

    page.goto(BASE, wait_until='networkidle')
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=15000)
    page.click('#memberPicker .member-card:has-text("강신미")')
    page.wait_for_selector('#tabbar', timeout=15000)
    page.click('#tabbar .tab[data-tab="rentals"]')
    page.wait_for_selector(ROW, timeout=15000)
    page.wait_for_timeout(700)

    rows = page.locator(ROW)
    row = None
    for i in range(rows.count()):
        cand = rows.nth(i)
        sel = cand.locator('select.state-select')
        if sel.count() and sel.first.input_value() == 'active':
            row = cand
            break
    assert row is not None, '대여 중 행을 찾지 못했습니다.'
    select = row.locator('select.state-select').first

    # 1) '반납 완료'를 고르면 반납 메모 모달 — 저장 전에는 상태 그대로
    select.select_option('returned')
    page.wait_for_selector('#returnForm #returnMemo', timeout=8000)
    assert '반납 메모:' not in row.inner_text(), '저장 전에는 반납 메모 줄이 없어야 함'
    assert select.input_value() == 'active', '저장 전 선택기는 원래 상태(대여 중)'
    step('반납 완료 선택 → 반납 메모 모달 (선택기는 대여 중으로 복원)')

    # 2) 취소하면 원래 상태 그대로
    page.click('.modal-foot [data-action="close-modal"]')
    page.wait_for_timeout(400)
    assert page.locator('#returnForm').count() == 0, '모달 닫힘'
    assert select.input_value() == 'active', '취소 후 선택기 대여 중'
    step('취소 → 드롭다운 원래 상태(대여 중) 복원')

    # 3) 다시 골라 메모를 적고 저장
    select.select_option('returned')
    page.wait_for_selector('#returnForm #returnMemo', timeout=8000)
    page.fill('#returnMemo', '주사위 1개 분실 · 카드 상태 양호')
    page.wait_for_timeout(350)
    shot = OUT / 'fg_return_memo.png'
    page.screenshot(path=str(shot))
    step('스크린샷: ' + str(shot))
    page.click('#returnForm button[type=submit]')
    page.wait_for_timeout(2400)
    row_text = row.inner_text()
    assert '반납 완료' in row_text, row_text
    assert '📝 반납 메모: 주사위 1개 분실' in row_text, row_text
    assert '메모 수정' in row_text, row_text
    step('저장 → 반납 완료 · 📝 반납 메모 표시 · 메모 수정 버튼')
    page.screenshot(path=str(OUT / 'fg_return_memo_saved.png'))

    # 4) 반납 완료 행에서 메모 수정
    row.locator('[data-action="alloc-return-note"]').first.click()
    page.wait_for_selector('#returnForm #returnMemo', timeout=8000)
    assert page.input_value('#returnMemo') == '주사위 1개 분실 · 카드 상태 양호', '기존 메모 채움'
    step('메모 수정 모달 — 기존 메모가 채워짐')
    page.fill('#returnMemo', '카드 2장 파손')
    page.wait_for_timeout(300)
    page.screenshot(path=str(OUT / 'fg_return_memo_edit.png'))
    page.click('#returnForm button[type=submit]')
    page.wait_for_timeout(2400)
    row_text = row.inner_text()
    assert '카드 2장 파손' in row_text and '주사위' not in row_text, row_text
    step('수정 저장 → 표에 새 메모만 남음')
    page.screenshot(path=str(OUT / 'fg_return_memo_edited.png'))

    # 5) 전체 보유 게임 현황 · 이력에도 반영되는지 서버에서 확인
    after = api('/api/games?q=' + urllib.parse.quote(game['name']), token=token)['games']
    item = [g for g in after if g['id'] == game['id']][0]
    notes = item.get('notes') or []
    assert any(n['note'] == '카드 2장 파손' for n in notes), notes
    step('전체 보유 게임 현황 ⚠ 특이사항: ' + ' / '.join(n['note'] for n in notes))

    browser.close()

if errors:
    print('\n화면 오류:')
    for e in errors:
        print('  ', e)
print('\n완료 —', len(log), '단계')
