// メモシートの検索・期限一覧・削除対象の判定を行う、GAS に依存しない関数群。
// GAS では全ファイルがグローバルに読み込まれ、Node.js のテストでは末尾の module.exports から読み込む。

/** メモシートの列位置（0始まり）。列の順番は定期タスクと共有しているため変更しない */
const MEMO_COLUMNS = Object.freeze({
  messageId: 0,
  threadId: 1,
  receivedAt: 2,
  from: 3,
  subject: 4,
  category: 5,
  summary: 6,
  action: 7,
  deadline: 8,
  recordedAt: 9,
});

/** 見出し行の数。データ行の行番号はこの次から始まる */
const HEADER_ROW_COUNT = 1;

/** 期限が「ない」ことを表す値 */
const NO_DEADLINE_VALUES = Object.freeze(['', 'なし']);

// 秒（:SS）はシートが日時に自動変換した表示値に付くことがあるため受け付け、値は使わない
const DATE_TIME_PATTERN = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?: (\d{1,2}):(\d{2})(?::([0-5]\d))?)?$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * `YYYY-MM-DD` / `YYYY-MM-DD HH:MM`（区切りの `/` も可）を解析する。
 * @param {unknown} value
 * @returns {{dateKey: number, sortKey: number, hasTime: boolean} | null}
 *   dateKey は YYYYMMDD、sortKey は YYYYMMDDHHMM の数値。読めない値は null
 */
function parseDateTime(value) {
  if (typeof value !== 'string') return null;
  const match = DATE_TIME_PATTERN.exec(value.trim());
  if (!match) return null;

  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const hasTime = match[4] !== undefined;
  const hour = hasTime ? Number(match[4]) : 0;
  const minute = hasTime ? Number(match[5]) : 0;

  // 存在しない日付（2月30日など）は Date の繰り上がりで検出する
  const date = new Date(Date.UTC(year, month - 1, day));
  const isValidDate =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!isValidDate || hour > 23 || minute > 59) return null;

  const dateKey = year * 10000 + month * 100 + day;
  return { dateKey, sortKey: dateKey * 10000 + hour * 100 + minute, hasTime };
}

/**
 * 日付キー（YYYYMMDD）から指定日数を引いた日付キーを返す。
 * @param {number} dateKey
 * @param {number} days
 * @returns {number}
 */
function subtractDays(dateKey, days) {
  const year = Math.floor(dateKey / 10000);
  const month = Math.floor((dateKey % 10000) / 100);
  const day = dateKey % 100;
  const date = new Date(Date.UTC(year, month - 1, day) - days * MS_PER_DAY);
  return date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
}

/**
 * 今日の日付（`YYYY-MM-DD`）を日付キーにする。読めない場合は呼び出し側の誤りなので例外にする。
 * @param {string} today
 * @returns {number}
 */
function toTodayKey(today) {
  const parsed = parseDateTime(today);
  if (!parsed) throw new Error(`today must be YYYY-MM-DD: ${today}`);
  return parsed.dateKey;
}

/**
 * カード表示用に HTML の特殊文字をエスケープする。シートの値には外部のメール文面が含まれる。
 * 値は要素の本文にだけ入れ、属性値には入れないため、引用符はエスケープしない
 * （CardService が `&quot;` などを文字のまま表示するのを避ける）。
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * ID を比較用に正規化する（前後の空白を除き、小文字にする）。
 * @param {unknown} id
 * @returns {string}
 */
function normalizeId(id) {
  return typeof id === 'string' ? id.trim().toLowerCase() : '';
}

/**
 * 期限が「なし」かどうかを返す。
 * @param {string} deadline
 * @returns {boolean}
 */
function hasNoDeadline(deadline) {
  return NO_DEADLINE_VALUES.includes(String(deadline).trim());
}

/**
 * シートの全行（見出し行を含む表示値）をメモの配列にする。空行は除く。
 * @param {string[][]} values
 * @returns {Array<Record<string, string> & {rowNumber: number}>}
 */
function toMemos(values) {
  return values
    .slice(HEADER_ROW_COUNT)
    .map((row, index) => {
      const memo = { rowNumber: index + HEADER_ROW_COUNT + 1 };
      for (const [key, column] of Object.entries(MEMO_COLUMNS)) {
        memo[key] = row[column] === undefined || row[column] === null ? '' : String(row[column]);
      }
      return memo;
    })
    .filter((memo) => Object.keys(MEMO_COLUMNS).some((key) => memo[key].trim() !== ''));
}

/**
 * 開いたメールのメモを探す。messageId の一致を優先し、なければ同じスレッドで記録日時が最も新しいメモを返す。
 * @param {ReturnType<typeof toMemos>} memos
 * @param {string} messageId 16進数のメッセージ ID
 * @param {string} threadId 16進数のスレッド ID
 * @returns {{memo: ReturnType<typeof toMemos>[number], matchedBy: 'message' | 'thread'} | null}
 */
function findMemo(memos, messageId, threadId) {
  const exact = findLatestRecorded(memos, 'messageId', messageId);
  if (exact) return { memo: exact, matchedBy: 'message' };

  const sameThread = findLatestRecorded(memos, 'threadId', threadId);
  return sameThread ? { memo: sameThread, matchedBy: 'thread' } : null;
}

/**
 * 指定の ID 列が一致するメモのうち、記録日時が最も新しいものを返す。記録日時が読めない行は最も古い扱い。
 * @param {ReturnType<typeof toMemos>} memos
 * @param {'messageId' | 'threadId'} key
 * @param {string} id
 * @returns {ReturnType<typeof toMemos>[number] | null}
 */
function findLatestRecorded(memos, key, id) {
  const target = normalizeId(id);
  if (!target) return null;

  const recordedSortKey = (memo) => {
    const parsed = parseDateTime(memo.recordedAt);
    return parsed ? parsed.sortKey : -1;
  };
  const matched = memos
    .filter((memo) => normalizeId(memo[key]) === target)
    .sort((a, b) => recordedSortKey(b) - recordedSortKey(a));
  return matched.length > 0 ? matched[0] : null;
}

/**
 * 今日以降の期限を持つメモを、期限が近い順に最大 limit 件返す。
 * @param {ReturnType<typeof toMemos>} memos
 * @param {string} today `YYYY-MM-DD`
 * @param {number} limit
 * @returns {ReturnType<typeof toMemos>}
 */
function selectUpcoming(memos, today, limit) {
  const todayKey = toTodayKey(today);
  return memos
    .map((memo) => ({ memo, deadline: parseDateTime(memo.deadline) }))
    .filter((item) => item.deadline !== null && item.deadline.dateKey >= todayKey)
    .sort((a, b) => a.deadline.sortKey - b.deadline.sortKey || a.memo.rowNumber - b.memo.rowNumber)
    .slice(0, limit)
    .map((item) => item.memo);
}

/**
 * 削除対象の行を判定する。
 * 受信日が「今日の retentionDays 日前」より前で、期限がない・または今日より前の行を削除対象とする。
 * 日付として読めない行は削除せず invalid として返す。
 * @param {ReturnType<typeof toMemos>} memos
 * @param {string} today `YYYY-MM-DD`
 * @param {number} retentionDays
 * @returns {{deleteRows: ReturnType<typeof toMemos>, invalid: Array<{memo: ReturnType<typeof toMemos>[number], reason: string}>}}
 *   deleteRows は行番号の大きい順（下の行から削除するとき行番号がずれない）
 */
function planCleanup(memos, today, retentionDays) {
  const todayKey = toTodayKey(today);
  const cutoffKey = subtractDays(todayKey, retentionDays);
  const deleteRows = [];
  const invalid = [];

  for (const memo of memos) {
    const received = parseDateTime(memo.receivedAt);
    if (!received) {
      invalid.push({ memo, reason: '受信日時を日付として読めない' });
      continue;
    }
    const noDeadline = hasNoDeadline(memo.deadline);
    const deadline = noDeadline ? null : parseDateTime(memo.deadline);
    if (!noDeadline && !deadline) {
      invalid.push({ memo, reason: '期限を日付として読めない' });
      continue;
    }

    const isOld = received.dateKey < cutoffKey;
    const deadlinePassed = noDeadline || deadline.dateKey < todayKey;
    if (isOld && deadlinePassed) deleteRows.push(memo);
  }

  deleteRows.sort((a, b) => b.rowNumber - a.rowNumber);
  return { deleteRows, invalid };
}

if (typeof module !== 'undefined') {
  module.exports = {
    MEMO_COLUMNS,
    parseDateTime,
    subtractDays,
    escapeHtml,
    hasNoDeadline,
    toMemos,
    findMemo,
    selectUpcoming,
    planCleanup,
  };
}
