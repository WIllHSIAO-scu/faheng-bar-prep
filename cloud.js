"use strict";

// 法衡雲端後端（Firebase Auth + Firestore）
// 取代 ChatGPT Sites 的 /api/progress、/api/usage、/api/admin/usage。
// 必須在 progress.js、usage.js 之前載入：這裡會先依登入快取設定 faheng-account 等 meta。

const fahengCloud = (() => {
  const ADMIN_EMAIL = "willhsiao989@gmail.com";
  const OLD_ORIGIN = "https://faheng-tw-bar-prep.adorablecucumber17.chatgpt.site";
  const AUTH_KEY = "faheng.auth.v1";
  const TIMEOUT = 15000;
  // app.js 宣告了全域函式 history()，會蓋掉 window.history；在 app.js 載入前先保留瀏覽器原生物件
  const browserHistory = window.history;

  const readJSON = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  };
  const setMeta = (name, value) => {
    let meta = document.querySelector('meta[name="'+name+'"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = name;
      document.head.appendChild(meta);
    }
    meta.content = value;
  };

  const cached = readJSON(AUTH_KEY, null);
  setMeta("faheng-account", cached?.account ?? "");
  setMeta("faheng-admin", cached?.admin ? "enabled" : "disabled");
  setMeta("faheng-usage", "enabled");
  const usageNav = document.getElementById("usage-nav");
  if (usageNav) usageNav.hidden = !cached?.admin;

  let auth = null;
  let db = null;
  let currentUser = null;
  let resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });

  function withTimeout(promise) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), TIMEOUT))
    ]);
  }

  async function sha256(text) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
  }

  function taipeiParts(time) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23"
    }).formatToParts(time).map(({type, value}) => [type, value]));
    return {date: parts.year+"-"+parts.month+"-"+parts.day, hour: parts.hour};
  }

  try {
    const config = window.FAHENG_FIREBASE_CONFIG;
    if (!window.firebase || !config) throw new Error("firebase unavailable");
    firebase.initializeApp(config);
    auth = firebase.auth();
    db = firebase.firestore();
    auth.onAuthStateChanged(async user => {
      currentUser = user;
      if (user) {
        const account = await sha256("faheng:"+user.uid);
        const admin = user.email === ADMIN_EMAIL && user.emailVerified;
        localStorage.setItem(AUTH_KEY, JSON.stringify({account, admin, email: user.email}));
        if (cached?.account !== account || Boolean(cached?.admin) !== admin) {
          location.reload();
          return;
        }
        touchUser(user).catch(() => {});
      } else if (cached?.account) {
        localStorage.removeItem(AUTH_KEY);
        location.reload();
        return;
      }
      resolveReady(user);
      renderAccountPanel();
      handleImportRequest();
    });
  } catch {
    resolveReady(null);
  }

  async function requireUser() {
    const user = await withTimeout(ready);
    if (!user || !db) throw new Error("401");
    return user;
  }

  async function touchUser(user) {
    await db.collection("users").doc(user.uid).set({
      email: user.email, name: user.displayName ?? "", lastSeen: Date.now()
    }, {merge: true});
  }

  const rowsOf = user => db.collection("users").doc(user.uid).collection("rows");
  const rowDocId = row => encodeURIComponent(String(row[0]))+"~"+encodeURIComponent(String(row[1]));

  // 取得帳號的全部同步資料列（只抓上次之後有變動的部分，再和本機快取合併）
  async function pullRows(cachedRows = []) {
    const user = await requireUser();
    const sinceKey = "faheng.cloud.pulled."+user.uid;
    let since = cachedRows.length ? Number(localStorage.getItem(sinceKey) || 0) : 0;
    let query = rowsOf(user);
    if (since) query = query.where("u", ">", firebase.firestore.Timestamp.fromMillis(Math.max(0, since-10000)));
    const snapshot = await withTimeout(query.get());
    const rows = new Map(cachedRows.map(row => [row[0]+"/"+row[1], row]));
    snapshot.forEach(doc => {
      const data = doc.data();
      let value;
      try { value = JSON.parse(data.v); } catch { return; }
      const key = data.k+"/"+data.i;
      const old = rows.get(key);
      if (!old || old[2] < data.s) rows.set(key, [data.k, data.i, data.s, value]);
      if (data.u) since = Math.max(since, data.u.toMillis());
    });
    localStorage.setItem(sinceKey, String(since));
    return [...rows.values()];
  }

  // 資料庫規則限制單筆內容須小於 900,000 字元
  const MAX_VALUE = 900000;
  const SKIPPED_KEY = "faheng.cloud.skipped";

  // 記下因為過大而無法上傳的資料，讓使用者看得到，而不是默默消失
  function noteSkipped(row) {
    const skipped = readJSON(SKIPPED_KEY, []);
    skipped.push({kind: String(row[0]), id: String(row[1]), at: Date.now()});
    localStorage.setItem(SKIPPED_KEY, JSON.stringify(skipped.slice(-50)));
    accountMessage("有 1 筆資料內容太大，無法同步到雲端（"+row[0]+"）。請縮短該筆筆記後再試。");
  }

  // 寫入資料列。被規則擋下時先確認原因：
  // 只有雲端已有同樣新或更新的版本才略過；其他原因（登入失效等）一律拋出，
  // 讓 progress.js 保留本機待上傳紀錄、稍後重試，避免資料默默遺失。
  async function pushRows(rows) {
    const user = await requireUser();
    const collection = rowsOf(user);
    const writeRow = async row => {
      const value = JSON.stringify(row[3] ?? null);
      if (value.length >= MAX_VALUE) {
        noteSkipped(row);
        return;
      }
      const ref = collection.doc(rowDocId(row));
      const stamp = String(row[2]);
      try {
        await ref.set({
          k: String(row[0]), i: row[1], s: stamp, v: value,
          u: firebase.firestore.FieldValue.serverTimestamp()
        });
      } catch (error) {
        if (error.code !== "permission-denied") throw error;
        const existing = await ref.get();
        if (existing.exists && String(existing.data().s) >= stamp) return;
        throw new Error("401");
      }
    };
    for (let i = 0; i < rows.length; i += 25) {
      await withTimeout(Promise.all(rows.slice(i, i+25).map(writeRow)));
    }
  }

  // 使用統計：作答題數與前景使用秒數，依台灣時間分日、分時段累計
  // seconds：{"YYYY-MM-DD|HH": 秒數}，由 usage.js 在本機累計後彙總送出
  // 「最近上線」已由 touchUser() 在每次開站時寫入，這裡不再重複寫 users 文件
  async function recordUsage({seconds = {}, answers = []}) {
    const user = await requireUser();
    const now = Date.now();
    const increment = firebase.firestore.FieldValue.increment;
    const days = {};
    for (const answer of answers) {
      const {date, hour} = taipeiParts(Number(answer[2]) || now);
      const day = days[date] ??= {q: {}, t: {}};
      day.q[hour] = (day.q[hour] ?? 0) + 1;
    }
    for (const [key, value] of Object.entries(seconds)) {
      const [date, hour] = key.split("|");
      const amount = Number(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}$/.test(hour ?? "") || !(amount > 0)) continue;
      const day = days[date] ??= {q: {}, t: {}};
      day.t[hour] = (day.t[hour] ?? 0) + amount;
    }
    const writes = Object.entries(days).map(([date, day]) => {
      const q = Object.fromEntries(Object.entries(day.q).map(([h, n]) => [h, increment(n)]));
      const t = Object.fromEntries(Object.entries(day.t).map(([h, n]) => [h, increment(n)]));
      return db.collection("usage").doc(date).collection("visitors").doc(user.uid)
        .set({email: user.email, lastSeen: now, q, t}, {merge: true});
    });
    if (writes.length) await withTimeout(Promise.all(writes));
  }

  async function usageReport(date) {
    const user = await requireUser();
    if (user.email !== ADMIN_EMAIL) throw new Error("403");
    const [users, visitors] = await withTimeout(Promise.all([
      db.collection("users").get(),
      db.collection("usage").doc(date).collection("visitors").get()
    ]));
    const byUid = new Map();
    visitors.forEach(doc => byUid.set(doc.id, doc.data()));
    const list = [];
    users.forEach(doc => {
      const info = doc.data();
      const day = byUid.get(doc.id) ?? {};
      list.push({
        email: info.email ?? day.email ?? "",
        lastSeen: typeof info.lastSeen === "number" ? info.lastSeen : null,
        lastImport: info.lastImport ?? null,
        importLog: Array.isArray(info.importLog) ? [...info.importLog].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 8) : [],
        hours: Array.from({length: 24}, (_, h) => {
          const key = String(h).padStart(2, "0");
          return {questions: day.q?.[key] ?? 0, seconds: day.t?.[key] ?? 0};
        })
      });
    });
    list.sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0));
    return {visitors: list};
  }

  async function signIn() {
    if (!auth) return;
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({prompt: "select_account"});
    try {
      await auth.signInWithPopup(provider);
    } catch (error) {
      if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(error.code)) {
        await auth.signInWithRedirect(provider);
      } else if (error.code !== "auth/popup-closed-by-user" && error.code !== "auth/cancelled-popup-request") {
        accountMessage("登入失敗："+(error.code ?? error.message)+"。若在 LINE 等 App 內開啟，請改用 Safari 或 Chrome。");
      }
    }
  }

  function signOut() {
    if (auth && confirm("登出後，此裝置將不再同步這個帳號的資料。確定登出？")) auth.signOut();
  }

  // ===== 帳號面板（放在「帳號同步」對話框裡） =====
  let panel;
  function accountMessage(text) {
    const note = panel?.querySelector("[data-cloud-message]");
    if (note) note.textContent = text;
  }

  function renderAccountPanel() {
    const dialog = document.getElementById("progress-settings");
    if (!dialog) return;
    if (!panel) {
      panel = document.createElement("section");
      panel.className = "cloud-account";
      dialog.querySelector("h2")?.after(panel);
    }
    const user = currentUser;
    panel.innerHTML =
      '<p class="cloud-who"></p>'+
      '<div class="row cloud-actions"></div>'+
      '<p class="muted" data-cloud-message role="status"></p>'+
      '<details class="cloud-import"><summary>從舊站（ChatGPT 版）搬移資料</summary>'+
      '<ol><li>先在這裡用 Google 登入。</li>'+
      '<li>到<a href="'+OLD_ORIGIN+'/" target="_blank" rel="noopener">舊站</a>登入後，按「帳號同步」裡的「搬到新站」。</li>'+
      '<li>會開啟新站並顯示確認視窗，按確定即可合併。新、舊資料重複時保留較新的一筆。</li></ol></details>';
    panel.querySelector(".cloud-who").textContent = user
      ? "已登入："+user.email
      : auth ? "尚未登入。使用 Google 帳號登入後，手機和電腦的紀錄會自動同步。" : "目前無法連線到雲端，請重新整理。";
    const actions = panel.querySelector(".cloud-actions");
    const button = document.createElement("button");
    button.type = "button";
    button.className = user ? "secondary" : "primary";
    button.textContent = user ? "登出" : "使用 Google 登入";
    button.addEventListener("click", user ? signOut : signIn);
    if (auth) actions.appendChild(button);
  }

  // ===== 舊站資料搬移（舊站開啟本頁並以 postMessage 傳入資料列） =====
  const importRequested = new URLSearchParams(location.search).get("import") === "old";
  let importAnnounced = false;

  let importTimer = 0;
  let importReceived = false;

  function deviceLabel() {
    const ua = navigator.userAgent;
    const app = /\bLine\//i.test(ua) ? "LINE 內建瀏覽器" : /FBAN|FBAV|FB_IAB/.test(ua) ? "Facebook 內建瀏覽器" :
      /Instagram/.test(ua) ? "Instagram 內建瀏覽器" : /CriOS|Chrome\//.test(ua) ? "Chrome" :
      /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "其他瀏覽器";
    const os = /iPhone|iPad|iPod/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" :
      /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "其他裝置";
    return os+"・"+app;
  }

  // 搬移紀錄：只記時間、結果、筆數與裝置類型，不含作答內容；管理員在「使用統計」可看到
  function logImport(status, extra = {}) {
    if (!currentUser || !db) return Promise.resolve();
    const entry = {at: Date.now(), status, device: deviceLabel(), ...extra};
    return db.collection("users").doc(currentUser.uid).set({
      email: currentUser.email,
      lastImport: entry,
      importLog: firebase.firestore.FieldValue.arrayUnion(entry)
    }, {merge: true}).catch(() => {});
  }

  function clearImportFlag() {
    try {
      const url = new URL(location.href);
      url.searchParams.delete("import");
      browserHistory.replaceState(null, "", url.pathname+url.search+url.hash);
    } catch {}
  }

  function handleImportRequest() {
    if (!importRequested || importAnnounced) return;
    const dialog = document.getElementById("progress-settings");
    if (!currentUser) {
      dialog?.showModal?.();
      accountMessage("請先用 Google 登入，登入後會自動接收舊站資料。");
      return;
    }
    importAnnounced = true;
    dialog?.showModal?.();
    if (!window.opener) {
      // 和舊站分頁的連線已斷（常見：登入時整頁跳到 Google 再回來，或從 LINE 等 App 內開啟）
      accountMessage("沒有收到舊站的資料：和舊站分頁的連線中斷了（常見原因是登入時整頁跳到 Google）。"+
        "你現在已登入 "+currentUser.email+"，請回到舊站分頁，再按一次「搬到新站」即可。");
      logImport("no-opener");
      clearImportFlag();
      return;
    }
    window.opener.postMessage({type: "faheng-import-ready", email: currentUser.email}, OLD_ORIGIN);
    accountMessage("正在等待舊站傳送資料…");
    importTimer = setTimeout(() => {
      if (importReceived) return;
      accountMessage("等了 30 秒仍沒有收到舊站資料。請回到舊站分頁，確認已登入舊站，再按一次「搬到新站」。");
      logImport("timeout");
    }, 30000);
  }

  function validRow(row) {
    return Array.isArray(row) && row.length === 4 && typeof row[0] === "string" && row[0].length < 64 &&
      (typeof row[1] === "string" || typeof row[1] === "number") && String(row[1]).length < 512 &&
      typeof row[2] === "string" && row[2].length < 80;
  }

  window.addEventListener("message", async event => {
    if (event.origin !== OLD_ORIGIN || event.data?.type !== "faheng-export") return;
    if (!currentUser) return;
    importReceived = true;
    clearTimeout(importTimer);
    const rows = Array.isArray(event.data.rows) ? event.data.rows.filter(validRow) : [];
    const reply = message => event.source?.postMessage(message, OLD_ORIGIN);
    if (!rows.length) {
      accountMessage("舊站沒有可搬移的資料（0 筆）。請確認舊站登入的是你平常做題的帳號。");
      logImport("empty", {count: 0});
      reply({type: "faheng-import-done", count: 0});
      return;
    }
    if (!confirm("將舊站的 "+rows.length+" 筆紀錄（作答紀錄、錯題、收藏、筆記等）合併到這個 Google 帳號：\n"+currentUser.email+"\n\n請確認這是你本人的帳號，資料只會存進這個帳號。")) {
      accountMessage("已取消搬移。需要時請回到舊站再按一次「搬到新站」。");
      logImport("cancelled", {count: rows.length});
      reply({type: "faheng-import-cancelled"});
      return;
    }
    accountMessage("搬移中…（"+rows.length+" 筆）");
    try {
      await pushRows(rows);
    } catch (error) {
      accountMessage("搬移失敗，請稍後再試一次（"+error.message+"）。");
      logImport("failed", {count: rows.length, detail: String(error.message ?? error).slice(0, 120)});
      reply({type: "faheng-import-failed"});
      return;
    }
    accountMessage("已從舊站搬移 "+rows.length+" 筆紀錄到 "+currentUser.email+"。");
    await logImport("done", {count: rows.length});
    reply({type: "faheng-import-done", count: rows.length});
    try {
      browserHistory.replaceState(null, "", location.pathname+location.hash);
    } catch {}
    window.dispatchEvent(new Event("online"));
  });

  return {ready, pullRows, pushRows, recordUsage, usageReport, signIn, signOut};
})();
