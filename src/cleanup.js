// 古いメモの削除処理と、その時間主導型トリガーの登録・解除。

/** メモの保存日数。受信日がこれより前の行を削除対象とする */
const RETENTION_DAYS = 30;

/** 削除処理を実行する時（3時台）。定期タスクが書き込む 6:40 前後を避ける */
const CLEANUP_HOUR = 3;

/** ロックの待ち時間 */
const LOCK_TIMEOUT_MS = 30 * 1000;

/** トリガーから呼ぶ関数名 */
const CLEANUP_HANDLER = 'cleanupOldRows';

/**
 * テストモード（削除せずログに出すだけ）かどうか。CLEANUP_DRY_RUN が `false` のときだけ実際に削除する。
 * @returns {boolean}
 */
function isCleanupDryRun() {
  return PropertiesService.getScriptProperties().getProperty(PROPERTY_KEYS.cleanupDryRun) !== 'false';
}

/**
 * 削除対象・対象外の行をログ用の値にする。件名・差出人などのメール内容はログに出さない。
 * @param {ReturnType<typeof toMemos>[number]} memo
 * @returns {Record<string, string | number>}
 */
function toLogRow(memo) {
  return {
    row: memo.rowNumber,
    messageId: memo.messageId,
    receivedAt: memo.receivedAt,
    deadline: memo.deadline,
  };
}

/**
 * 受信日が30日より前で、期限がない・過ぎた行を削除する。毎日の時間主導型トリガーから呼ぶ。
 */
function cleanupOldRows() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_TIMEOUT_MS)) {
    console.warn(JSON.stringify({ event: 'cleanupSkipped', reason: '別の削除処理が実行中' }));
    return;
  }

  try {
    const dryRun = isCleanupDryRun();
    const sheet = openMemoSheet();
    const plan = planCleanup(loadMemos(sheet), todayString(), RETENTION_DAYS);

    plan.invalid.forEach(({ memo, reason }) => {
      console.warn(JSON.stringify({ event: 'cleanupInvalidRow', reason, ...toLogRow(memo) }));
    });

    let deletedCount = 0;
    plan.deleteRows.forEach((memo) => {
      if (dryRun) {
        console.log(JSON.stringify({ event: 'cleanupDryRunTarget', ...toLogRow(memo) }));
        return;
      }
      // 判定後に行がずれていないことを、messageId と受信日時の両方で確かめてから削除する
      // （下の行から削除するため通常はずれない。messageId が空・重複の行もあるため受信日時も見る）
      const columnCount = Object.keys(MEMO_COLUMNS).length;
      const current = sheet.getRange(memo.rowNumber, 1, 1, columnCount).getDisplayValues()[0];
      const currentMessageId = current[MEMO_COLUMNS.messageId];
      const currentReceivedAt = current[MEMO_COLUMNS.receivedAt];
      if (currentMessageId !== memo.messageId || currentReceivedAt !== memo.receivedAt) {
        console.warn(JSON.stringify({ event: 'cleanupRowMoved', currentMessageId, currentReceivedAt, ...toLogRow(memo) }));
        return;
      }
      sheet.deleteRow(memo.rowNumber);
      deletedCount += 1;
      console.log(JSON.stringify({ event: 'cleanupDeleted', ...toLogRow(memo) }));
    });

    console.log(JSON.stringify({
      event: 'cleanupFinished',
      dryRun,
      targetCount: plan.deleteRows.length,
      deletedCount,
      invalidCount: plan.invalid.length,
    }));
  } catch (error) {
    console.error(JSON.stringify({ event: 'cleanupFailed', message: error.message, stack: error.stack }));
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * 削除処理のトリガーを解除する。
 * @returns {number} 解除した件数
 */
function removeCleanupTriggers() {
  const triggers = ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === CLEANUP_HANDLER);
  triggers.forEach((t) => ScriptApp.deleteTrigger(t));
  return triggers.length;
}

/**
 * 削除処理を毎日3時台に実行するトリガーを登録する。既存のトリガーは解除してから登録する。
 */
function setupCleanupTrigger() {
  const removed = removeCleanupTriggers();
  ScriptApp.newTrigger(CLEANUP_HANDLER).timeBased().everyDays(1).atHour(CLEANUP_HOUR).inTimezone(TIME_ZONE).create();
  console.log(JSON.stringify({ event: 'cleanupTriggerCreated', hour: CLEANUP_HOUR, removed }));
}
