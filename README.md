# 日々ログ（試作版）

AI と話すだけで ToDo・メモ・入出金を登録し、必要なときに AI が取り出して答える自分専用の Web アプリです。

## 構成

```
web/      画面（PWA）  チャット / ToDo / メモ / 家計簿。スマホのホーム画面に追加できる
server/   API サーバー（Node.js + TypeScript）
  store.ts  データ操作の中核（REST と AI の両方がここを通る）
  tools.ts  AI が使う13個のツール（登録・検索・集計・更新・削除）
  chat.ts   Claude との会話ループ（Claude Opus 5.5 + ツール使用）
  index.ts  REST API（/api/todos, /api/notes, /api/transactions, /api/chat）
data/     SQLite のデータベース（自動作成）
```

画面と API を分けてあるので、後からスマホアプリ（Capacitor など）や PC アプリ（Tauri / Electron）を作るときも同じ API をそのまま使えます。

## 動かし方

必要なもの: Node.js 22.13 以上、Claude API の認証（Anthropic Console のアカウント）

```bash
git clone https://github.com/takamori915/hibi-log.git
cd hibi-log
npm install
ant auth login            # または .env.example を .env にコピーして ANTHROPIC_API_KEY を記入
npm run dev
```

ブラウザで http://localhost:3000 を開きます。

### 話しかけ方の例

- 「明日までに牛乳を買う」→ ToDo に登録
- 「今日スーパーで2,380円」→ 支出（食費）に記録
- 「Wi-Fi のパスワードは冷蔵庫の横に貼ってある、とメモして」→ メモに登録
- 「今月の食費はいくら？」「今週の期限の ToDo は？」→ データを調べて回答
- 「牛乳買った」→ ToDo を完了に

音声入力（🎤）は Chrome / Safari などで使えます。

## インターネットに公開する（Render）

GitHub のこのリポジトリから、Render の無料プランでそのまま公開できます（設定は `render.yaml`）。

1. [Render](https://render.com) に GitHub アカウントでサインアップ
2. 次のボタンを押す → [Deploy to Render](https://render.com/deploy?repo=https://github.com/takamori915/hibi-log)
3. 入力欄に `ANTHROPIC_API_KEY`（Claude の API キー）と `APP_TOKEN`（ログイン用の合言葉。自分で決める）を入れて「Deploy」
4. 数分後に表示される `https://hibi-log-xxxx.onrender.com` を開き、合言葉を入れて使う

公開環境では合言葉なしだと起動しないようにしてあります（他人にあなたの API キーで AI を使われないため）。

**無料プランの注意**: 15分ほど使わないと停止し、次に開くとき起動に1分ほどかかります。また無料プランはデータの保存先が一時的なので、再起動や更新のたびに登録したデータが消えます。動作確認用と考えてください。本格的に使うときは有料ディスクや外部データベースに切り替えます。

## 設定（環境変数）

| 変数 | 内容 | 既定 |
|---|---|---|
| `PORT` | ポート番号 | 3000 |
| `DB_PATH` | データベースの場所 | data/life.db |
| `CLAUDE_MODEL` | 使うモデル | claude-opus-5-5 |
| `APP_TOKEN` | 設定すると API に合言葉（Bearer トークン）が必要になる。外部に公開するときは必ず設定 | なし |
| `TZ_NAME` | 「今日」の基準タイムゾーン | Asia/Tokyo |

画面側で合言葉を使うときは、ブラウザの開発者ツールで `localStorage.setItem("apiToken", "合言葉")` を実行します（次の段階でログイン画面に置き換え予定）。
