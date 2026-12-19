'use strict';

// src/*.js を GAS と同じく1つのグローバル空間に読み込み、GAS サービスを模擬して入口の関数を動かす。
// ファイル間の参照漏れ（未定義の定数・関数）や、削除処理の分岐を検出する。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC_DIR = path.join(__dirname, '..', 'src');
const HEADER = ['messageId', 'threadId', '受信日時', '差出人', '件名', '仕分け', '要約', '必要な対応', '期限', '記録日時'];

/** どのメソッドを呼んでも自分を返し、build() でカードの代わりのオブジェクトを返す CardService の模擬 */
function createCardChain(texts) {
  const chain = new Proxy(function cardChain() {}, {
    get: (_target, prop) => {
      if (prop === 'build') return () => ({ isCard: true });
      if (prop === 'setText') return (text) => { texts.push(text); return chain; };
      return () => chain;
    },
  });
  return chain;
}

/**
 * 模擬環境を作り、src のファイルを読み込む。
 * @param {{rows: string[][], properties?: Record<string, string>, today?: string, lock?: boolean, currentIds?: Record<number, string>}} options
 */
function loadGas(options) {
  const rows = options.rows.map((row) => [...row]);
  const texts = [];
  const logs = [];
  const deleted = [];
  const triggers = [];
  const chain = createCardChain(texts);
  const properties = options.properties || { SPREADSHEET_ID: 'dummy-spreadsheet-id' };

  const sheet = {
    getLastRow: () => rows.length,
    // getRange(row, 1, 1, 列数) で1行分、getRange(1, 1, lastRow, 列数) で全行を返す
    getRange: (row, _column, rowCount) => ({
      getDisplayValues: () => {
        if (rowCount !== 1) return rows;
        const current = [...rows[row - 1]];
        if (options.currentIds && options.currentIds[row] !== undefined) current[0] = options.currentIds[row];
        if (options.currentReceivedAt && options.currentReceivedAt[row] !== undefined) {
          current[2] = options.currentReceivedAt[row];
        }
        return [current];
      },
    }),
    deleteRow: (row) => {
      deleted.push(row);
      rows.splice(row - 1, 1);
    },
  };
  const record = (level) => (message) => logs.push({ level, message: String(message) });

  const context = {
    console: { log: record('info'), warn: record('warn'), error: record('error') },
    module: undefined,
    CardService: new Proxy({}, { get: () => () => chain }),
    GmailApp: {
      setCurrentMessageAccessToken: () => {},
      getMessageById: (id) => ({ getId: () => id, getThread: () => ({ getId: () => 'thread-1' }) }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key) => properties[key] || null }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: (name) => (name === 'memo' ? sheet : null) }) },
    Utilities: { formatDate: () => options.today || '2026-12-17' },
    LockService: { getScriptLock: () => ({ tryLock: () => options.lock !== false, releaseLock: () => {} }) },
    ScriptApp: {
      getProjectTriggers: () => triggers,
      deleteTrigger: () => {},
      newTrigger: (handler) => {
        triggers.push({ getHandlerFunction: () => handler });
        return chain;
      },
    },
  };
  vm.createContext(context);
  for (const file of fs.readdirSync(SRC_DIR).filter((f) => f.endsWith('.js')).sort()) {
    vm.runInContext(fs.readFileSync(path.join(SRC_DIR, file), 'utf8'), context, { filename: file });
  }
  return { context, texts, logs, deleted };
}

function memoRow(messageId, receivedAt, deadline, threadId = 'thread-1') {
  return [messageId, threadId, receivedAt, '架空商事', '<b>件名</b>', '要確認', '要約', '対応', deadline, '2026-12-17 06:40'];
}

const hasError = (logs) => logs.some((l) => l.level === 'error');

test('onGmailMessageOpen: messageId が一致するメモを、件名をエスケープして表示する', () => {
  const gas = loadGas({ rows: [HEADER, memoRow('msg-1', '2026-12-13 10:40', '2026-12-27')] });
  const cards = gas.context.onGmailMessageOpen({ gmail: { accessToken: 'token', messageId: 'msg-1' } });
  assert.equal(cards.length, 1);
  assert.equal(hasError(gas.logs), false);
  assert.ok(gas.texts.some((t) => t.includes('2026-12-27')));
  assert.ok(gas.texts.every((t) => !t.includes('<b>件名</b>')));
});

test('onGmailMessageOpen: スレッドの別メールのメモであることを明記する', () => {
  const gas = loadGas({ rows: [HEADER, memoRow('msg-1', '2026-12-13 10:40', 'なし')] });
  gas.context.onGmailMessageOpen({ gmail: { accessToken: 'token', messageId: 'msg-other' } });
  assert.ok(gas.texts.some((t) => t.includes('同じスレッドの別メールのメモ')));
});

test('onGmailMessageOpen: メモがなければ「メモはありません」を表示する', () => {
  const gas = loadGas({ rows: [HEADER, memoRow('msg-1', '2026-12-13 10:40', 'なし', 'thread-x')] });
  gas.context.onGmailMessageOpen({ gmail: { accessToken: 'token', messageId: 'msg-none' } });
  assert.ok(gas.texts.some((t) => t.includes('このメールのメモはありません')));
});

test('onGmailMessageOpen: SPREADSHEET_ID が未設定ならエラーカードを返す', () => {
  const gas = loadGas({ rows: [HEADER], properties: {} });
  const cards = gas.context.onGmailMessageOpen({ gmail: { accessToken: 'token', messageId: 'msg-1' } });
  assert.equal(cards.length, 1);
  assert.ok(gas.texts.some((t) => t.includes('SPREADSHEET_ID')));
  assert.equal(hasError(gas.logs), true);
});

test('onHomepage: 今後の期限の一覧を表示する。なければその旨を表示する', () => {
  const withDeadline = loadGas({ rows: [HEADER, memoRow('msg-1', '2026-12-13 10:40', '2026-12-27')] });
  withDeadline.context.onHomepage();
  assert.ok(withDeadline.texts.some((t) => t.includes('2026-12-27')));

  const empty = loadGas({ rows: [HEADER] });
  empty.context.onHomepage();
  assert.ok(empty.texts.some((t) => t.includes('今後の期限があるメモはありません')));
});

test('cleanupOldRows: テストモード（CLEANUP_DRY_RUN 未設定）では削除しない', () => {
  const gas = loadGas({ rows: [HEADER, memoRow('old', '2026-10-01 10:00', 'なし')] });
  gas.context.cleanupOldRows();
  assert.deepEqual(gas.deleted, []);
  assert.ok(gas.logs.some((l) => l.message.includes('"cleanupDryRunTarget"') && l.message.includes('"row":2')));
});

test('cleanupOldRows: 有効時は下の行から削除し、見出し・新しい行・期限前の行は残す', () => {
  const gas = loadGas({
    rows: [
      HEADER,
      memoRow('old-1', '2026-10-01 10:00', 'なし'),
      memoRow('new', '2026-12-16 10:00', 'なし'),
      memoRow('old-2', '2026-10-02 10:00', '2026-12-01'),
      memoRow('keep', '2026-10-03 10:00', '2027-01-01'),
    ],
    properties: { SPREADSHEET_ID: 'dummy', CLEANUP_DRY_RUN: 'false' },
  });
  gas.context.cleanupOldRows();
  assert.deepEqual(gas.deleted, [4, 2]);
  assert.equal(hasError(gas.logs), false);
});

test('cleanupOldRows: 判定後に行がずれていた場合は削除しない', () => {
  const gas = loadGas({
    rows: [HEADER, memoRow('old-1', '2026-10-01 10:00', 'なし')],
    properties: { SPREADSHEET_ID: 'dummy', CLEANUP_DRY_RUN: 'false' },
    currentIds: { 2: 'another' },
  });
  gas.context.cleanupOldRows();
  assert.deepEqual(gas.deleted, []);
  assert.ok(gas.logs.some((l) => l.message.includes('"cleanupRowMoved"')));
});

test('cleanupOldRows: messageId が同じでも受信日時が違えば行がずれたとみなし削除しない', () => {
  const gas = loadGas({
    rows: [HEADER, memoRow('', '2026-10-01 10:00', 'なし')],
    properties: { SPREADSHEET_ID: 'dummy', CLEANUP_DRY_RUN: 'false' },
    currentReceivedAt: { 2: '2026-12-16 10:00' },
  });
  gas.context.cleanupOldRows();
  assert.deepEqual(gas.deleted, []);
  assert.ok(gas.logs.some((l) => l.message.includes('"cleanupRowMoved"')));
});

test('cleanupOldRows: ロックを取れなければ何もしない', () => {
  const gas = loadGas({
    rows: [HEADER, memoRow('old-1', '2026-10-01 10:00', 'なし')],
    properties: { SPREADSHEET_ID: 'dummy', CLEANUP_DRY_RUN: 'false' },
    lock: false,
  });
  gas.context.cleanupOldRows();
  assert.deepEqual(gas.deleted, []);
  assert.ok(gas.logs.some((l) => l.message.includes('"cleanupSkipped"')));
});

test('setupCleanupTrigger: トリガーを登録する', () => {
  const gas = loadGas({ rows: [HEADER] });
  gas.context.setupCleanupTrigger();
  assert.ok(gas.logs.some((l) => l.message.includes('"cleanupTriggerCreated"')));
});
