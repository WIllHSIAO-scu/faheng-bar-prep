"use strict";

// 讀書便利功能：單題檢視、練習模式（即時對答）、題目搜尋、今日該複習、鍵盤快捷鍵。
// 以掛勾方式接在 app.js 之上（views、names、render、configurePractice），不改動 app.js 本身。
// 依賴：app.js 的 views、names、render、state、byId、entries、review、selected、isCorrect、allowsMultiple、
// labels、escapeText、tally、qLabel、qNumberLabel、questionHistory、configurePractice、save、main、title、
// currentPage、highlightingQuestion；explanations.js 的 reviewExplanation；citations.js 的 findCitations。

const DAY = 86400000;

// ===== 1. 單題檢視（#question/題目ID） =====
let questionReturnHash = "#home";

function openQuestion(id) {
  if (!byId.has(id)) return;
  if (!location.hash.startsWith("#question/")) questionReturnHash = location.hash || "#home";
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  location.hash = "question/" + encodeURIComponent(id);
}

function questionPage() {
  const id = decodeURIComponent(location.hash.split("/").slice(1).join("/"));
  const q = byId.get(id);
  const back = '<a class="secondary" href="' + escapeText(questionReturnHash) + '">← 返回</a>';
  if (!q) return title("題目檢視", "找不到這一題", "題號可能已更新。", back);
  const item = {id: q.id, order: q.choices.map((_, i) => i), answer: null};
  const counts = questionHistory().get(q.id);
  const record = counts && (counts.right || counts.wrong)
    ? "你的紀錄：答對 " + counts.right + " 次、答錯 " + counts.wrong + " 次。" : "你還沒作答過這一題。";
  return title("題目檢視", escapeText(q.year ? qNumberLabel(q) : "自編題 · " + (q.topic ?? "")), record, back) +
    '<div class="result-list question-view">' + review(item, 0, {showAnswer: false, expanded: true}) + '</div>' +
    '<div class="row question-view-actions"><button type="button" class="primary" data-practice-one="' + escapeText(q.id) + '">把這題加入練習</button></div>';
}

views.question = questionPage;
names.question = "題目檢視";

// ===== 3. 題目搜尋（#search） =====
let searchQuery = "";
let searchLimit = 50;
let searchCitationIndex = null;

function questionText(q) {
  return [q.prompt, ...(q.choices ?? []).map(choice => Array.isArray(choice) ? choice[0] : choice)].join("\n");
}

function citationIndex() {
  if (searchCitationIndex) return searchCitationIndex;
  searchCitationIndex = new Map();
  for (const q of entries) {
    for (const citation of findCitations(questionText(q))) {
      if (!searchCitationIndex.has(citation.key)) searchCitationIndex.set(citation.key, new Set());
      searchCitationIndex.get(citation.key).add(q.id);
    }
  }
  return searchCitationIndex;
}

function searchQuestions(query) {
  const raw = query.trim();
  if (!raw) return {list: [], mode: ""};
  const citations = typeof findCitations === "function" ? findCitations(raw) : [];
  if (citations.length) {
    const index = citationIndex();
    const ids = new Set(citations.flatMap(citation => [...(index.get(citation.key) ?? [])]));
    return {list: entries.filter(q => ids.has(q.id)), mode: "法條"};
  }
  const terms = raw.split(/\s+/).filter(Boolean).map(term => term.toLowerCase());
  const list = entries.filter(q => {
    const haystack = (qLabel(q) + "\n" + q.id + "\n" + questionText(q)).toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
  return {list, mode: "關鍵字"};
}

function searchResultRows() {
  const {list, mode} = searchQuestions(searchQuery);
  if (!searchQuery.trim()) {
    return '<p class="pc-note">可以輸入關鍵字（例如「消滅時效」）、法條（例如「民法第184條」、「釋字第709號」）或年份與卷別（例如「110 年 民事」）。多個關鍵字用空白隔開。</p>';
  }
  if (!list.length) return '<p class="pc-note">找不到符合「' + escapeText(searchQuery) + '」的題目。</p>';
  const history = questionHistory();
  const sorted = [...list].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || (a.paper ?? "").localeCompare(b.paper ?? "") || (a.number ?? 0) - (b.number ?? 0));
  const rows = sorted.slice(0, searchLimit).map(q => {
    const counts = history.get(q.id);
    const status = !counts || (!counts.right && !counts.wrong) ? '<span class="pc-status is-new">未作答</span>'
      : counts.wrong && !counts.right ? '<span class="pc-status is-wrong">答錯 ' + counts.wrong + '</span>'
      : '<span class="pc-status is-right">答對 ' + counts.right + '</span>';
    const preview = Array.from(q.prompt ?? "");
    return '<li><button type="button" class="pc-q-open" data-open-question="' + escapeText(q.id) + '"><div class="pc-q-head"><span class="pc-q-label">' +
      escapeText(q.year ? qNumberLabel(q) : "自編題 · " + (q.topic ?? "")) + '</span>' + status + '</div>' +
      '<p>' + escapeText(preview.length > 90 ? preview.slice(0, 90).join("") + "…" : preview.join("")) + '</p></button></li>';
  }).join("");
  return '<div class="search-summary"><span>依' + mode + '找到 <strong>' + tally(list.length) + '</strong> 題</span>' +
    '<button type="button" class="primary" data-practice-search>練習這些題目</button></div>' +
    '<ol class="pc-questions search-results">' + rows + '</ol>' +
    (list.length > searchLimit ? '<button type="button" class="secondary pc-more" data-search-more>再顯示 50 題（共 ' + tally(list.length) + ' 題）</button>' : '');
}

function searchPage() {
  return title("練習中心", "搜尋題目", "用關鍵字、法條或年份卷別找題，點題目可看選項、答案與詳解。") +
    '<section class="panel search-panel"><label class="field-label" for="question-search">搜尋</label>' +
    '<input id="question-search" class="search-input" type="search" inputmode="search" autocomplete="off" placeholder="例如：消滅時效、民法第184條、釋字第709號" value="' + escapeText(searchQuery) + '">' +
    '<div id="search-results" aria-live="polite">' + searchResultRows() + '</div></section>';
}

views.search = searchPage;
names.search = "搜尋題目";

let searchTimer;
main.addEventListener("input", event => {
  if (event.target.id !== "question-search") return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchQuery = event.target.value;
    searchLimit = 50;
    const box = document.getElementById("search-results");
    if (box) box.innerHTML = searchResultRows();
  }, 200);
});

// ===== 4. 今日該複習（依作答紀錄推算，不另存資料） =====
const REVIEW_INTERVALS = [1, 3, 7, 14];

function taipeiDayEnd(time = Date.now()) {
  const offset = 8 * 3600000;
  return Math.floor((time + offset) / DAY) * DAY - offset + DAY - 1;
}

function reviewSchedule() {
  const schedule = new Map();
  const records = [...state.history].sort((a, b) => a.id - b.id);
  for (const record of records) {
    for (const item of record.items) {
      if (!byId.has(item.id)) continue;
      const answered = selected(item).length > 0;
      const right = answered && isCorrect(item);
      const current = schedule.get(item.id);
      if (!right) schedule.set(item.id, {stage: 0, due: record.id + REVIEW_INTERVALS[0] * DAY, last: record.id});
      else if (current) {
        const stage = current.stage + 1;
        if (stage >= REVIEW_INTERVALS.length) schedule.delete(item.id);
        else schedule.set(item.id, {stage, due: record.id + REVIEW_INTERVALS[stage] * DAY, last: record.id});
      }
    }
  }
  return schedule;
}

function reviewDue() {
  const end = taipeiDayEnd();
  const now = Date.now();
  const schedule = reviewSchedule();
  const due = [], upcoming = [];
  for (const [id, info] of schedule) (info.due <= end ? due : upcoming).push({id, ...info, overdue: info.due < now - DAY});
  due.sort((a, b) => a.due - b.due);
  upcoming.sort((a, b) => a.due - b.due);
  return {due, upcoming};
}

function reviewCard() {
  if (!state.history.length) return "";
  const {due, upcoming} = reviewDue();
  const overdue = due.filter(item => item.overdue).length;
  const next = upcoming[0];
  const nextLabel = next ? new Intl.DateTimeFormat("zh-TW", {timeZone: "Asia/Taipei", month: "numeric", day: "numeric"}).format(next.due) : "";
  const nextCount = next ? upcoming.filter(item => taipeiDayEnd(item.due) === taipeiDayEnd(next.due)).length : 0;
  return '<section class="panel review-today"><div><span class="eyebrow">間隔複習</span><h2>今日該複習 <strong>' + tally(due.length) + '</strong> 題</h2>' +
    '<p class="muted">' + (due.length
      ? (overdue ? '其中 ' + overdue + ' 題已逾期。' : '') + '答錯的題目會在 1、3、7、14 天後再出現，連續答對 4 次就不再排入。'
      : next ? '今天的複習都完成了。下一次：' + nextLabel + '，共 ' + nextCount + ' 題。' : '目前沒有排定的複習。答錯的題目會自動排入。') + '</p></div>' +
    (due.length ? '<button type="button" class="primary" data-review-today>開始複習（' + tally(Math.min(due.length, 30)) + ' 題）</button>' : '') + '</section>';
}

const baseHome = views.home;
views.home = () => {
  const html = baseHome();
  const card = reviewCard();
  return card ? html.replace('<div class="dashboard-grid">', card + '<div class="dashboard-grid">') : html;
};

// ===== 2. 練習模式（每題作答後立即顯示對錯與詳解） =====
const baseConfigurePractice = configurePractice;
configurePractice = (...args) => {
  const before = state.active;
  baseConfigurePractice(...args);
  const dialog = document.querySelector("#practice-settings");
  const form = dialog?.querySelector("form");
  if (!form) return;
  const firstFieldset = form.querySelector("fieldset.timer-settings");
  const field = document.createElement("fieldset");
  field.className = "timer-settings answer-mode";
  field.innerHTML = '<legend class="field-label">作答方式</legend><div class="timer-options">' +
    '<label><input type="radio" name="answer-mode" value="exam" checked><span>模擬考（交卷後看答案）</span></label>' +
    '<label><input type="radio" name="answer-mode" value="instant"><span>練習（每題立即看答案）</span></label></div>';
  form.insertBefore(field, firstFieldset);
  dialog.addEventListener("close", async () => {
    if (dialog.returnValue !== "start") return;
    const instant = form.elements["answer-mode"].value === "instant";
    // 出題可能先經過非同步確認，等新的一回建立後再標記
    for (let i = 0; i < 40 && (state.active === before || !state.active); i++) await new Promise(resolve => setTimeout(resolve, 75));
    if (state.active && state.active !== before) {
      state.active.instant = instant;
      save();
      if (currentPage() === "quiz") render();
    }
  }, {once: true});
};

function acceptedChoices(q) {
  return q.year ? q.rules.join("").split("").map(letter => labels.indexOf(letter)).filter(i => i >= 0) : [q.answer];
}

function instantFeedback(q, item) {
  const correct = isCorrect(item);
  const exceptional = q.year && q.rules.some(rule => rule === "*" || rule === "+");
  const answerLabel = q.year
    ? (q.rules.includes("*") ? "一律給分" : q.rules.includes("+") ? "有作答即給分" : q.rules.join(" 或 "))
    : labels[item.order.indexOf(q.answer)];
  return '<section class="instant-feedback ' + (correct ? "is-right" : "is-wrong") + '" role="status">' +
    '<p class="instant-verdict">' + (correct ? "✓ 答對了" : "✗ 答錯了") + '<span>' + (q.year ? "標準答案 " : "正確答案 ") + escapeText(answerLabel) + '</span></p>' +
    (exceptional && q.note ? '<p class="muted">更正或給分說明｜' + escapeText(q.note) + '</p>' : '') +
    reviewExplanation(q, item.order) + '</section>';
}

function decorateInstantQuiz() {
  const active = state.active;
  if (currentPage() !== "quiz" || !active?.instant) return;
  const item = active.items[active.index];
  const q = byId.get(item?.id);
  if (!q) return;
  const heading = main.querySelector(".page-head h1");
  if (heading && !heading.querySelector(".mode-badge")) heading.insertAdjacentHTML("beforeend", '<span class="mode-badge">練習模式</span>');
  const options = main.querySelector(".quiz-reading .options");
  if (!options) return;
  const multiple = allowsMultiple(q);
  if (!item.revealed) {
    if (multiple && selected(item).length) {
      options.insertAdjacentHTML("afterend", '<div class="row instant-confirm"><button type="button" class="primary" data-instant-confirm>確認答案</button></div>');
    }
    return;
  }
  const accepted = acceptedChoices(q);
  const chosen = selected(item);
  for (const button of options.querySelectorAll("button.option")) {
    const value = Number(button.dataset.value);
    if (accepted.includes(value)) button.classList.add("is-correct");
    else if (chosen.includes(value)) button.classList.add("is-wrong");
    button.disabled = true;
  }
  main.querySelector('.quiz-actions [data-action="clear"]')?.setAttribute("disabled", "");
  options.insertAdjacentHTML("afterend", instantFeedback(q, item));
}

function revealCurrent() {
  const item = state.active?.items[state.active.index];
  if (!item || item.revealed || !selected(item).length) return;
  item.revealed = true;
  save();
  render();
}

// 單選題：點選後立即揭曉（在 app.js 處理完作答之後）
main.addEventListener("click", event => {
  const active = state.active;
  if (!active?.instant || currentPage() !== "quiz") return;
  if (event.target.closest("[data-instant-confirm]")) {
    revealCurrent();
    return;
  }
  const option = event.target.closest('button[data-action="answer"]');
  if (!option) return;
  const q = byId.get(active.items[active.index]?.id);
  if (q && !allowsMultiple(q)) revealCurrent();
});

// 已揭曉的題目鎖住答案
main.addEventListener("click", event => {
  const active = state.active;
  if (!active?.instant) return;
  const button = event.target.closest('button[data-action="answer"], button[data-action="clear"]');
  if (button && active.items[active.index]?.revealed) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

// ===== 5. 鍵盤快捷鍵（電腦版作答） =====
function quizShortcutHint() {
  if (currentPage() !== "quiz" || !state.active || !window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
  const actions = main.querySelector(".quiz-reading .quiz-actions");
  if (actions && !main.querySelector(".shortcut-hint")) {
    actions.insertAdjacentHTML("afterend", '<p class="shortcut-hint">快捷鍵：<kbd>1</kbd>–<kbd>4</kbd> 或 <kbd>A</kbd>–<kbd>D</kbd> 選答・<kbd>←</kbd><kbd>→</kbd> 換題・<kbd>Enter</kbd> 下一題／交卷</p>');
  }
}

document.addEventListener("keydown", event => {
  if (currentPage() !== "quiz" || !state.active) return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if (document.querySelector("dialog[open]")) return;
  const target = event.target;
  if (target.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable=''], .note-editor")) return;
  if (typeof highlightingQuestion !== "undefined" && highlightingQuestion) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const options = [...main.querySelectorAll(".quiz-reading .options button.option")];
  let index = -1;
  if (/^[1-9]$/.test(key)) index = Number(key) - 1;
  else if (/^[a-i]$/.test(key)) index = key.charCodeAt(0) - 97;
  if (index >= 0) {
    if (options[index] && !options[index].disabled) {
      event.preventDefault();
      options[index].click();
    }
    return;
  }
  const actions = main.querySelector(".quiz-reading .quiz-actions");
  if (key === "ArrowLeft") {
    const previous = actions?.querySelector('button[data-action="jump"]:first-child');
    if (previous && !previous.disabled) { event.preventDefault(); previous.click(); }
  } else if (key === "ArrowRight") {
    const next = actions?.querySelector('button.primary[data-action="jump"]');
    if (next) { event.preventDefault(); next.click(); }
  } else if (key === "Enter") {
    const confirm = main.querySelector("[data-instant-confirm]");
    const primary = confirm ?? actions?.querySelector("button.primary");
    if (primary && !target.closest?.("button, a")) { event.preventDefault(); primary.click(); }
  }
});

// ===== 共用：開啟單題、從清單練習 =====
document.addEventListener("click", event => {
  const opener = event.target.closest("[data-open-question]");
  if (!opener) return;
  event.preventDefault();
  event.stopPropagation();
  openQuestion(opener.dataset.openQuestion);
}, true);

main.addEventListener("click", event => {
  if (event.target.closest("[data-review-today]")) {
    const ids = reviewDue().due.map(item => item.id);
    const list = ids.map(id => byId.get(id)).filter(Boolean);
    if (list.length) configurePractice(list, Math.min(list.length, 30), "今日複習", true);
    return;
  }
  if (event.target.closest("[data-practice-search]")) {
    const list = searchQuestions(searchQuery).list;
    if (list.length) configurePractice(list, Math.min(10, list.length), "搜尋練習・" + searchQuery.trim(), true);
    return;
  }
  if (event.target.closest("[data-search-more]")) {
    searchLimit += 50;
    const box = document.getElementById("search-results");
    if (box) box.innerHTML = searchResultRows();
    return;
  }
  const one = event.target.closest("[data-practice-one]");
  if (one && byId.has(one.dataset.practiceOne)) configurePractice([byId.get(one.dataset.practiceOne)], 1, "單題練習", false);
});

// 每次畫面更新後補上練習模式與快捷鍵提示
const baseRender = render;
render = (...args) => {
  baseRender(...args);
  decorateInstantQuiz();
  quizShortcutHint();
};
render();
