"use strict";

// 法條、釋字標籤與彈出視窗（第 2 階段）
// - 題目標頭：列出題幹與選項中提到的法條、釋字（點擊彈出內容）
// - 詳解：文字裡的法條、釋字直接變成可點擊的標籤
// - 考點卡片：相關法條改為可點擊（見 exam-point-card.js）
// 條文與釋字內容放在 citation-data.json，第一次點開時才下載。
// 依賴：citations.js 的 findCitations；app.js 的 byId、questionHistory、qNumberLabel、escapeText、tally、
// configurePractice、questionMetadata、render；explanations.js 的 reviewExplanation；exam-point-card.js 的 openPointCard。

const citationDialog = document.createElement("dialog");
citationDialog.id = "citation-popup";
citationDialog.setAttribute("aria-labelledby", "citation-popup-title");
document.body.appendChild(citationDialog);

const CITATION_PREVIEW = 20;
const CITATION_MAX_CHIPS = 6;
let citationDataPromise;
let citationShowAll = false;
let citationCurrent = null;

function loadCitationData() {
  citationDataPromise ??= fetch("./citation-data.json?v=1").then(response => {
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }).catch(error => {
    citationDataPromise = undefined;
    throw error;
  });
  return citationDataPromise;
}

function citationLabel(citation) {
  return citation.label.replace(/\s+/g, "").replace(/^(我國|司法院)/, "");
}

function citationButton(citation, className = "cite-chip") {
  return '<button type="button" class="'+className+'" data-citation="'+escapeText(citation.key)+'" title="查看'+escapeText(citationLabel(citation))+'">'+
    escapeText(citationLabel(citation))+'</button>';
}

function uniqueCitations(text) {
  const seen = new Map();
  for (const citation of findCitations(text)) if (!seen.has(citation.key)) seen.set(citation.key, citation);
  return [...seen.values()];
}

// 題目標頭的「本題提到」標籤列
function citationRow(q) {
  const text = [q.prompt, ...(q.choices ?? []).map(choice => Array.isArray(choice) ? choice[0] : choice)].join("\n");
  const citations = uniqueCitations(text);
  if (!citations.length) return "";
  const shown = citations.slice(0, CITATION_MAX_CHIPS).map(citation => citationButton(citation)).join("");
  const more = citations.length > CITATION_MAX_CHIPS ? '<span class="cite-more">另 '+(citations.length - CITATION_MAX_CHIPS)+' 條</span>' : "";
  return '<span class="cite-row" aria-label="本題提到的法條與釋字"><span class="cite-row-label">本題提到</span>'+shown+more+'</span>';
}

// 把一段 HTML 文字中的法條、釋字換成可點擊標籤（不動標籤內的屬性）
function linkCitationsInHtml(html) {
  let insideLink = 0;
  return html.split(/(<[^>]+>)/).map(part => {
    if (part.startsWith("<")) {
      if (/^<(a|button)[\s>]/i.test(part)) insideLink++;
      else if (/^<\/(a|button)>/i.test(part)) insideLink = Math.max(0, insideLink-1);
      return part;
    }
    if (insideLink) return part;
    const citations = findCitations(part);
    if (!citations.length) return part;
    let out = "", cursor = 0;
    for (const citation of citations) {
      if (citation.start < cursor) continue;
      out += part.slice(cursor, citation.start)+
        '<button type="button" class="cite-inline" data-citation="'+escapeText(citation.key)+'">'+part.slice(citation.start, citation.end)+'</button>';
      cursor = citation.end;
    }
    return out + part.slice(cursor);
  }).join("");
}

function citationQuestionRow(q, viaExplanation, history) {
  const counts = history.get(q.id);
  const status = !counts || (!counts.right && !counts.wrong) ? '<span class="pc-status is-new">未作答</span>'
    : counts.wrong && !counts.right ? '<span class="pc-status is-wrong">答錯 '+counts.wrong+'</span>'
    : '<span class="pc-status is-right">答對 '+counts.right+(counts.wrong ? '・錯 '+counts.wrong : '')+'</span>';
  const label = q.year ? qNumberLabel(q) : "自編題 · "+escapeText(q.topic ?? "");
  const preview = Array.from(q.prompt ?? "");
  return '<li><button type="button" class="pc-q-open" data-open-question="'+escapeText(q.id)+'" title="查看這一題"><div class="pc-q-head"><span class="pc-q-label">'+label+'</span>'+
    (viaExplanation ? '<span class="pc-tag is-second">詳解提到</span>' : '<span class="pc-tag">題目提到</span>')+status+'</div>'+
    '<p>'+escapeText(preview.length > 70 ? preview.slice(0, 70).join("")+"…" : preview.join(""))+'</p></button></li>';
}

function citationQuestions(entry) {
  const direct = new Set(entry.q);
  const ids = [...new Set([...entry.q, ...entry.e])].filter(id => byId.has(id));
  return ids.map(id => ({q: byId.get(id), viaExplanation: !direct.has(id)}))
    .sort((a, b) => (b.q.year ?? 0) - (a.q.year ?? 0) || (a.q.paper ?? "").localeCompare(b.q.paper ?? "") || (a.q.number ?? 0) - (b.q.number ?? 0));
}

function lawLink(entry) {
  if (entry.ext) return "https://www.google.com/search?q="+encodeURIComponent(entry.n+" 第"+entry.a+"條");
  return "https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode="+encodeURIComponent(entry.c)+"&flno="+encodeURIComponent(entry.a);
}

function formatDate(raw) {
  return /^\d{8}$/.test(raw ?? "") ? raw.slice(0, 4)+"-"+raw.slice(4, 6)+"-"+raw.slice(6) : (raw ?? "");
}

function citationBody(key, entry, data) {
  if (key.startsWith("jy:")) {
    const holding = Array.from(entry.holding ?? "");
    const long = holding.length > 260;
    return '<div class="cite-meta">'+escapeText(entry.date)+(entry.title ? '・'+escapeText(entry.title) : '')+'</div>'+
      (entry.issue ? '<section class="pc-section"><h3>解釋爭點</h3><p class="cite-text">'+escapeText(entry.issue)+'</p></section>' : '')+
      '<section class="pc-section"><h3>解釋文</h3>'+
        (holding.length ? '<p class="cite-text'+(long ? ' is-clamped' : '')+'" data-cite-full>'+escapeText(holding.join(""))+'</p>'+
          (long ? '<button type="button" class="secondary cite-expand" data-cite-expand>展開全文</button>' : '')
          : '<p class="pc-note">目前沒有這號解釋的內容。</p>')+
      '<p class="pc-note">資料來源：憲法法庭網站。<a href="https://cons.judicial.gov.tw/jcc/zh-tw/jep03/show?expno='+encodeURIComponent(entry.n)+'" target="_blank" rel="noopener noreferrer">查看原文 ↗</a></p></section>';
  }
  const text = entry.t
    ? '<p class="cite-text">'+escapeText(entry.t)+'</p>'
    : entry.ext
      ? '<p class="pc-note">全國法規資料庫沒有收錄這部規範或公約，請用下方連結查詢原文。</p>'
      : '<p class="pc-note">目前查不到這一條的現行條文，可能已刪除或條號已變更。</p>';
  return '<div class="cite-meta">'+(entry.ext ? '外部規範' : '全國法規資料庫・最新異動 '+escapeText(formatDate(entry.u)))+(entry.x ? '・<strong>已廢止</strong>' : '')+'</div>'+
    '<section class="pc-section"><h3>條文</h3>'+text+
    (entry.ext ? '' : '<p class="pc-note">顯示的是現行條文（資料日期 '+escapeText(formatDate(data.lawSourceDate))+'）；較早年度的考題可能依當時條文出題。</p>')+
    '<p class="pc-note"><a href="'+lawLink(entry)+'" target="_blank" rel="noopener noreferrer">'+(entry.ext ? '查詢原文 ↗' : '到全國法規資料庫查看 ↗')+'</a></p></section>';
}

function renderCitation(key, data) {
  const entry = key.startsWith("jy:") ? data.jy[key] : data.laws[key];
  const title = key.startsWith("jy:") ? "釋字第 "+key.slice(3)+" 號" : entry ? entry.n+" 第 "+entry.a.replace("-", " 條之 ")+" 條" : key;
  if (!entry) {
    citationDialog.innerHTML = '<div class="pc-head"><h2 id="citation-popup-title">'+escapeText(title)+'</h2>'+
      '<button type="button" class="secondary" data-citation-close>關閉</button></div><p class="pc-note">找不到這筆資料。</p>';
    return;
  }
  const questions = citationQuestions(entry);
  const history = questionHistory();
  const shown = citationShowAll ? questions : questions.slice(0, CITATION_PREVIEW);
  const points = entry.p.filter(id => pointById.has(id)).map(id => pointById.get(id));
  citationDialog.innerHTML =
    '<div class="pc-head"><div><span class="pc-subject">'+(key.startsWith("jy:") ? "大法官解釋" : "法條")+'</span>'+
    '<h2 id="citation-popup-title">'+escapeText(title)+'</h2></div>'+
    '<button type="button" class="secondary" data-citation-close aria-label="關閉">關閉</button></div>'+
    citationBody(key, entry, data)+
    (points.length ? '<section class="pc-section"><h3>相關考點（'+points.length+' 個）</h3><div class="pc-chips">'+
      points.map(p => '<button type="button" class="pc-chip is-link" data-citation-point="'+p.id+'">'+escapeText(p.name)+'</button>').join("")+
      '</div><p class="pc-note">考點全覽把這條列為該考點的重點法條；點開可看該考點的全部題目。</p></section>' : '')+
    '<section class="pc-section"><h3>考過這條的題目（'+tally(questions.length)+' 題）</h3>'+
      (questions.length ? '<ol class="pc-questions">'+shown.map(item => citationQuestionRow(item.q, item.viaExplanation, history)).join("")+'</ol>'+
        (questions.length > CITATION_PREVIEW ? '<button type="button" class="secondary pc-more" data-citation-more>'+
          (citationShowAll ? '只顯示前 '+CITATION_PREVIEW+' 題' : '顯示全部 '+tally(questions.length)+' 題')+'</button>' : '')+
        '<p class="pc-note">只列出題目或詳解中直接寫出這條的題目；沒寫出條號但考同一概念的題目，請看相關考點。</p>'
        : '<p class="pc-note">題庫中沒有題目直接寫出這條'+(points.length ? '，可從上方相關考點找同類題目' : '')+'。</p>')+
    '</section>'+
    '<div class="row dialog-actions pc-actions"><button type="button" class="secondary" data-citation-close>關閉</button>'+
      '<button type="button" class="primary" data-citation-practice '+(questions.length ? '' : 'disabled')+'>練習這些題目（'+tally(questions.length)+' 題）</button></div>';
}

async function openCitation(key) {
  citationCurrent = key;
  citationShowAll = false;
  citationDialog.innerHTML = '<div class="pc-head"><h2 id="citation-popup-title">載入中…</h2>'+
    '<button type="button" class="secondary" data-citation-close>關閉</button></div><p class="pc-note">第一次開啟需要下載條文資料（約 1 MB）。</p>';
  if (!citationDialog.open) citationDialog.showModal();
  try {
    const data = await loadCitationData();
    if (citationCurrent !== key) return;
    renderCitation(key, data);
    citationDialog.scrollTop = 0;
  } catch {
    citationDialog.querySelector(".pc-note").textContent = "條文資料下載失敗，請確認網路後再試一次。";
  }
}

// 用捕獲階段處理，避免標籤位在 <summary> 裡時順便展開或收合題目
document.addEventListener("click", event => {
  const opener = event.target.closest("[data-citation]");
  if (!opener) return;
  event.preventDefault();
  event.stopPropagation();
  openCitation(opener.dataset.citation);
}, true);

citationDialog.addEventListener("click", async event => {
  const box = citationDialog.getBoundingClientRect();
  const outside = event.target === citationDialog && (event.clientX < box.left || event.clientX > box.right ||
    event.clientY < box.top || event.clientY > box.bottom);
  if (outside || event.target.closest("[data-citation-close]")) {
    citationDialog.close();
    return;
  }
  if (event.target.closest("[data-cite-expand]")) {
    const full = citationDialog.querySelector("[data-cite-full]");
    const clamped = full.classList.toggle("is-clamped");
    event.target.closest("[data-cite-expand]").textContent = clamped ? "展開全文" : "收合";
    return;
  }
  const point = event.target.closest("[data-citation-point]");
  if (point && typeof openPointCard === "function") {
    citationDialog.close();
    if (pointCardDialog.open) pointCardDialog.close();
    openPointCard(Number(point.dataset.citationPoint));
    return;
  }
  const data = citationDataPromise ? await citationDataPromise : null;
  if (!data || !citationCurrent) return;
  if (event.target.closest("[data-citation-more]")) {
    citationShowAll = !citationShowAll;
    renderCitation(citationCurrent, data);
    return;
  }
  if (event.target.closest("[data-citation-practice]")) {
    const entry = citationCurrent.startsWith("jy:") ? data.jy[citationCurrent] : data.laws[citationCurrent];
    const list = citationQuestions(entry).map(item => item.q);
    if (!list.length) return;
    const title = citationDialog.querySelector("#citation-popup-title")?.textContent ?? "";
    citationDialog.close();
    if (typeof pointCardDialog !== "undefined" && pointCardDialog.open) pointCardDialog.close();
    configurePractice(list, Math.min(10, list.length), "法條練習・"+title, true);
  }
});

// 接上題目標頭與詳解（不改動 app.js、explanations.js 本身）
const baseQuestionMetadata = questionMetadata;
questionMetadata = q => baseQuestionMetadata(q) + citationRow(q);
const baseReviewExplanation = reviewExplanation;
reviewExplanation = (...args) => linkCitationsInHtml(baseReviewExplanation(...args));
render();
