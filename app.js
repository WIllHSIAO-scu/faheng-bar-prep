"use strict";

const subjects = [...mockBank.subjects,{id:"marine",name:"海商法",group:2}];
const papers = {
  public: {name:"公法卷", group:1, code:"0101", subjects:"憲法、行政法、國際公法、國際私法"},
  criminal: {name:"刑事法卷", group:1, code:"0301", subjects:"刑法、刑事訴訟法、法律倫理"},
  civil: {name:"民事法卷", group:2, code:"0201", subjects:"民法、民事訴訟法"},
  commercial: {name:"商事法卷", group:2, code:"0202", subjects:"公司法、保險法、票據法、證券交易法、強制執行法、海商法、法學英文"}
};
const archive = pastBank.items.map(([id,year,paper,number,prompt,choices,rules,note,subject,topic,laws]) => ({
  id,year,paper,number,prompt,rules,note,subject:subject ?? archiveSubjectClassifications[id],topic,choices:choices.map(text=>[text,""]),links:(laws ?? []).map(label=>[label,pastBank.laws[label]]).filter(([,url])=>url)
}));
const entries = [...mockBank.entries,...archive];
const years = [...new Set(archive.map(q=>q.year))].sort((a,b)=>b-a);
const numberFormat = new Intl.NumberFormat("zh-TW");
const tally = n => numberFormat.format(n);
const escapeText = value => String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const qNumberLabel = q => q.year+" 年 · "+papers[q.paper].name+" · 第 "+q.number+" 題";
const qLabel = q => q.year ? qNumberLabel(q)+(q.subject?" · "+subjectName(q.subject):"") : subjectName(q.subject)+" · "+q.topic;
const groupFor = q => q.paper ? papers[q.paper].group : subjects.find(s=>s.id===q.subject).group;
const byId = new Map(entries.map(q => [q.id,q]));
const subjectName = id => subjects.find(s => s.id === id)?.name;
const main = document.querySelector("#main");
const legacyStorageKey = "faheng.practice.v1";
const legacyFavoritesKey = "faheng.favorites.v1";
const storageKey = progressStorageKey(legacyStorageKey);
const favoritesKey = progressStorageKey(legacyFavoritesKey);
const recordKey = record => String(record.key ?? record.id);
const maxPracticeSize = 300;
const timerPresets = [[10,"10 分鐘"],[30,"半小時"],[60,"1 小時"],[90,"1 個半小時"]];
const labels = ["A","B","C","D","E"];
const currentPage = () => location.hash.slice(1).split("/")[0] || "home";

function restore(key = storageKey) {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    return {
      history: Array.isArray(data?.history) ? data.history : [],
      misses: Array.isArray(data?.misses) ? data.misses.filter(id => byId.has(id)) : [],
      attempted: Array.isArray(data?.attempted) ? data.attempted.filter(id => byId.has(id)) : [],
      notes: Object.fromEntries(Object.entries(data?.notes ?? {}).filter(([id,note])=>byId.has(id) && typeof note==="string")),
      noteFields: restoreQuestionNoteFields(data?.noteFields),
      favoriteFlags: loadFavoriteFlags(Object.entries(data?.favoriteFlags ?? {})),
      noteLinks: loadNoteLinks(flattenNoteLinks(data?.noteLinks ?? {})),
      noteOrder: loadNoteOrder(Object.entries(data?.noteOrder ?? {})),
      questionFormats: validQuestionFormats(Object.entries(data?.questionFormats ?? {})),
      noteTitles: sanitizeQuestionNoteTitles(Object.entries(data?.noteTitles ?? {})),
      highlights: Object.fromEntries(Object.entries(data?.highlights ?? {}).filter(([id])=>byId.has(id))
        .map(([id,value])=>[id,validHighlights(byId.get(id),value)]).filter(([,value])=>Object.keys(value).length)),
      studyRecords:sanitizeStudyData(Object.entries(data?.studyRecords ?? {}),"records"),
      studyReviews:sanitizeStudyData(Object.entries(data?.studyReviews ?? {}),"reviews"),
      studyNotes:sanitizeStudyData(Object.entries(data?.studyNotes ?? {}),"notes"),
      active: data?.active ?? null
    };
  } catch {
    return {history:[],misses:[],attempted:[],notes:{},noteFields:{},favoriteFlags:{},noteLinks:{},noteOrder:{},questionFormats:{},noteTitles:{},highlights:{},studyRecords:{},studyReviews:{},studyNotes:{},active:null};
  }
}
const state = restore();
let favorites = readFavorites();
let favoriteMessage = "";
let favoriteFolders = readFavoriteFolders();
let storageIssue = false;
const setup = {scope:"all",subject:"const",point:"",size:10,bank:"all",year:"all",mode:"random"};
// 考點分類（exam-points.js）：examPointAssignments[題目ID] = [主考點, 次考點, 信心]
const pointCatalog = typeof examPointCatalog !== "undefined" ? examPointCatalog : [];
const pointAssignments = typeof examPointAssignments !== "undefined" ? examPointAssignments : {};
const pointById = new Map(pointCatalog.map(point=>[point.id,point]));
// point：""＝全部、"none"＝未分類、"low"＝低信心待確認、數字＝考點 id
function matchesPoint(q, point) {
  if (point === "" || point === undefined) return true;
  const assigned = pointAssignments[q.id];
  if (point === "none") return !assigned;
  if (point === "low") return Boolean(assigned) && assigned[2]===1;
  return Boolean(assigned) && (assigned[0]===Number(point) || assigned[1]===Number(point));
}
function pointFilterName(point) {
  if (point === "none") return "未分類";
  if (point === "low") return "待確認考點";
  return pointById.get(Number(point))?.name ?? "";
}
// 題目標頭的考點標籤：主考點名稱，次考點放在提示文字；低信心標「待確認」，沒有分類標「未分類」
function questionPointTag(q) {
  if (!pointCatalog.length) return "";
  const assigned = pointAssignments[q.id];
  if (!assigned) return '<span class="question-point is-none">考點・未分類</span>';
  const main = pointById.get(assigned[0]);
  if (!main) return "";
  const second = assigned[1]!==assigned[0] ? pointById.get(assigned[1]) : null;
  return '<button type="button" class="question-point'+(assigned[2]===1?' is-low':'')+'" data-point-card="'+main.id+'" title="查看考點卡片'+(second?'（次考點：'+escapeText(second.name)+'）':'')+'">考點・'+
    escapeText(main.name)+(assigned[2]===1?'<small>待確認</small>':'')+'</button>';
}
const practiceModes = {
  random:{label:"隨機練習",title:"隨機練習"},
  new:{label:"只做新題",title:"新題練習"},
  seen:{label:"重做已做題",title:"重做已做題"},
  favorites:{label:"只做收藏題",title:"收藏題練習"}
};
let checkingPractice=false;
let practiceMessage="";
const wrongFilters = {year:"",paper:"",subject:"",topic:""};
let filter = "all";
let historyMessage = "";
let historyMonth = "";
let historyDate = "";
let timerInterval = null;

function save(forcedMisses) {
  try {
    localStorage.setItem(storageKey,JSON.stringify(state));
    recordProgress(forcedMisses);
    return true;
  } catch {
    storageIssue = true;
    return false;
  }
}
function readFavorites(fallback = new Set(), key = favoritesKey) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return new Set(Array.isArray(saved) ? saved.filter(id=>byId.has(id)) : []);
  } catch {
    return fallback;
  }
}

function favoriteLabel(button) {
  const saved = favorites.has(button.dataset.value);
  button.setAttribute("aria-pressed",String(saved));
  button.textContent = saved ? "★ 已收藏" : "☆ 收藏題目";
}

function writeFavorites(next, removedId, forcedMisses) {
  const previous = favorites;
  const previousFolders = favoriteFolders;
  const data = readFavoriteFolders(favoriteFolders);
  const removeAssignment = removedId!==undefined && Object.hasOwn(data.assignments,removedId);
  const previousFlag=state.favoriteFlags[removedId];
  try {
    localStorage.setItem(favoritesKey,JSON.stringify([...next]));
    if (removeAssignment) {
      delete data.assignments[removedId];
      localStorage.setItem(favoriteFoldersKey,JSON.stringify(data));
      favoriteFolders=data;
    }
    favorites=next;
    if (previousFlag) delete state.favoriteFlags[removedId];
    if (forcedMisses || previousFlag) {
      if (!save(forcedMisses)) throw new Error("favorite save");
    } else recordProgress();
    return true;
  } catch {
    favorites=previous;
    favoriteFolders=previousFolders;
    if (previousFlag) state.favoriteFlags[removedId]=previousFlag;
    try {
      localStorage.setItem(favoritesKey,JSON.stringify([...previous]));
      if (removeAssignment) localStorage.setItem(favoriteFoldersKey,JSON.stringify(previousFolders));
      if (previousFlag) localStorage.setItem(storageKey,JSON.stringify(state));
    } catch {}
    return false;
  }
}

function toggleFavorite(id) {
  if (!byId.has(id)) return;
  const next = readFavorites(favorites);
  const saved = !next.delete(id);
  if (saved) next.add(id);
  const message = writeFavorites(next,saved ? undefined : id) ? (saved ? "已加入收藏" : "已取消收藏") : "收藏儲存未完成，請再試一次。";
  if (currentPage()==="favorites") {
    showFolderMessage(message);
    return;
  }
  const button = document.querySelector("#favorite-question");
  if (button) favoriteLabel(button);
  const status = document.querySelector("#favorite-message");
  if (status) status.textContent=message;
}

function practiceFavorites() {
  favorites = readFavorites(favorites);
  const list = favoriteQuestionPool().filter(matchesFavoriteFilters);
  configurePractice(list,10,"收藏題練習",true);
}

function route(page) {
  if (location.hash === "#" + page) render();
  else location.hash = page;
}
function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i],result[j]] = [result[j],result[i]];
  }
  return result;
}
function pool(options = setup) {
  return entries.filter(q => {
    if (options.bank === "official" && !q.year || options.bank === "original" && q.year) return false;
    if (options.year !== "all" && q.year !== Number(options.year)) return false;
    if (options.scope === "all") return true;
    if (options.scope === "subject") return q.subject === options.subject && matchesPoint(q, options.point);
    if (options.scope in papers) return q.paper === options.scope;
    return groupFor(q) === Number(options.scope);
  });
}

function attemptedIds() {
  return new Set([...questionHistory()].filter(([,counts])=>counts.right || counts.wrong).map(([id])=>id));
}

function eligiblePracticeQuestions(scope, mode) {
  if (mode==="favorites") return scope.filter(question=>favorites.has(question.id));
  if (mode==="random") return scope;
  const answered = attemptedIds();
  if (mode==="seen") return scope.filter(question=>answered.has(question.id));
  const inProgress = new Set(state.active?.items.map(item=>item.id));
  return scope.filter(question=>!answered.has(question.id) && !inProgress.has(question.id));
}

function effectivePracticeSize(length) {
  if (setup.size==="all") return length<=maxPracticeSize ? "all" : 100;
  return setup.size<=length ? setup.size : "all";
}

function beginCustomPractice() {
  if (checkingPractice) return;
  if (timerExpired()) finish(true,false);
  const options={...setup};
  const list=eligiblePracticeQuestions(pool(options),options.mode);
  if (!list.length) {
    render();
    return;
  }
  const size=effectivePracticeSize(list.length);
  configurePractice(list,size==="all" ? list.length : size,practiceModes[options.mode].title,true,async count=>{
    if (checkingPractice) return [];
    checkingPractice=true;
    practiceMessage="正在確認符合條件的題目…";
    render();
    try {
      if (options.mode==="new") await syncPracticeProgress();
      if (timerExpired()) finish(true,false);
      if (currentPage()!=="home") return [];
      const current=eligiblePracticeQuestions(pool(options),options.mode);
      practiceMessage=current.length<count ? "符合條件的題數已更新，請重新選擇題數。" : "";
      return current;
    } finally {
      checkingPractice=false;
      if (currentPage()==="home") render("custom");
    }
  }, options);
}

function configurePractice(list, count, mode, adjustable = false, confirmPool, practiceScope) {
  if (!list.length) return;
  const limit = Math.min(list.length,maxPracticeSize);
  const dialog = document.querySelector("#practice-settings");
  const questionSettings = adjustable
    ? '<p>目前有 '+tally(list.length)+' 題可抽，單回可選 1–'+limit+' 題。</p>'+
      '<div class="segments" role="group" aria-label="常用題數">'+[5,10,15].map(size=>
        '<button type="button" data-count="'+size+'" '+(size>limit?'disabled':'')+'>'+size+' 題</button>').join("")+'</div>'+
      '<label for="practice-count" class="field-label">自訂題數</label><input id="practice-count" type="number" min="1" max="'+limit+'" step="1" inputmode="numeric" required value="'+Math.min(count,limit)+'">'
    : '<p>本回共 '+tally(count)+' 題。</p>';
  dialog.innerHTML = '<h2 id="practice-settings-title">'+mode+'</h2><form method="dialog">'+questionSettings+
    '<fieldset class="timer-settings"><legend class="field-label">計時方式</legend><div class="timer-options">'+
    [["off","不計時"],["up","正計時"],["down","倒數計時"]].map(([value,label])=>
      '<label><input type="radio" name="timer-mode" value="'+value+'" '+(value==="off"?"checked":"")+'><span>'+label+'</span></label>').join("")+
    '</div></fieldset><fieldset class="timer-settings" data-countdown hidden><legend class="field-label">倒數時間</legend><div class="timer-options">'+
    timerPresets.map(([minutes,label])=>'<label><input type="radio" name="timer-minutes" value="'+minutes+'" '+(minutes===30?"checked":"")+'><span>'+label+'</span></label>').join("")+
    '<label><input type="radio" name="timer-minutes" value="custom"><span>自訂時間</span></label></div>'+
    '<div class="custom-duration" data-custom-duration hidden><label for="timer-custom-minutes">分鐘<input id="timer-custom-minutes" name="custom-minutes" type="number" inputmode="numeric" min="0" step="1" value="30" required disabled></label>'+
    '<label for="timer-custom-seconds">秒<input id="timer-custom-seconds" name="custom-seconds" type="number" inputmode="numeric" min="0" max="59" step="1" value="0" required disabled></label></div>'+
    '<p class="timer-hint">倒數到零會自動交卷。重新整理或暫存離開時，時間會繼續計算。</p></fieldset>'+
    '<div class="row dialog-actions"><button type="button" data-cancel>取消</button><button value="start" class="primary">開始作答</button></div></form>';
  const form = dialog.querySelector("form");
  const countdown = dialog.querySelector("[data-countdown]");
  const customDuration = dialog.querySelector("[data-custom-duration]");
  const customMinutes = form.elements["custom-minutes"];
  const customSeconds = form.elements["custom-seconds"];
  const syncDuration = () => {
    const countingDown = form.elements["timer-mode"].value==="down";
    const isCustom = countingDown && form.elements["timer-minutes"].value==="custom";
    countdown.hidden=!countingDown;
    customDuration.hidden=!isCustom;
    customMinutes.disabled=!isCustom;
    customSeconds.disabled=!isCustom;
    const total = customMinutes.valueAsNumber*60+customSeconds.valueAsNumber;
    const supported = Number.isSafeInteger(total) && Number.isSafeInteger(Date.now()+total*1000);
    customSeconds.setCustomValidity(isCustom && (!supported || total<1) ? "請輸入至少 1 秒的有效倒數時間。" : "");
  };
  form.addEventListener("change",syncDuration);
  customDuration.addEventListener("input",syncDuration);
  syncDuration();
  dialog.querySelector("[data-cancel]").addEventListener("click",()=>dialog.close("cancel"));
  const input = dialog.querySelector("#practice-count");
  if (input) {
    const presets = [...dialog.querySelectorAll("[data-count]")];
    const syncPresets = () => {
      for (const preset of presets) preset.setAttribute("aria-pressed",String(input.valueAsNumber===Number(preset.dataset.count)));
    };
    input.addEventListener("input",syncPresets);
    for (const preset of presets) {
      preset.addEventListener("click",()=>{
        input.value=preset.dataset.count;
        syncPresets();
      });
    }
    syncPresets();
  }
  dialog.returnValue="";
  dialog.addEventListener("close",async()=>{
    if (dialog.returnValue!=="start") return;
    const timerMode = form.elements["timer-mode"].value;
    const minutes = form.elements["timer-minutes"].value;
    const duration = minutes==="custom" ? customMinutes.valueAsNumber*60+customSeconds.valueAsNumber : Number(minutes)*60;
    const requested=input ? input.valueAsNumber : count;
    const current=confirmPool ? await confirmPool(requested) : list;
    start(current,requested,mode,timerMode,duration,practiceScope);
  },{once:true});
  dialog.showModal();
}

function start(list, count, mode, timerMode, duration, practiceScope) {
  if (!list.length || !Number.isInteger(count) || count<1 || count>maxPracticeSize || count>list.length) return;
  if (timerMode==="down" && (!Number.isSafeInteger(duration) || duration<1 || !Number.isSafeInteger(Date.now()+duration*1000))) return;
  if (timerExpired()) finish(true,false);
  if (state.active && !window.confirm("開始新練習將取代尚未交卷的這回作答。確定開始嗎？")) return;
  const startedAt = Date.now();
  const timer = timerMode==="down" ? {mode:"down",startedAt,deadline:startedAt+duration*1000}
    : timerMode==="up" ? {mode:"up",startedAt} : null;
  state.active = {
    items: shuffle(list).slice(0,count).map(q => ({
      id:q.id,
      order:q.year ? q.choices.map((_,i)=>i) : shuffle([0,1,2,3]),
      answer:null
    })),
    index:0,mode,timer,practiceScope,usageKey:crypto.randomUUID()
  };
  save();
  route("quiz");
  syncTimer();
}

function timerExpired() {
  const timer = state.active?.timer;
  return timer?.mode==="down" && Date.now()>=timer.deadline;
}

function timerSeconds(timer) {
  return Math.max(0,timer.mode==="up" ? Math.floor((Date.now()-timer.startedAt)/1000)
    : Math.ceil((timer.deadline-Date.now())/1000));
}

function formatClock(seconds) {
  const hours = Math.floor(seconds/3600);
  const minutes = Math.floor(seconds/60)%60;
  return (hours ? String(hours).padStart(2,"0")+":" : "")+[minutes,seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
}

function updateTimer() {
  const timer = state.active?.timer;
  if (!timer) return;
  if (timerExpired()) {
    finish(true,currentPage()==="quiz");
    if (["home","history","wrong"].includes(currentPage()) && !document.querySelector("dialog[open]")) render();
    return;
  }
  const clock = document.querySelector("#quiz-clock");
  if (clock) {
    const seconds = timerSeconds(timer);
    const time = formatClock(seconds);
    if (clock.textContent!==time) clock.textContent=time;
    clock.classList.toggle("timer-ending",timer.mode==="down" && seconds<=60);
  }
}

function syncTimer() {
  if (timerInterval!==null) clearInterval(timerInterval);
  timerInterval = state.active?.timer ? setInterval(updateTimer,250) : null;
  updateTimer();
}

function selected(item) {
  return item.answer == null ? [] : Array.isArray(item.answer) ? item.answer : [item.answer];
}
function letters(values) {
  return [...values].sort((a,b)=>a-b).map(i=>labels[i]).join("");
}
function isCorrect(item) {
  const q = byId.get(item.id);
  if (!q) return false;
  if (!q.year) return item.answer === q.answer;
  const answer = letters(selected(item));
  return q.rules.includes("*") || (answer && q.rules.includes("+")) || q.rules.includes(answer);
}
let countedHistory;
let questionCounts;

function questionHistory() {
  if (countedHistory === state.history) return questionCounts;
  const counts = new Map();
  for (const record of state.history) {
    for (const item of record.items) {
      if (!byId.has(item.id)) continue;
      const answered = selected(item).length>0;
      const correct = isCorrect(item);
      if (!counts.has(item.id)) counts.set(item.id,{right:0,wrong:0,needsReview:!answered || !correct});
      if (answered) counts.get(item.id)[correct ? "right" : "wrong"]++;
    }
  }
  countedHistory=state.history;
  questionCounts=counts;
  return counts;
}

function pendingReviewIds() {
  return [...questionHistory()].filter(([,counts])=>counts.needsReview).map(([id])=>id);
}

function questionCountLabel(id) {
  const counts=questionHistory().get(id);
  return "累計答對 "+tally(counts?.right ?? 0)+" 次 · 答錯 "+tally(counts?.wrong ?? 0)+" 次";
}

function questionMetadata(q) {
  const subject=subjectName(q.subject);
  const label=subject ? '<span class="question-subject" data-subject="'+escapeText(q.subject)+'">'+escapeText(subject)+'</span>' : "";
  const detail=escapeText(q.year ? qNumberLabel(q) : q.topic);
  const description='<span>'+detail+'</span>';
  return (q.year ? description+label : label+description)+questionPointTag(q);
}

function questionCountBadge(id) {
  return '<span class="question-counts" data-question-count="'+escapeText(id)+'">'+questionCountLabel(id)+'</span>';
}

function refreshQuestionCounts() {
  for (const badge of main.querySelectorAll("[data-question-count]")) {
    badge.textContent=questionCountLabel(badge.dataset.questionCount);
  }
}

function allowsMultiple(q) {
  return q.year && (q.choices.length === 5 || q.rules.some(rule=>rule.length > 1));
}
function stats(items) {
  return {correct:items.filter(isCorrect).length,blank:items.filter(item=>item.answer==null).length,
    wrong:items.filter(item=>item.answer!=null && !isCorrect(item)).length,total:items.length};
}
function metric(icon,label,value) {
  return '<div class="metric"><div class="metric-icon" aria-hidden="true">'+icon+'</div><dl style="margin:0"><dt>'+label+'</dt><dd>'+value+'</dd></dl></div>';
}
function title(kicker,heading,description,button="") {
  return '<div class="page-head row"><div><span class="eyebrow">'+kicker+'</span><h1>'+heading+'</h1><p class="muted">'+description+'</p></div>'+button+'</div>';
}
function chooseButton(text,action,value,pressed,disabled=false) {
  return '<button data-action="'+action+'" data-value="'+value+'" aria-pressed="'+pressed+'" '+(disabled?'disabled':'')+'>'+text+'</button>';
}
function controls() {
  const scope = pool();
  const list = eligiblePracticeQuestions(scope,setup.mode);
  const size = effectivePracticeSize(list.length);
  const resume = state.active ? '<button class="secondary" data-action="resume">繼續上次作答</button>' : "";
  const choices = Object.entries(practiceModes).map(([id,mode])=>chooseButton(mode.label,"practice-mode",id,setup.mode===id)).join("");
  const hint = setup.mode==="new" ? "排除已交卷且有選答案的題目，也會略過這台裝置上尚未交卷的題目。" : "";
  const isOriginal = setup.bank === "original";
  const scopes = [["all","全部科目"],["1","綜合法學（一）"],["2","綜合法學（二）"]];
  if (!isOriginal) scopes.push(...Object.entries(papers).map(([id,paper])=>[id,paper.name]));
  scopes.push(["subject","單一科目"]);
  const yearChoices = years.map(y=>'<option value="'+y+'" '+(String(y)===setup.year?"selected":"")+'>'+y+' 年</option>').join("");
  const bankButtons = [["all","全部題庫"],["official","歷屆考題"],["original","自編題"]].map(([id,name])=>chooseButton(name,"bank",id,setup.bank===id)).join("");
  return '<section class="panel setup"><div class="section-heading"><h2>自訂練習</h2><p>依題庫、年份與範圍抽題，同一回不重複。</p></div>'+
    '<fieldset><legend class="field-label">題庫來源</legend><div class="segments">'+bankButtons+'</div></fieldset>'+
    '<fieldset '+(isOriginal?"hidden":"")+'><label for="year" class="field-label">考試年度</label><select id="year"><option value="all">全部年份</option>'+yearChoices+'</select></fieldset>'+
    '<fieldset><legend class="field-label">出題範圍</legend><div class="segments">'+scopes.map(([id,name])=>chooseButton(name,"scope",id,setup.scope===id)).join("")+'</div></fieldset>'+
    '<fieldset '+(setup.scope==="subject"?"":"hidden")+'><label for="subject" class="field-label">選擇科目</label><select id="subject">'+subjects.map(s=>'<option value="'+s.id+'" '+(setup.subject===s.id?"selected":"")+'>'+s.name+'</option>').join("")+'</select><small>單一科目依目前已標記的題目出題。較早年度可用分卷篩選全部試題。</small></fieldset>'+
    pointControl()+
    '<fieldset><legend class="field-label">練習方式</legend><div class="segments practice-mode-options">'+choices+'</div>'+
    (hint ? '<small class="practice-mode-hint">'+hint+'</small>' : '')+'</fieldset>'+
    '<fieldset><legend class="field-label">題目數量</legend><div class="segments">'+[5,10,15,20,50,100,"all"].map(n=>
      chooseButton(n==="all"?"符合條件全部":n+" 題","size",n,size===n && list.length>0,
        !list.length || (n==="all" ? list.length>maxPracticeSize : n>list.length))).join("")+'</div></fieldset>'+
    '<div class="practice-availability" aria-live="polite"><span>範圍內 <strong>'+tally(scope.length)+' 題</strong></span>'+
    '<span>符合條件 <strong>'+tally(list.length)+' 題</strong></span></div>'+
    '<div class="setup-actions"><button class="primary" data-action="custom" '+(!list.length || checkingPractice?'disabled':'')+
    '>開始作答</button>'+resume+'<small>單回最多 '+maxPracticeSize+' 題</small></div>'+
    (practiceMessage || !list.length ? '<p class="muted practice-mode-hint" role="status">'+
      (practiceMessage || "目前沒有符合條件的題目。")+'</p>' : '')+'</section>';
}
// 單一科目下的「考點」篩選：只列出該科考點，並顯示目前條件下的題數
function pointControl() {
  if (setup.scope!=="subject" || !pointCatalog.length) return "";
  const name = subjectName(setup.subject);
  const points = pointCatalog.filter(point=>point.subject===name);
  const base = pool({...setup,point:""});
  const counts = new Map();
  let unassigned = 0;
  let low = 0;
  for (const q of base) {
    const assigned = pointAssignments[q.id];
    if (!assigned) {
      unassigned++;
      continue;
    }
    if (assigned[2]===1) low++;
    for (const id of new Set([assigned[0],assigned[1]])) counts.set(id,(counts.get(id) ?? 0)+1);
  }
  const special = (value,label,n)=>'<option value="'+value+'" '+(setup.point===value?"selected":"")+(n?"":" disabled")+'>'+label+'（'+n+' 題）</option>';
  const options = points.map(point=>{
    const n = counts.get(point.id) ?? 0;
    return '<option value="'+point.id+'" '+(String(point.id)===String(setup.point)?"selected":"")+(n?"":" disabled")+'>'+
      (point.star?"★ ":"")+escapeText(point.name)+'（'+n+' 題）</option>';
  }).join("");
  return '<fieldset><label for="exam-point" class="field-label">考點</label><select id="exam-point"><option value="">全部考點</option>'+
    '<optgroup label="整理用">'+special("none","未分類",unassigned)+special("low","待確認（低信心分類）",low)+'</optgroup>'+
    (points.length ? '<optgroup label="'+escapeText(name)+'考點">'+options+'</optgroup>' : '')+
    '</select>'+(pointById.has(Number(setup.point)) && setup.point!=="" ? '<button type="button" class="secondary point-card-open" data-point-card="'+Number(setup.point)+'">查看考點卡片</button>' : '')+
    '<small>'+(points.length ? '依考點全覽自動分類，約七成準確；★ 為近五年常考。' : '考點全覽沒有這一科，題目都列在「未分類」。')+'</small></fieldset>';
}
function home() {
  const totals = stats(state.history.flatMap(record => record.items));
  return '<section class="hero"><div class="hero-content"><span class="eyebrow">台灣國家考試 · 第一試</span><h1>律師一試練習</h1><p>隨機抽題、交卷看答案與逐選項詳解。</p>'+
    '</div><div class="hero-art" aria-hidden="true"><i></i><span>⚖︎</span></div></section>'+
    '<div class="metrics">'+metric("▤","全部題庫",tally(entries.length)+" 題")+metric("◷","歷屆試題",tally(archive.length)+" 題")+metric("◎","平均答對率",totals.total ? Math.round(totals.correct/totals.total*100)+"%" : "—")+'</div>'+
    '<div class="dashboard-grid">'+controls()+
    '<section class="panel"><div class="section-heading"><h2>題庫範圍</h2><p>民國 '+years.at(-1)+'–'+years[0]+' 年歷屆試題與自編題</p></div>'+[1,2].map(g=>'<div class="coverage-row"><h3>綜合法學（'+(g===1?"一":"二")+'）<span>'+tally(entries.filter(q=>groupFor(q)===g).length)+' 題</span></h3><p>'+subjects.filter(s=>s.group===g).map(s=>s.name).join("、")+'</p></div>').join("")+
    '<div class="coverage-row"><a class="muted" href="#analytics">查看學習分析</a></div></section></div>'+
    (usageEnabled ? '<p class="usage-footnote muted">網站管理員可查看登入信箱、作答題數與前景使用時間。</p>' : "");
}
function questionCopyButton(id, order) {
  return '<span class="question-copy"><button type="button" class="secondary" data-action="copy-question" data-value="'+
    escapeText(id)+'" data-order="'+order.join("")+'"><span aria-hidden="true">⧉</span> <span data-copy-label>複製題目</span></button>'+
    '<span class="visually-hidden" role="status" data-copy-status></span></span>';
}

function questionCopyText(question, order) {
  return [qLabel(question),"",question.prompt,"",...order.map((index,position)=>
    labels[position]+". "+question.choices[index][0])].join("\n");
}

async function copyQuestion(button) {
  const question = byId.get(button.dataset.value);
  if (!question) return;
  const order = Array.from(button.dataset.order ?? "",Number);
  if (order.length!==question.choices.length || new Set(order).size!==order.length ||
      order.some(index=>!question.choices[index])) return;
  const text = questionCopyText(question,order);
  const label = button.querySelector("[data-copy-label]");
  const status = button.parentElement.querySelector("[data-copy-status]");
  try {
    await navigator.clipboard.writeText(text);
    label.textContent="已複製";
    status.textContent="題幹與選項已複製。";
    setTimeout(()=>{
      label.textContent="複製題目";
      status.textContent="";
    },1800);
  } catch {
    if (!button.isConnected) return;
    const dialog = document.querySelector("#copy-question-dialog");
    const field = dialog.querySelector("textarea");
    field.value=text;
    if (!dialog.open) dialog.showModal();
    field.focus();
    field.select();
  }
}

const readingStorageKey = "faheng.reading-size.v1";
let readingSize = "standard";
try {
  if (localStorage.getItem(readingStorageKey)==="large") readingSize="large";
} catch {}
document.documentElement?.setAttribute("data-reading-size",readingSize);

function readingToolbar() {
  return '<div class="reading-toolbar"><div class="reading-size" role="group" aria-label="題目文字大小"><span aria-hidden="true">文字大小</span>'+
    [["standard","標準"],["large","放大"]].map(([value,label])=>
      '<button type="button" data-action="reading-size" data-value="'+value+'" aria-pressed="'+(value===readingSize)+'">'+label+'</button>'
    ).join("")+'</div></div>';
}

function setReadingSize(size) {
  if (size!=="standard" && size!=="large") return;
  readingSize=size;
  document.documentElement.setAttribute("data-reading-size",size);
  try { localStorage.setItem(readingStorageKey,size); } catch {}
  for (const button of main.querySelectorAll('[data-action="reading-size"]')) {
    button.setAttribute("aria-pressed",String(button.dataset.value===size));
  }
}

function quizChoice(question, index, position, isSelected) {
  return '<button type="button" class="option" data-action="answer" data-value="'+index+'" aria-pressed="'+isSelected+'">'+
    '<span class="option-letter">'+labels[position]+'</span><span class="option-text"'+highlightAttributes(question,String(index))+'>'+highlightBody(question,String(index))+'</span>'+
    '<span class="option-indicator" aria-hidden="true"><span>✓</span></span></button>';
}

function quiz() {
  const active = state.active;
  if (!active) return title("練習中心","目前沒有進行中的練習","可從練習總覽開始新的測驗。",'<a class="primary" href="#home">回練習總覽</a>');
  const item = active.items[active.index];
  const q = byId.get(item.id);
  if (!q) return title("練習中心","這回作答的題目已更新","請回練習總覽開始新練習。",'<a class="primary" href="#home">回練習總覽</a>');
  const count = active.items.filter(i=>i.answer!=null).length;
  const total = active.items.length;
  const timer = active.timer;
  const timerLabel = timer?.mode==="down" ? "剩餘時間" : "已用時間";
  const clock = timer ? '<div class="quiz-timer"><span>'+timerLabel+'</span><strong id="quiz-clock" role="timer" aria-label="'+timerLabel+'">'+formatClock(timerSeconds(timer))+'</strong></div>' : "";
  const multiple = allowsMultiple(q);
  const choices = selected(item);
  return title("律師第一試",escapeText(active.mode),"",'<a class="secondary" href="#home">暫存離開</a>')+readingToolbar()+
    '<div class="quiz-grid"><section class="panel quiz-reading">'+clock+'<div class="row question-header"><div class="question-index">'+
    '<span class="question-position">第 '+(active.index+1)+' / '+total+' 題</span>'+
    questionMetadata(q)+questionCountBadge(q.id)+'</div><div class="question-tools">'+
    '<button type="button" class="secondary quiz-uncertain" data-action="toggle-uncertain" aria-pressed="'+
    (item.uncertain===true)+'">'+(item.uncertain===true?"✓ 已標記不確定":"不確定")+'</button>'+
    '<button type="button" id="favorite-question" class="favorite-button" data-action="toggle-favorite" data-value="'+q.id+'" aria-pressed="'+favorites.has(q.id)+'">'+(favorites.has(q.id)?"★ 已收藏":"☆ 收藏題目")+'</button>'+
    questionCopyButton(q.id,item.order)+highlightButton(q)+'</div></div>'+
    '<span id="favorite-message" class="visually-hidden" role="status"></span>'+
    '<h2 class="question" id="question-heading" tabindex="-1"'+highlightAttributes(q,"stem")+'>'+highlightBody(q,"stem")+'</h2>'+
    '<p class="selection-help" id="quiz-selection-help">'+(multiple?"複選 · 可點選多個選項":"單選 · 點選一個答案")+'</p>'+
    '<div class="options '+(multiple?"multiple-options":"single-options")+'" role="group" aria-label="作答選項" aria-describedby="quiz-selection-help">'+
    item.order.map((n,i)=>quizChoice(q,n,i,choices.includes(n))).join("")+'</div>'+
    '<div class="row quiz-actions"><button data-action="jump" data-value="'+(active.index-1)+'" '+(active.index===0?"disabled":"")+'>上一題</button><button class="secondary" data-action="clear" '+(item.answer==null?"disabled":"")+'>清除答案</button>'+
    (active.index===total-1?'<button class="primary" data-action="submit">交卷</button>':'<button class="primary" data-action="jump" data-value="'+(active.index+1)+'">下一題</button>')+'</div>'+noteEditor(q.id)+'</section>'+
    '<aside class="panel"><div class="row"><h2>作答進度</h2><span id="count" aria-live="polite">'+count+' / '+total+'</span></div><div class="progress" aria-hidden="true"><span style="width:'+100*count/total+'%"></span></div>'+
    '<div class="number-grid" aria-label="跳至指定題目">'+active.items.map((each,i)=>'<button data-action="jump" data-value="'+i+'" '+(i===active.index?'aria-current="step" ':'')+'class="'+(each.answer!=null?"answered":"")+(each.uncertain===true?' uncertain':'')+'" aria-label="第 '+(i+1)+' 題，'+(each.answer!=null?"已答":"未答")+(each.uncertain===true?"，已標記不確定":"")+'">'+(i+1)+'</button>').join("")+'</div>'+
    '<button class="secondary wide" data-action="submit">交卷看詳解</button></aside></div>'+
    '<dialog id="confirm"><h2>確定交卷？</h2><p>還有 '+(total-count)+' 題未作答，交卷時會計入未答題。</p><form method="dialog" class="row"><button value="cancel">繼續作答</button><button value="submit" class="primary">確認交卷</button></form></dialog>';
}
function finish(timedOut = timerExpired(), showResults = true) {
  if (!state.active) return;
  const {items,mode,timer,practiceScope} = state.active;
  const submittedAt = Date.now();
  const previousResults = questionHistory();
  const corrected = items.filter(item=>previousResults.get(item.id)?.needsReview && selected(item).length && isCorrect(item)).length;
  const record = {id:submittedAt,key:crypto.randomUUID(),items,mode,timedOut,corrected};
  if (practiceScope) record.practiceScope=practiceScope;
  if (Number.isFinite(timer?.startedAt)) {
    const end = timer.mode==="down" && Number.isFinite(timer.deadline) ? Math.min(timer.deadline,submittedAt) : submittedAt;
    record.elapsedSeconds=Math.floor(Math.max(0,end-timer.startedAt)/1000);
  }
  state.history = [record,...state.history];
  state.misses = pendingReviewIds();
  state.active = null;
  syncTimer();
  const affected=items.map(item=>item.id);
  const marked=items.filter(item=>item.uncertain===true);
  if (marked.length) {
    const previous=state.favoriteFlags;
    state.favoriteFlags={...previous};
    const next=readFavorites(favorites);
    for (const item of marked) {
      next.add(item.id);
      state.favoriteFlags[item.id]=selected(item).length && isCorrect(item) ? "uncertain" : "incorrect";
    }
    if (!writeFavorites(next,undefined,affected)) {
      state.favoriteFlags=previous;
      save(affected);
    }
  } else save(affected);
  filter = "all";
  if (showResults) route("result/"+recordKey(record));
}
function review(item, index, {showAnswer = true, expanded = false, favorite = false, studyDate = ""} = {}) {
  const q = byId.get(item.id);
  if (!q) return "";
  const correct = isCorrect(item);
  const status = item.answer == null ? (correct ? "未答・給分" : "未答") : correct ? "答對" : "答錯";
  const answer = item.answer == null ? "未作答" : q.year ? letters(selected(item)) : labels[item.order.indexOf(item.answer)];
  const solution = q.year ? (q.rules.includes("*") ? "一律給分" : q.rules.includes("+") ? "有作答即給分" : q.rules.join(" 或 ")) : labels[item.order.indexOf(q.answer)];
  const exceptional = q.year && q.rules.some(rule=>rule==="*" || rule==="+");
  const accepted = q.year ? q.rules.join("").split("").map(letter=>labels.indexOf(letter)) : [q.answer];
  const chosen = showAnswer ? selected(item) : [];
  const badge = showAnswer ? '<span class="review-status '+(correct?"good":item.answer==null?"muted":"bad")+'">'+status+'</span>' : "";
  const teaser = Array.from(q.prompt);
  const preview = '<span class="question-preview">'+escapeText(
    teaser.length>120 ? teaser.slice(0,120).join("")+"…" : q.prompt
  )+'</span>';
  const actions = favorite ? favoriteFolderActions(q.id,item.order,highlightButton(q)) : questionFavoriteAction(q.id,item.order,highlightButton(q),studyDate ? studyMarkButton(q.id,studyDate) : "");
  return '<details class="result-item" '+(expanded?"open":"")+'><summary>'+
    '<span class="review-heading"><span class="review-meta"><span class="review-number">'+(index+1)+'</span>'+
    questionMetadata(q)+badge+(studyDate ? studyMarkBadge(q.id,studyDate) : "")+questionCountBadge(q.id)+'</span>'+preview+'</span>'+
    '<span class="review-disclosure" aria-hidden="true"><span class="disclosure-open">展開</span><span class="disclosure-close">收合</span><i></i></span>'+
    '</summary><div class="review-body"><div class="review-reading">'+actions+
    '<p class="question-text"'+highlightAttributes(q,"stem")+'>'+highlightBody(q,"stem")+'</p>'+
    '<div class="review-answer"><span class="good">'+(q.year?"標準答案 ":"正確答案 ")+escapeText(solution)+'</span>'+
    (showAnswer?'<span class="muted">你的作答 '+answer+'</span>':'')+'</div>'+
    (q.note?'<p class="muted">更正或給分說明｜'+escapeText(q.note)+'</p>':"")+
    '<ol class="review-choices">'+item.order.map((value,i)=>{
      const isKey = accepted.includes(value);
      const marked = chosen.includes(value);
      const kind = isKey ? "correct-choice" : marked && !exceptional ? "incorrect-choice" : "";
      return '<li class="'+kind+'"><span class="option-letter">'+labels[i]+'</span>'+
        '<div><p class="review-option-text"'+highlightAttributes(q,String(value))+'>'+highlightBody(q,String(value))+'</p>'+
        (isKey || marked ? '<div class="choice-tags">'+(isKey?'<span class="good">答案選項</span>':"")+
          (marked?'<span class="your-choice">你的選擇</span>':"")+'</div>' : "")+'</div></li>';
    }).join("")+'</ol>'+
    reviewExplanation(q,item.order)+(!studyDate && (currentPage()==="wrong" || showAnswer && !correct) ? studyReviewButton(q.id) : "")+
    noteEditor(q.id)+'</div><div class="review-footer">'+(studyDate ? studyMarkButton(q.id,studyDate) : '')+'<button type="button" class="review-collapse secondary" data-action="collapse-review">'+
    '收合 <span aria-hidden="true">⌃</span></button></div></div></details>';
}

function results() {
  const record = state.history.find(r=>recordKey(r)===location.hash.split("/")[1]);
  if (!record) return title("作答紀錄","找不到這次作答","目前沒有對應的測驗紀錄。",'<a class="primary" href="#history">回作答紀錄</a>');
  const {correct,blank,wrong,total} = stats(record.items);
  const filtered = record.items.map((item,i)=>({item,i})).filter(({item})=>filter==="all" || (filter==="blank" ? item.answer==null : item.answer!=null && !isCorrect(item)));
  const retry = record.mode === "錯題重練";
  const next = retry ? '<a class="primary" href="#wrong">回錯題複習</a>' : '<a class="primary" href="#home">再練一回</a>';
  const description = storageIssue ? "這次結果暫時保留於目前頁面，瀏覽器儲存空間無法寫入。"
    : "每題等權計分。展開題目可查看作答和逐選項詳解，也能儲存筆記。";
  const date=studyDate(record.id);
  return title("作答結果",escapeText(recordName(record)),description,
    '<div class="result-page-actions">'+next+'<a class="secondary result-back" href="#history"><span aria-hidden="true">←</span> 回作答紀錄</a></div>')+
    '<div class="result-review-progress">'+reviewRatioBadge(record)+'<p id="study-mark-status" class="visually-hidden" role="status"></p></div>'+
    (retry && record.corrected ? '<p class="timeout-notice" role="status">本回答對 '+tally(record.corrected)+' 題，已移出錯題清單。</p>' : "")+
    (record.timedOut ? '<p class="timeout-notice" role="status">倒數時間已到，這回已自動交卷。</p>' : "")+
    '<div class="metrics result-metrics">'+metric("◎","答對率",Math.round(correct/total*100)+"%")+metric("▤","答對題數",correct+" / "+total)+metric("◷","未答題數",blank)+'</div>'+
    readingToolbar()+'<div class="result-tools segments" aria-label="篩選詳解">'+[["all","全部 "+total],["wrong","答錯 "+wrong],["blank","未答 "+blank]].map(([id,text])=>chooseButton(text,"filter",id,filter===id)).join("")+'</div>'+
    '<div class="result-list">'+(filtered.length ? filtered.map(({item,i},j)=>review(item,i,{expanded:j===0,studyDate:date})).join("") : '<p class="empty">這個篩選條件沒有題目。</p>')+'</div>';
}
function reviewQuestion(q, index, favorite = false, options = {}) {
  return review({id:q.id,order:q.choices.map((_,i)=>i),answer:null},index,{showAnswer:false,favorite,...options});
}

const questionYear = q => q.year ? String(q.year) : "";
const wrongPaper = q => q.paper ?? "original";
const wrongSubject = q => q.subject;
const wrongTopic = q => q.topic || "未標記主題";

function wrongPool(list = pendingReviewIds().map(id=>byId.get(id))) {
  return list.filter(q =>
    (!wrongFilters.year || questionYear(q) === wrongFilters.year) &&
    (!wrongFilters.paper || wrongPaper(q) === wrongFilters.paper) &&
    (!wrongFilters.subject || wrongSubject(q) === wrongFilters.subject) &&
    (!wrongFilters.topic || wrongTopic(q) === wrongFilters.topic)
  );
}

function questionYearChoices(list, selectedYear) {
  const ids = new Set(list.map(questionYear));
  return [...years].reverse().map(String).filter(year=>ids.has(year) || year===selectedYear)
    .map(year=>[year,"民國 "+year+" 年"]);
}

function questionFilterSelect(scope, key, label, choices, valueSelected) {
  const options = choices.map(([value,name]) =>
    '<option value="'+escapeText(value)+'" '+(valueSelected===value?"selected":"")+'>'+escapeText(name)+'</option>'
  ).join("");
  const id = scope+"-"+key;
  return '<div><label for="'+id+'" class="field-label">'+label+'</label>'+
    '<select id="'+id+'" data-'+scope+'-filter="'+key+'"><option value="">不限'+label+'</option>'+options+'</select></div>';
}

function wrong() {
  const list = pendingReviewIds().map(id=>byId.get(id));
  const heading = title("練習中心","錯題複習",
    '<span class="wrong-list-hint">以每題最近一筆保留的作答紀錄為準。答錯或未答會列入，答對會移出。該題的作答紀錄全刪除後也會移出。</span>');
  if (!list.length) return heading+'<section class="panel"><p class="empty">目前沒有待重練的錯題。</p><a class="primary" href="#home">回練習總覽</a></section>';
  const filtered = wrongPool(list).sort((a,b)=>(a.year ?? Number.MAX_SAFE_INTEGER)-(b.year ?? Number.MAX_SAFE_INTEGER) ||
    (a.number ?? 0)-(b.number ?? 0));
  const yearChoices = questionYearChoices(list,wrongFilters.year);
  const paperIds = new Set(list.map(wrongPaper));
  const subjectIds = new Set(list.map(wrongSubject));
  const topics = [...new Set(list.map(wrongTopic))].sort((a,b)=>a.localeCompare(b,"zh-TW"));
  const paperChoices = [...Object.entries(papers).map(([id,paper])=>[id,paper.name]),["original","自編題"]].filter(([id])=>paperIds.has(id));
  const subjectChoices = subjects.map(s=>[s.id,s.name]).filter(([id])=>subjectIds.has(id));
  const wrongSelect = (key,label,choices)=>questionFilterSelect("wrong",key,label,choices,wrongFilters[key]);
  return heading+favoriteDestinationStatus()+'<section class="panel setup" aria-labelledby="wrong-setup-title">'+
    '<div class="section-heading"><h2 id="wrong-setup-title">設定錯題重練</h2>'+
    '<p>符合篩選 '+tally(filtered.length)+' 題 · 共 '+tally(list.length)+' 題待重練</p></div>'+
    '<div class="wrong-filters">'+wrongSelect("year","年份",yearChoices)+wrongSelect("paper","卷別",paperChoices)+wrongSelect("subject","科目",subjectChoices)+
    wrongSelect("topic","主題",topics.map(topic=>[topic,topic]))+'</div>'+
    '<div class="setup-actions"><button type="button" class="primary" data-action="retry" '+(filtered.length?"":"disabled")+'>選擇題數並重練</button>'+
    '<button type="button" class="secondary" data-action="reset-wrong-filters" '+(Object.values(wrongFilters).some(Boolean)?"":"disabled")+'>清除篩選</button></div></section>'+
    (filtered.length ? readingToolbar() : "")+'<div class="result-list">'+(filtered.length
      ? filtered.map((q,i)=>reviewQuestion(q,i)).join("")
      : '<p class="empty">這組篩選沒有符合的錯題，請調整範圍。</p>')+'</div>';
}
function deleteRecord(id) {
  const record = state.history.find(r=>recordKey(r)===id);
  if (!record) return;
  const dialog = document.querySelector("#delete-record");
  dialog.returnValue="";
  dialog.addEventListener("close",()=>{
    if (dialog.returnValue!=="delete") return;
    const previousHistory = state.history;
    const previousMisses = state.misses;
    const affected = [...new Set(record.items.map(item=>item.id))];
    state.history = previousHistory.filter(r=>r!==record);
    state.misses = pendingReviewIds();
    if (save(affected)) historyMessage="已刪除這筆作答紀錄，錯題複習、考試進度與學習分析已重新計算。";
    else {
      state.history = previousHistory;
      state.misses = previousMisses;
      historyMessage="瀏覽器暫時無法儲存變更，刪除未完成。";
    }
    render();
    document.querySelector("#history-message").focus({preventScroll:true});
  },{once:true});
  dialog.showModal();
}

const recordDate = new Intl.DateTimeFormat("zh-TW",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Taipei"});

function recordDuration(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds<0) return "";
  const minutes=Math.floor(seconds/60);
  const remainder=seconds%60;
  const duration=(minutes ? tally(minutes)+" 分鐘" : "")+
    (remainder || !minutes ? (minutes ? " " : "")+remainder+" 秒" : "");
  return '<span class="record-duration"><span aria-hidden="true">◷</span> 用時 '+duration+'</span>';
}

function recordName(record) {
  const questions=record.items.map(item=>byId.get(item.id)).filter(Boolean);
  const savedScope=record.practiceScope;
  const recordedYears=[...new Set(questions.map(question=>question.year))];
  const year=years.includes(Number(savedScope?.year)) ? savedScope.year+" 年" : recordedYears.length===1
    ? (recordedYears[0] ? recordedYears[0]+" 年" : "自編題") : recordedYears.length ? "跨年度" : "全部年度";
  const groups=["綜合法學（一）","綜合法學（二）"];
  const scope=savedScope?.scope;
  let label=scope==="subject" ? subjectName(savedScope.subject)+(savedScope.point ? "・"+pointFilterName(savedScope.point) : "")
    : scope==="all" ? "全部科目" : scope==="1" || scope==="2" ? groups[Number(scope)-1] : papers[scope]?.name;
  if (!label && questions.length) {
    const first=questions[0];
    if (first.subject && questions.every(q=>q.subject===first.subject)) label=subjectName(first.subject);
    else if (first.paper && questions.every(q=>q.paper===first.paper)) label=papers[first.paper].name;
    else if (questions.every(q=>groupFor(q)===groupFor(first))) label=groups[groupFor(first)-1];
  }
  return year+" · "+(label || "全部科目");
}

function recordCard(record, inFavorites = false) {
  const {correct,total} = stats(record.items);
  const key = recordKey(record);
  const remove = inFavorites ? "" : '<button class="danger-outline" data-action="delete-record" data-value="'+escapeText(key)+'">刪除</button>';
  return '<div class="record row"><div><h3>'+escapeText(recordName(record))+'</h3><div class="record-meta"><small>'+recordDate.format(record.id)+
    ' · 答對 '+correct+' / '+total+' 題'+(record.timedOut?' · 時間到自動交卷':'')+'</small>'+recordDuration(record.elapsedSeconds)+reviewRatioBadge(record)+'</div></div>'+
    '<div class="record-actions"><a href="#result/'+escapeText(key)+'">'+(inFavorites ? "看詳解" : "檢討")+'</a>'+(inFavorites ? destinationButton(key,true) : "")+(inFavorites && favoriteFolders.folders.length ?
      '<button type="button" class="secondary" data-action="move-record-favorite" data-value="'+escapeText(key)+'" aria-haspopup="dialog">移至資料夾</button>' : '')+remove+'</div></div>';
}

function historyCalendar(recordsByDay,today) {
  const [year,month]=historyMonth.split("-").map(Number);
  const cells=calendarDays(historyMonth,(date,number)=>{
    const count=recordsByDay.get(date)?.length ?? 0;
    return '<button type="button" class="study-day'+(count?' has-study':'')+'" data-action="history-date" data-value="'+date+
      '" aria-pressed="'+(date===historyDate)+'" '+(date===today?'aria-current="date" ':'')+
      'aria-label="'+date+'，'+tally(count)+' 回作答紀錄"><span>'+number+'</span>'+
      (count?'<small>'+tally(count)+' 回</small>':'')+'</button>';
  });
  return '<section class="panel study-calendar history-calendar" aria-labelledby="history-calendar-title">'+
    '<div class="row"><h2 id="history-calendar-title">依日期篩選</h2><button type="button" class="secondary" data-action="history-all" '+
    'aria-pressed="'+!historyDate+'">全部紀錄</button></div>'+
    '<div class="row history-calendar-month"><strong aria-live="polite">'+year+' 年 '+month+' 月</strong><div class="study-controls">'+
    '<button type="button" class="secondary" data-action="history-month" data-value="-1" aria-label="上個月">‹</button>'+
    '<button type="button" class="secondary" data-action="history-today">今天</button>'+
    '<button type="button" class="secondary" data-action="history-month" data-value="1" aria-label="下個月">›</button></div></div>'+
    '<div class="study-grid">'+cells+'</div><p class="muted study-legend">日期依台灣時間的交卷時間計算。</p></section>';
}

function history() {
  const today=studyDate();
  historyMonth ||= today.slice(0,7);
  const recordsByDay=new Map();
  for (const record of state.history) {
    const date=studyDate(record.id);
    if (!recordsByDay.has(date)) recordsByDay.set(date,[]);
    recordsByDay.get(date).push(record);
  }
  const records=historyDate ? recordsByDay.get(historyDate) ?? [] : state.history;
  const heading=historyDate ? historyDate+" 作答紀錄" : "全部作答紀錄";
  return title("練習中心","作答紀錄","查看已交卷的分數、詳解與檢討標記進度。")+
    favoriteDestinationStatus()+
    '<p id="history-message" class="history-message" role="status" tabindex="-1">'+historyMessage+'</p>'+
    '<div class="history-layout">'+historyCalendar(recordsByDay,today)+
    '<section class="panel" aria-labelledby="history-records-title"><div class="row history-list-heading">'+
    '<h2 id="history-records-title">'+heading+'</h2><span class="muted" role="status">'+tally(records.length)+' 回</span></div>'+
    (records.length?records.map(record=>recordCard(record)).join(""):historyDate?
      '<p class="empty">這天沒有交卷紀錄。</p>':
      '<p class="empty">還沒有交卷紀錄。</p><a class="primary" href="#home">回練習總覽</a>')+'</section></div>'+
    '<dialog id="delete-record" aria-labelledby="delete-record-title"><h2 id="delete-record-title">刪除這筆作答紀錄？</h2><p>這筆分數與作答詳解將永久刪除，整回收藏也會移除。答對與答錯次數、錯題複習、考試進度及學習分析將依剩餘紀錄重算。</p>'+
    '<form method="dialog" class="row dialog-actions"><button value="cancel" autofocus>取消</button><button value="delete" class="danger-outline">確認刪除</button></form></dialog>';
}
const views = {home,quiz,result:results,wrong,history,favorites:favoritesPage,analytics:learningAnalytics,"exam-progress":examProgress,admin:usageDashboard};
const names = {home:"練習總覽",quiz:"作答中",result:"作答結果",wrong:"錯題複習",history:"作答紀錄",favorites:"收藏題目",analytics:"學習分析","exam-progress":"考試進度",admin:"使用後台"};
function render(focusAction,focusValue) {
  const requested = currentPage();
  if (requested==="admin" && !isUsageAdmin) window.history.replaceState(null,"","#home");
  const page = requested==="admin" && !isUsageAdmin ? "home"
    : Object.hasOwn(views,requested) ? requested : "home";
  for (const link of document.querySelectorAll("[data-page]")) {
    if (link.dataset.page === page) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
  document.querySelector("#breadcrumb").innerHTML = "練習中心 <b>/</b> " + names[page];
  document.querySelector("#mobile-current-page").textContent=names[page];
  main.innerHTML = views[page]();
  highlightSelection=null;
  updateHighlighter();
  if (page==="admin" && isUsageAdmin && !usageReportData && !usageLoading && !usageError) loadUsageReport();
  if (focusAction) {
    const target = [...main.querySelectorAll("[data-action]")].find(el=>el.dataset.action===focusAction && (focusValue==null || el.dataset.value===focusValue));
    (target || main).focus({preventScroll:true});
  }
}
main.addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const {action,value} = button.dataset;
  if (action==="answer" && highlightingQuestion===state.active?.items[state.active.index]?.id) return;
  const active = state.active;
  if (timerExpired() && ["jump","clear","answer","submit","resume","toggle-uncertain"].includes(action)) {
    finish(true);
    return;
  }
  switch (action) {
    case "practice-favorites": practiceFavorites(); break;
    case "reset-favorite-filters":
      favoriteFilters.year="";
      favoriteFilters.subject="";
      render();
      document.getElementById("favorite-year").focus();
      break;
    case "toggle-uncertain": {
      const item=active?.items[active.index];
      if (!item) break;
      const previous=item.uncertain;
      item.uncertain=previous!==true;
      if (!save()) item.uncertain=previous;
      render(action);
      break;
    }
    case "toggle-favorite": toggleFavorite(value); break;
    case "copy-question": copyQuestion(button); break;
    case "collapse-review": {
      const card = button.closest("details.result-item");
      const summary = card?.querySelector("summary");
      if (!summary) break;
      card.open=false;
      summary.focus({preventScroll:true});
      summary.scrollIntoView({block:"nearest"});
      break;
    }
    case "study-review": toggleStudyReview(value); break;
    case "study-mark": toggleStudyQuestionMark(button); break;
    case "study-day":
      studySelectedDate=value;
      render(action,value);
      if (window.matchMedia("(max-width: 630px)").matches) {
        main.querySelector(".study-detail")?.scrollIntoView({block:"nearest"});
      }
      break;
    case "study-month":
      navigateStudyMonth(Number(value));
      render(action,value);
      break;
    case "study-today":
      studySelectedDate=studyDate();
      studyMonth=studySelectedDate.slice(0,7);
      render(action,value);
      break;
    case "study-list":
      studyQuestionView=value;
      render();
      document.getElementById("study-question-title")?.focus();
      break;
    case "expand-note": openQuestionNoteReader(button); break;
    case "add-note-link": openNoteLink(button.closest("form")); break;
    case "remove-note-link": removeNoteLink(button.closest("form"),value); break;
    case "add-note-field": addQuestionNoteField(button.closest("form")); break;
    case "delete-note-field": deleteQuestionNoteField(button.closest("form"),value); break;
    case "highlighter": toggleHighlighter(value); break;
    case "refresh-usage": loadUsageReport(); break;
    case "usage-user": selectUsageUser(value); break;
    case "usage-latest": setUsageDate(value); break;
    case "reading-size": setReadingSize(value); break;
    case "question-favorite":
    case "record-favorite": activateFavoriteDestination(value,action==="record-favorite",button); break;
    case "move-record-favorite": openFavoriteDestination(value,true,button); break;
    case "new-favorite-folder": editFavoriteFolder(); break;
    case "rename-favorite-folder": editFavoriteFolder(value); break;
    case "remove-favorite-folder": confirmFavoriteFolderRemoval(value); break;
    case "history-date":
      historyDate=value;
      render(action,value);
      break;
    case "history-month":
      historyMonth=offsetCalendarMonth(historyMonth,Number(value));
      render(action,value);
      break;
    case "history-today":
      historyDate=studyDate();
      historyMonth=historyDate.slice(0,7);
      render(action);
      break;
    case "history-all":
      historyDate="";
      render(action);
      break;
    case "delete-record": deleteRecord(value); break;
    case "analytics-period":
      analyticsPeriod=value;
      render(action,value);
      break;
    case "analytics-wrong":
      wrongFilters.year="";
      wrongFilters.paper="";
      wrongFilters.subject=value;
      wrongFilters.topic="";
      route("wrong");
      break;
    case "custom": beginCustomPractice(); break;
    case "resume": route("quiz"); break;
    case "retry":
      if (timerExpired()) finish(true,false);
      configurePractice(wrongPool(),10,"錯題重練",true);
      break;
    case "reset-wrong-filters":
      for (const key of Object.keys(wrongFilters)) wrongFilters[key]="";
      render("retry");
      break;
    case "bank":
      practiceMessage="";
      setup.bank=value;
      if (value==="original") {
        setup.year="all";
        if (setup.scope in papers) setup.scope="all";
      }
      render(action,value);
      break;
    case "scope":
      practiceMessage="";
      setup.scope = value;
      render(action,value);
      break;
    case "practice-mode": setup.mode=value; practiceMessage=""; render(action,value); break;
    case "size": setup.size=value==="all"?"all":Number(value); practiceMessage=""; render(action,value); break;
    case "filter": filter=value; render(action,value); break;
    case "jump":
      active.index=Number(value);
      save();
      render();
      document.querySelector("#question-heading").focus();
      break;
    case "clear":
    case "answer": {
      const item = active.items[active.index];
      const choice = Number(value);
      if (action==="clear") item.answer=null;
      else if (allowsMultiple(byId.get(item.id))) {
        const prior = selected(item);
        const next = prior.includes(choice) ? prior.filter(i=>i!==choice) : [...prior,choice];
        item.answer=next.length ? next : null;
      } else item.answer=choice;
      if (usageEnabled && action==="answer" && selected(item).length) {
        active.usageKey ??= crypto.randomUUID();
        recordQuestionUsage(active.usageKey,item.id);
      }
      save();
      render(action==="clear"?"answer":action,value);
      break;
    }
    case "submit": {
      if (active.items.every(item=>item.answer!=null)) {finish(); break;}
      const dialog=document.querySelector("#confirm");
      dialog.returnValue="";
      dialog.addEventListener("close",()=>{if(dialog.returnValue==="submit")finish();},{once:true});
      dialog.showModal();
      break;
    }
  }
});
main.addEventListener("submit",event=>{
  const form = event.target;
  if (form.dataset.studyNote) {
    event.preventDefault();
    saveStudyNote(form);
    return;
  }
  if (form.dataset.favoriteMove) {
    event.preventDefault();
    moveFavorite(form);
    return;
  }
  const id = form.dataset.noteId;
  if (!id || !byId.has(id)) return;
  event.preventDefault();
  saveQuestionNoteFields(form);
});
main.addEventListener("input",event=>{
  if (event.target.id==="study-note") studyNotesDraft.set(event.target.closest("form").dataset.studyNote,event.target.value);
  if (event.target.dataset.noteField) editQuestionNoteField(event.target);
  if (event.target.id==="usage-email" && isUsageAdmin) filterUsageUsers(event.target.value);
});
main.addEventListener("change",event=>{
  const {id,value,dataset} = event.target;
  if (id==="usage-date" && isUsageAdmin) {
    if (!event.target.validity.valid || !value) return;
    setUsageDate(value);
    return;
  }
  if (dataset.wrongFilter || dataset.favoriteFilter) {
    const filters = dataset.wrongFilter ? wrongFilters : favoriteFilters;
    filters[dataset.wrongFilter ?? dataset.favoriteFilter]=value;
    render();
    document.getElementById(id).focus();
    return;
  }
  if (id==="subject") {
    setup.subject=value;
    setup.point="";
  }
  else if (id==="exam-point") setup.point=value;
  else if (id==="year") setup.year=value;
  else return;
  practiceMessage="";
  render();
  document.getElementById(id).focus();
});
function startMobileMenu() {
  const mobile=window.matchMedia?.("(max-width: 800px)");
  if (!mobile) return;
  const sidebar=document.querySelector(".sidebar");
  const topbar=document.querySelector("#site-topbar");
  const tools=topbar.querySelector(".topbar-tools");
  const menu=document.querySelector("#site-menu");
  const toggle=document.querySelector("#mobile-menu-toggle");
  const mobileTools=document.querySelector("#mobile-menu-tools");

  function setOpen(open) {
    toggle.setAttribute("aria-expanded",String(open));
    menu.hidden=mobile.matches && !open;
  }

  function layout() {
    if (mobile.matches) mobileTools.append(tools);
    else topbar.append(tools);
    sidebar.classList.toggle("has-mobile-menu",mobile.matches);
    setOpen(false);
  }

  toggle.addEventListener("click",()=>setOpen(menu.hidden));
  sidebar.addEventListener("click",event=>{
    const link=event.target.closest("a[href^='#']");
    if (!mobile.matches || !link) return;
    setOpen(false);
    if (link.hash===location.hash) toggle.focus();
  });
  sidebar.addEventListener("keydown",event=>{
    if (event.key!=="Escape" || !mobile.matches || menu.hidden) return;
    event.preventDefault();
    setOpen(false);
    toggle.focus();
  });
  window.addEventListener("hashchange",()=>setOpen(false));
  mobile.addEventListener("change",layout);
  layout();
}

window.addEventListener("hashchange",()=>{
  highlightingQuestion="";
  filter="all";
  historyMessage="";
  favoriteMessage="";
  if (currentPage()==="wrong") {
    const list = pendingReviewIds().map(id=>byId.get(id));
    for (const [key,valueFor] of [["year",questionYear],["paper",wrongPaper],["subject",wrongSubject],["topic",wrongTopic]]) {
      if (wrongFilters[key] && !list.some(q=>valueFor(q)===wrongFilters[key])) wrongFilters[key]="";
    }
  }
  render();
  window.scrollTo(0,0);
  main.focus({preventScroll:true});
});
window.addEventListener("storage",event=>{
  if (event.key===favoriteFoldersKey) {
    favoriteFolders=readFavoriteFolders(favoriteFolders);
    if (currentPage()==="favorites") render();
    updateDestinationButtons();
    return;
  }
  if (event.key!==favoritesKey && event.key!==null) return;
  if (event.key===null) favoriteFolders=readFavoriteFolders(favoriteFolders);
  favorites=readFavorites(favorites);
  if (currentPage()==="favorites" || currentPage()==="home") {
    render();
    return;
  }
  const button = document.querySelector("#favorite-question");
  if (button) favoriteLabel(button);
  updateDestinationButtons();
});
document.addEventListener("visibilitychange",updateTimer);

function progressSnapshot(practice, saved, folders) {
  const entriesFor = values => new Map(values.map(value=>[value,true]));
  return {
    history:new Map(practice.history.map(record=>[recordKey(record),record])),
    misses:entriesFor(practice.misses),
    attempted:entriesFor(practice.attempted),
    notes:new Map(Object.entries(practice.notes)),
    question_notes:flattenQuestionNoteFields(practice.noteFields),
    question_note_links:flattenNoteLinks(practice.noteLinks),
    question_note_order:new Map(Object.entries(practice.noteOrder)),
    question_formats:new Map(Object.entries(practice.questionFormats)),
    question_note_titles:new Map(Object.entries(practice.noteTitles)),
    highlights:new Map(Object.entries(practice.highlights)),
    study_records:new Map(Object.entries(practice.studyRecords)),
    study_reviews:new Map(Object.entries(practice.studyReviews)),
    study_notes:new Map(Object.entries(practice.studyNotes)),
    favorites:entriesFor([...saved]),
    favorite_flags:new Map(Object.entries(practice.favoriteFlags)),
    folders:new Map(folders.folders.map(folder=>[folder.id,folder])),
    assignments:new Map(Object.entries(folders.assignments)),
    record_favorites:new Map(Object.entries(folders.records))
  };
}

function importLegacyProgress() {
  const practice = restore(legacyStorageKey);
  const saved = readFavorites(new Set(),legacyFavoritesKey);
  const folders = readFavoriteFolders(undefined,legacyFavoriteFoldersKey);
  const rows = [];
  const lastAttempt = new Map();
  for (const record of practice.history) {
    for (const item of record.items) {
      lastAttempt.set(item.id,Math.max(record.id,lastAttempt.get(item.id) ?? 0));
    }
  }
  for (const [kind,entries] of Object.entries(progressSnapshot(practice,saved,folders))) {
    for (const [id,value] of entries) {
      const time = kind==="misses" ? lastAttempt.get(id) ?? 0 : 0;
      rows.push([kind,id,String(time).padStart(13,"0")+":legacy",value]);
    }
  }
  for (const [id,time] of lastAttempt) {
    if (!practice.misses.includes(id)) rows.push(["misses",id,String(time).padStart(13,"0")+":legacy",null]);
  }
  return {rows,active:practice.active};
}

function validSyncedRecord(record) {
  return Number.isSafeInteger(record?.id) && record.id > 0 && record.id < 8640000000000000 &&
    (record.key === undefined || /^[a-f0-9-]{36}$/.test(record.key)) && typeof record.mode === "string" &&
    Array.isArray(record.items) && record.items.every(item=>{
      const q = byId.get(item?.id);
      return q && Array.isArray(item.order) &&
        item.order.every(index=>Number.isInteger(index) && q.choices[index]) &&
        (item.answer == null || Number.isInteger(item.answer) ||
          Array.isArray(item.answer) && item.answer.every(Number.isInteger));
    });
}

function applyProgress(data) {
  const ids = kind => [...(data[kind]?.keys() ?? [])].filter(id=>byId.has(id));
  state.history = [...(data.history?.values() ?? [])].filter(validSyncedRecord).sort((a,b)=>b.id-a.id);
  refreshQuestionCounts();
  state.misses = ids("misses");
  state.studyRecords=sanitizeStudyData(data.study_records,"records");
  const previousReviews=state.studyReviews;
  state.studyReviews=sanitizeStudyData(data.study_reviews,"reviews");
  if (currentPage()==="exam-progress") {
    const datePrefix=studySelectedDate+"_";
    refreshStudyMarks ||= [...new Set([...Object.keys(previousReviews),...Object.keys(state.studyReviews)])]
      .some(key=>key.startsWith(datePrefix) && previousReviews[key]!==state.studyReviews[key]);
  }
  state.studyNotes=sanitizeStudyData(data.study_notes,"notes");
  updateStudyReviewButtons();
  state.attempted = ids("attempted");
  const previousNotes=state.notes;
  const previousNoteFields=state.noteFields;
  state.notes = Object.fromEntries(ids("notes").map(id=>[id,data.notes.get(id)]).filter(([,value])=>typeof value==="string"));
  state.noteFields=loadQuestionNoteFields(data.question_notes);
  const oldLinks=state.noteLinks;
  const oldOrder=state.noteOrder;
  state.noteLinks=loadNoteLinks(data.question_note_links);
  state.noteOrder=loadNoteOrder(data.question_note_order);
  for (const question of new Set([...Object.keys(oldLinks),...Object.keys(state.noteLinks),...Object.keys(oldOrder),...Object.keys(state.noteOrder)])) {
    if (JSON.stringify(oldLinks[question])!==JSON.stringify(state.noteLinks[question]) ||
        JSON.stringify(oldOrder[question])!==JSON.stringify(state.noteOrder[question])) refreshNoteBlocks(question);
  }
  state.questionFormats=validQuestionFormats(data.question_formats);
  state.noteTitles=sanitizeQuestionNoteTitles(data.question_note_titles);
  refreshQuestionNoteEditors(previousNotes,previousNoteFields);
  state.highlights = Object.fromEntries(ids("highlights").map(id=>[id,validHighlights(byId.get(id),data.highlights.get(id))])
    .filter(([,value])=>Object.keys(value).length));
  refreshHighlights();
  favorites = new Set(ids("favorites"));
  state.favoriteFlags=loadFavoriteFlags(data.favorite_flags);
  const folders = [...(data.folders?.entries() ?? [])].filter(([id,folder])=>
    /^[a-f0-9-]{36}$/.test(id) && folder?.id===id && typeof folder.name==="string");
  const folderIds = new Set(folders.map(([id])=>id));
  favoriteFolders = {folders:folders.map(([,folder])=>folder),assignments:Object.fromEntries(
    ids("assignments").map(id=>[id,data.assignments.get(id)]).filter(([,folder])=>folderIds.has(folder))
  ),records:Object.fromEntries(
    [...(data.record_favorites?.entries() ?? [])].filter(([,folder])=>typeof folder==="string")
      .map(([id,folder])=>[id,folderIds.has(folder)?folder:""])
  )};
  try {
    localStorage.setItem(favoritesKey,JSON.stringify([...favorites]));
    localStorage.setItem(favoriteFoldersKey,JSON.stringify(favoriteFolders));
  } catch {
    storageIssue = true;
  }
}

let progressRefreshPending = false;
let refreshStudyMarks = false;
function refreshProgress() {
  progressRefreshPending = true;
  setTimeout(()=>{
    if (!progressRefreshPending || document.querySelector("dialog[open]")) return;
    updateDestinationButtons();
    if (main.querySelector("details[open]") && !(currentPage()==="exam-progress" && refreshStudyMarks)) {
      if (currentPage()!=="wrong") return;
      const results=questionHistory();
      const hasRemovedQuestion=[...main.querySelectorAll(".result-item [data-question-count]")].some(
        badge=>!results.get(badge.dataset.questionCount)?.needsReview
      );
      if (!hasRemovedQuestion) return;
    }
    progressRefreshPending = false;
    refreshStudyMarks = false;
    if (currentPage()!=="quiz") render();
    else {
      const button = document.querySelector("#favorite-question");
      if (button) favoriteLabel(button);
    }
  },0);
}
main.addEventListener("toggle",()=>{if (progressRefreshPending) refreshProgress();},true);
const {record:recordProgress,sync:syncPracticeProgress} = startProgressSync({
  snapshot:()=>progressSnapshot(state,favorites,favoriteFolders),
  legacy:importLegacyProgress,
  apply:applyProgress,
  refresh:refreshProgress
});
document.querySelector("#usage-privacy").hidden=!usageEnabled;
render();
syncTimer();
startHighlighter();
startMobileMenu();
startNoteFormatting();
startNoteDrag();
const noteLinkDialog=document.querySelector("#note-link-dialog");
noteLinkDialog.querySelector("[data-close-note-link]").addEventListener("click",()=>noteLinkDialog.close());
noteLinkDialog.querySelector("[data-note-link-form]").addEventListener("submit",event=>{
  event.preventDefault();
  saveNoteLink(event.target);
});
startUsage();
