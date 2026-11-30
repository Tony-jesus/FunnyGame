# 🎲 FunnyGame — 보드게임 셰어 (boardgame-20)

선생님들이 함께 쓰는 **보드게임 공유 · 수량 매칭 · 대여 관리** 웹앱입니다. 처음 5명(`강신미·윤정연·이민아·김선정·최세현`)으로 시작하고, **설정에서 멤버를 더하거나 이름을 바꾸고 비활성화**할 수 있습니다.
Google Material 톤의 깔끔한 화면, **Cloudflare Pages + D1** 구조라서 PC를 켜 두지 않아도 어디서든 같은 목록을 볼 수 있습니다.

| 입장 | 보유 게임 | 매칭 |
|---|---|---|
| ![로그인](docs/preview_1_login.png) | ![보유](docs/preview_3_holds.png) | ![매칭](docs/preview_5_match.png) |

| 이번 주 모임 (소유자 → 받는 사람) | 이력 (소유 → 대상) |
|---|---|
| ![모임](docs/preview_7_week.png) | ![이력](docs/preview_8_history.png) |

| 텍스트 일괄 등록 | 멤버 관리 | 특이사항 |
|---|---|---|
| ![일괄 등록](docs/preview_11_bulk.png) | ![멤버](docs/preview_12_members.png) | ![특이사항](docs/preview_14_notes.png) |

| 대여 관리 (소유자 표시) | 반납 · 특이사항 입력 |
|---|---|
| ![대여](docs/preview_16_rentals.png) | ![반납](docs/preview_13_return.png) |

---

## 1. 무엇을 할 수 있나요

1. **공통 입장 코드(기본 `1234`)** 하나로 들어와서, 5명 중 본인을 고르고 바로 사용합니다.
   - 상단 프로필에서 **본인 전환**도 바로 됩니다. (같은 기기에서 A/B 역할을 바꿔 볼 때 편함)
   - 설정에서 **입장 코드를 바꿀 수 있습니다.** 코드는 서버에 해시로만 저장됩니다.
2. **보유 게임 목록** — 게임명·주제(국어/수학/사회/과학/문제해결력/신체활동/단체)로 검색하고, 5명의 보유 수량과 **지금 빌릴 수 있는 가용 수량**을 한 표에서 봅니다.
   - 새 게임(또는 주사위·매트 같은 기타 물품) 추가, **내 보유 수량 수정**.
3. **필요 신청 · 정확 매칭** — 필요한 게임과 수량, 사용 날짜를 올리면
   - **1단계: 내 보유분에서 먼저 차감**
   - **2단계: 부족한 수량만큼 다른 4명 중 그 날짜에 여유가 있는 사람**을 후보로 보여 줌
   - **누구에게 몇 개 받을지 직접 선택**하거나 **자동 매칭**(여유 많은 사람부터)
   - 서버가 저장 전·후로 수량을 다시 확인해 **중복 대여·수량 초과가 생기지 않습니다.**
4. **대여 관리** — `대여 요청 → 대여 중 → (기간 연장) → 반납 완료` 상태 전환.
   - 연장 시 새 반납 예정일과 연장 횟수·메모가 기록됩니다.
   - **반납 완료하는 즉시 가용 수량이 복구**됩니다.
5. **이번 주 모임 챙길 목록** — 주간 대시보드
   - 내가 줄 게임(받는 사람별) / 내가 받을 게임(주는 사람별)
   - 내가 반납할 게임 / 돌려받을 게임 (연장·기한 지남 포함)
6. **사용 이력** — 연·월·주별로 누가 어떤 게임을 몇 번 썼는지 봅니다.
   - 2025·2026학년도 시트에 적혀 있던 주별 사용 기록 1,480건을 그대로 탑재했고, 이 사이트에서 생긴 대여 기록도 함께 쌓입니다.
7. **텍스트로 보유 게임 일괄 등록** — `스플렌더 2`, `카탄, 1`, `개구리 뒤집기 4개`처럼 한 줄에 하나씩 붙여 넣습니다.
   - **소유자(누구의 보유인지)를 먼저 고르고**, `더하기`(이미 있으면 수량 합산) 또는 `지정`(적은 수량으로 맞춤)을 선택합니다.
   - 없는 게임은 새 보드게임으로 등록되고, **저장 전 미리보기**에서 게임별 현재 → 적용 후 수량을 확인할 수 있습니다.
8. **멤버 관리** — 설정에서 **새 멤버 추가 · 이름/짧은 이름 수정 · 비활성화(다시 사용)**.
   - 추가한 멤버는 보유 표의 열, 수량 매칭 후보, 대여·모임 화면, 일괄 등록 소유자 목록에 바로 나옵니다.
   - 빌려주기로 했거나 대여 중인 게임이 있는 멤버는 비활성화할 수 없고, 본인은 스스로 비활성화할 수 없습니다.
9. **부속품·특이사항 기록** — 반납할 때 `주사위 1개 분실`, `이상 없음` 같은 메모를 남길 수 있습니다.
   - 메모는 그 게임 **주인(빌려준 사람)의 특이사항**으로 자동 기록되고, 보유 목록에 **⚠ 배지**로 표시됩니다.
   - 다른 사람이 그 게임을 신청·매칭할 때도 후보 옆에 주의 메모가 보입니다.
   - 특이사항은 게임별로 모아 **수정 · 해결(배지 내리기) · 삭제**할 수 있습니다. `이상 없음`으로 반납하면 기존 주의 메모가 ‘해결됨’으로 바뀝니다.
10. **원소유자 표시** — 같은 게임을 여러 명이 갖고 있어도, 모든 대여 건·주간 모임·이력에 **`○○○ 님 소유`**와 **받는 사람/주는 사람/반납 대상**이 함께 표시됩니다.
    - 예: `강신미 님 소유 · 고피쉬 자음모음 (1개) → 김선정 님께 전달`
    - 예: `윤정연 님 소유 · 서펜티나 (1개) → 윤정연 님께 반납`

---

## 2. 데이터 이야기 (중요)

원본은 선생님들이 쓰시던 구글 시트 `boardgame_sheet.xlsx` 입니다. `tools/build-seed.py` 가 아래 시트를 읽어 `functions/_lib/seed.js` 를 만듭니다.

| 시트 | 옮긴 내용 |
|---|---|
| `보드게임 보유` | 게임 587종 + 기타 물품 16종 = **603종**, 5명 보유 수량 합계 **2,574개** |
| `주제별 분류` | 대분류/소분류 태그를 게임명으로 연결 (**134종**에 태그) |
| `2025년` · `2026년` | 날짜 칸의 게임 사용 기록 **1,480건** (2025-03 ~ 2027-02, 학년도 기준) |

> **“600종 · 5,002개”가 아니라 603종 · 2,574개인 이유**
> 시트 아래쪽의 `합계` 행(685 · 561 · 323 · 266 · 593 = 2,428개)은 **게임 587종의 5명 합계를 적어 둔 요약 행**입니다.
> 이 행까지 게임처럼 더하면 같은 수량을 두 번 세게 되어 2,428 + 2,428 + 기타 146 = 5,002가 됩니다.
> 사이트에는 **요약 행을 빼고** 실제 게임·물품만 넣었습니다. 5명별 합계는 기타 포함 **강신미 728 · 윤정연 593 · 이민아 347 · 김선정 295 · 최세현 611** 입니다.

시트를 고친 뒤 데이터를 다시 만들려면:

```bash
python3 tools/build-seed.py     # openpyxl 필요, downloads/boardgame_sheet.xlsx 를 읽음
```

> 이미 배포된 D1에는 자동으로 다시 넣지 않습니다(사용자가 고친 수량 보호). 새로 넣으려면 D1을 비우고 다시 접속하거나 `seed_version` 값을 지우면 됩니다.

---

## 3. 수량 계산 규칙

`가용 수량 = 보유 수량 − 그 날짜에 이미 나가 있는 수량`

- **다른 사람에게 빌려준 것**: 사용일부터 **반납 완료 전까지** 계속 차감 (반납 예정일이 지나도 아직 안 돌아왔으면 차감)
- **내가 쓰는 것(내 보유분)**: 사용일 **당일**까지만 차감 (그날 쓰고 돌아오는 것으로 봄)
- 신청할 때는 **신청한 사용 날짜 기준**으로 가용 수량을 계산하므로, 다음 주 모임에 빌려줄 게임이 이번 주 목록에서 사라지지 않습니다.
- 매칭 저장 직후 서버가 다시 합계를 확인하고, 넘치면 방금 넣은 배정을 **되돌립니다.** (동시에 두 사람이 같은 게임을 요청해도 초과 대여 없음)

---

## 4. 로컬에서 실행

Node.js 22.5 이상(내장 `node:sqlite` 사용)이 필요합니다.

```bash
# 화면 + API 로컬 서버 (http://localhost:8787)
node --experimental-sqlite tools/dev-server.mjs

# 포트/DB 파일 바꾸기 (기본은 메모리 DB라 끄면 초기화)
PORT=8800 DB_FILE=.dev/boardgame.sqlite node --experimental-sqlite tools/dev-server.mjs
```

`public/` 은 정적 파일, `functions/api/*` 는 Cloudflare Pages Functions 와 같은 방식으로 호출됩니다.

### 테스트

```bash
node --experimental-sqlite test/run-tests.mjs
```

- 입장 코드 검증 · HMAC 토큰 · 시드 무결성(603종/2,574개/5명 합계)
- 본인 우선 차감 + 타인 여유 수량 매칭 · 수량 초과/권한 차단
- 대여 요청→대여 중→연장→반납 상태 전환과 가용 수량 복구
- 주간 모임 집계 · 연·월·주 이력 집계 · 입장 코드 변경 · 시도 제한
- 멤버 추가·이름 수정·비활성화, 비활성 멤버의 후보/합계 제외
- 텍스트 일괄 등록(미리보기·더하기·지정·초과 차단·새 게임 생성)
- 반납 특이사항 → 게임 주의 메모 자동 기록·수정·해결·삭제
- **107개 테스트 전체 통과**를 확인했습니다.

### 화면 스크린샷 다시 찍기

```bash
python3 tools/screenshot.py http://localhost:8787   # downloads/boardgame_preview_*.png
python3 tools/e2e-check.py http://localhost:8787    # 실제 클릭 흐름 점검
```

---

## 5. Cloudflare Pages + D1 배포

### ① D1 데이터베이스 만들기

Cloudflare 대시보드 → **Workers & Pages → D1 → Create database** 에서 `boardgame-db` 를 만듭니다.
(또는 터미널에서 `npx wrangler d1 create boardgame-db`)

### ② Pages 프로젝트 연결

**Workers & Pages → Create → Pages → Connect to Git** 에서 이 저장소(`Tony-jesus/FunnyGame`)를 고릅니다.

| 설정 | 값 |
|---|---|
| Framework preset | None |
| Build command | (비움) |
| Build output directory | `public` |
| Root directory | `/` |

### ③ D1 바인딩 연결 (꼭 필요)

Pages 프로젝트 → **Settings → Functions → D1 database bindings → Add binding**

| Variable name | D1 database |
|---|---|
| `DB` | 위에서 만든 `boardgame-db` |

저장한 뒤 **Deployments → Retry deployment**(또는 새 커밋 푸시)로 한 번 다시 배포하면 바인딩이 적용됩니다.

> `DB` 라는 이름이어야 합니다. 코드가 `env.DB` 로만 데이터베이스를 찾습니다.

### ④ 첫 접속

배포된 주소를 열고 **`1234`** 로 입장하면,
첫 요청에서 테이블이 자동으로 만들어지고 시트 데이터 603종·2,574개·이력 1,480건이 들어갑니다.
(첫 입장만 몇 초 걸릴 수 있고, 그다음부터는 빠릅니다.)

원하면 미리 테이블만 만들어 둘 수도 있습니다:

```bash
npx wrangler d1 execute boardgame-db --remote --file=schema.sql
```

### ⑤ (선택) 보안 키·도메인

- `SESSION_SECRET` 환경변수를 따로 두지 않아도, 서버가 D1 안에 임의의 서명 키를 한 번 만들어 씁니다.
- 커스텀 도메인은 Pages → **Custom domains** 에서 연결합니다.

---

## 6. 파일 구조

```
boardgame-20/
├─ public/                     화면 (Cloudflare Pages 가 그대로 서비스)
│  ├─ index.html               입장 · 본인 선택 · 6개 탭 화면
│  ├─ app.css                  Google Material 톤 디자인
│  ├─ app.js                   화면 로직 (검색·신청·매칭·대여·이력)
│  ├─ icon.svg / manifest.json
│  └─ _routes.json             /api/* 만 Functions 를 거치게 함
├─ functions/
│  ├─ api/enter.js             POST /api/enter — 입장 코드 확인 + 토큰
│  ├─ api/switch.js            POST /api/switch — 본인 전환
│  ├─ api/bootstrap.js         GET  /api/bootstrap — 멤버·통계·분류
│  ├─ api/games.js             GET/POST /api/games — 목록·검색·게임 추가
│  ├─ api/games/[id]/holdings.js  PUT — 내 보유 수량 수정
│  ├─ api/holdings/bulk.js       POST — 텍스트 일괄 등록/수량 업데이트(미리보기 포함)
│  ├─ api/members.js             GET/POST — 멤버 목록·추가
│  ├─ api/members/[id].js        PATCH — 이름 수정·비활성화/다시 사용
│  ├─ api/game-notes.js          GET/POST — 게임별 특이사항
│  ├─ api/game-notes/[id].js     PATCH/DELETE — 특이사항 수정·해결·삭제
│  ├─ api/needs.js             GET/POST /api/needs — 신청 목록·신청(본인 우선 차감)
│  ├─ api/needs/[id].js        GET/DELETE — 신청 상세·취소
│  ├─ api/needs/[id]/allocate.js  POST — 부족분 매칭(직접/자동)
│  ├─ api/allocations.js       GET  /api/allocations — 내 대여 목록
│  ├─ api/allocations/[id].js  PATCH — 대여 중/연장/반납/취소
│  ├─ api/week.js              GET  /api/week — 주간 모임 대시보드
│  ├─ api/history.js           GET  /api/history — 연·월·주 이력
│  ├─ api/settings.js          GET/POST — 입장 코드 변경
│  └─ _lib/                    db.js · session.js · needs.js · http.js · seed.js
├─ tools/
│  ├─ build-seed.py            엑셀 → seed.js
│  ├─ dev-server.mjs           로컬 미리보기 서버
│  ├─ screenshot.py            Playwright 스크린샷
│  └─ e2e-check.py             실제 클릭 흐름 점검
├─ test/
│  ├─ run-tests.mjs            테스트 107개
│  └─ mock-d1.mjs              node:sqlite 로 D1 흉내
├─ schema.sql                  테이블 생성 SQL (수동 실행용, 자동 생성도 됨)
├─ package.json
└─ README.md
```

---

## 7. API 요약

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/enter` | `{code, memberId?}` → 세션 토큰 (입장 코드는 해시 비교, 10회 실패 시 10분 잠금) |
| POST | `/api/switch` | `{memberId}` → 본인만 바꾼 새 토큰 |
| GET | `/api/bootstrap` | 멤버 5명 · 603종/2,574개 통계 · 주제 분류 |
| GET | `/api/games` | `q, category, kind, mine, limit, offset, date` — 5명 수량·가용 수량 |
| POST | `/api/games` | 새 게임/기타 물품 + 내 수량 |
| POST | `/api/holdings/bulk` | `{ownerId, text, mode:'add'\|'set', dryRun?}` — 텍스트 일괄 등록 |
| GET/POST | `/api/members` | 멤버 목록 / 새 멤버 추가 |
| PATCH | `/api/members/:id` | `{name?, shortName?, active?}` — 이름 수정·비활성화 |
| GET/POST | `/api/game-notes` | `?gameId=` 특이사항 목록 / 추가·갱신 |
| PATCH/DELETE | `/api/game-notes/:id` | `{note?, status?}` 수정·해결 / 삭제 |
| PUT | `/api/games/:id/holdings` | `{qty}` — 내 보유 수량 |
| GET/POST | `/api/needs` | 신청 목록 / 신청(본인 보유분 자동 차감 + 후보 반환) |
| GET/DELETE | `/api/needs/:id` | 상세+후보 / 취소 |
| POST | `/api/needs/:id/allocate` | `{picks:[{memberId,qty}], dueDate?}` 또는 `{auto:true}` |
| GET | `/api/allocations` | `scope=borrowed\|lent\|self\|all` |
| PATCH | `/api/allocations/:id` | `{action:'activate'\|'return'\|'extend'\|'cancel', dueDate?, memo?}` |
| GET | `/api/week` | `date=YYYY-MM-DD` — 주는/받는/반납/돌려받을 목록 |
| GET | `/api/history` | `year, month` — 월별·주별·기록 |
| GET/POST | `/api/settings` | 설정 조회 / `{action:'change-code', currentCode, newCode}` |

모든 API 는 `Authorization: Bearer <토큰>` 이 필요합니다. 입장 코드 원문은 어떤 응답에도 나가지 않습니다.

---

## 8. 자주 묻는 것

- **수량을 줄이고 싶은데 안 됩니다.** 지금 빌려준/쓰는 중인 수량보다 적게는 줄일 수 없습니다. 반납을 먼저 완료해 주세요.
- **같은 이름의 게임이 이미 있습니다.** 목록에서 그 게임의 내 수량을 고치면 됩니다. (중복 이름은 만들지 않습니다)
- **입장 코드를 잊었습니다.** D1의 `settings` 테이블에서 `entry_code_hash`·`entry_code_salt` 행을 지우면 기본 `1234`로 돌아갑니다.
- **시트를 다시 반영하고 싶습니다.** `python3 tools/build-seed.py` 후 커밋·배포하고, 새 D1(또는 비운 D1)에서 접속하면 새 데이터가 들어갑니다.
- **반응형**: 휴대폰에서는 탭이 짧은 이름으로 바뀌고, 표는 옆으로 밀어 보며 게임 이름 열은 고정됩니다.
- **멤버를 더했는데 표에 안 보입니다.** 설정의 `본인 전환`에서 그 멤버가 활성인지 확인해 주세요. 비활성 멤버는 표·매칭에서 빠지고 기록만 남습니다.
- **특이사항 배지를 내리고 싶습니다.** 게임 이름 옆 ⚠ 배지를 눌러 ‘해결’을 선택하거나, ‘이상 없음’으로 반납하면 됩니다.

---

데이터 원본: `downloads/boardgame_sheet.xlsx` · 만든 날짜: 2026-11-30
