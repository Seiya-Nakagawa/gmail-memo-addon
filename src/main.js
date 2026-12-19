// アドオンの入口。マニフェストの contextualTriggers / homepageTrigger から呼ばれる。

/** ホーム画面に表示する期限の最大件数 */
const UPCOMING_LIMIT = 10;

/**
 * メールを開いたときに、そのメールのメモを表示する。
 * @param {GoogleAppsScript.Addons.EventObject} e
 * @returns {GoogleAppsScript.Card_Service.Card[]}
 */
function onGmailMessageOpen(e) {
  try {
    GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
    // イベントの ID は16進数とは限らないため、Gmail から取り直した ID でシートと照合する
    const message = GmailApp.getMessageById(e.gmail.messageId);
    const messageId = message.getId();
    const threadId = message.getThread().getId();

    const result = findMemo(loadMemos(), messageId, threadId);
    return [result ? buildMemoCard(result) : buildNoMemoCard()];
  } catch (error) {
    console.error(JSON.stringify({ event: 'messageOpenFailed', message: error.message, stack: error.stack }));
    return [buildErrorCard(error.message)];
  }
}

/**
 * メールを選んでいないときに、今後の期限があるメモを近い順に表示する。
 * @returns {GoogleAppsScript.Card_Service.Card}
 */
function onHomepage() {
  try {
    return buildUpcomingCard(selectUpcoming(loadMemos(), todayString(), UPCOMING_LIMIT));
  } catch (error) {
    console.error(JSON.stringify({ event: 'homepageFailed', message: error.message, stack: error.stack }));
    return buildErrorCard(error.message);
  }
}
