// API の呼び出し先。スマホアプリ化などで別サーバーにする場合はここを変える。
const API = localStorage.getItem("apiBase") ?? "";
let token = localStorage.getItem("apiToken");
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const yen = (n) => "¥" + Number(n).toLocaleString("ja-JP");

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { await askLogin(token ? "合言葉が違います" : ""); return api(path, opts); }
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

// ---------- ログイン（合言葉） ----------
let loginWait = null;
function askLogin(msg) {
  if (!loginWait) {
    $("#loginMsg").textContent = msg;
    $("#login").hidden = false;
    $("#pass").focus();
    loginWait = new Promise((resolve) => {
      $("#loginForm").onsubmit = (e) => {
        e.preventDefault();
        token = $("#pass").value.trim();
        localStorage.setItem("apiToken", token);
        $("#login").hidden = true;
        loginWait = null;
        resolve();
      };
    });
  }
  return loginWait;
}

// ---------- 画面切り替え ----------
let current = "chat";
document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => show(b.dataset.view)));
function show(view) {
  current = view;
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
  refresh();
}
function refresh() {
  ({ todos: loadTodos, notes: loadNotes, money: loadMoney }[current] ?? (() => {}))();
}

// ---------- チャット ----------
let conversationId = localStorage.getItem("conversationId");
const log = $("#log");
function bubble(cls, text) {
  const d = document.createElement("div");
  d.className = `msg ${cls}`;
  d.textContent = text;
  log.append(d);
  log.scrollTop = log.scrollHeight;
  return d;
}
$("#chatForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("#input").value.trim();
  if (!text) return;
  $("#input").value = "";
  autosize();
  bubble("me", text);
  const wait = bubble("ai wait", "考え中…");
  $("#send").disabled = true;
  try {
    const r = await api("/api/chat", { method: "POST", body: { message: text, conversationId } });
    conversationId = r.conversationId;
    localStorage.setItem("conversationId", conversationId);
    wait.className = "msg ai";
    wait.textContent = r.reply;
  } catch (err) {
    wait.className = "msg ai err";
    wait.textContent = "エラー: " + err.message;
  } finally {
    $("#send").disabled = false;
    $("#input").focus();
  }
});
$("#input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#chatForm").requestSubmit(); }
});
function autosize() { const t = $("#input"); t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; }
$("#input").addEventListener("input", autosize);
$("#newChat").addEventListener("click", () => {
  conversationId = null;
  localStorage.removeItem("conversationId");
  log.innerHTML = "";
  bubble("ai", "新しい会話を始めました。");
  show("chat");
});

// 音声入力（ブラウザが対応していれば）
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!SR) $("#mic").hidden = true;
else {
  const rec = new SR();
  rec.lang = "ja-JP";
  rec.interimResults = true;
  let base = "";
  rec.onresult = (e) => {
    $("#input").value = base + [...e.results].map((r) => r[0].transcript).join("");
    autosize();
  };
  rec.onend = () => $("#mic").classList.remove("on");
  $("#mic").addEventListener("click", () => {
    if ($("#mic").classList.contains("on")) return rec.stop();
    base = $("#input").value;
    $("#mic").classList.add("on");
    rec.start();
  });
}

// ---------- ToDo ----------
$("#todoStatus").addEventListener("change", loadTodos);
async function loadTodos() {
  const items = await api(`/api/todos?status=${$("#todoStatus").value}`);
  $("#todoList").innerHTML = items.length ? items.map((t) => `
    <li class="${t.done ? "done" : ""} pri-${t.priority}" data-id="${t.id}">
      <input type="checkbox" ${t.done ? "checked" : ""}>
      <div class="body"><div class="title">${esc(t.title)}</div>
        <div class="sub">${t.due_date ? "期限 " + esc(t.due_date) : ""}${t.memo ? (t.due_date ? "　" : "") + esc(t.memo) : ""}</div></div>
      <button class="del" title="削除">✕</button></li>`).join("") : `<li class="empty">ToDo はありません</li>`;
}
$("#todoList").addEventListener("click", async (e) => {
  const li = e.target.closest("li[data-id]");
  if (!li) return;
  if (e.target.matches("input[type=checkbox]")) await api(`/api/todos/${li.dataset.id}`, { method: "PATCH", body: { done: e.target.checked } });
  else if (e.target.matches(".del") && confirm("削除しますか？")) await api(`/api/todos/${li.dataset.id}`, { method: "DELETE" });
  else return;
  loadTodos();
});

// ---------- メモ ----------
let noteTimer;
$("#noteQ").addEventListener("input", () => { clearTimeout(noteTimer); noteTimer = setTimeout(loadNotes, 250); });
async function loadNotes() {
  const q = $("#noteQ").value.trim();
  const items = await api(`/api/notes${q ? "?keyword=" + encodeURIComponent(q) : ""}`);
  $("#noteList").innerHTML = items.length ? items.map((n) => `
    <li data-id="${n.id}"><div class="body"><div class="title"><b>${esc(n.title)}</b></div>
      ${n.body ? `<div class="sub">${esc(n.body)}</div>` : ""}
      <div class="sub">${n.tags ? n.tags.split(",").map((t) => `<span class="tag">${esc(t)}</span>`).join("") : ""}${esc(n.updated_at)}</div></div>
      <button class="del" title="削除">✕</button></li>`).join("") : `<li class="empty">メモはありません</li>`;
}
$("#noteList").addEventListener("click", async (e) => {
  const li = e.target.closest("li[data-id]");
  if (li && e.target.matches(".del") && confirm("削除しますか？")) { await api(`/api/notes/${li.dataset.id}`, { method: "DELETE" }); loadNotes(); }
});

// ---------- 家計簿 ----------
const now = new Date();
$("#month").value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
$("#month").addEventListener("change", loadMoney);
async function loadMoney() {
  const [y, m] = $("#month").value.split("-").map(Number);
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  const to = `${y}-${String(m).padStart(2, "0")}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
  const [s, items] = await Promise.all([
    api(`/api/transactions/summary?from=${from}&to=${to}`),
    api(`/api/transactions?from=${from}&to=${to}`),
  ]);
  const cats = s.byCategory.filter((c) => c.kind === "expense").map((c) => `${esc(c.category)} ${yen(c.total)}`).join("　");
  $("#summary").innerHTML = `
    <div><small>収入</small><span class="amt income">${yen(s.income)}</span></div>
    <div><small>支出</small><span class="amt expense">${yen(s.expense)}</span></div>
    <div><small>収支</small><span class="amt">${yen(s.balance)}</span></div>
    ${cats ? `<div class="cats">支出の内訳: ${cats}</div>` : ""}`;
  $("#txList").innerHTML = items.length ? items.map((t) => `
    <li data-id="${t.id}"><div class="body"><div class="title">${esc(t.category)}</div>
      <div class="sub">${esc(t.date)}${t.memo ? "　" + esc(t.memo) : ""}</div></div>
      <span class="amt ${t.kind}">${t.kind === "income" ? "+" : "−"}${yen(t.amount)}</span>
      <button class="del" title="削除">✕</button></li>`).join("") : `<li class="empty">この月の記録はありません</li>`;
}
$("#txList").addEventListener("click", async (e) => {
  const li = e.target.closest("li[data-id]");
  if (li && e.target.matches(".del") && confirm("削除しますか？")) { await api(`/api/transactions/${li.dataset.id}`, { method: "DELETE" }); loadMoney(); }
});

// 起動時に合言葉が必要か確認
api("/api/todos?status=open").catch(() => {});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
