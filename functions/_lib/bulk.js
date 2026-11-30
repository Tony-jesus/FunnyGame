/**
 * boardgame-20 — 텍스트 일괄 등록 파서
 * ------------------------------------------------------------------
 * 한 줄에 하나씩 `게임명 개수` 를 적으면 읽습니다.
 *   스플렌더 2
 *   카탄, 1
 *   개구리 뒤집기 4개
 *   셈셈코드1            ← 개수를 안 쓰면 1개 (이름 끝 숫자는 이름으로 봄)
 *   다빈치 코드 x2
 */
export const MAX_LINES = 200;
export const MAX_TEXT = 8000;

export function parseBulkText(text, mode) {
  const lines = String(text === undefined || text === null ? '' : text).split(/\r?\n/);
  const items = [];
  const errors = [];
  const merged = new Map();
  let usedLines = 0;

  for (let i = 0; i < lines.length; i++) {
    let raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    if (usedLines >= MAX_LINES) {
      errors.push({ line: i + 1, text: raw, message: '한 번에 ' + MAX_LINES + '줄까지만 넣을 수 있습니다.' });
      break;
    }
    usedLines += 1;
    raw = raw.replace(/^[-•*]\s*/, '');

    let name = raw;
    let qty = 1;
    let m;
    if ((m = raw.match(/^(.+?)\s*[:;,\t]\s*(\d+)\s*개?\s*$/))) {
      name = m[1]; qty = Number(m[2]);
    } else if ((m = raw.match(/^(.+?)\s*[xX×]\s*(\d+)\s*$/))) {
      name = m[1]; qty = Number(m[2]);
    } else if ((m = raw.match(/^(.+?)\s+(\d+)\s*개?\s*$/))) {
      name = m[1]; qty = Number(m[2]);
    }
    name = name.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    name = name.replace(/\s+/g, ' ');

    if (!name) {
      errors.push({ line: i + 1, text: raw, message: '게임 이름이 없습니다.' });
      continue;
    }
    if (name.length > 80) {
      errors.push({ line: i + 1, text: raw, message: '게임 이름은 80자까지입니다.' });
      continue;
    }
    if (!Number.isInteger(qty) || qty < 0 || qty > 999) {
      errors.push({ line: i + 1, text: raw, message: '수량은 0~999 사이 숫자로 적어 주세요.' });
      continue;
    }
    if (mode === 'add' && qty === 0) {
      errors.push({ line: i + 1, text: raw, message: '더하기에서는 수량이 1개 이상이어야 합니다.' });
      continue;
    }

    const key = name.toLowerCase();
    if (merged.has(key)) {
      const prev = merged.get(key);
      // 더하기: 같은 이름이 여러 줄이면 합칩니다. 지정: 마지막 값으로 정합니다.
      prev.qty = mode === 'set' ? qty : prev.qty + qty;
      prev.lines.push(i + 1);
    } else {
      const item = { name, qty, lines: [i + 1] };
      merged.set(key, item);
      items.push(item);
    }
  }

  return { items, errors, usedLines };
}
