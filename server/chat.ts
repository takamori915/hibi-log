// AI との会話。Claude がツールで DB を読み書きし、結果をもとに返事をする。
import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { db } from "./db.ts";
import { toolDefs, runTool } from "./tools.ts";

const client = new Anthropic();
const MODEL = process.env.CLAUDE_MODEL ?? "claude-opus-5-5";
const TZ = process.env.TZ_NAME ?? "Asia/Tokyo";
const MAX_STEPS = 12;
// 拒否時に別モデルで続ける仕組み（fallbacks）は対応モデルだけに付ける（Haiku は非対応）
const SUPPORTS_FALLBACK = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(MODEL);

const SYSTEM = `あなたは日常生活を支える個人アシスタントです。ユーザーの ToDo・メモ・入出金（家計簿）をツールで管理します。
- ユーザーが予定・やること・覚えておきたいこと・お金の出入りを話したら、該当するツールで登録する。
- 質問されたら、推測で答えずツールでデータを取り出してから答える。
- 「明日」「先週」「今月」などの相対日付は、会話に添えた今日の日付から YYYY-MM-DD に直して使う。
- 金額は円の整数。カテゴリは既存の記録に合わせ、無ければ一般的な名前を付ける。
- 削除はユーザーがはっきり頼んだときだけ。対象が曖昧なら先に一覧で確認する。
- 登録・更新したら、何をどう記録したか短く日本語で伝える。返事は簡潔に。`;

type Msg = Anthropic.Beta.Messages.BetaMessageParam;

function load(id: string): Msg[] {
  const r = db.prepare("SELECT messages FROM conversations WHERE id = ?").get(id) as { messages: string } | undefined;
  return r ? JSON.parse(r.messages) : [];
}
function save(id: string, messages: Msg[]) {
  db.prepare(`INSERT INTO conversations (id, messages) VALUES (?, ?)
    ON CONFLICT(id) DO UPDATE SET messages = excluded.messages, updated_at = datetime('now','localtime')`)
    .run(id, JSON.stringify(messages));
}

function today() {
  const d = new Date();
  const ymd = d.toLocaleDateString("sv-SE", { timeZone: TZ });
  const wd = d.toLocaleDateString("ja-JP", { timeZone: TZ, weekday: "short" });
  return `${ymd}（${wd}）`;
}

export async function chat(conversationId: string | undefined, userText: string) {
  const id = conversationId || randomUUID();
  const messages = load(id);
  // 会話履歴は追記のみ（思考ブロックを含め、返ってきた内容をそのまま保存して次回も送る）
  messages.push({ role: "user", content: `[今日: ${today()}]\n${userText}` });
  const changed = new Set<string>();

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      tools: toolDefs,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      ...(SUPPORTS_FALLBACK ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      messages,
    });
    messages.push({ role: "assistant", content: res.content as any });

    if (res.stop_reason === "refusal") {
      save(id, messages);
      return { conversationId: id, reply: "すみません、この依頼には対応できませんでした。", changed: [...changed] };
    }
    if (res.stop_reason === "pause_turn") continue;

    const calls = res.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || calls.length === 0) {
      save(id, messages);
      const reply = res.content.filter((b) => b.type === "text").map((b: any) => b.text).join("\n").trim();
      return { conversationId: id, reply: reply || "（応答なし）", changed: [...changed] };
    }

    // 1回の応答の全ツール結果は1つの user メッセージにまとめて返す
    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = calls.map((c) => {
      try {
        const out = runTool(c.name, c.input);
        if (!/^(list|search|summarize)_/.test(c.name)) changed.add(c.name.replace(/^\w+?_/, ""));
        return { type: "tool_result", tool_use_id: c.id, content: JSON.stringify(out) };
      } catch (e) {
        return { type: "tool_result", tool_use_id: c.id, content: String((e as Error).message), is_error: true };
      }
    });
    messages.push({ role: "user", content: results });
  }
  save(id, messages);
  return { conversationId: id, reply: "処理が長くなったので途中で止めました。もう一度お願いします。", changed: [...changed] };
}
