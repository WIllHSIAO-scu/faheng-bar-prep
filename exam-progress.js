"use strict";

const lawyerExamDate = "2027-08-07";
const examDayMs = 86400000;
const studyNotesDraft = new Map();
let studySelectedDate = "";
let studyMonth = "";
let studyQuestionView = "new";

function studyDate(time = Date.now()) {
  return new Date(time + 8*3600000).toISOString().slice(0,10);
}

function studyDateMs(date) { return Date.parse(date+"T00:00:00Z"); }

function remainingStudyDays(date) {
  return Math.max(0,(studyDateMs(lawyerExamDate)-studyDateMs(date))/examDayMs);
}

function averageNewQuestions(remaining,date) {
  const days=remainingStudyDays(date);
  return days>0 ? Math.ceil(remaining/days) : 0;
}

function validStudyDate(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(studyDateMs(date)) &&
    new Date(studyDateMs(date)).toISOString().slice(0,10)===date;
}

function sanitizeStudyData(values, kind) {
  return Object.fromEntries([...values ?? []].filter(([key,value])=>{
    if (kind==="notes") return validStudyDate(key) && typeof value==="string" && value.length<=20000;
    if (kind==="reviews") return key[10]==="_" && validStudyDate(key.slice(0,10)) && byId.has(key.slice(11)) && value===true;
    return /^(\d{1,16}|[0-9a-f-]{36})$/.test(key) && Number.isSafeInteger(value?.id) &&
      value.id>0 && value.id<=8640000000000000-86400000 && typeof value.wrongRetry==="boolean" &&
      Array.isArray(value.questions) && value.questions.length<=300 && value.questions.every(id=>byId.has(id));
  }));
}

function analyzeExamProgress(history, manual, today) {
  const records = [...history].sort((a,b)=>a.id-b.id);
  const seen = new Set();
  const daily = new Map();
  function day(date) {
    if (!daily.has(date)) daily.set(date,{newQuestions:new Set(),reviews:new Set(),newAnswers:new Map(),wrongAnswers:new Map(),attempts:new Map(),marked:new Set()});
    return daily.get(date);
  }
  for (const record of records) {
    const date=studyDate(record.id);
    if (date>today) continue;
    for (const item of record.items) {
      const id=item.id;
      if (!byId.has(id)) continue;
      day(date).attempts.set(id,item);
      if (!selected(item).length) continue;
      if (!isCorrect(item)) day(date).wrongAnswers.set(id,item);
      if (!seen.has(id)) {
        seen.add(id);
        const activity=day(date);
        activity.newQuestions.add(id);
        activity.newAnswers.set(id,item);
      }
    }
  }
  for (const key of Object.keys(manual)) {
    const date=key.slice(0,10);
    if (date>today) continue;
    const activity=daily.get(date);
    const id=key.slice(11);
    if (!activity?.attempts.has(id)) continue;
    activity.marked.add(id);
    if (activity.wrongAnswers.has(id)) activity.reviews.add(id);
  }
  const sorted=[...daily].sort(([a],[b])=>a.localeCompare(b));
  const accumulated=[];
  let count=0;
  for (const [date,activity] of sorted) {
    count+=activity.newQuestions.size;
    accumulated.push([date,count]);
  }
  const completedBefore = date => accumulated.findLast(([key])=>key<date)?.[1] ?? 0;
  function goal(date) {
    return averageNewQuestions(entries.length-completedBefore(date),date);
  }
  return {daily,goal,remaining:Math.max(0,entries.length-seen.size)};
}

function studyReviewButton(id) {
  const marked=Object.hasOwn(state.studyReviews,studyDate()+"_"+id);
  return '<button type="button" class="secondary" data-action="study-review" data-value="'+escapeText(id)+
    '" aria-pressed="'+marked+'">'+(marked?"✓ 今日已檢討":"標記已檢討")+'</button>';
}

function toggleStudyReviewForDate(id, date) {
  if (!byId.has(id) || !validStudyDate(date) || date>studyDate()) return false;
  const key=date+"_"+id;
  const marked=Object.hasOwn(state.studyReviews,key);
  if (marked) delete state.studyReviews[key];
  else state.studyReviews[key]=true;
  if (save()) return true;
  if (marked) state.studyReviews[key]=true;
  else delete state.studyReviews[key];
  return false;
}

function toggleStudyReview(id) {
  toggleStudyReviewForDate(id,studyDate());
  updateStudyReviewButtons();
}

function studyMarkButton(id, date) {
  const marked=isStudyMarked(id,date);
  return '<button type="button" class="secondary study-mark" data-action="study-mark" data-value="'+escapeText(id)+
    '" data-review-date="'+date+'" aria-pressed="'+marked+'">'+(marked?"✓ 已標記":"標記檢討完成")+'</button>';
}

function isStudyMarked(id,date) {
  return Object.hasOwn(state.studyReviews,date+"_"+id);
}

function studyMarkBadge(id,date) {
  return '<span class="review-status good" data-study-mark-badge="'+escapeText(id)+'" data-review-date="'+date+'"'+
    (isStudyMarked(id,date)?"":" hidden")+'>✓ 已標記</span>';
}

function reviewRatio(record) {
  const date=studyDate(record.id);
  return tally(record.items.filter(item=>isStudyMarked(item.id,date)).length)+" / "+tally(record.items.length);
}

function reviewRatioBadge(record) {
  return '<span class="record-review-ratio">已標記 <strong data-review-ratio="'+escapeText(recordKey(record))+'">'+reviewRatio(record)+'</strong></span>';
}

function toggleStudyQuestionMark(button) {
  const id=button.dataset.value;
  const marking=button.getAttribute("aria-pressed")==="false";
  const keepMarkedOpen=Boolean(main.querySelector(".study-marked-list[open]"));
  if (!toggleStudyReviewForDate(id,button.dataset.reviewDate)) {
    const status=main.querySelector("#study-mark-status");
    if (status) status.textContent="無法儲存標記，請再試一次。";
    return;
  }
  if (currentPage()==="result") {
    updateStudyReviewButtons();
    main.querySelector("#study-mark-status").textContent=marking ? "已標記檢討完成。" : "已取消標記。";
    return;
  }
  render();
  main.querySelector("#study-mark-status").textContent=marking ? "已標記檢討完成。" : "已取消標記。";
  const markedList=main.querySelector(".study-marked-list");
  if (markedList && keepMarkedOpen) markedList.open=true;
  const updated=[...main.querySelectorAll('.study-question-section [data-action="study-mark"]')].find(each=>each.dataset.value===id);
  if (updated && studyQuestionView!=="unmarked") {
    updated.closest("details.result-item").open=true;
    updated.focus({preventScroll:true});
  } else {
    main.querySelector('[data-action="study-list"][data-value="unmarked"][aria-pressed="true"]')?.focus();
  }
}

function updateStudyReviewButtons() {
  for (const button of main.querySelectorAll('[data-action="study-review"]')) {
    const marked=Object.hasOwn(state.studyReviews,studyDate()+"_"+button.dataset.value);
    button.setAttribute("aria-pressed",String(marked));
    button.textContent=marked?"✓ 今日已檢討":"標記已檢討";
  }
  for (const button of main.querySelectorAll('[data-action="study-mark"]')) {
    const marked=isStudyMarked(button.dataset.value,button.dataset.reviewDate);
    button.setAttribute("aria-pressed",String(marked));
    button.textContent=marked?"✓ 已標記":"標記檢討完成";
  }
  for (const badge of main.querySelectorAll("[data-study-mark-badge]")) {
    badge.hidden=!isStudyMarked(badge.dataset.studyMarkBadge,badge.dataset.reviewDate);
  }
  const records=new Map(state.history.map(record=>[recordKey(record),record]));
  for (const label of main.querySelectorAll("[data-review-ratio]")) {
    const record=records.get(label.dataset.reviewRatio);
    if (record) label.textContent=reviewRatio(record);
  }
}

function offsetCalendarMonth(month, delta) {
  const date=new Date(studyDateMs(month+"-01"));
  date.setUTCMonth(date.getUTCMonth()+delta);
  return date.toISOString().slice(0,7);
}

function navigateStudyMonth(delta) {
  studyMonth=offsetCalendarMonth(studyMonth,delta);
  const first=studyMonth+"-01";
  studySelectedDate=studyDate().startsWith(studyMonth) ? studyDate() : first;
}

function calendarDays(month, renderDay) {
  const firstWeekday=new Date(studyDateMs(month+"-01")).getUTCDay();
  const [year,number]=month.split("-").map(Number);
  const days=new Date(Date.UTC(year,number,0)).getUTCDate();
  const cells=["日","一","二","三","四","五","六"].map(label=>'<span class="study-weekday">'+label+'</span>');
  for (let i=0;i<firstWeekday;i++) cells.push('<span aria-hidden="true"></span>');
  for (let n=1;n<=days;n++) cells.push(renderDay(month+"-"+String(n).padStart(2,"0"),n));
  return cells.join("");
}

function studyCalendar(analysis,today) {
  const [year,month]=studyMonth.split("-").map(Number);
  const cells=calendarDays(studyMonth,(key,n)=>{
    const activity=analysis.daily.get(key);
    const fresh=activity?.newQuestions.size ?? 0;
    const reviews=activity?.reviews.size ?? 0;
    const wrong=activity?.wrongAnswers.size ?? 0;
    const target=analysis.goal(key);
    const complete=key<=today && target>0 && fresh>=target;
    const info=key<=today ? '<small>新 '+fresh+(target?"/"+target:"")+'</small><small class="study-wrong-ratio">錯 '+reviews+'/'+wrong+'</small>' : "";
    return '<button type="button" class="study-day '+(complete?"goal-done":fresh || wrong || activity?.marked.size?"has-study":"")+
      '" data-action="study-day" data-value="'+key+'" aria-pressed="'+(key===studySelectedDate)+'" '+
      (key===today?'aria-current="date" ':"")+'aria-label="'+key+', 新題 '+fresh+' 題，錯題已檢討 '+reviews+' 題，共 '+wrong+' 題'+
      (complete?"，已達標":"")+'"><span>'+n+(complete?' <b aria-hidden="true">✓</b>':"")+
      (state.studyNotes[key]?'<i class="study-note-dot" aria-hidden="true"></i>':"")+'</span>'+info+'</button>';
  });
  return '<section class="panel study-calendar"><div class="row"><h2>'+year+' 年 '+month+' 月</h2><div class="study-controls">'+
    '<button type="button" class="secondary" data-action="study-month" data-value="-1" aria-label="上個月">‹</button>'+
    '<button type="button" class="secondary" data-action="study-today">今天</button>'+
    '<button type="button" class="secondary" data-action="study-month" data-value="1" aria-label="下個月">›</button></div></div>'+
    '<div class="study-grid">'+cells+'</div>'+
    '<p class="muted study-legend">✓ 新題達標 · 新＝首次完成的新題 · 新題目標以當日開始時的剩餘題數計算 · 錯＝已標記檢討 / 當日答錯</p></section>';
}

function studyDayDetails(analysis,today) {
  const date=studySelectedDate;
  const activity=analysis.daily.get(date);
  const fresh=activity?.newQuestions.size ?? 0;
  const reviews=activity?.reviews.size ?? 0;
  const wrong=activity?.wrongAnswers.size ?? 0;
  const goal=analysis.goal(date);
  const complete=date<=today && goal>0 && fresh>=goal;
  const note=studyNotesDraft.get(date) ?? state.studyNotes[date] ?? "";
  return '<section class="panel study-detail" aria-labelledby="study-day-title"><h2 id="study-day-title">'+date+'</h2>'+
    '<p class="'+(complete?"good":"muted")+'">'+(complete?"✓ 已達每日目標":date>today?"尚未到這一天":goal?"尚未達標":"無新題配額")+'</p>'+
    '<dl class="study-stats"><div><dt>新題進度</dt><dd>'+tally(fresh)+(goal?" / "+tally(goal):"")+' 題</dd></div>'+
    '<div><dt>錯題檢討</dt><dd>'+tally(reviews)+' / '+tally(wrong)+' 題</dd></div></dl>'+
    '<div class="study-controls"><button type="button" class="secondary" data-action="study-list" data-value="new">查看新題</button>'+
    '<button type="button" class="secondary" data-action="study-list" data-value="reviews">查看錯題</button></div>'+
    '<form data-study-note="'+date+'" class="note-editor"><label class="field-label" for="study-note">當日備註</label>'+
    '<textarea id="study-note" rows="3" maxlength="20000" placeholder="記下今天檢討的重點">\n'+escapeText(note)+'</textarea>'+
    '<div class="row note-actions"><button type="submit" class="secondary">儲存備註</button>'+
    '<span class="muted" role="status"></span></div></form></section>';
}

function studyQuestionDetails(analysis) {
  const date=studySelectedDate;
  const activity=analysis.daily.get(date);
  const newQuestions=[...activity?.newQuestions ?? []];
  const reviews=[...activity?.reviews ?? []];
  const marked=[...activity?.marked ?? []];
  const unmarked=[...(activity?.attempts.keys() ?? [])].filter(id=>!activity.marked.has(id));
  const tabs=[
    ["new","新題",newQuestions,"這天還沒有首次作答並交卷的新題。"],
    ["reviews","已檢討錯題",reviews,"這天還沒有錯題檢討紀錄。"],
    ["unmarked","尚未標記題目",unmarked,"這天沒有待標記的題目。"]
  ];
  const current=tabs.find(([id])=>id===studyQuestionView) ?? tabs[0];
  const controls=tabs.map(([id,label,questions])=>chooseButton(label+" "+tally(questions.length),"study-list",id,id===current[0])).join("");
  const questionList=(questions,answers)=>'<div class="result-list">'+questions.map((id,index)=>{
    const item=answers?.get(id) ?? activity.attempts.get(id);
    const study={studyDate:date};
    return item ? review(item,index,study) : reviewQuestion(byId.get(id),index,false,study);
  }).join("")+'</div>';
  const questions=current[2];
  const answers=current[0]==="new" ? activity?.newAnswers : current[0]==="reviews" ? activity?.wrongAnswers : activity?.attempts;
  const showMarked=current[0]==="unmarked" && marked.length>0;
  return '<section class="study-question-section" aria-labelledby="study-question-title">'+
    '<div class="row study-question-header"><div><h2 id="study-question-title" tabindex="-1">當日題目紀錄</h2>'+
    '<p class="muted">'+date+'</p></div><div class="segments study-question-tabs" role="group" aria-label="題目紀錄篩選">'+controls+'</div></div>'+
    '<p id="study-mark-status" class="visually-hidden" role="status"></p>'+
    '<dl class="study-question-legend" aria-label="題目分類說明">'+
    '<div><dt>新題</dt><dd>當天第一次作答並交卷的題目。</dd></div>'+
    '<div><dt>已檢討錯題</dt><dd>當天答錯且已標記檢討完成的題目。</dd></div>'+
    '<div><dt>尚未標記題目</dt><dd>當天已交卷，還沒標記檢討完成的題目。</dd></div></dl>'+
    (questions.length || showMarked ? readingToolbar() : "")+
    (questions.length ? questionList(questions,answers) : '<p class="panel empty">'+current[3]+'</p>')+
    (showMarked ? '<details class="panel study-marked-list"><summary>已標記 '+tally(marked.length)+' 題</summary>'+
      questionList(marked,activity.attempts)+'</details>' : '')+
    '</section>';
}

function saveStudyNote(form) {
  const date=form.dataset.studyNote;
  if (!validStudyDate(date)) return;
  const previous=state.studyNotes[date];
  const note=form.querySelector("textarea").value;
  if (note.trim()) state.studyNotes[date]=note;
  else delete state.studyNotes[date];
  const saved=save();
  if (saved) {
    studyNotesDraft.delete(date);
    render();
    document.querySelector('[data-study-note] [type="submit"]')?.focus({preventScroll:true});
    document.querySelector('[data-study-note] [role="status"]').textContent="已儲存備註。";
  } else {
    if (previous!==undefined) state.studyNotes[date]=previous;
    else delete state.studyNotes[date];
    form.querySelector('[role="status"]').textContent="儲存未完成，請再試一次。";
  }
}

function examProgress() {
  const today=studyDate();
  studySelectedDate ||= today;
  studyMonth ||= studySelectedDate.slice(0,7);
  const days=remainingStudyDays(today);
  const analysis=analyzeExamProgress(state.history,state.studyReviews,today);
  const dailyGoal=averageNewQuestions(analysis.remaining,today);
  const tomorrow=studyDate(Date.now()+examDayMs);
  return title("練習中心","考試進度","")+
    '<section class="panel study-countdown"><div><h2>116 年（2027）律師一試</h2>'+
    '<p class="muted">預定考試 2027/08/07（六） · <a href="https://wwwc.moex.gov.tw/main/exam/wFrmExamDetail.aspx?c=116110" target="_blank" rel="noopener noreferrer">考選部期日計畫表</a></p></div>'+
    '<dl class="study-stats"><div><dt>距離考試</dt><dd><strong>'+tally(days)+'</strong> 天</dd></div>'+
    '<div><dt>剩餘新題</dt><dd>'+tally(analysis.remaining)+' 題</dd></div>'+
    '<div><dt>每日新題建議</dt><dd>'+tally(dailyGoal)+' 題</dd></div>'+
    '<div><dt>明日預估目標</dt><dd>'+tally(analysis.goal(tomorrow))+' 題</dd></div></dl>'+
    '<p class="muted study-legend">剩餘新題 ÷ 考前剩餘天數，無條件進位。今天算一天，考試當天不列入。明日預估以目前的剩餘題數計算。</p></section>'+
    '<div class="study-activity">'+studyCalendar(analysis,today)+studyDayDetails(analysis,today)+'</div>'+
    studyQuestionDetails(analysis)+
    '<p class="muted study-legend">依台灣時間的交卷日統計。同一題當天答錯多次只算一題，未作答不計入錯題。</p>';
}
