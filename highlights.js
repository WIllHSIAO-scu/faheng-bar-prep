"use strict";

const highlightColors = {yellow:"黃色",green:"綠色",rose:"粉紅色",blue:"藍色",orange:"橘色"};
const noteTextColors = {
  red:["紅色","#b42338"], blue:["藍色","#205cb0"], green:["綠色","#17644b"],
  orange:["橘色","#9e460a"], yellow:["黃色","#806000"], purple:["紫色","#6940a5"]
};
const formatToggle = {bold:"粗體",italic:"斜體",underline:"底線"};
const highlightPaint = {yellow:"#ffe275",green:"#a5e4a7",rose:"#f8adc6",blue:"#a0d8ff",orange:"#ffbd88"};
let highlightColor = "yellow";
let highlightingQuestion = "";
let highlightSelection = null;

function highlightText(question, part) {
  return part==="stem" ? question?.prompt : /^[0-4]$/.test(part) ? question?.choices[Number(part)]?.[0] : undefined;
}

function validHighlights(question, value) {
  const fields = {};
  if (!value || typeof value!=="object") return fields;
  for (const [part,ranges] of Object.entries(value)) {
    const text = highlightText(question,part);
    if (!text || !Array.isArray(ranges)) continue;
    const spans = ranges.filter(range=>Array.isArray(range) && range.length===3 &&
      Number.isInteger(range[0]) && Number.isInteger(range[1]) && range[0]>=0 && range[1]<=text.length &&
      range[1]>range[0] && Object.hasOwn(highlightColors,range[2]))
      .sort((a,b)=>a[0]-b[0]);
    let end = 0;
    const ordered = spans.filter(range=>{
      if (range[0]<end) return false;
      end=range[1];
      return true;
    });
    if (ordered.length) fields[part]=ordered;
  }
  return fields;
}

function formatControls() {
  const colors = [["default","預設文字色"],...Object.entries(noteTextColors).map(([id,[name]])=>[id,name])];
  return '<div class="text-format-controls" role="group" aria-label="文字格式">'+
    colors.map(([id,label])=>'<button type="button" class="text-ink ink-'+id+'" data-text-format="'+id+'" aria-label="'+label+'" title="'+label+'">A</button>').join("")+
    Object.entries(formatToggle).map(([id,label])=>'<button type="button" data-text-format="'+id+'" class="format-'+id+'" title="'+label+'">'+label+'</button>').join("")+
    '<button type="button" data-text-format="clear">清除全部格式</button></div>';
}

function validQuestionFormats(entries) {
  const result={};
  for (const [id,parts] of entries ?? []) {
    const question=byId.get(id);
    if (!question || !parts || typeof parts!=="object") continue;
    const valid={};
    for (const [part,styles] of Object.entries(parts)) {
      const length=highlightText(question,part)?.length;
      if (!length || !styles || typeof styles!=="object") continue;
      const clean={};
      for (const key of ["color",...Object.keys(formatToggle)]) {
        const spans=styles[key];
        if (!Array.isArray(spans)) continue;
        const ranges=[];
        for (const range of spans) {
          if (!Array.isArray(range) || range.length!==3) continue;
          const [start,end,value]=range;
          if (!Number.isInteger(start) || !Number.isInteger(end) || start<0 || start>=end || end>length ||
            (key==="color" ? !Object.hasOwn(noteTextColors,value) : value!==key)) continue;
          if (start>=(ranges.at(-1)?.[1] ?? 0)) ranges.push(range);
        }
        if (ranges.length) clean[key]=ranges;
      }
      if (Object.keys(clean).length) valid[part]=clean;
    }
    if (Object.keys(valid).length) result[id]=valid;
  }
  return result;
}

function highlightBody(question, part) {
  const text = highlightText(question,part);
  const ranges = state.highlights[question.id]?.[part] ?? [];
  const styles = state.questionFormats[question.id]?.[part] ?? {};
  const groups = [ranges,...Object.values(styles)];
  const bounds = [...new Set([0,text.length,...groups.flatMap(spans=>spans.flatMap(([start,end])=>[start,end]))])].sort((a,b)=>a-b);
  let output="";
  for (let i=0;i<bounds.length-1;i++) {
    const start=bounds[i], end=bounds[i+1];
    const value=escapeText(text.slice(start,end));
    const classes=Object.entries(styles).flatMap(([key,spans])=>{
      const span=spans.find(([left,right])=>left<=start && start<right);
      return span ? [key==="color" ? "ink-"+span[2] : "format-"+key] : [];
    });
    const segment=classes.length ? '<span class="'+classes.join(" ")+'">'+value+'</span>' : value;
    const mark=ranges.find(([left,right])=>left<=start && start<right);
    output+=mark ? '<mark data-start="'+mark[0]+'" data-end="'+mark[1]+'" class="highlight-'+mark[2]+'">'+segment+'</mark>' : segment;
  }
  return output;
}

function highlightAttributes(question, part) {
  return ' data-highlight-question="'+escapeText(question.id)+'" data-highlight-part="'+part+'"';
}

function highlightButton(question) {
  const pressed = highlightingQuestion===question.id;
  return '<button type="button" class="secondary highlight-toggle" data-action="highlighter" data-value="'+escapeText(question.id)+
    '" aria-pressed="'+pressed+'">螢光筆</button>';
}

function toggleHighlighter(id) {
  highlightingQuestion=highlightingQuestion===id ? "" : id;
  highlightSelection=null;
  updateHighlighter();
}

function updateHighlighter() {
  for (const button of main.querySelectorAll('[data-action="highlighter"]')) {
    button.setAttribute("aria-pressed",String(button.dataset.value===highlightingQuestion));
  }
  const target = highlightingQuestion && main.querySelector('[data-action="highlighter"][data-value="'+highlightingQuestion+'"]');
  const active = Boolean(target && !target.closest("details:not([open])"));
  main.classList.toggle("is-highlighting",active);
  const tools = document.querySelector("#highlight-tools");
  if (!tools) return;
  tools.hidden=!active;
  if (!active) highlightSelection=null;
  const hint=tools.querySelector("[data-highlight-hint]");
  hint.textContent=highlightSelection ? "已選取文字" : "長按或拖曳選取文字";
  for (const button of tools.querySelectorAll("[data-highlight-operation],[data-text-format]")) {
    button.disabled=!highlightSelection;
  }
}

function highlightedSelection() {
  if (!highlightingQuestion) return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount!==1) return;
  const range=selection.getRangeAt(0);
  const fieldFor = node => (node.nodeType===1 ? node : node.parentElement)?.closest("[data-highlight-part]");
  const field=fieldFor(range.startContainer);
  if (!field || field!==fieldFor(range.endContainer) || field.dataset.highlightQuestion!==highlightingQuestion) {
    highlightSelection=null;
    updateHighlighter();
    return;
  }
  const before=document.createRange();
  before.selectNodeContents(field);
  before.setEnd(range.startContainer,range.startOffset);
  const start=before.toString().length;
  const end=start+range.toString().length;
  if (end<=start) return;
  highlightSelection={question:highlightingQuestion,part:field.dataset.highlightPart,start,end};
  updateHighlighter();
}

function modifyHighlights(ranges, start, end, color) {
  const next=[];
  for (const [a,b,existing] of ranges) {
    if (a>=end || b<=start) next.push([a,b,existing]);
    else {
      if (a<start) next.push([a,start,existing]);
      if (b>end) next.push([end,b,existing]);
    }
  }
  if (color) next.push([start,end,color]);
  next.sort((a,b)=>a[0]-b[0]);
  const merged=[];
  for (const span of next) {
    const prior=merged.at(-1);
    if (prior && prior[1]===span[0] && prior[2]===span[2]) prior[1]=span[1];
    else merged.push(span);
  }
  return merged;
}

function refreshHighlights(id) {
  for (const field of main.querySelectorAll("[data-highlight-part]")) {
    if (id && id!==field.dataset.highlightQuestion) continue;
    const question=byId.get(field.dataset.highlightQuestion);
    if (!question) continue;
    const html=highlightBody(question,field.dataset.highlightPart);
    if (field.innerHTML!==html) field.innerHTML=html;
  }
}

function applyHighlightOperation(paint) {
  if (!highlightSelection) return;
  const {question,part,start,end} = highlightSelection;
  const previous=state.highlights[question];
  const fields={...previous};
  const ranges=modifyHighlights(fields[part] ?? [],start,end,paint ? highlightColor : "");
  if (ranges.length) fields[part]=ranges;
  else delete fields[part];
  if (Object.keys(fields).length) state.highlights[question]=fields;
  else delete state.highlights[question];
  if (!save()) {
    if (previous) state.highlights[question]=previous;
    else delete state.highlights[question];
    document.querySelector("#highlight-status").textContent="儲存未完成，請再試一次。";
    return;
  }
  highlightSelection=null;
  window.getSelection()?.removeAllRanges();
  refreshHighlights(question);
  updateHighlighter();
  document.querySelector("#highlight-status").textContent=paint ? "已畫重點。" : "已擦除選取範圍。";
}

function applyQuestionFormat(operation) {
  if (!highlightSelection) return;
  const {question,part,start,end}=highlightSelection;
  const previous=state.questionFormats[question];
  const previousHighlights=state.highlights[question];
  const parts={...previous};
  const styles={...parts[part]};
  const keys=operation==="clear" ? ["color",...Object.keys(formatToggle)]
    : Object.hasOwn(formatToggle,operation) ? [operation] : ["color"];
  for (const key of keys) {
    const spans=styles[key] ?? [];
    const remove=operation==="clear" || operation==="default" ||
      (key!=="color" && spans.some(([left,right])=>left<=start && right>=end));
    const next=modifyHighlights(spans,start,end,remove ? "" : operation);
    if (next.length) styles[key]=next;
    else delete styles[key];
  }
  if (Object.keys(styles).length) parts[part]=styles;
  else delete parts[part];
  if (Object.keys(parts).length) state.questionFormats[question]=parts;
  else delete state.questionFormats[question];
  if (operation==="clear" && previousHighlights) {
    const fields={...previousHighlights};
    const spans=modifyHighlights(fields[part] ?? [],start,end,"");
    if (spans.length) fields[part]=spans;
    else delete fields[part];
    if (Object.keys(fields).length) state.highlights[question]=fields;
    else delete state.highlights[question];
  }
  if (!save()) {
    if (previous) state.questionFormats[question]=previous;
    else delete state.questionFormats[question];
    if (previousHighlights) state.highlights[question]=previousHighlights;
    document.querySelector("#highlight-status").textContent="儲存未完成，請再試一次。";
    return;
  }
  highlightSelection=null;
  window.getSelection()?.removeAllRanges();
  refreshHighlights(question);
  updateHighlighter();
  document.querySelector("#highlight-status").textContent="已更新選取文字的格式。";
}

function startHighlighter() {
  const tools=document.querySelector("#highlight-tools");
  if (!tools) return;
  tools.querySelector("[data-question-format]")?.insertAdjacentHTML("beforeend",formatControls());
  document.addEventListener("selectionchange",highlightedSelection);
  main.addEventListener("toggle",()=>{if (highlightingQuestion) updateHighlighter();},true);
  tools.addEventListener("pointerdown",event=>{
    if (event.target.closest("button")) event.preventDefault();
  });
  tools.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if (!button) return;
    const {highlightColor:color,highlightOperation:operation,textFormat}=button.dataset;
    if (Object.hasOwn(highlightColors,color)) {
      highlightColor=color;
      for (const choice of tools.querySelectorAll("[data-highlight-color]")) {
        choice.setAttribute("aria-pressed",String(choice===button));
      }
    } else if (textFormat) applyQuestionFormat(textFormat);
    else if (operation) applyHighlightOperation(operation==="paint");
    else toggleHighlighter(highlightingQuestion);
  });
  main.addEventListener("click",event=>{
    const mark=event.target.closest("mark[data-start]");
    const field=mark?.closest("[data-highlight-part]");
    if (!field || field.dataset.highlightQuestion!==highlightingQuestion) return;
    if (window.getSelection()?.isCollapsed===false) return;
    highlightSelection={question:highlightingQuestion,part:field.dataset.highlightPart,
      start:Number(mark.dataset.start),end:Number(mark.dataset.end)};
    updateHighlighter();
  });
}
