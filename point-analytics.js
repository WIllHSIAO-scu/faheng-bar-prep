"use strict";

// 學習分析：依考點統計弱點，並可直接從弱點考點發起錯題複習。
// 統計方式與原本的學習分析一致：所選期間內，同一題以最近一次交卷結果為準；每題只算在「主考點」。
// 依賴：app.js 的 views、state、byId、selected、isCorrect、pendingReviewIds、subjects、escapeText、tally、
// configurePractice、render、main；analytics.js 的 analyticsPeriod、analyticsPercent、analyticsTrend；
// exam-points.js／app.js 的 pointAssignments、pointById、pointCatalog。

const WEAK_PREVIEW = 10;
let weakSubject = "";
let weakShowAll = false;

function collectPointWeakness() {
  const cutoff = analyticsPeriod === "all" ? -Infinity : Date.now() - Number(analyticsPeriod) * 86_400_000;
  const latest = new Map();
  for (const record of [...state.history].filter(r => r.id >= cutoff).sort((a, b) => b.id - a.id)) {
    for (const item of record.items) if (byId.has(item.id) && !latest.has(item.id)) latest.set(item.id, item);
  }
  const pending = new Set(pendingReviewIds());
  const rows = new Map();
  let unclassifiedWrong = 0;
  const rowFor = pointId => {
    if (!rows.has(pointId)) rows.set(pointId, {point: pointById.get(pointId), right: 0, wrong: 0, blank: 0, review: new Set()});
    return rows.get(pointId);
  };
  for (const [id, item] of latest) {
    const assigned = pointAssignments[id];
    const result = selected(item).length === 0 ? "blank" : isCorrect(item) ? "right" : "wrong";
    if (!assigned || !pointById.has(assigned[0])) {
      if (result !== "right") unclassifiedWrong++;
      continue;
    }
    const row = rowFor(assigned[0]);
    row[result]++;
    if (result !== "right") row.review.add(id);
  }
  // 期間外但仍待重練的錯題，也列入該考點的錯題複習
  for (const id of pending) {
    const assigned = pointAssignments[id];
    if (assigned && pointById.has(assigned[0]) && rows.has(assigned[0])) rows.get(assigned[0]).review.add(id);
  }
  const list = [...rows.values()].map(row => {
    const answered = row.right + row.wrong;
    return {...row, answered, missed: row.wrong + row.blank, rate: answered ? row.right / answered : null};
  }).filter(row => row.missed > 0)
    .sort((a, b) => b.missed - a.missed || (a.rate ?? 1) - (b.rate ?? 1) || (b.point.recent5 ?? 0) - (a.point.recent5 ?? 0));
  return {list, unclassifiedWrong, answeredQuestions: latest.size};
}

function weakRow(row, rank) {
  const p = row.point;
  const rate = row.rate == null ? "—" : analyticsPercent.format(row.rate);
  const width = row.rate == null ? 0 : Math.round(row.rate * 100);
  return '<li class="weak-row">' +
    '<span class="weak-rank">' + rank + '</span>' +
    '<div class="weak-main"><div class="weak-title"><button type="button" class="weak-name" data-point-card="' + p.id + '" title="查看考點卡片">' + escapeText(p.name) + '</button>' +
      '<span class="weak-subject">' + escapeText(p.subject) + '</span>' + (p.star ? '<span class="weak-star">★ 常考</span>' : '') + '</div>' +
      '<div class="weak-stats"><span class="weak-bar" aria-hidden="true"><i style="width:' + width + '%"></i></span>' +
      '<span>答對率 <strong>' + rate + '</strong></span><span>答錯 <strong class="is-bad">' + row.wrong + '</strong>' +
      (row.blank ? '・未答 ' + row.blank : '') + '</span><span>作答 ' + (row.answered + row.blank) + ' 題</span></div></div>' +
    '<button type="button" class="'+(rank <= 3 ? 'primary' : 'secondary')+' weak-review" data-weak-review="' + p.id + '" ' + (row.review.size ? '' : 'disabled') + '>錯題複習（' + row.review.size + '）</button>' +
    '</li>';
}

function pointWeaknessSection() {
  if (!pointCatalog.length || !state.history.length) return "";
  const data = collectPointWeakness();
  const subjectsWithWeak = [...new Set(data.list.map(row => row.point.subject))];
  const filtered = weakSubject ? data.list.filter(row => row.point.subject === weakSubject) : data.list;
  const shown = weakShowAll ? filtered : filtered.slice(0, WEAK_PREVIEW);
  const options = '<option value="">全部科目</option>' + subjectsWithWeak.map(name =>
    '<option value="' + escapeText(name) + '" ' + (name === weakSubject ? 'selected' : '') + '>' + escapeText(name) + '</option>').join("");
  return '<section class="panel analysis-weak"><div class="section-heading"><h2>弱點考點</h2>' +
    '<p>依「答錯最多」排序，同分時答對率低、近五年常考的優先。點考點名稱可看考點卡片，按「錯題複習」直接練這個考點答錯的題目。</p></div>' +
    (data.list.length
      ? '<div class="weak-toolbar"><label class="field-label" for="weak-subject">科目</label><select id="weak-subject">' + options + '</select>' +
        '<span class="muted">共 ' + tally(filtered.length) + ' 個考點有錯題</span></div>' +
        '<ol class="weak-list">' + shown.map((row, i) => weakRow(row, i + 1)).join("") + '</ol>' +
        (filtered.length > WEAK_PREVIEW ? '<button type="button" class="secondary pc-more" data-weak-more>' +
          (weakShowAll ? '只顯示前 ' + WEAK_PREVIEW + ' 名' : '顯示全部 ' + tally(filtered.length) + ' 個考點') + '</button>' : '') +
        '<p class="analysis-method muted">每題只計入主考點；考點分類約七成準確。錯題複習包含這段期間答錯、未答，以及仍待重練的題目。' +
        (data.unclassifiedWrong ? '另有 ' + data.unclassifiedWrong + ' 題錯題沒有考點分類（如海商法），不列入排名。' : '') + '</p>'
      : '<p class="pc-note">這段期間沒有答錯的題目，或答錯的題目都還沒有考點分類。</p>') +
    '</section>';
}

const baseAnalyticsView = views.analytics;
views.analytics = () => {
  const html = baseAnalyticsView();
  const section = pointWeaknessSection();
  if (!section) return html;
  // 放在「各科正確率」之後、「近期趨勢」之前；找不到位置就接在最後
  const marker = html.indexOf('<section class="panel analysis-trend');
  return marker >= 0 ? html.slice(0, marker) + section + html.slice(marker) : html + section;
};

main.addEventListener("change", event => {
  if (event.target.id !== "weak-subject") return;
  weakSubject = event.target.value;
  weakShowAll = false;
  render();
  document.getElementById("weak-subject")?.focus();
});

main.addEventListener("click", event => {
  if (event.target.closest("[data-weak-more]")) {
    weakShowAll = !weakShowAll;
    render();
    return;
  }
  const button = event.target.closest("[data-weak-review]");
  if (!button) return;
  const pointId = Number(button.dataset.weakReview);
  const row = collectPointWeakness().list.find(item => item.point.id === pointId);
  const list = row ? [...row.review].map(id => byId.get(id)).filter(Boolean) : [];
  if (list.length) configurePractice(list, list.length, "考點錯題複習・" + row.point.name, true);
});

if (currentPage() === "analytics") render();
