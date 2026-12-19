// 設定（スクリプト プロパティ）の取得とメモシートの読み込み。

/** メモシートのシート名 */
const SHEET_NAME = 'memo';

/** 日付の判定に使うタイムゾーン。定期タスクは日本時間で記録する */
const TIME_ZONE = 'Asia/Tokyo';

/** スクリプト プロパティの名前 */
const PROPERTY_KEYS = Object.freeze({
  spreadsheetId: 'SPREADSHEET_ID',
  cleanupDryRun: 'CLEANUP_DRY_RUN',
});

/**
 * 必須のスクリプト プロパティを取得する。未設定なら例外にする。
 * @param {string} name
 * @returns {string}
 */
function getRequiredProperty(name) {
  const value = PropertiesService.getScriptProperties().getProperty(name);
  if (!value) throw new Error(`スクリプト プロパティ ${name} が設定されていません`);
  return value;
}

/**
 * メモシートを開く。
 * @returns {GoogleAppsScript.Spreadsheet.Sheet}
 */
function openMemoSheet() {
  const spreadsheet = SpreadsheetApp.openById(getRequiredProperty(PROPERTY_KEYS.spreadsheetId));
  const sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error(`シート ${SHEET_NAME} が見つかりません`);
  return sheet;
}

/**
 * メモシートの全行を表示値（文字列）で読み、メモの配列にする。
 * @param {GoogleAppsScript.Spreadsheet.Sheet} [sheet] 省略時はメモシートを開く
 * @returns {ReturnType<typeof toMemos>}
 */
function loadMemos(sheet) {
  const target = sheet || openMemoSheet();
  const lastRow = target.getLastRow();
  if (lastRow <= HEADER_ROW_COUNT) return [];
  const columnCount = Object.keys(MEMO_COLUMNS).length;
  return toMemos(target.getRange(1, 1, lastRow, columnCount).getDisplayValues());
}

/**
 * 日本時間の今日を `YYYY-MM-DD` で返す。
 * @returns {string}
 */
function todayString() {
  return Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd');
}
