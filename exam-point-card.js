"use strict";

// 考點卡片：點題目上的「考點」標籤，或練習設定裡的「查看考點卡片」，彈出該考點的重點資料、
// 相關法條、題庫中屬於這個考點的題目，並可直接開始練習。
// 依賴 app.js 的全域資料：pointCatalog、pointAssignments、pointById、entries、subjects、
// subjectName、qNumberLabel、questionHistory、escapeText、tally、setup、configurePractice。

const pointCardDialog = document.createElement("dialog");
pointCardDialog.id = "exam-point-card";
pointCardDialog.setAttribute("aria-labelledby", "exam-point-card-title");
document.body.appendChild(pointCardDialog);

const POINT_CARD_PREVIEW = 30;
let pointCardShowAll = false;

function pointQuestions(pointId) {
  return entries.filter(q => {
    const assigned = pointAssignments[q.id];
    return assigned && (assigned[0] === pointId || assigned[1] === pointId);
  }).sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || (a.paper ?? "").localeCompare(b.paper ?? "") || (a.number ?? 0) - (b.number ?? 0));
}

function pointRelated(pointId, questions) {
  const counts = new Map();
  for (const q of questions) {
    const [main, second] = pointAssignments[q.id];
    const other = main === pointId ? second : main;
    if (other !== pointId && pointById.has(other)) counts.set(other, (counts.get(other) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => pointById.get(id));
}

function pointQuestionRow(q, pointId, history) {
  const [main, , confidence] = pointAssignments[q.id];
  const counts = history.get(q.id);
  const status = !counts || (!counts.right && !counts.wrong) ? '<span class="pc-status is-new">未作答</span>'
    : counts.wrong && !counts.right ? '<span class="pc-status is-wrong">答錯 '+counts.wrong+'</span>'
    : '<span class="pc-status is-right">答對 '+counts.right+(counts.wrong ? '・錯 '+counts.wrong : '')+'</span>';
  const label = q.year ? qNumberLabel(q) : "自編題 · "+escapeText(q.topic ?? "");
  const preview = Array.from(q.prompt ?? "");
  return '<li><button type="button" class="pc-q-open" data-open-question="'+escapeText(q.id)+'" title="查看這一題"><div class="pc-q-head"><span class="pc-q-label">'+label+'</span>'+
    (main === pointId ? '<span class="pc-tag">主考點</span>' : '<span class="pc-tag is-second">次考點</span>')+
    (confidence === 1 ? '<span class="pc-tag is-low">待確認</span>' : '')+status+'</div>'+
    '<p>'+escapeText(preview.length > 70 ? preview.slice(0, 70).join("")+"…" : preview.join(""))+'</p></button></li>';
}

function renderPointCard(pointId) {
  const point = pointById.get(pointId);
  if (!point) return;
  const questions = pointQuestions(pointId);
  const history = questionHistory();
  let right = 0, wrong = 0, done = 0, low = 0;
  for (const q of questions) {
    const counts = history.get(q.id);
    if (counts && (counts.right || counts.wrong)) done++;
    right += counts?.right ?? 0;
    wrong += counts?.wrong ?? 0;
    if (pointAssignments[q.id][2] === 1) low++;
  }
  const laws = (point.laws ?? "").split("、").filter(Boolean);
  const related = pointRelated(pointId, questions);
  const shown = pointCardShowAll ? questions : questions.slice(0, POINT_CARD_PREVIEW);
  const stat = (value, label) => '<div><strong>'+value+'</strong><span>'+label+'</span></div>';
  pointCardDialog.innerHTML =
    '<div class="pc-head"><div><span class="pc-subject">'+escapeText(point.subject)+'</span>'+
    (point.star ? '<span class="pc-star">★ 近五年常考</span>' : '')+
    '<h2 id="exam-point-card-title">'+escapeText(point.name)+'</h2></div>'+
    '<button type="button" class="secondary" data-point-card-close aria-label="關閉考點卡片">關閉</button></div>'+
    '<div class="pc-stats">'+
      stat(tally(point.count), "考點全覽出題次數")+stat(tally(point.recent5), "近五年出題")+
      stat(tally(questions.length), "本站題目")+stat(done+" / "+questions.length, "你做過的題目")+
      stat(right+wrong ? Math.round(right / (right + wrong) * 100)+"%" : "—", "你的答對率")+
    '</div>'+
    '<section class="pc-section"><h3>相關法條</h3>'+
      (laws.length ? '<div class="pc-chips">'+laws.map(law => {
          const citation = typeof findCitations === "function" ? findCitations(law)[0] : null;
          return citation
            ? '<button type="button" class="pc-chip is-link" data-citation="'+escapeText(citation.key)+'">'+escapeText(law)+'</button>'
            : '<span class="pc-chip">'+escapeText(law)+'</span>';
        }).join("")+'</div>'+
        '<p class="pc-note">點法條可看條文內容與考過這條的題目。</p>'
        : '<p class="pc-note">考點全覽未列出法條。</p>')+
    '</section>'+
    (related.length ? '<section class="pc-section"><h3>常一起出現的考點</h3><div class="pc-chips">'+
      related.map(p => '<button type="button" class="pc-chip is-link" data-point-card="'+p.id+'">'+escapeText(p.name)+'</button>').join("")+
      '</div></section>' : '')+
    '<section class="pc-section"><h3>這個考點的題目（'+tally(questions.length)+' 題'+(low ? '，其中 '+low+' 題待確認' : '')+'）</h3>'+
      (questions.length ? '<ol class="pc-questions">'+shown.map(q => pointQuestionRow(q, pointId, history)).join("")+'</ol>'+
        (questions.length > POINT_CARD_PREVIEW ? '<button type="button" class="secondary pc-more" data-point-card-more="'+pointId+'">'+
          (pointCardShowAll ? '只顯示前 '+POINT_CARD_PREVIEW+' 題' : '顯示全部 '+tally(questions.length)+' 題')+'</button>' : '')
        : '<p class="pc-note">題庫中目前沒有分到這個考點的題目。</p>')+
    '</section>'+
    '<div class="row dialog-actions pc-actions"><button type="button" class="secondary" data-point-card-close>關閉</button>'+
      '<button type="button" class="primary" data-point-card-practice="'+pointId+'" '+(questions.length ? '' : 'disabled')+'>練習這個考點（'+tally(questions.length)+' 題）</button></div>';
  pointCardDialog.dataset.point = pointId;
}

function openPointCard(pointId) {
  pointCardShowAll = false;
  renderPointCard(pointId);
  if (!pointCardDialog.open) pointCardDialog.showModal();
  pointCardDialog.scrollTop = 0;
}

function practicePoint(pointId) {
  const point = pointById.get(pointId);
  const subject = subjects.find(s => s.name === point?.subject);
  const list = pointQuestions(pointId);
  if (!point || !subject || !list.length) return;
  pointCardDialog.close();
  Object.assign(setup, {bank: "all", year: "all", scope: "subject", subject: subject.id, point: String(pointId), mode: "random"});
  configurePractice(list, Math.min(10, list.length), "考點練習・"+point.name, true, undefined, {...setup});
}

// 用捕獲階段處理：考點標籤可能位在 <summary> 裡，避免點標籤時順便展開或收合題目
document.addEventListener("click", event => {
  const opener = event.target.closest("[data-point-card]");
  if (opener) {
    event.preventDefault();
    event.stopPropagation();
    openPointCard(Number(opener.dataset.pointCard));
  }
}, true);

pointCardDialog.addEventListener("click", event => {
  const box = pointCardDialog.getBoundingClientRect();
  const outside = event.target === pointCardDialog && (event.clientX < box.left || event.clientX > box.right ||
    event.clientY < box.top || event.clientY > box.bottom);
  if (outside || event.target.closest("[data-point-card-close]")) {
    pointCardDialog.close();
    return;
  }
  const more = event.target.closest("[data-point-card-more]");
  if (more) {
    pointCardShowAll = !pointCardShowAll;
    renderPointCard(Number(more.dataset.pointCardMore));
    return;
  }
  const practice = event.target.closest("[data-point-card-practice]");
  if (practice) practicePoint(Number(practice.dataset.pointCardPractice));
});
