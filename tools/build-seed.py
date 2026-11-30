#!/usr/bin/env python3
"""
boardgame-20 — 초기 시드 생성기
==================================================================
`downloads/boardgame_sheet.xlsx` (선생님 5명의 보드게임 공유 시트)를 읽어
`functions/_lib/seed.js` 를 만듭니다.

· 보드게임 보유 : 게임 587종 + 기타 물품 17종 = 604종, 보유 수량 합계 2,574개
  (시트의 '합계' 행은 5명 합계를 적은 요약 행이라 게임으로 넣지 않습니다.
   합계 행까지 더하면 5,002개가 되는데, 그것은 같은 수량을 두 번 세는 값입니다.)
· 주제별 분류   : 대분류/소분류 태그를 게임명으로 연결 (정확 일치 → 공백·밑줄 무시 일치 → 별칭표)
· 2025년·2026년 : 날짜 칸에 적힌 게임 사용 기록을 usage_log(history)로 탑재

실행:
  python3 tools/build-seed.py
"""
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT.parent / 'downloads' / 'boardgame_sheet.xlsx'
OUT = ROOT / 'functions' / '_lib' / 'seed.js'

MEMBERS = [
    # (id, 이름, 시트에서 쓰는 짧은 이름, 색)
    (1, '강신미', '신미', '#e4572e'),
    (2, '윤정연', '정연', '#2f7d6d'),
    (3, '이민아', '민아', '#7a5bb5'),
    (4, '김선정', '선정', '#c94b7d'),
    (5, '최세현', '세현', '#2b6cb0'),
]
SHORT_TO_MEMBER = {}
for mid, name, short, _ in MEMBERS:
    SHORT_TO_MEMBER[short] = mid
    SHORT_TO_MEMBER[short + '쌤'] = mid
    SHORT_TO_MEMBER[name] = mid
    SHORT_TO_MEMBER[name + '쌤'] = mid

# 분류표의 이름과 보유표의 이름이 살짝 다른 경우 (사람이 확인한 별칭)
ALIASES = {
    '블리츠': ['블리츠 보라'],
    '워드캡쳐': ['워드캡처', '워드캡쳐 티키타카'],
    '치키멍키': ['뻔뻔하쥬 치키멍키'],
    '독수리 눈치게임': ['독수리 눈치 싸움'],
    '아이씨텐': ['아이씨10!'],
    '셈셈코드': ['셈셈코드1', '셈셈코드3'],
    '피치군': ['진짜 피치군'],
    '숨은동물찾기': ['드제코_숨은 동물 찾기'],
    '포레스트': ['포레스트 셔플'],
}

# 날짜 칸에 게임 대신 적힌 메모(휴일·복습 등) — 사용 기록에서 제외
NON_GAME = {
    '복습', '대체공휴일', '공휴일', '삼일절', '어린이날', '현충일', '광복절',
    '개천절', '한글날', '성탄절', '설날', '추석', '개교기념일', '재량휴업일',
    '휴업일', '방학', '시험', '학예회', '운동회', '체험학습', '안전교육',
    '독서교육', '생일', '행사', '수업', '연휴', '수업없음', '수업없음음',
}


def clean(text):
    if text is None:
        return ''
    s = str(text)
    s = re.sub(r'_x[0-9A-Fa-f]{4}_', '', s)
    s = s.replace('\u200b', '').replace('\xa0', ' ')
    return re.sub(r'\s+', ' ', s).strip()


def norm(text):
    return re.sub(r'[\s_\-·ㆍ.,()\[\]{}]+', '', clean(text)).lower()


def num(value):
    return int(round(float(value))) if isinstance(value, (int, float)) else 0


def read_games(wb):
    ws = wb['보드게임 보유']
    items = []
    for r in range(2, 592):          # 2~591행: 보드게임
        name = clean(ws.cell(r, 1).value)
        if not name:
            continue
        if '합계' in name:            # 요약 행은 게임이 아님
            continue
        qtys = [num(ws.cell(r, c).value) for c in range(2, 7)]
        items.append({'name': name, 'qtys': qtys, 'kind': 'game'})
    for r in range(597, ws.max_row + 1):   # <기타> 이후: 주사위·매트 등 물품
        name = clean(ws.cell(r, 1).value)
        if not name or name.startswith('<'):
            continue
        qtys = [num(ws.cell(r, c).value) for c in range(2, 7)]
        if sum(qtys) == 0:
            continue
        items.append({'name': name, 'qtys': qtys, 'kind': 'etc'})
    return items


def read_categories(wb):
    ws = wb['주제별 분류']
    out = {}
    main = ''
    for r in range(2, ws.max_row + 1):
        a, b, c = clean(ws.cell(r, 1).value), clean(ws.cell(r, 2).value), clean(ws.cell(r, 3).value)
        if a:
            main = a
        if not c:
            continue
        out[c] = {'category': main, 'subcategory': b or None}
    return out


def attach_categories(items, cat_map):
    by_norm = {}
    for item in items:
        by_norm.setdefault(norm(item['name']), []).append(item)
    hits = {}
    for name, meta in cat_map.items():
        targets = []
        if name in {i['name'] for i in items}:
            targets = [i for i in items if i['name'] == name]
        elif norm(name) in by_norm:
            targets = by_norm[norm(name)]
        else:
            alias_targets = []
            for alias in ALIASES.get(name, []):
                alias_targets += [i for i in items if i['name'] == alias or norm(i['name']) == norm(alias)]
            targets = alias_targets
        for item in targets:
            if item['name'] in hits:
                # 이미 다른 분류가 붙은 게임은 첫 분류를 유지
                continue
            hits[item['name']] = True
            item['category'] = meta['category']
            item['subcategory'] = meta['subcategory']
    return len(hits)


def parse_calendar_sheet(ws, default_year=None):
    """2025년 · 2026년 시트의 달력 블록을 읽어 (날짜, 멤버, 게임명) 목록을 만듭니다.

    머리글 모양
      · '2025년 3월' 문자열                  (2025년)
      · datetime(2024, 3, 1)                 (2023·2024년)
      · [None, 2026, '3월'] 숫자 연도 + '월'  (2026·2027년)

    한 달 블록 안에서 '1일' 칸을 기준점으로 잡고, 칸 배열(한 주 = 7칸)의
    간격만큼 더해 모든 날짜를 계산합니다. 그래서 블록 첫 줄의 지난달 29·30일과
    마지막 줄의 다음달 1~6일도 정확한 날짜로 들어갑니다.
    """
    import datetime as _dt

    year = default_year
    month = None

    def clean_header(values):
        nonlocal year, month
        found = False
        for value in values:
            if value is None:
                continue
            if hasattr(value, 'year') and hasattr(value, 'month'):
                year, month = value.year, value.month
                found = True
                continue
            if isinstance(value, (int, float)) and 1900 <= value <= 2100 and float(value).is_integer():
                year = int(value)
                found = True
                continue
            text = clean(value)
            m = re.search(r'(\d{4})\s*년\s*(\d{1,2})\s*월', text)
            if m:
                year, month = int(m.group(1)), int(m.group(2))
                found = True
                continue
            m = re.fullmatch(r'(\d{1,2})\s*월', text)
            if m and 1 <= int(m.group(1)) <= 12:
                month = int(m.group(1))
                found = True
        return found

    # 1단계: 달 블록 찾기 (머리글 줄 + 날짜 줄들)
    blocks = []
    current = None
    for r in range(1, ws.max_row + 1):
        days = [ws.cell(r, c).value for c in range(2, 9)]
        if clean_header([ws.cell(r, 1).value, ws.cell(r, 2).value, ws.cell(r, 3).value]):
            current = {'year': year, 'month': month, 'rows': []}
            blocks.append(current)
            continue
        numbers = [v for v in days if v is not None]
        if current and current['month'] and numbers and all(isinstance(v, (int, float)) and float(v).is_integer() for v in numbers):
            current['rows'].append((r, [int(v) if isinstance(v, (int, float)) else None for v in days]))

    # 2단계: 블록마다 (행,열) → 날짜 계산
    cell_dates = {}
    for block in blocks:
        rows = block['rows']
        if not rows:
            continue
        base = _dt.date(block['year'], block['month'], 1)
        anchor = None
        for ri, (r, days) in enumerate(rows):
            for ci, d in enumerate(days):
                if d == 1 and ci % 7 == (base.weekday() + 1) % 7:
                    anchor = (ri, ci)
                    break
            if anchor:
                break
        if anchor is None:
            # 1일 칸을 못 찾으면 첫 칸을 머리글 달 날짜로 가정
            ri, d = next(((i, ds[0]) for i, (r, ds) in enumerate(rows) if ds[0]), (0, 1))
            anchor = (ri, 0)
            base = base + _dt.timedelta(days=d - 1)
        for ri, (r, days) in enumerate(rows):
            for ci, d in enumerate(days):
                if d is None:
                    continue
                offset = (ri - anchor[0]) * 7 + (ci - anchor[1])
                try:
                    cell_dates[(r, 2 + ci)] = (base + _dt.timedelta(days=offset)).isoformat()
                except OverflowError:
                    pass

    # 3단계: 멤버 줄 읽기
    records = []
    current_dates = {}
    for r in range(1, ws.max_row + 1):
        dates_here = {c - 2: iso for (rr, c), iso in cell_dates.items() if rr == r}
        if dates_here:
            current_dates = dates_here
            continue
        label = clean(ws.cell(r, 1).value)
        member_id = SHORT_TO_MEMBER.get(label)
        if not member_id or not current_dates:
            continue
        for idx, date_str in current_dates.items():
            raw = ws.cell(r, 2 + idx).value
            if raw is None:
                continue
            tokens = []
            for token in re.split(r'[/,\n·+]', clean(raw)):
                token = clean(token)
                if not token:
                    continue
                m = re.match(r'복습\s*\((.*)\)', token)
                if m:
                    tokens += [clean(t) for t in re.split(r'[,/]', m.group(1))]
                    continue
                tokens.append(token)
            for token in tokens:
                if not token or token in NON_GAME or token.endswith('절') or '공휴일' in token or '없음' in token or '복습' in token or '보강' in token:
                    continue
                records.append((member_id, token, date_str))
    return records


def main():
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    items = read_games(wb)
    cat_map = read_categories(wb)
    tagged = attach_categories(items, cat_map)

    game_ids = {}
    games = []
    holdings = []
    for idx, item in enumerate(items, start=1):
        game_ids[norm(item['name'])] = idx
        game_ids.setdefault(item['name'], idx)
        games.append({
            'id': idx,
            'name': item['name'],
            'category': item.get('category'),
            'subcategory': item.get('subcategory'),
            'kind': item['kind'],
        })
        for m_idx, qty in enumerate(item['qtys']):
            if qty > 0:
                holdings.append([idx, MEMBERS[m_idx][0], qty])

    history = []
    for sheet_name, year in (('2025년', 2025), ('2026년', 2026)):
        recs = parse_calendar_sheet(wb[sheet_name], year)
        for member_id, game_name, date_str in recs:
            history.append([member_id, game_ids.get(norm(game_name)), game_name, date_str])

    # 같은 날/같은 사람/같은 게임은 한 번만
    unique = {}
    for row in history:
        unique[(row[0], row[3], norm(row[2]))] = row
    history = list(unique.values())
    history.sort(key=lambda x: (x[3], x[0], x[2]))

    seed = {
        'version': 'sheet-2026-11-30',
        'source': 'boardgame_sheet.xlsx',
        'members': [
            {'id': mid, 'name': name, 'shortName': short, 'color': color}
            for mid, name, short, color in MEMBERS
        ],
        'games': games,
        'holdings': holdings,
        'history': history,
        'stats': {
            'gameCount': sum(1 for g in games if g['kind'] == 'game'),
            'etcCount': sum(1 for g in games if g['kind'] == 'etc'),
            'itemCount': len(games),
            'totalQty': sum(h[2] for h in holdings),
            'taggedGames': tagged,
            'memberTotals': [
                sum(h[2] for h in holdings if h[1] == mid) for mid, _, _, _ in MEMBERS
            ],
            'historyCount': len(history),
            'historyYears': sorted({h[3][:4] for h in history}),
        },
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(seed, ensure_ascii=False, separators=(',', ':'))
    OUT.write_text(
        '// 자동 생성 파일 — tools/build-seed.py 로 다시 만들 수 있습니다.\n'
        '// 원본: downloads/boardgame_sheet.xlsx\n'
        'export const SEED = ' + body + ';\n',
        encoding='utf-8'
    )

    print(f'games     : {seed["stats"]["gameCount"]} (기타 {seed["stats"]["etcCount"]}) = {seed["stats"]["itemCount"]}종')
    print(f'total qty : {seed["stats"]["totalQty"]}개  member totals {seed["stats"]["memberTotals"]}')
    print(f'tagged    : {tagged} games')
    print(f'history   : {len(history)} records {seed["stats"]["historyYears"]}')
    print(f'written   : {OUT} ({OUT.stat().st_size/1024:.0f} KB)')


if __name__ == '__main__':
    main()
