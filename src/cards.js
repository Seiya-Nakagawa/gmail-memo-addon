// アドオンのカードを組み立てる。シートの値は外部のメール文面を含むため、必ず escapeHtml を通して表示する。

const DEADLINE_COLOR = '#d93025';
const NO_MEMO_MESSAGE = 'このメールのメモはありません(対処不要、または未処理)';
const NO_UPCOMING_MESSAGE = '今後の期限があるメモはありません';
const THREAD_MATCH_NOTE = '同じスレッドの別メールのメモ';

/**
 * 期限を表示用の HTML にする。期限があれば太字・赤色で目立たせる。
 * @param {string} deadline
 * @returns {string}
 */
function formatDeadline(deadline) {
  if (hasNoDeadline(deadline)) return 'なし';
  return `<font color="${DEADLINE_COLOR}"><b>${escapeHtml(deadline)}</b></font>`;
}

/**
 * ラベル付きの項目を作る。
 * @param {string} label 固定の文字列のみを渡す
 * @param {string} html エスケープ済みの HTML
 * @returns {GoogleAppsScript.Card_Service.DecoratedText}
 */
function buildField(label, html) {
  return CardService.newDecoratedText().setTopLabel(label).setText(html || '-').setWrapText(true);
}

/**
 * 1つ以上のセクションからカードを作る。アドオン名がパネル上部に出るため、カードの見出しは付けない。
 * @param {GoogleAppsScript.Card_Service.CardSection[]} sections
 * @returns {GoogleAppsScript.Card_Service.Card}
 */
function buildCard(sections) {
  const builder = CardService.newCardBuilder();
  sections.forEach((section) => builder.addSection(section));
  return builder.build();
}

/**
 * 1行だけの文章カードを作る。
 * @param {string} text エスケープ前の文章
 * @returns {GoogleAppsScript.Card_Service.Card}
 */
function buildMessageCard(text) {
  return buildCard([CardService.newCardSection().addWidget(CardService.newTextParagraph().setText(escapeHtml(text)))]);
}

/**
 * 開いたメールのメモカードを作る。
 * @param {ReturnType<typeof findMemo>} result findMemo の結果（null 以外）
 * @returns {GoogleAppsScript.Card_Service.Card}
 */
function buildMemoCard(result) {
  const { memo, matchedBy } = result;
  const sections = [];

  if (matchedBy === 'thread') {
    sections.push(
      CardService.newCardSection()
        .addWidget(CardService.newTextParagraph().setText(`<b>${escapeHtml(THREAD_MATCH_NOTE)}</b>`))
        .addWidget(buildField('元のメール', `${escapeHtml(memo.subject)}<br>${escapeHtml(memo.receivedAt)} 受信`)),
    );
  }

  sections.push(
    CardService.newCardSection()
      .addWidget(buildField('仕分け', `<b>${escapeHtml(memo.category)}</b>`))
      .addWidget(buildField('期限', formatDeadline(memo.deadline)))
      .addWidget(buildField('必要な対応', escapeHtml(memo.action)))
      .addWidget(buildField('要約', escapeHtml(memo.summary)))
      .addWidget(buildField('記録日時', escapeHtml(memo.recordedAt))),
  );
  return buildCard(sections);
}

/**
 * メモがないときのカードを作る。
 * @returns {GoogleAppsScript.Card_Service.Card}
 */
function buildNoMemoCard() {
  return buildMessageCard(NO_MEMO_MESSAGE);
}

/**
 * ホーム画面の期限一覧カードを作る。
 * @param {ReturnType<typeof selectUpcoming>} memos
 * @returns {GoogleAppsScript.Card_Service.Card}
 */
function buildUpcomingCard(memos) {
  if (memos.length === 0) return buildMessageCard(NO_UPCOMING_MESSAGE);

  const section = CardService.newCardSection().setHeader('今後の期限（近い順）');
  memos.forEach((memo) => {
    const html = `${formatDeadline(memo.deadline)}・${escapeHtml(memo.category)}<br>` +
      `<b>${escapeHtml(memo.subject)}</b><br>${escapeHtml(memo.from)}`;
    section.addWidget(CardService.newDecoratedText().setText(html).setWrapText(true));
  });
  return buildCard([section]);
}

/**
 * エラー時のカードを作る。詳細は実行ログに出し、画面には概要のみを出す。
 * @param {string} message
 * @returns {GoogleAppsScript.Card_Service.Card}
 */
function buildErrorCard(message) {
  return buildMessageCard(`メモを読み込めませんでした: ${message}`);
}
