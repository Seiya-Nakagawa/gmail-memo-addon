# gmail-memo-addon

Gmail で開いたメールの要約・必要な対応・期限を、サイドパネルに表示する Google Apps Script（GAS）の Gmail アドオン。
要約は毎朝の Claude 定期タスクがスプレッドシートに書き込み、このアドオンはそれを読んで表示する。

- メールを開くと、そのメールのメモ（仕分け・期限・必要な対応・要約・記録日時）を表示する
- メールを選んでいないときは、今後の期限があるメモを近い順に最大10件表示する
- 毎日3時台に、受信から30日を過ぎたメモを削除する（期限が今日以降のメモは残す）

要件と設計は [要件定義書](docs/01.requirements/REQUIREMENTS.md)・[基本設計書](docs/02.design/DESIGN.md) を参照する。

## 構成

| パス | 内容 |
| ---- | ---- |
| `src/` | GAS のソースとマニフェスト（`clasp push` の対象） |
| `test/` | `node --test` で動かすローカルテスト |
| `docs/` | 要件定義書・基本設計書 |

## 必要なもの

- Node.js 25（テストの実行のみ。依存パッケージはない）
- clasp 3.3.0

## テスト

```bash
npm test
```

## セットアップ

1. clasp でログインする（ブラウザが開く）

   ```bash
   clasp login
   ```

2. スタンドアロンの GAS プロジェクトを作る。`src/appsscript.json` が既定の内容で上書きされるため、作成後に Git の内容へ戻す

   ```bash
   clasp create-script --type standalone --title "gmail-memo-addon" --rootDir src
   ```

   ```bash
   git checkout -- src/appsscript.json
   ```

3. コードを反映する。マニフェストを変更したときは `--force` が必要

   ```bash
   clasp push --force
   ```

4. GAS エディタの「プロジェクトの設定」→「スクリプト プロパティ」に `SPREADSHEET_ID`（メモシートのスプレッドシート ID）を追加する
5. GAS エディタで `setupCleanupTrigger` を実行し、権限を承認する。毎日3時台の削除処理のトリガーが登録される
6. GAS エディタの「デプロイ」→「デプロイをテスト」で、Gmail にインストールする。最新のコード（HEAD）が使われるため、以降は `clasp push` だけで反映される

## スクリプト プロパティ

| 名前 | 内容 |
| ---- | ---- |
| `SPREADSHEET_ID` | メモシートのスプレッドシート ID（必須） |
| `CLEANUP_DRY_RUN` | `false` のときだけ実際に削除する。未設定はテストモードで、削除対象をログに出すだけ |

## 権限（OAuth スコープ）

| スコープ | 用途 |
| ---- | ---- |
| `gmail.addons.execute` | アドオンの実行 |
| `gmail.addons.current.message.readonly` | 開いているメールの ID・スレッドの取得 |
| `spreadsheets` | メモシートの読み取り・行の削除 |
| `script.scriptapp` | 削除処理のトリガーの作成 |

Gmail 全体の読み取り・変更・送信の権限は持たない。上記の4つで、PC 版・スマホ版の Gmail とも動作する。

## 補足

- イベントで渡されるメッセージ ID は、シートの16進数の ID と形式が異なる場合がある。
  `GmailApp.getMessageById(...).getId()` で取り直した ID で照合する
- スマホ版 Gmail では、メールの下部にアドオンのカードが表示される
- 削除処理の実行結果は、GAS エディタの「実行数」で確認できる。ログは JSON 形式で、件名・差出人は出さない
