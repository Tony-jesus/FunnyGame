#!/usr/bin/env python3
"""🎬 FunnyGame '📦 현재 대여 중' 데모 데이터 — 로컬 dev 서버에 대여 내역을 만들어 둡니다."""
import json
import urllib.request
import urllib.error
from datetime import date, timedelta

BASE = 'http://127.0.0.1:8793'
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
TODAY = date.today()


def iso(d):
    return d.isoformat()


def call(path, method='GET', body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + '/api/' + path, data=data, method=method)
    req.add_header('Accept', 'application/json')
    if token:
        req.add_header('Authorization', 'Bearer ' + token)
    if data:
        req.add_header('Content-Type', 'application/json')
    try:
        with OPENER.open(req, timeout=30) as res:
            return json.loads(res.read().decode())
    except urllib.error.HTTPError as err:
        payload = err.read().decode()
        raise RuntimeError(str(err.code) + ' ' + path + ' ' + payload)


tokens = {}
for mid in range(1, 6):
    tokens[mid] = call('enter', 'POST', {'code': '1234', 'memberId': mid})['token']

names = {1: '강신미', 2: '윤정연', 3: '이민아', 4: '김선정', 5: '최세현'}


def ensure_game(name, owner, qty):
    try:
        r = call('games', 'POST', {'name': name, 'qty': qty, 'ownerId': owner}, tokens[owner])
        return r['game']['id']
    except RuntimeError as e:
        msg = str(e)
        if '409' not in msg:
            raise
        gid = json.loads(msg.split(' ', 2)[2])['gameId']
        call('games/%d/holdings' % gid, 'PUT', {'qty': qty}, tokens[owner])
        return gid


def loan(name, owner, borrower, qty=1, use_offset=-1, due_offset=None, activate=True, extend_to=None):
    gid = ensure_game(name, owner, 3)
    if borrower != owner:
        # 빌리는 사람이 같은 게임을 갖고 있으면 본인 보유분부터 차감되므로 0으로 맞춥니다.
        call('games/%d/holdings' % gid, 'PUT', {'qty': 0}, tokens[borrower])
    need = call('needs', 'POST', {'gameId': gid, 'qty': qty, 'useDate': iso(TODAY + timedelta(days=use_offset))}, tokens[borrower])['need']
    body = {'picks': [{'memberId': owner, 'qty': qty}]}
    if due_offset is not None:
        body['dueDate'] = iso(TODAY + timedelta(days=due_offset))
    call('needs/%d/allocate' % need['id'], 'POST', body, tokens[borrower])
    alloc = call('needs/%d' % need['id'], 'GET', token=tokens[borrower])['need']['allocations']
    aid = [a for a in alloc if a['providerId'] == owner][-1]['id']
    if activate:
        call('allocations/%d' % aid, 'PATCH', {'action': 'activate'}, tokens[borrower])
    if extend_to is not None:
        call('allocations/%d' % aid, 'PATCH', {'action': 'extend', 'dueDate': iso(TODAY + timedelta(days=extend_to))}, tokens[borrower])
    print('loan', name, names[owner], '→', names[borrower], 'alloc', aid)
    return aid


# 대여 중 5건 (연장·기한 지남 포함)
loan('카탄', 1, 2, use_offset=-3, due_offset=4)
loan('스플렌더', 3, 1, use_offset=-10, due_offset=-3, extend_to=-1)   # 기한 지남 + 연장 1회
loan('윙스팬', 5, 4, qty=2, use_offset=-1, due_offset=6)
loan('아그리콜라', 2, 5, use_offset=-2, due_offset=5)
loan('테라포밍 마스', 4, 3, use_offset=0, due_offset=7)
# 아직 전달 전(대여 요청) 2건
loan('브라스 버밍엄', 1, 4, use_offset=3, activate=False)
loan('카르카손', 5, 2, use_offset=4, activate=False)

print(json.dumps(call('loans', token=tokens[1])['totals'], ensure_ascii=False))
