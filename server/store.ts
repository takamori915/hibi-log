// データ操作の中核。REST API と AI のツールの両方がここを通る。
import { db } from "./db.ts";

type Row = Record<string, unknown>;
const all = (sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const one = (sql: string, ...p: any[]) => db.prepare(sql).get(...p) as Row | undefined;

function patch(table: string, id: number, fields: Row, allowed: string[], touch = true) {
  const keys = Object.keys(fields).filter((k) => allowed.includes(k) && fields[k] !== undefined);
  if (keys.length === 0) return one(`SELECT * FROM ${table} WHERE id = ?`, id);
  const sets = keys.map((k) => `${k} = ?`);
  if (touch) sets.push("updated_at = datetime('now','localtime')");
  const vals = keys.map((k) => (typeof fields[k] === "boolean" ? (fields[k] ? 1 : 0) : fields[k]));
  db.prepare(`UPDATE ${table} SET ${sets.join(", ")} WHERE id = ?`).run(...(vals as any[]), id);
  return one(`SELECT * FROM ${table} WHERE id = ?`, id);
}

// ---------- ToDo ----------
export const todos = {
  add(i: { title: string; due_date?: string; priority?: string; memo?: string }) {
    const r = db
      .prepare("INSERT INTO todos (title, due_date, priority, memo) VALUES (?, ?, ?, ?)")
      .run(i.title, i.due_date ?? null, i.priority ?? "normal", i.memo ?? null);
    return one("SELECT * FROM todos WHERE id = ?", Number(r.lastInsertRowid));
  },
  list(f: { status?: "open" | "done" | "all"; keyword?: string; due_before?: string } = {}) {
    const w: string[] = [], p: any[] = [];
    const status = f.status ?? "open";
    if (status !== "all") { w.push("done = ?"); p.push(status === "done" ? 1 : 0); }
    if (f.keyword) { w.push("(title LIKE ? OR memo LIKE ?)"); p.push(`%${f.keyword}%`, `%${f.keyword}%`); }
    if (f.due_before) { w.push("due_date IS NOT NULL AND due_date <= ?"); p.push(f.due_before); }
    return all(
      `SELECT * FROM todos ${w.length ? "WHERE " + w.join(" AND ") : ""}
       ORDER BY done, due_date IS NULL, due_date, CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, id DESC`,
      ...p,
    );
  },
  update(id: number, f: Row) { return patch("todos", id, f, ["title", "due_date", "priority", "memo", "done"]); },
  remove(id: number) { return db.prepare("DELETE FROM todos WHERE id = ?").run(id).changes > 0; },
};

// ---------- メモ ----------
export const notes = {
  add(i: { title: string; body?: string; tags?: string[] }) {
    const r = db
      .prepare("INSERT INTO notes (title, body, tags) VALUES (?, ?, ?)")
      .run(i.title, i.body ?? "", (i.tags ?? []).join(","));
    return one("SELECT * FROM notes WHERE id = ?", Number(r.lastInsertRowid));
  },
  search(f: { keyword?: string; tag?: string; limit?: number } = {}) {
    const w: string[] = [], p: any[] = [];
    if (f.keyword) { w.push("(title LIKE ? OR body LIKE ? OR tags LIKE ?)"); p.push(...Array(3).fill(`%${f.keyword}%`)); }
    if (f.tag) { w.push("(',' || tags || ',') LIKE ?"); p.push(`%,${f.tag},%`); }
    p.push(f.limit ?? 50);
    return all(`SELECT * FROM notes ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY updated_at DESC, id DESC LIMIT ?`, ...p);
  },
  update(id: number, f: Row) {
    const g = { ...f };
    if (Array.isArray(g.tags)) g.tags = (g.tags as string[]).join(",");
    return patch("notes", id, g, ["title", "body", "tags"]);
  },
  remove(id: number) { return db.prepare("DELETE FROM notes WHERE id = ?").run(id).changes > 0; },
};

// ---------- 入出金 ----------
export const money = {
  add(i: { date: string; kind: "income" | "expense"; amount: number; category?: string; memo?: string }) {
    const r = db
      .prepare("INSERT INTO transactions (date, kind, amount, category, memo) VALUES (?, ?, ?, ?, ?)")
      .run(i.date, i.kind, Math.round(i.amount), i.category ?? "その他", i.memo ?? null);
    return one("SELECT * FROM transactions WHERE id = ?", Number(r.lastInsertRowid));
  },
  list(f: { from?: string; to?: string; kind?: string; category?: string; keyword?: string; limit?: number } = {}) {
    const { w, p } = moneyWhere(f);
    p.push(f.limit ?? 200);
    return all(`SELECT * FROM transactions ${w} ORDER BY date DESC, id DESC LIMIT ?`, ...p);
  },
  summary(f: { from?: string; to?: string }) {
    const { w, p } = moneyWhere(f);
    const totals = one(
      `SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) AS income,
              COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) AS expense
       FROM transactions ${w}`, ...p) as { income: number; expense: number };
    const byCategory = all(
      `SELECT kind, category, SUM(amount) AS total, COUNT(*) AS count FROM transactions ${w}
       GROUP BY kind, category ORDER BY kind, total DESC`, ...p);
    return { period: { from: f.from ?? null, to: f.to ?? null }, ...totals, balance: totals.income - totals.expense, byCategory };
  },
  update(id: number, f: Row) { return patch("transactions", id, f, ["date", "kind", "amount", "category", "memo"], false); },
  remove(id: number) { return db.prepare("DELETE FROM transactions WHERE id = ?").run(id).changes > 0; },
};

function moneyWhere(f: { from?: string; to?: string; kind?: string; category?: string; keyword?: string }) {
  const w: string[] = [], p: any[] = [];
  if (f.from) { w.push("date >= ?"); p.push(f.from); }
  if (f.to) { w.push("date <= ?"); p.push(f.to); }
  if (f.kind) { w.push("kind = ?"); p.push(f.kind); }
  if (f.category) { w.push("category = ?"); p.push(f.category); }
  if (f.keyword) { w.push("(memo LIKE ? OR category LIKE ?)"); p.push(`%${f.keyword}%`, `%${f.keyword}%`); }
  return { w: w.length ? "WHERE " + w.join(" AND ") : "", p };
}
