"use strict";

const hostedAnalysis = document.querySelector('meta[name="faheng-analysis"]')?.content === "enabled";
const lawDatabase = "https://law.moj.gov.tw/";
const lawArticle = (code, article)=> lawDatabase+"LawClass/LawSingle.aspx?PCode="+code+"&FLNO="+article;
const lawPage = code=> lawDatabase+"LawClass/LawAll.aspx?PCode="+code;
const trafficCase = {
  id:"ex-103-public-39",
  byOption:["237-2","237-1","237-7","237-4"]
};

function questionLawLinks(question, local = explanationNotes[question.id]) {
  const links = new Map();
  const add = (label,url)=>{if (url && !links.has(url)) links.set(url,label);};
  for (const [label,url] of question.links ?? []) add(label,url);
  for (const [name,code,articles] of local?.laws ?? []) {
    for (const article of articles) add(name+"第 "+article+" 條",lawArticle(code,article));
  }
  if (question.id===trafficCase.id) {
    for (const article of trafficCase.byOption) add("行政訴訟法第 "+article+" 條",lawArticle("A0030154",article));
  }
  // Match only exact named provisions with an existing official reference in the question bank.
  const text = [question.prompt,...question.choices.map(([option])=>option)].join(" ").normalize("NFKC").replace(/\s+/g,"");
  for (const [label,url,compactLabel] of bankLawRefs) {
    const at = text.indexOf(compactLabel);
    if (at>=0) add(label,url);
  }
  return links;
}

const bankLawRefs = Object.entries(pastBank.laws).map(([label,url])=>[label,url,label.normalize("NFKC").replace(/\s+/g,"")]);

function referenceLink(label,url) {
  return '<a href="'+escapeText(url)+'" target="_blank" rel="noopener noreferrer">'+escapeText(label)+'</a>';
}

function questionReferences(question, local, order) {
  const links = questionLawLinks(question,local);
  const refs = links.size
    ? '<ul class="law-link-list">'+[...links].map(([url,label])=>'<li>'+referenceLink(label,url)+'</li>').join("")+'</ul>'
    : '<p class="muted">本題的具體條號尚待核對。</p>';
  const subject = subjects.find(s=>s.id===question.subject);
  const reference = subject?.code ? referenceLink(subject.law,lawPage(subject.code))
    : question.subject==="marine" ? referenceLink("海商法",lawPage("K0070002"))
    : referenceLink("全國法規資料庫",lawDatabase);
  const traffic = question.id===trafficCase.id
    ? '<p>選項對照 · '+order.map((index,i)=>labels[i]+" "+referenceLink("第 "+trafficCase.byOption[index]+" 條",lawArticle("A0030154",trafficCase.byOption[index]))).join(" · ")+'</p>'+
      '<p class="muted">本題為民國 103 年試題，法院名稱請對照'+referenceLink("行政訴訟法沿革","https://law.moj.gov.tw/LawClass/LawHistory.aspx?pcode=A0030154")+'。</p>'
    : "";
  return '<div class="question-law-references"><h4>相關法條與參考</h4>'+refs+traffic+
    (links.size ? "" : '<p>科目參考 · '+reference+'</p>')+
    (question.year && links.size && !traffic ? '<p class="muted">連結開啟現行條文，歷屆題請留意考試當年的版本。</p>' : "")+'</div>';
}

function explanationRows(question, order, reasons) {
  const scoringException = question.year && question.rules.some(rule=>rule==="*" || rule==="+");
  return '<ol class="choice-reasons">'+order.map((index,position)=>{
    const marker = scoringException ? "" : question.year
      ? (question.rules.some(rule=>rule.includes(labels[index]))?"標準答案選項":"未列為答案")
      : index===question.answer?"正確答案選項":"未列為答案";
    return '<li><strong>'+labels[position]+(marker ? ' · '+marker : "")+'</strong><p>'+escapeText(reasons[index])+'</p></li>';
  }).join("")+'</ol>';
}

function extendedExplanation(question) {
  const primary = explanationSourceIds[question.id];
  const additional = supplementalExplanationIds[question.id];
  const destination = primary ? "https://examtw.com/q/bar-"+primary+"/"
    : additional ? "https://getlawpass.com/q/"+additional+"/" : "";
  return destination
    ? '<p class="extended-explanation"><a href="'+destination+'" target="_blank" rel="noopener noreferrer">延伸解析 ↗</a></p>'
    : "";
}

function reviewExplanation(question, order) {
  const local = question.year ? explanationNotes[question.id] : {options:question.choices.map(([,reason])=>reason)};
  const content = local
    ? (local.summary ? '<p>'+escapeText(local.summary)+'</p>' : "")+explanationRows(question,order,local.options)
    : hostedAnalysis ? '<button class="secondary" type="button" data-generate-explanation>產生逐選項詳解</button>'
      +'<p data-explanation-status role="status" class="muted"></p><div data-explanation-output></div>'
      : '<p class="muted">這題的站內詳解仍在整理。</p>';
  return '<section class="question-explanation" aria-label="逐選項詳解" data-explanation-id="'+escapeText(question.id)+
    '" data-explanation-order="'+order.join("")+'"><h3>逐選項詳解</h3>'+content+questionReferences(question,local,order)+extendedExplanation(question)+'</section>';
}

async function showHostedExplanation(section, button, question) {
  const status = section.querySelector("[data-explanation-status]");
  button.disabled=true;
  status.textContent="正在分析題目和各個選項…";
  try {
    const response = await fetch("/api/explanation/"+encodeURIComponent(question.id),{method:"POST"});
    const data = await response.json();
    if (!response.ok) {
      status.textContent = data.error==="pending" ? "此題正在產生詳解，請稍後再試。" : "目前無法產生詳解，請稍後再試。";
      return;
    }
    const order = Array.from(section.dataset.explanationOrder,Number);
    section.querySelector("[data-explanation-output]").innerHTML =
      '<p>'+escapeText(data.summary)+'</p>'+explanationRows(question,order,data.options);
    status.textContent="AI 解析";
    button.hidden=true;
  } catch {
    status.textContent="連線暫時中斷，請稍後再試。";
  } finally {
    button.disabled=false;
  }
}

document.addEventListener("click",event=>{
  const button = event.target.closest("[data-generate-explanation]");
  if (!button) return;
  const section = button.closest("[data-explanation-id]");
  const question = byId.get(section.dataset.explanationId);
  if (!question) return;
  showHostedExplanation(section,button,question);
});
