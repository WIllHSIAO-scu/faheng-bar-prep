"use strict";

const analyticsPeriods = [["all","全部"],["7","近 7 天"],["30","近 30 天"]];
const analyticsMinSample = 5;
const analyticsPercent = new Intl.NumberFormat("zh-TW",{style:"percent",maximumFractionDigits:1});
const analyticsDate = new Intl.DateTimeFormat("zh-TW",{month:"numeric",day:"numeric",timeZone:"Asia/Taipei"});
let analyticsPeriod = "all";

function collectLearningAnalytics(history, misses, period, now = Date.now()) {
  const cutoff = period==="all" ? -Infinity : now-Number(period)*86_400_000;
  const records = history.filter(record=>record.id>=cutoff).sort((a,b)=>b.id-a.id);
  const latest = new Map();
  const groups = new Map(subjects.map(({id,name})=>[id,{id,name,right:0,wrong:0,blank:0,pending:0}]));
  const totals = {right:0,wrong:0,blank:0};
  for (const record of records) {
    for (const item of record.items) {
      if (byId.has(item.id) && !latest.has(item.id)) latest.set(item.id,item);
    }
  }
  for (const item of latest.values()) {
    const group = groups.get(wrongSubject(byId.get(item.id)));
    const result = selected(item).length===0 ? "blank" : isCorrect(item) ? "right" : "wrong";
    group[result]++;
    totals[result]++;
  }
  for (const id of new Set(misses)) {
    const q = byId.get(id);
    if (q) groups.get(wrongSubject(q)).pending++;
  }
  const rows = [...groups.values()].map(row=>{
    const answered = row.right+row.wrong;
    return {...row,answered,rate:answered ? row.right/answered : null};
  });
  rows.sort((a,b)=>(a.rate ?? Infinity)-(b.rate ?? Infinity) || b.answered-a.answered);
  const ranked = rows.filter(row=>row.answered>=analyticsMinSample);
  return {records,totals,rows,ranked,unique:latest.size,pending:rows.reduce((sum,row)=>sum+row.pending,0)};
}

function analyticsBreakdown(totals, unique) {
  const {right,wrong,blank} = totals;
  const answered = right+wrong;
  const correctEnd = unique ? 100*right/unique : 0;
  const wrongEnd = unique ? 100*answered/unique : 0;
  const ring = unique ? ' style="--correct-end:'+correctEnd+'%;--wrong-end:'+wrongEnd+'%"' : "";
  const center = tally(unique);
  return '<section class="panel analysis-distribution"><h2>作答分布</h2>'+
    '<div class="analysis-ring-layout"><div class="analysis-ring'+(unique?"":" empty-ring")+'"'+ring+'><div class="analysis-ring-center"><strong>'+center+'</strong><span>統計題數</span></div></div>'+
    '<dl class="analysis-legend">'+[["right","答對",right],["wrong","答錯",wrong],["blank","未答",blank]].map(([key,label,count])=>
      '<div><dt><span class="analysis-dot '+key+'" aria-hidden="true"></span>'+label+'</dt><dd>'+tally(count)+' 題</dd></div>'
    ).join("")+'</dl></div></section>';
}

function analyticsHighlights(ranked) {
  const lowest = ranked[0];
  const highest = ranked.at(-1);
  const comparable = ranked.length>=2 && lowest.rate!==highest.rate;
  return '<section class="panel analysis-highlights"><h2>強項與弱點</h2>'+
    '<p class="muted">作答滿 '+analyticsMinSample+' 題的科目才納入比較。</p>'+
    (comparable ? [["strong","目前強項",highest],["focus","優先加強",lowest]].map(([kind,label,row])=>{
      const tied = ranked.filter(other=>other.rate===row.rate);
      return '<div class="analysis-insight '+kind+'"><div><span>'+label+'</span><h3>'+tied.map(other=>other.name).join('、')+'</h3></div><strong>'+analyticsPercent.format(row.rate)+'</strong></div>';
    }).join("") : '<p class="analysis-empty">'+(ranked.length<2 ? "至少兩個科目各作答 5 題後，就能比較強項與弱點。" : "目前符合比較條件的科目正確率相同。")+'</p>')+'</section>';
}

function analyticsSubjects(rows) {
  return '<section class="panel analysis-subjects"><div class="section-heading"><h2>各科正確率</h2>'+
    '<p>依正確率由低到高排列，並列出作答題數與目前待重練題數。</p></div>'+
    '<table><thead><tr><th scope="col">科目</th><th scope="col">正確率</th><th scope="col">已作答</th><th scope="col">待重練</th></tr></thead><tbody>'+
    rows.map(row=>{
      const rate = row.rate===null ? "—" : analyticsPercent.format(row.rate);
      return '<tr><th scope="row">'+row.name+'</th><td><div class="analysis-rate"><span>'+rate+'</span>'+
        (row.rate===null ? '' : '<span class="analysis-track" aria-hidden="true"><i style="width:'+100*row.rate+'%"></i></span>')+
        '</div></td><td>'+tally(row.answered)+'</td><td>'+
        (row.pending ? '<button class="analysis-drill" data-action="analytics-wrong" data-value="'+row.id+'" aria-label="重練'+row.name+'錯題 '+tally(row.pending)+' 題">'+tally(row.pending)+'</button>' : '0')+'</td></tr>';
    }).join("")+'</tbody></table></section>';
}

function analyticsTrend(records) {
  const recent = records.slice(0,10).reverse();
  if (recent.length<2) return "";
  const columns = recent.map(record=>{
    const items = record.items.filter(item=>byId.has(item.id) && selected(item).length);
    const rate = items.length ? items.filter(isCorrect).length/items.length : null;
    const percentage = rate===null ? "未答" : analyticsPercent.format(rate);
    return '<li><span class="analysis-trend-value">'+percentage+'</span><div class="analysis-trend-track" aria-hidden="true">'+
      (rate===null ? '' : '<span style="height:'+100*rate+'%"></span>')+'</div><time datetime="'+new Date(record.id).toISOString()+'">'+analyticsDate.format(record.id)+'</time></li>';
  }).join("");
  return '<section class="panel analysis-trend"><div class="section-heading"><h2>近期練習走勢</h2><p>依交卷順序顯示最近 '+recent.length+' 回的正確率。</p></div><ol>'+columns+'</ol></section>';
}

function learningAnalytics() {
  const data = collectLearningAnalytics(state.history,pendingReviewIds(),analyticsPeriod);
  const answered = data.totals.right+data.totals.wrong;
  const heading = title("練習中心","學習分析","用交卷紀錄掌握各科表現與複習進度。");
  const controls = '<div class="segments analytics-period" role="group" aria-label="統計期間">'+
    analyticsPeriods.map(([key,label])=>chooseButton(label,"analytics-period",key,analyticsPeriod===key)).join("")+'</div>';
  const empty = data.unique===0
    ? '<p class="analysis-empty panel">'+(state.history.length ? '這段期間沒有交卷紀錄。' : '完成一回練習並交卷後，這裡會顯示你的作答分析。')+'</p>'
    : "";
  return heading+controls+empty+
    '<div class="metrics analysis-metrics">'+metric("▤","已作答題數",tally(answered)+" 題")+
    metric("◎","整體正確率",answered ? analyticsPercent.format(data.totals.right/answered) : "—")+
    metric("▦","待重練錯題",tally(data.pending)+" 題")+'</div>'+
    '<div class="analysis-grid">'+analyticsBreakdown(data.totals,data.unique)+analyticsHighlights(data.ranked)+'</div>'+
    '<p class="analysis-method muted">作答分布及各科統計以所選期間內同一題最近一次交卷結果為準。正確率不計未答題。待重練依保留的交卷紀錄計算。</p>'+
    analyticsSubjects(data.rows)+analyticsTrend(data.records);
}
