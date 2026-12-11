import express from "express";
import { fileURLToPath } from "node:url";
import { timingSafeEqual } from "node:crypto";
import { todos, notes, money } from "./store.ts";
import { chat } from "./chat.ts";

const app = express();
app.use(express.json({ limit: "1mb" }));

// 簡易認証: APP_TOKEN（合言葉）を設定すると /api に Bearer トークンが必要になる
const TOKEN = process.env.APP_TOKEN;
if (!TOKEN && (process.env.RENDER || process.env.REQUIRE_TOKEN)) {
  // 公開環境で合言葉なしだと、誰でもあなたの API キーで AI を使えてしまうため起動しない
  console.error("APP_TOKEN（合言葉）が設定されていません。公開環境では必須です。");
  process.exit(1);
}
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
app.get("/healthz", (_req, res) => res.send("ok"));
app.use("/api", (req, res, next) => {
  if (!TOKEN || same(req.headers.authorization ?? "", `Bearer ${TOKEN}`)) return next();
  res.status(401).json({ error: "合言葉が違います" });
});

const num = (v: string) => Number.parseInt(v, 10);
const q = (req: express.Request) => req.query as Record<string, string>;

app.post("/api/chat", async (req, res) => {
  const { message, conversationId } = req.body ?? {};
  if (typeof message !== "string" || !message.trim()) return res.status(400).json({ error: "message が必要です" });
  try {
    res.json(await chat(conversationId, message.trim()));
  } catch (e: any) {
    console.error(e);
    res.status(502).json({ error: e?.message ?? "AI の呼び出しに失敗しました" });
  }
});

app.get("/api/todos", (req, res) => res.json(todos.list(q(req) as any)));
app.post("/api/todos", (req, res) => res.status(201).json(todos.add(req.body)));
app.patch("/api/todos/:id", (req, res) => res.json(todos.update(num(req.params.id), req.body)));
app.delete("/api/todos/:id", (req, res) => res.json({ deleted: todos.remove(num(req.params.id)) }));

app.get("/api/notes", (req, res) => res.json(notes.search(q(req) as any)));
app.post("/api/notes", (req, res) => res.status(201).json(notes.add(req.body)));
app.patch("/api/notes/:id", (req, res) => res.json(notes.update(num(req.params.id), req.body)));
app.delete("/api/notes/:id", (req, res) => res.json({ deleted: notes.remove(num(req.params.id)) }));

app.get("/api/transactions", (req, res) => res.json(money.list(q(req) as any)));
app.get("/api/transactions/summary", (req, res) => res.json(money.summary(q(req))));
app.post("/api/transactions", (req, res) => res.status(201).json(money.add(req.body)));
app.patch("/api/transactions/:id", (req, res) => res.json(money.update(num(req.params.id), req.body)));
app.delete("/api/transactions/:id", (req, res) => res.json({ deleted: money.remove(num(req.params.id)) }));

app.use(express.static(fileURLToPath(new URL("../web", import.meta.url))));

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`http://localhost:${port}`));
