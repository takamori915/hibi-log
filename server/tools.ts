// AI が使うツール（データの登録・検索・更新・削除）。実体は store.ts を呼ぶだけ。
import type Anthropic from "@anthropic-ai/sdk";
import { todos, notes, money } from "./store.ts";

type Tool = Anthropic.Beta.Messages.BetaTool;
const S = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: "object" as const, properties, required, additionalProperties: false });
const date = { type: "string", description: "YYYY-MM-DD 形式の日付" };
const id = { type: "integer", description: "対象のID" };

export const toolDefs: Tool[] = [
  { name: "add_todo", description: "ToDo を1件登録する。", input_schema: S({
      title: { type: "string" }, due_date: date,
      priority: { type: "string", enum: ["high", "normal", "low"] }, memo: { type: "string" } }, ["title"]) },
  { name: "list_todos", description: "ToDo を一覧・検索する。既定は未完了のみ。", input_schema: S({
      status: { type: "string", enum: ["open", "done", "all"] }, keyword: { type: "string" },
      due_before: { ...date, description: "この日付以前が期限のものに絞る" } }) },
  { name: "update_todo", description: "ToDo を更新する。完了にするときは done=true。", input_schema: S({
      id, title: { type: "string" }, due_date: date, priority: { type: "string", enum: ["high", "normal", "low"] },
      memo: { type: "string" }, done: { type: "boolean" } }, ["id"]) },
  { name: "delete_todo", description: "ToDo を削除する。ユーザーが削除をはっきり望んだときだけ使う。", input_schema: S({ id }, ["id"]) },

  { name: "add_note", description: "メモを1件登録する。", input_schema: S({
      title: { type: "string", description: "短い見出し。無ければ本文から付ける" }, body: { type: "string" },
      tags: { type: "array", items: { type: "string" } } }, ["title"]) },
  { name: "search_notes", description: "メモをキーワードやタグで検索する。引数なしで最近のメモ。", input_schema: S({
      keyword: { type: "string" }, tag: { type: "string" }, limit: { type: "integer" } }) },
  { name: "update_note", description: "メモを更新する。", input_schema: S({
      id, title: { type: "string" }, body: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, ["id"]) },
  { name: "delete_note", description: "メモを削除する。ユーザーが削除をはっきり望んだときだけ使う。", input_schema: S({ id }, ["id"]) },

  { name: "add_transaction", description: "入出金を1件記録する。金額は円の整数。", input_schema: S({
      date, kind: { type: "string", enum: ["income", "expense"] }, amount: { type: "integer", minimum: 0 },
      category: { type: "string", description: "例: 食費, 日用品, 交通費, 住居, 光熱費, 通信, 娯楽, 医療, 給与, その他" },
      memo: { type: "string" } }, ["date", "kind", "amount"]) },
  { name: "list_transactions", description: "入出金の明細を検索する。", input_schema: S({
      from: date, to: date, kind: { type: "string", enum: ["income", "expense"] },
      category: { type: "string" }, keyword: { type: "string" }, limit: { type: "integer" } }) },
  { name: "summarize_transactions", description: "期間の収入・支出の合計とカテゴリ別集計を返す。", input_schema: S({ from: date, to: date }) },
  { name: "update_transaction", description: "入出金の記録を修正する。", input_schema: S({
      id, date, kind: { type: "string", enum: ["income", "expense"] }, amount: { type: "integer", minimum: 0 },
      category: { type: "string" }, memo: { type: "string" } }, ["id"]) },
  { name: "delete_transaction", description: "入出金の記録を削除する。ユーザーが削除をはっきり望んだときだけ使う。", input_schema: S({ id }, ["id"]) },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function check(input: any, schema: any) {
  if (typeof input !== "object" || input === null) throw new Error("入力がオブジェクトではありません");
  for (const r of schema.required ?? []) if (input[r] === undefined) throw new Error(`${r} がありません`);
  for (const [k, v] of Object.entries(input)) {
    const s = schema.properties[k];
    if (!s) throw new Error(`不明な項目: ${k}`);
    if (s.enum && !s.enum.includes(v)) throw new Error(`${k} の値が不正です`);
    if (s.type === "integer" && !Number.isInteger(v)) throw new Error(`${k} は整数で指定してください`);
    if (s.description?.startsWith("YYYY-MM-DD") && !DATE_RE.test(String(v))) throw new Error(`${k} は YYYY-MM-DD 形式で指定してください`);
  }
}

export function runTool(name: string, input: any): unknown {
  const def = toolDefs.find((t) => t.name === name);
  if (!def) throw new Error(`不明なツール: ${name}`);
  check(input, def.input_schema);
  const { id: target, ...rest } = input;
  const found = (r: unknown) => r ?? { error: `ID ${target} は見つかりません` };
  switch (name) {
    case "add_todo": return todos.add(input);
    case "list_todos": return todos.list(input);
    case "update_todo": return found(todos.update(target, rest));
    case "delete_todo": return { deleted: todos.remove(target) };
    case "add_note": return notes.add(input);
    case "search_notes": return notes.search(input);
    case "update_note": return found(notes.update(target, rest));
    case "delete_note": return { deleted: notes.remove(target) };
    case "add_transaction": return money.add(input);
    case "list_transactions": return money.list(input);
    case "summarize_transactions": return money.summary(input);
    case "update_transaction": return found(money.update(target, rest));
    case "delete_transaction": return { deleted: money.remove(target) };
  }
}
