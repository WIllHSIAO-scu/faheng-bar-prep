"use strict";

const usageEnabled = document.querySelector('meta[name="faheng-usage"]')?.content==="enabled" && Boolean(progressAccount);
const isUsageAdmin = document.querySelector('meta[name="faheng-admin"]')?.content==="enabled";
const usageQueuePrefix = progressStorageKey("faheng.usage.answer")+".";
const usageSecondsKey = progressStorageKey("faheng.usage.seconds");
// 為節省 Firebase 免費寫入額度：使用秒數每 15 秒只在本機累計，每 2 分鐘才彙總寫入雲端一次
const USAGE_TICK = 15000;
const USAGE_FLUSH = 120000;
const USAGE_BATCH = 40;
const pendingUsage = new Map();
let lastUsageInteraction = 0;
let countedUsageSlot = -1;
let sendingUsage = false;
let usageTimer;

const usageHourFormat = new Intl.DateTimeFormat("en-CA",{
  timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"
});

function usageHourKey(time) {
  const parts = Object.fromEntries(usageHourFormat.formatToParts(time).map(({type,value})=>[type,value]));
  return parts.year+"-"+parts.month+"-"+parts.day+"|"+parts.hour;
}

function readUsageSeconds() {
  try {
    const stored = JSON.parse(localStorage.getItem(usageSecondsKey));
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

function writeUsageSeconds(seconds) {
  try {
    if (Object.keys(seconds).length) localStorage.setItem(usageSecondsKey,JSON.stringify(seconds));
    else localStorage.removeItem(usageSecondsKey);
  } catch {}
}

function recordQuestionUsage(practice, question) {
  if (!usageEnabled) return;
  const key = usageQueuePrefix+practice+"."+question;
  const event = [practice,question,Date.now()];
  if (!pendingUsage.has(key)) pendingUsage.set(key,event);
  try {
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(event));
  } catch {}
  markUsageInteraction();
  // 作答不再每題立即寫入；累積到一批才提早送出
  if (currentUsageAnswers().length>=USAGE_BATCH) {
    clearTimeout(usageTimer);
    usageTimer=setTimeout(sendUsage,350);
  }
}

// 每 15 秒檢查一次：前景且 2 分鐘內有操作，就在本機加 15 秒
function tickUsage() {
  const now = Date.now();
  const slot = Math.floor(now/USAGE_TICK);
  if (document.hidden || now-lastUsageInteraction>120000 || slot===countedUsageSlot) return;
  countedUsageSlot=slot;
  const seconds = readUsageSeconds();
  const key = usageHourKey(now);
  seconds[key]=(seconds[key] ?? 0)+USAGE_TICK/1000;
  writeUsageSeconds(seconds);
}

function markUsageInteraction() {
  if (!document.hidden) lastUsageInteraction=Date.now();
}

function currentUsageAnswers() {
  const queued = new Map(pendingUsage);
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(usageQueuePrefix)) continue;
      const stored = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(stored)) queued.set(key,stored);
    }
  } catch {}
  return [...queued].slice(0,USAGE_BATCH);
}

// 把本機累計的秒數與作答題數一次寫入雲端；成功才清掉本機紀錄，失敗則留到下次
async function sendUsage() {
  if (!usageEnabled || sendingUsage) return;
  tickUsage();
  const seconds = readUsageSeconds();
  const answers = currentUsageAnswers();
  if (!answers.length && !Object.keys(seconds).length) return;
  sendingUsage=true;
  try {
    await fahengCloud.recordUsage({seconds,answers:answers.map(([,value])=>value)});
    const latest = readUsageSeconds();
    for (const [key,value] of Object.entries(seconds)) {
      const remaining = (latest[key] ?? 0)-value;
      if (remaining>0) latest[key]=remaining;
      else delete latest[key];
    }
    writeUsageSeconds(latest);
    for (const [key] of answers) {
      pendingUsage.delete(key);
      try { localStorage.removeItem(key); } catch {}
    }
    if (answers.length===USAGE_BATCH) {
      clearTimeout(usageTimer);
      usageTimer=setTimeout(sendUsage,350);
    }
  } catch {
    // 保留本機累計，下次再送
  } finally {
    sendingUsage=false;
  }
}

function startUsage() {
  if (!usageEnabled) return;
  markUsageInteraction();
  sendUsage();
  for (const type of ["pointerdown","keydown","scroll"]) {
    window.addEventListener(type,markUsageInteraction,{passive:true,capture:true});
  }
  window.addEventListener("online",sendUsage);
  window.addEventListener("pagehide",sendUsage);
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden) sendUsage();
    else markUsageInteraction();
  });
  setInterval(tickUsage,USAGE_TICK);
  setInterval(sendUsage,USAGE_FLUSH);
}

const usageDateFormat = new Intl.DateTimeFormat("en-CA",{
  timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"
});
function taipeiUsageDate(time = Date.now()) {
  const parts = Object.fromEntries(usageDateFormat.formatToParts(time).map(({type,value})=>[type,value]));
  return parts.year+"-"+parts.month+"-"+parts.day;
}

let usageReportDate = taipeiUsageDate();
let usageSelectedEmail = "";
let usageEmailQuery = "";
let usageReportData = null;
let usageLoading = false;
let usageError = "";
let usageRequest = 0;

function usageDuration(seconds) {
  if (!seconds) return "0 分";
  if (seconds<60) return seconds+" 秒";
  const minutes = Math.floor(seconds/60);
  const remaining = seconds%60;
  const duration = minutes>=60 ? Math.floor(minutes/60)+" 小時 "+minutes%60+" 分" : minutes+" 分";
  return duration+(remaining ? " "+remaining+" 秒" : "");
}

function usageTotals(visitor) {
  return visitor.hours.reduce((total,hour)=>({
    questions:total.questions+hour.questions,seconds:total.seconds+hour.seconds
  }),{questions:0,seconds:0});
}

function usageDashboard() {
  if (!isUsageAdmin) return "";
  return title("管理","使用後台","查看登入帳號的作答與使用情形。")+
    '<section class="panel usage-controls"><div class="usage-search"><label class="field-label" for="usage-email">搜尋登入信箱</label>'+
    '<input id="usage-email" type="search" autocomplete="off" spellcheck="false" placeholder="輸入完整或部分 Gmail" value="'+
    escapeText(usageEmailQuery)+'" aria-controls="usage-report"></div>'+
    '<div><label class="field-label" for="usage-date">統計日期（台灣時間）</label>'+
    '<input type="date" id="usage-date" max="'+taipeiUsageDate()+'" value="'+usageReportDate+'"></div>'+
    '<button type="button" class="secondary" data-action="refresh-usage">重新整理</button></section>'+
    '<div id="usage-report">'+usageReportMarkup()+'</div>'+
    '<p class="usage-footnote muted">同一回測驗內，同一道題第一次選答案時計 1 題。使用時間按前景活動估算，背景分頁、離開頁面及閒置超過 2 分鐘的時間不計。資料自功能上線後開始累計。</p>';
}

function usageReportMarkup() {
  if (usageLoading) return '<p class="panel muted" role="status">正在載入使用統計…</p>';
  if (usageError) return '<p class="panel muted" role="status">'+escapeText(usageError)+'</p>';
  if (!usageReportData) return "";
  const query = usageEmailQuery.trim().toLowerCase();
  const visitors = usageReportData.visitors.map((visitor,index)=>({visitor,index})).filter(
    ({visitor})=>visitor.email.toLowerCase().includes(query)
  );
  if (!visitors.length) return '<p class="panel empty" role="status">'+
    (query ? "找不到符合的登入信箱。" : "目前尚無使用紀錄。")+'</p>';
  const {visitor,index} = visitors.find(item=>item.visitor.email===usageSelectedEmail) ?? visitors[0];
  usageSelectedEmail=visitor.email;
  const totalForDate = usageTotals(visitor);
  const lastDate = visitor.lastSeen===null ? "" : taipeiUsageDate(visitor.lastSeen);
  const maxQuestions = Math.max(1,...visitor.hours.map(hour=>hour.questions));
  const stamp = new Intl.DateTimeFormat("zh-TW",{
    timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
  });
  return '<section class="panel usage-panel"><h2>使用者</h2><table class="usage-users">'+
    '<thead><tr><th scope="col">登入信箱</th><th scope="col">作答題數</th><th scope="col">使用時間</th></tr></thead><tbody>'+
    visitors.map(({visitor:item,index:i})=>{
      const total = usageTotals(item);
      return '<tr><th scope="row"><button type="button" data-action="usage-user" data-value="'+i+'" aria-pressed="'+(i===index)+'">'+
        escapeText(item.email)+'</button>'+importBadge(item.lastImport)+'</th><td>'+tally(total.questions)+' 題</td><td>'+usageDuration(total.seconds)+'</td></tr>';
    }).join("")+'</tbody></table></section>'+
    '<section class="panel usage-panel"><h2>每小時統計</h2>'+
    '<p class="muted usage-selected">'+escapeText(visitor.email)+
      (visitor.lastSeen===null ? ' · 尚無使用紀錄' : ' · 最近使用 '+stamp.format(visitor.lastSeen))+'</p>'+
    (!totalForDate.questions && !totalForDate.seconds ? '<p class="muted">所選日期沒有作答或前景使用紀錄。</p>' : "")+
    (lastDate && lastDate!==usageReportDate ? '<button type="button" class="secondary usage-latest" data-action="usage-latest" data-value="'+
      lastDate+'">跳到最近使用日</button>' : "")+
    importLogMarkup(visitor, stamp)+
    '<table class="usage-hours"><thead><tr><th scope="col">時段</th><th scope="col">作答題數</th><th scope="col">使用時間</th></tr></thead><tbody>'+
    visitor.hours.map((hour,h)=>{
      const interval = String(h).padStart(2,"0")+":00–"+String(h+1).padStart(2,"0")+":00";
      return '<tr><th scope="row">'+interval+'</th><td><span class="usage-count"><span class="usage-bar" aria-hidden="true">'+
        '<i style="width:'+Math.round(hour.questions/maxQuestions*100)+'%"></i></span><span>'+tally(hour.questions)+' 題</span></span></td>'+
        '<td>'+usageDuration(hour.seconds)+'</td></tr>';
    }).join("")+'</tbody></table></section>';
}

function updateUsageReport() {
  const report = document.querySelector("#usage-report");
  if (report) report.innerHTML=usageReportMarkup();
}

async function loadUsageReport() {
  if (!isUsageAdmin) return;
  const request = ++usageRequest;
  usageLoading=true;
  usageError="";
  updateUsageReport();
  try {
    const report = await fahengCloud.usageReport(usageReportDate);
    if (request===usageRequest) usageReportData=report;
  } catch (error) {
    if (request!==usageRequest) return;
    if (error.message==="403") {
      usageReportData=null;
      location.replace(location.pathname+location.search+"#home");
      location.reload();
    } else usageError="目前無法載入統計，請重新整理。";
  } finally {
    if (request===usageRequest) {
      usageLoading=false;
      updateUsageReport();
    }
  }
}

function selectUsageUser(index) {
  const visitor = usageReportData?.visitors[Number(index)];
  if (!visitor) return;
  usageSelectedEmail=visitor.email;
  updateUsageReport();
  main.querySelector('[data-action="usage-user"][data-value="'+Number(index)+'"]')?.focus({preventScroll:true});
}

function filterUsageUsers(value) {
  usageEmailQuery=value;
  updateUsageReport();
}

function setUsageDate(value) {
  if (!isUsageAdmin || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value>taipeiUsageDate()) return;
  usageReportDate=value;
  const input = document.querySelector("#usage-date");
  if (input) input.value=value;
  loadUsageReport();
}

// ===== 舊站搬移紀錄（管理員檢視） =====
const IMPORT_STATUS = {
  done: ["成功", "is-ok"],
  cancelled: ["在確認視窗按了取消", "is-warn"],
  failed: ["寫入雲端失敗", "is-bad"],
  empty: ["舊站沒有資料（0 筆）", "is-warn"],
  "no-opener": ["連線中斷，沒收到舊站資料", "is-bad"],
  timeout: ["等候逾時，舊站沒有送出資料", "is-bad"]
};

function importBadge(entry) {
  if (!entry) return "";
  const [label, tone] = IMPORT_STATUS[entry.status] ?? [entry.status, "is-warn"];
  return ' <span class="import-badge '+tone+'">'+(entry.status==="done" ? "已搬 "+tally(entry.count ?? 0)+" 筆" : "搬移："+escapeText(label))+'</span>';
}

function importLogMarkup(visitor, stamp) {
  if (!visitor.importLog?.length) return '<p class="muted import-none">搬移紀錄：尚無（此功能上線前的搬移不會留下紀錄）</p>';
  return '<div class="import-log"><h3>舊站搬移紀錄</h3><ol>'+visitor.importLog.map(entry=>{
    const [label, tone] = IMPORT_STATUS[entry.status] ?? [entry.status, "is-warn"];
    return '<li><time>'+stamp.format(entry.at)+'</time><span class="import-badge '+tone+'">'+escapeText(label)+'</span>'+
      (typeof entry.count==="number" && entry.status!=="empty" ? '<span>'+tally(entry.count)+' 筆</span>' : '')+
      '<span class="muted">'+escapeText(entry.device ?? "")+'</span>'+
      (entry.detail ? '<span class="muted">'+escapeText(entry.detail)+'</span>' : '')+'</li>';
  }).join("")+'</ol></div>';
}
