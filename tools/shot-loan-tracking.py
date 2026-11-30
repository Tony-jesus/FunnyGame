#!/usr/bin/env python3
"""대여 중 소유·현 위치 추적 스크린샷 (로컬 :memory: 테스트 데이터)
  LD_LIBRARY_PATH=/workspace/tmp/libs python3 tools/shot-loan-tracking.py http://localhost:8799

· 김선정이 표에서 보는 화면:
  - 최세현 소유 3개 중 3개가 김선정에게 대여 중 → 최세현 칸 '가용 0', 김선정 칸 '+3 대여 중'
  - 그중 1개는 반납 예정일이 3일 지난 건 → 📍 현 위치에 ⚠️ 반납 지연 D+3
"""
import sys
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8799'
OUT = Path('/workspace/downloads')
OUT.mkdir(parents=True, exist_ok=True)
errors = []
GAME = '촬영용 대여추적게임'


def iso(delta_days):
    import datetime
    return (datetime.date.today() + datetime.timedelta(days=delta_days)).isoformat()


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1320, 'height': 1050}, device_scale_factor=2)
    page.on('pageerror', lambda exc: errors.append('[pageerror] ' + str(exc)))
    page.on('console', lambda m: errors.append('[console.error] ' + m.text) if m.type == 'error' else None)

    page.goto(BASE, wait_until='networkidle')
    page.fill('#codeInput', '1234')
    page.click('#enterForm button[type=submit]')
    page.wait_for_selector('#memberPicker .member-card', timeout=20000)
    page.click('#memberPicker .member-card:has-text("김선정")')
    page.wait_for_selector('#gameSearch', timeout=25000)
    page.wait_for_timeout(2500)

    setup = page.evaluate(
        """async ([name, future, past]) => {
      const H = { Authorization: 'Bearer ' + state.token, 'Content-Type': 'application/json' };
      const api = async (path, method, body) => {
        const r = await fetch(path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
        return await r.json();
      };
      const out = {};
      // 최세현(5) 소유 3개
      const g = await api('/api/games', 'POST', { name, qty: 3, ownerId: 5 });
      out.game = g;
      const gid = g.game.id;
      // 1) 10일 뒤 사용으로 2개 대여 요청 → 최세현에게 배정 → 대여 중
      const n1 = await api('/api/needs', 'POST', { gameId: gid, qty: 2, useDate: future });
      const a1 = await api('/api/needs/' + n1.need.id + '/allocate', 'POST', { picks: [{ memberId: 5, qty: 2 }] });
      const alloc1 = a1.need.allocations.filter(a => !a.isSelf).map(a => a.id);
      for (const id of alloc1) await api('/api/allocations/' + id, 'PATCH', { action: 'status', state: 'active' });
      out.alloc1 = alloc1;
      // 2) 10일 전 사용(반납 예정일 3일 전) 1개 → 대여 중 (기한 지남)
      const n2 = await api('/api/needs', 'POST', { gameId: gid, qty: 1, useDate: past });
      const a2 = await api('/api/needs/' + n2.need.id + '/allocate', 'POST', { picks: [{ memberId: 5, qty: 1 }] });
      const alloc2 = a2.need.allocations.filter(a => !a.isSelf).map(a => a.id);
      for (const id of alloc2) await api('/api/allocations/' + id, 'PATCH', { action: 'status', state: 'active' });
      out.alloc2 = alloc2;
      const view = await api('/api/games?q=' + encodeURIComponent(name), 'GET');
      out.row = view.games[0];
      return out;
    }""",
        [GAME, iso(10), iso(-10)],
    )
    row = setup['row']
    print('보유 수량(멤버별):', row['qty'])
    print('가용 수량(멤버별):', row['available'])
    print('빌려온 수량(멤버별):', row['onLoan'])
    print('현 위치:')
    for w in row['whereabouts']:
        print('   -', w['state'], w['ownerName'], '→', w['holderName'], w['qty'], '개',
              '반납', w['dueDate'], '지연', w['overdue'], 'D+' + str(w['overdueDays']))

    # 표 새로고침 후 해당 게임만 보기 (배너·통계도 새로 읽기)
    page.reload(wait_until='networkidle')
    page.wait_for_selector('#gameSearch', timeout=25000)
    page.wait_for_timeout(2600)
    page.fill('#gameSearch', GAME)
    page.wait_for_timeout(2600)
    rowloc = page.locator('table.grid tbody tr', has_text=GAME).first
    print('행 텍스트:', ' '.join(rowloc.inner_text().split())[:300])
    page.screenshot(path=str(OUT / 'fg_loan_tracking_table.png'))
    print('저장: downloads/fg_loan_tracking_table.png')
    rowloc.screenshot(path=str(OUT / 'fg_loan_tracking_row.png'))
    print('저장: downloads/fg_loan_tracking_row.png')

    # 내 대여 관리 — 대여 중 목록
    page.click('#tabbar .tab[data-tab="rentals"]')
    page.wait_for_selector('table.grid tbody tr', timeout=20000)
    page.wait_for_timeout(2500)
    page.screenshot(path=str(OUT / 'fg_loan_tracking_rentals.png'))
    print('저장: downloads/fg_loan_tracking_rentals.png')

    # 모바일(아이폰 폭) — 표를 좌우로 넘겨 봐도 +N 대여 중 · 가용이 보이는지
    page.set_viewport_size({'width': 390, 'height': 844})
    page.click('#tabbar .tab[data-tab="holds"]')
    page.wait_for_selector('#gameSearch', timeout=20000)
    page.wait_for_timeout(1800)
    page.fill('#gameSearch', GAME)
    page.wait_for_timeout(2600)
    # 표를 오른쪽으로 넘겨 대여자(선정)·원소유자(세현) 칸까지 (모바일은 표가 좌우로 스크롤됩니다)
    page.evaluate("() => { const w = document.querySelector('.table-wrap'); if (w) w.scrollLeft = w.scrollWidth; }")
    page.wait_for_timeout(800)
    page.screenshot(path=str(OUT / 'fg_loan_tracking_mobile.png'), full_page=True)
    print('저장: downloads/fg_loan_tracking_mobile.png')

    print('페이지 오류:', errors or '없음')
    browser.close()
