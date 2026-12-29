# CLAUDE.md

このファイルは、本リポジトリ固有の事情を記録したものです。

基本方針・機密情報の取り扱い・Git 運用・コーディング規約・Markdown 記法などの共通規約は
グローバル規約（`~/.claude/`）に従います。
**本ファイルに共通規約を重複定義しないこと。**

## 識別子

| 項目 | 値 |
| ---- | ---- |
| GAS スクリプト ID | `1Qc0B-J2sC9QA-RFtUqA9zCbZgr9dcdlD30dMSVia2I4QPGjwHGdS-szu` |
| GAS プロジェクトの所有者 | アドオンを使う本人のアカウント（clasp も同じアカウントでログインする） |
| スクリプト プロパティ | `SPREADSHEET_ID`・`CLEANUP_DRY_RUN`（[README](README.md#スクリプト-プロパティ)） |

- リポジトリは公開のため、メモシートのスプレッドシート ID・実メールの件名・メールアドレスはリポジトリに書かない。
  テストデータは架空の値にする

## デプロイ

- アドオンは「デプロイをテスト」（HEAD）でインストールしているため、グローバル規約 `gas-deploy-flow.md` 3.1節の
  例外に当たる（`clasp push` のみで反映）
- `clasp push` が「Skipping push.」で止まった場合は、マニフェストの変更が含まれている。`clasp push --force` で反映する
- テストは `npm test`。`test/gas-entrypoints.test.js` が `src/*.js` を1つのグローバル空間に読み込んで動かすため、
  ファイル間の参照漏れも検出できる。`clasp push` の前に実行する

## 既知の落とし穴

- スクリプト プロパティを設定する API はなく、`clasp run` は GCP プロジェクトの切り替えが必要なため使っていない。
  AI がプロパティを設定する場合は、設定用の関数を `src/*.local.js`（`.gitignore` 済み）に置いて `clasp push` し、
  ユーザーに GAS エディタから1回実行してもらう。実行後はファイルを削除して再度 `clasp push` する
- clasp は手元のファイル内容に変更がないと「Script is already up to date.」で push を省略し、手元で削除したファイルが
  GAS 側に残る。他のファイルを一時的に変更して push し、元に戻して再度 push する。GAS 側のファイル一覧は、
  作業用フォルダに `.clasp.json`（`rootDir` を `.` にしたもの）を置いて `clasp -P {フォルダ} pull` で確かめる
- 文書: [要件定義書](docs/01.requirements/REQUIREMENTS.md)・[基本設計書](docs/02.design/DESIGN.md)

## 仕分けラベル

- 仕分けラベル名の定義元は claude-config の `routine/mail-sorting.md`。変更はその指示書の PR で行い、
  Gmail 側だけを直さない（指示書が旧名のままだと旧ラベルが再び作られる）
