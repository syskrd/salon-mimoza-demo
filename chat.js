/*
 * チャットボットの仕組み（お店に依存しない。2件目以降もこのファイルをそのまま写す）。
 *
 * 【生成AIに入れ替える時は、下の getAnswer(question) の中身だけを直す】
 *   例: Cloudflare の Worker を fetch で呼び、返ってきた文章を { text: "..." } の形で返す。
 *   ほかの関数（画面の表示・入力・ボタン）は触らなくてよい。
 *   APIキーはこのファイルに書かない（Worker 側に置く）。
 *
 * お店ごとのデータは shop.js（window.SHOP）から読む。
 */
(function () {
  "use strict";

  var SHOP = window.SHOP;
  var toggleBtn = document.getElementById("chat-toggle");
  var panel = document.getElementById("chat-panel");
  var closeBtn = document.getElementById("chat-close");
  var log = document.getElementById("chat-log");
  var quick = document.getElementById("chat-quick");
  var form = document.getElementById("chat-form");
  var input = document.getElementById("chat-input");
  var sendBtn = document.getElementById("chat-send");
  if (!SHOP || !toggleBtn || !panel || !log || !form || !input) { return; }

  var busy = false;
  var greeted = false;

  /* ---------- 文字の正規化（全角半角・ひらがなカタカナ・大文字小文字の揺れをそろえる） ---------- */
  function normalize(s) {
    s = String(s || "").normalize("NFKC").toLowerCase();
    // カタカナ → ひらがな
    s = s.replace(/[ァ-ヶ]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0x60);
    });
    // 空白・記号を除く（長音「ー」は残す）
    s = s.replace(/[\s、。，．,.!?！？「」『』（）()・~〜…]/g, "");
    return s;
  }

  /* ---------- ルール式の答え探し ---------- */
  function matchAnswer(question) {
    var text = normalize(question);
    if (!text) { return null; }
    var best = null;
    var bestScore = 0;
    SHOP.faqs.forEach(function (faq) {
      var score = 0;
      faq.keywords.forEach(function (kw) {
        var k = normalize(kw);
        if (k && text.indexOf(k) !== -1) { score += 1 + k.length / 10; }
      });
      if (score > bestScore) { bestScore = score; best = faq; }
    });
    return best;
  }

  /*
   * 答えを返す唯一の場所。ここだけ差し替えれば生成AIに入れ替えられる。
   * 戻り値: { text: 返事の文章, matched: 答えが見つかったか }
   */
  async function getAnswer(question) {
    var faq = matchAnswer(question);
    if (faq) { return { text: faq.a, matched: true }; }
    return { text: SHOP.fallback, matched: false };
  }

  /* ---------- 画面の部品 ---------- */
  function addMessage(role, text) {
    var row = document.createElement("div");
    row.className = "msg msg-" + role;
    var bubble = document.createElement("p");
    bubble.className = "bubble";
    bubble.textContent = text;
    row.appendChild(bubble);
    log.appendChild(row);
    log.scrollTop = log.scrollHeight;
    return row;
  }

  function showTyping() {
    var row = document.createElement("div");
    row.className = "msg msg-bot msg-typing";
    var bubble = document.createElement("p");
    bubble.className = "bubble";
    bubble.textContent = "入力中…";
    row.appendChild(bubble);
    log.appendChild(row);
    log.scrollTop = log.scrollHeight;
    return row;
  }

  function renderQuick() {
    quick.innerHTML = "";
    SHOP.quickReplies.forEach(function (label) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "quick-btn";
      b.textContent = label;
      b.setAttribute("aria-label", "「" + label + "」と質問する");
      b.addEventListener("click", function () { ask(label); });
      quick.appendChild(b);
    });
  }

  function setBusy(v) {
    busy = v;
    sendBtn.disabled = v;
    input.disabled = v;
    var btns = quick.querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) { btns[i].disabled = v; }
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function ask(question) {
    question = String(question || "").trim();
    if (!question || busy) { return; }
    addMessage("user", question);
    input.value = "";
    setBusy(true);
    var typing = showTyping();
    var result;
    try {
      var started = Date.now();
      result = await getAnswer(question);
      // 「入力中…」を最低でも少し見せる
      var wait = 600 - (Date.now() - started);
      if (wait > 0) { await sleep(wait); }
    } catch (e) {
      result = { text: "うまく答えられませんでした。少し時間をおいて、もう一度お試しください。", matched: false };
    }
    typing.remove();
    addMessage("bot", result.text);
    setBusy(false);
    input.focus();
  }

  /* ---------- 開閉 ---------- */
  function openChat() {
    panel.hidden = false;
    toggleBtn.setAttribute("aria-expanded", "true");
    toggleBtn.setAttribute("aria-label", "チャットを閉じる");
    document.body.classList.add("chat-open");
    if (!greeted) {
      greeted = true;
      addMessage("bot", SHOP.greeting);
      renderQuick();
    }
    input.focus();
  }

  function closeChat() {
    panel.hidden = true;
    toggleBtn.setAttribute("aria-expanded", "false");
    toggleBtn.setAttribute("aria-label", "チャットで質問する");
    document.body.classList.remove("chat-open");
    toggleBtn.focus();
  }

  toggleBtn.addEventListener("click", function () {
    if (panel.hidden) { openChat(); } else { closeChat(); }
  });
  if (closeBtn) { closeBtn.addEventListener("click", closeChat); }
  panel.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closeChat(); }
  });

  // Enter で送信（日本語の変換確定の Enter は送らない）。1行入力なので改行はしない。
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    ask(input.value);
  });
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.isComposing) { e.stopPropagation(); }
  });

  // ページ内の「チャットで予約」などのボタンから開く（data-chat-open / data-chat-ask）
  document.querySelectorAll("[data-chat-open]").forEach(function (el) {
    el.addEventListener("click", function (e) {
      e.preventDefault();
      if (panel.hidden) { openChat(); }
      var q = el.getAttribute("data-chat-ask");
      if (q) { ask(q); }
    });
  });
})();
