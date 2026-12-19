'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseDateTime,
  findMemo,
  selectUpcoming,
  planCleanup,
  escapeHtml,
  toMemos,
} = require('../src/logic.js');

// 架空のテストデータ。列順: messageId, threadId, 受信日時, 差出人, 件名, 仕分け, 要約, 必要な対応, 期限, 記録日時
const HEADER = ['messageId', 'threadId', '受信日時', '差出人', '件名', '仕分け', '要約', '必要な対応', '期限', '記録日時'];

function row(overrides) {
  const base = {
    messageId: '0000000000000001',
    threadId: '00000000000000a1',
    receivedAt: '2026-12-10 09:00',
    from: '架空商事',
    subject: 'テスト件名',
    category: '要確認',
    summary: '要約です',
    action: '確認する',
    deadline: 'なし',
    recordedAt: '2026-12-11 06:40',
  };
  const v = { ...base, ...overrides };
  return [v.messageId, v.threadId, v.receivedAt, v.from, v.subject, v.category, v.summary, v.action, v.deadline, v.recordedAt];
}

test('parseDateTime: 日付のみ・日時・スラッシュ区切りを解析する', () => {
  assert.deepEqual(parseDateTime('2026-12-17'), { dateKey: 20261217, sortKey: 202612170000, hasTime: false });
  assert.deepEqual(parseDateTime('2026-12-17 09:05'), { dateKey: 20261217, sortKey: 202612170905, hasTime: true });
  assert.deepEqual(parseDateTime(' 2026/1/5 9:05 '), { dateKey: 20260105, sortKey: 202601050905, hasTime: true });
  // シートが日時に自動変換した場合の表示値（秒付き）も読む
  assert.deepEqual(parseDateTime('2026/12/13 10:40:00'), { dateKey: 20261213, sortKey: 202612131040, hasTime: true });
  assert.equal(parseDateTime('2026-12-13 10:40:60'), null);
});

test('parseDateTime: 読めない値・存在しない日付は null を返す', () => {
  for (const v of ['', 'なし', 'abc', '2026-02-30', '2026-13-01', '2026-12-17 25:00', null, undefined, '2026-12-17T09:00']) {
    assert.equal(parseDateTime(v), null, String(v));
  }
});

test('escapeHtml: HTML の特殊文字をエスケープする', () => {
  // 値は属性に入れないため、引用符はそのまま残す（CardService が実体参照を文字のまま表示するのを避ける）
  assert.equal(escapeHtml(`<b>"A&B"</b> 'x'`), `&lt;b&gt;"A&amp;B"&lt;/b&gt; 'x'`);
  assert.equal(escapeHtml(null), '');
});

test('toMemos: 見出し行を除き、行番号（2始まり）を付ける。空行は除く', () => {
  const memos = toMemos([HEADER, row({}), ['', '', '', '', '', '', '', '', '', ''], row({ messageId: 'x' })]);
  assert.deepEqual(memos.map((m) => m.rowNumber), [2, 4]);
  assert.equal(memos[0].category, '要確認');
});

test('findMemo: messageId の一致を優先する', () => {
  const memos = toMemos([
    HEADER,
    row({ messageId: 'AAAA000000000001', threadId: 't1', recordedAt: '2026-12-12 06:40' }),
    row({ messageId: 'aaaa000000000002', threadId: 't1', recordedAt: '2026-12-11 06:40' }),
  ]);
  const result = findMemo(memos, ' AAAA000000000002 ', 't1');
  assert.equal(result.matchedBy, 'message');
  assert.equal(result.memo.rowNumber, 3);
});

test('findMemo: 同じ messageId の行が複数あれば記録日時が最も新しい行を返す', () => {
  const memos = toMemos([
    HEADER,
    row({ messageId: 'dup', recordedAt: '2026-12-11 06:40' }),
    row({ messageId: 'dup', recordedAt: '2026-12-12 06:40' }),
  ]);
  assert.equal(findMemo(memos, 'dup', '').memo.rowNumber, 3);
});

test('findMemo: messageId がなければ同じスレッドの記録日時が最も新しい行を返す', () => {
  const memos = toMemos([
    HEADER,
    row({ messageId: 'm1', threadId: 'T1', recordedAt: '2026-12-11 06:40' }),
    row({ messageId: 'm2', threadId: 't1', recordedAt: '2026-12-13 06:40' }),
    row({ messageId: 'm3', threadId: 't1', recordedAt: '読めない' }),
    row({ messageId: 'm4', threadId: 't2', recordedAt: '2026-12-15 06:40' }),
  ]);
  const result = findMemo(memos, 'zzz', 't1');
  assert.equal(result.matchedBy, 'thread');
  assert.equal(result.memo.messageId, 'm2');
});

test('findMemo: 該当がなければ null、ID が空なら一致させない', () => {
  const memos = toMemos([HEADER, row({ messageId: '', threadId: '' })]);
  assert.equal(findMemo(memos, 'none', 'none'), null);
  assert.equal(findMemo(memos, '', ''), null);
});

test('selectUpcoming: 今日以降の期限を近い順に最大件数まで返す', () => {
  const memos = toMemos([
    HEADER,
    row({ messageId: 'past', deadline: '2026-12-16' }),
    row({ messageId: 'today-late', deadline: '2026-12-17 18:00' }),
    row({ messageId: 'today', deadline: '2026-12-17' }),
    row({ messageId: 'later', deadline: '2027-01-01' }),
    row({ messageId: 'none', deadline: 'なし' }),
    row({ messageId: 'bad', deadline: '来週' }),
    row({ messageId: 'mid', deadline: '2026-12-27' }),
  ]);
  const result = selectUpcoming(memos, '2026-12-17', 3);
  assert.deepEqual(result.map((m) => m.messageId), ['today', 'today-late', 'mid']);
});

test('planCleanup: 30日より前で期限なし・期限切れの行を削除対象にする', () => {
  const memos = toMemos([
    HEADER,
    row({ messageId: 'old-none', receivedAt: '2026-11-16 23:59', deadline: 'なし' }), // 2行目: 削除
    row({ messageId: 'boundary', receivedAt: '2026-11-17 00:00', deadline: 'なし' }), // 3行目: 30日ちょうどは残す
    row({ messageId: 'old-past', receivedAt: '2026-10-01 10:00', deadline: '2026-12-16' }), // 4行目: 削除
    row({ messageId: 'old-future', receivedAt: '2026-10-01 10:00', deadline: '2026-12-17' }), // 5行目: 期限が今日なので残す
    row({ messageId: 'old-empty', receivedAt: '2026-10-01 10:00', deadline: '' }), // 6行目: 期限空は期限なし扱いで削除
    row({ messageId: 'bad-received', receivedAt: '先月', deadline: 'なし' }), // 7行目: 残す（invalid）
    row({ messageId: 'bad-deadline', receivedAt: '2026-10-01 10:00', deadline: '来週' }), // 8行目: 残す（invalid）
    row({ messageId: 'new', receivedAt: '2026-12-16 10:00', deadline: 'なし' }), // 9行目: 残す
  ]);
  const plan = planCleanup(memos, '2026-12-17', 30);
  assert.deepEqual(plan.deleteRows.map((m) => m.rowNumber), [6, 4, 2]);
  assert.deepEqual(plan.invalid.map((x) => [x.memo.rowNumber, x.reason]), [
    [7, '受信日時を日付として読めない'],
    [8, '期限を日付として読めない'],
  ]);
});

test('planCleanup: 月またぎ・年またぎでも30日前を正しく求める', () => {
  const memos = toMemos([
    HEADER,
    row({ messageId: 'a', receivedAt: '2026-12-01', deadline: 'なし' }),
    row({ messageId: 'b', receivedAt: '2026-11-30', deadline: 'なし' }),
  ]);
  // 2026-12-31 の30日前は 2026-12-01
  const plan = planCleanup(memos, '2026-12-31', 30);
  assert.deepEqual(plan.deleteRows.map((m) => m.messageId), ['b']);
});

test('planCleanup: 今日の日付が読めない場合は例外にする', () => {
  assert.throws(() => planCleanup([], 'bad', 30), /today/);
  assert.throws(() => selectUpcoming([], 'bad', 10), /today/);
});
