"use strict";

const progressScope = document.querySelector('meta[name="faheng-account"]').content;
const progressAccount = /^[a-f0-9]{64}$/.test(progressScope) ? progressScope : "";
const progressStorageKey = key => progressAccount ? key+"."+progressAccount : key;

function startProgressSync({snapshot, apply, legacy, refresh}) {
  const status = document.getElementById("progress-status");
  const dialog = document.getElementById("progress-settings");
  const open = document.getElementById("open-progress-settings");
  const importButton = document.getElementById("import-progress");
  const importHelp = document.getElementById("import-progress-help");
  open.hidden = false;
  open.addEventListener("click",()=>dialog.showModal());
  if (!progressAccount) return {record:()=>{},sync:async()=>true};

  const cacheKey = progressStorageKey("faheng.progress.cache");
  const queuePrefix = progressStorageKey("faheng.progress.queue")+".";
  const importKey = "faheng.progress.legacy-import";
  const activeKey = progressStorageKey("faheng.practice.v1");
  let cached = read(cacheKey, []);
  let baseline = snapshot();
  let inFlight;
  let pendingTimer;
  let lastStamp = 0;

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }

  function queued() {
    return Object.keys(localStorage).filter(key=>key.startsWith(queuePrefix)).sort()
      .map(key=>[key,read(key,[])]);
  }

  function display(message) {
    status.textContent = message;
  }

  function materialize() {
    const rows = new Map();
    for (const row of [...cached,...queued().flatMap(([,entries])=>entries)]) {
      const key = row[0]+"/"+row[1];
      if (!rows.has(key) || rows.get(key)[2] < row[2]) rows.set(key,row);
      lastStamp = Math.max(lastStamp,Number(row[2].slice(0,13)));
    }
    const data = {};
    for (const [kind,id,,value] of rows.values()) {
      if (value !== null) (data[kind] ??= new Map()).set(id,value);
    }
    const previous = baseline;
    apply(data);
    baseline = snapshot();
    if (changed(previous,baseline).length) refresh();
  }

  function changed(before, after, forcedMisses = []) {
    const rows = [];
    const force = new Set(forcedMisses);
    for (const [kind,values] of Object.entries(after)) {
      const old = before[kind];
      const ids = new Set([...old.keys(),...values.keys()]);
      if (kind === "misses") for (const id of force) ids.add(id);
      for (const id of ids) {
        const value = values.get(id) ?? null;
        if ((kind === "misses" && force.has(id)) || JSON.stringify(old.get(id) ?? null) !== JSON.stringify(value)) {
          rows.push([kind,id,value]);
        }
      }
    }
    return rows;
  }

  function enqueue(rows) {
    const batches = [];
    let batch = [];
    let bytes = 0;
    for (const row of rows) {
      const size = JSON.stringify(row).length;
      if (batch.length === 75 || (batch.length && bytes+size > 750000)) {
        batches.push(batch);
        batch = [];
        bytes = 0;
      }
      batch.push(row);
      bytes += size;
    }
    if (batch.length) batches.push(batch);
    const keys = [];
    try {
      for (const entries of batches) {
        const key = queuePrefix+Date.now()+"-"+crypto.randomUUID();
        localStorage.setItem(key,JSON.stringify(entries));
        keys.push(key);
      }
    } catch (error) {
      for (const key of keys) localStorage.removeItem(key);
      throw error;
    }
  }

  function schedule() {
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(sync,200);
  }

  async function request(options = {}) {
    const response = await fetch("/api/progress", {
      signal:AbortSignal.timeout(6000), ...options, cache:"no-store",
      headers:{"X-Faheng-Account":progressAccount,...options.headers}
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  function sync() {
    inFlight ??= syncAccount().finally(()=>{inFlight=undefined;});
    return inFlight;
  }

  async function syncAccount() {
    display("同步中…");
    try {
      const outgoing = queued();
      for (const [,entries] of outgoing) {
        await request({method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(entries)});
      }
      cached = await request();
      localStorage.setItem(cacheKey,JSON.stringify(cached));
      for (const [key] of outgoing) localStorage.removeItem(key);
      materialize();
      display("已同步至帳號");
      if (queued().length) schedule();
      return true;
    } catch (error) {
      display(["401","403","409"].includes(error.message)
        ? "登入狀態已變更，請重新整理頁面"
        : outgoingStatus());
      return false;
    }
  }

  function outgoingStatus() {
    return navigator.onLine ? "同步暫停，稍後自動重試" : "目前離線，上線後自動同步";
  }

  function updateImport() {
    const imported = read(importKey, "");
    const old = imported ? null : legacy();
    const available = Boolean(old && (old.rows.length || old.active));
    open.textContent = available ? "合併舊紀錄" : "帳號同步";
    importButton.hidden = !available;
    importHelp.textContent = available
      ? "此瀏覽器有舊紀錄。請確認是你的資料，再合併到目前登入的帳號。"
      : imported ? "此瀏覽器的舊紀錄已提交合併。" : "";
  }

  importButton.addEventListener("click",()=>{
    if (read(importKey, "")) return;
    const {rows,active} = legacy();
    if ((!rows.length && !active) || !window.confirm("將此瀏覽器的舊作答紀錄、錯題、收藏及筆記合併到目前登入的帳號？")) return;
    try {
      enqueue(rows);
      const existing = read(activeKey,{});
      if (active && !existing.active) {
        localStorage.setItem(activeKey,JSON.stringify({...existing,active}));
      }
      localStorage.setItem(importKey,JSON.stringify(progressAccount));
      materialize();
      updateImport();
      if (active && !existing.active) {
        display("已加入同步佇列。重新整理後可繼續這台裝置的舊作答");
      }
      schedule();
    } catch {
      display("無法儲存合併進度，請再試一次");
    }
  });
  updateImport();
  if (cached.length || queued().length) materialize();
  window.addEventListener("storage",event=>{
    if (event.key===importKey) updateImport();
    if (event.key===cacheKey) {
      cached = read(cacheKey,cached);
      materialize();
    }
  });
  window.addEventListener("online",sync);
  document.addEventListener("visibilitychange",()=>{
    if (!document.hidden) sync();
  });
  dialog.addEventListener("close",refresh);
  setInterval(()=>{if (!document.hidden) sync();},45000);
  schedule();

  function record(forcedMisses = []) {
    const after = snapshot();
    const rows = changed(baseline,after,forcedMisses);
    if (!rows.length) return;
    lastStamp = Math.max(Date.now(),lastStamp+1);
    const stamp = String(lastStamp).padStart(13,"0")+":"+crypto.randomUUID();
    enqueue(rows.map(([kind,id,value])=>[kind,id,stamp,value]));
    baseline = after;
    schedule();
  }
  return {record,sync};
}
