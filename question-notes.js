"use strict";

const questionNoteDrafts = new Map();
let openNote;
const richNoteLimit=65000;
const migratedLegacyNote="00000000-0000-4000-8000-000000000000";
let noteFormatSelection;

function noteColorKey(value, palette) {
  const rgb=value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
  const hex=rgb ? "#"+rgb.slice(1).map(n=>Number(n).toString(16).padStart(2,"0")).join("") : value.toLowerCase();
  return Object.keys(palette).find(key=>palette[key]===hex);
}

function cleanNoteHtml(html) {
  const template=document.createElement("template");
  template.innerHTML=html;
  const inks=Object.fromEntries(Object.entries(noteTextColors).map(([id,[,color]])=>[id,color]));
  function clean(node) {
    if (node.nodeType===3) return escapeText(node.textContent);
    if (node.nodeType!==1) return "";
    const tag=node.localName;
    if (["script","style","template","iframe","object","svg","math"].includes(tag)) return "";
    if (tag==="br") return "<br>";
    let content=[...node.childNodes].map(clean).join("");
    const style=node.style;
    if (tag==="b" || tag==="strong" || /^(bold|[6-9]00)$/.test(style?.fontWeight)) content="<b>"+content+"</b>";
    if (tag==="i" || tag==="em" || style?.fontStyle==="italic") content="<i>"+content+"</i>";
    if (tag==="u" || style?.textDecorationLine?.split(" ").includes("underline")) content="<u>"+content+"</u>";
    const ink=noteColorKey(style?.color || node.getAttribute("color") || "",inks);
    const paint=noteColorKey(style?.backgroundColor || "",highlightPaint);
    if (ink || paint) {
      const rules=(ink ? "color:"+inks[ink]+";" : "")+(paint ? "background-color:"+highlightPaint[paint]+";" : "");
      content='<span'+(ink ? ' data-note-ink="'+ink+'"' : "")+(paint ? ' data-note-paint="'+paint+'"' : "")+
        ' style="'+rules+'">'+content+'</span>';
    }
    return tag==="div" || tag==="p" ? "<div>"+content+"</div>" : content;
  }
  return [...template.content.childNodes].map(clean).join("");
}

function noteFieldHtml(field) {
  return typeof field.html==="string" && field.html.length<=richNoteLimit ? cleanNoteHtml(field.html) : escapeText(field.text);
}

function noteToolbar() {
  return '<div class="note-format-toolbar"><div class="note-highlight-controls" role="group" aria-label="筆記螢光色盤">'+
    Object.entries(highlightColors).map(([id,label])=>'<button type="button" class="highlight-'+id+
      '" data-note-paint="'+id+'" aria-label="螢光'+label+'" title="螢光'+label+'"></button>').join("")+'</div>'+formatControls()+'</div>';
}

function formatNoteButton(button) {
  const region=button.closest(".question-note-field") ?? button.closest("[data-note-reader-editor]");
  const editor=region?.querySelector("[data-rich-note-editor]");
  if (!editor) return;
  const selection=window.getSelection();
  const range=selection?.rangeCount ? selection.getRangeAt(0) : null;
  const chosen=range && !range.collapsed && editor.contains(range.commonAncestorContainer) ? range :
    noteFormatSelection?.editor===editor ? noteFormatSelection.range : null;
  if (!chosen) {
    region.querySelector("[data-note-format-status]").textContent="請先選取要套用格式的文字。";
    return;
  }
  editor.focus({preventScroll:true});
  selection.removeAllRanges();
  selection.addRange(chosen);
  const {notePaint,textFormat}=button.dataset;
  if (notePaint) {
    const color=highlightPaint[notePaint];
    if (!document.execCommand("hiliteColor",false,color)) document.execCommand("backColor",false,color);
  }
  else if (textFormat==="clear") document.execCommand("removeFormat");
  else if (Object.hasOwn(formatToggle,textFormat)) document.execCommand(textFormat);
  else document.execCommand("foreColor",false,textFormat==="default" ? getComputedStyle(editor).color : noteTextColors[textFormat][1]);
  if (editor.dataset.noteField) editQuestionNoteField(editor);
  region.querySelector("[data-note-format-status]").textContent="已套用文字格式，儲存筆記後會保留。";
}

function setupNoteFormatEvents(container) {
  const selector="button[data-note-paint],button[data-text-format]";
  container.addEventListener("pointerdown",event=>{
    if (event.target.closest(selector)) event.preventDefault();
  });
  container.addEventListener("click",event=>{
    const button=event.target.closest(selector);
    if (button) formatNoteButton(button);
  });
  container.addEventListener("paste",event=>{
    if (!event.target.closest("[data-rich-note-editor]")) return;
    event.preventDefault();
    document.execCommand("insertText",false,event.clipboardData.getData("text/plain"));
  });
  container.addEventListener("drop",event=>{
    if (event.target.closest("[data-rich-note-editor]")) event.preventDefault();
  });
}

const noteTextLimit = 20000;
const noteTitleLimit = 80;

function sanitizeQuestionNoteTitles(entries) {
  return Object.fromEntries([...entries ?? []].filter(([id,title])=>
    byId.has(id) && typeof title==="string" && title.length<=noteTitleLimit && title.trim()));
}

const noteFieldId = /^[0-9a-f-]{36}$/;

function validNoteField(id, field) {
  return noteFieldId.test(id) && field && typeof field.text==="string" && field.text.length<=noteTextLimit &&
    Number.isSafeInteger(field.createdAt) && field.createdAt>0;
}

function restoreQuestionNoteFields(groups) {
  return Object.fromEntries(Object.entries(groups ?? {}).filter(([question])=>byId.has(question)).map(([question,fields])=>[
    question,Object.fromEntries(Object.entries(fields ?? {}).filter(([id,field])=>validNoteField(id,field)))
  ]).filter(([,fields])=>Object.keys(fields).length));
}

function flattenQuestionNoteFields(groups) {
  return new Map(Object.entries(groups).flatMap(([question,fields])=>
    Object.entries(fields).map(([id,field])=>[question+"_"+id,field])
  ));
}

function loadQuestionNoteFields(entries) {
  const groups = {};
  for (const [key,field] of entries ?? []) {
    const separator = key.lastIndexOf("_");
    const question = key.slice(0,separator);
    const id = key.slice(separator+1);
    if (separator<0 || !byId.has(question) || !validNoteField(id,field)) continue;
    (groups[question] ??= {})[id]=field;
  }
  return groups;
}

function editableNoteFields(question) {
  const fields = new Map(Object.entries(state.noteFields[question] ?? {}));
  if (Object.hasOwn(state.notes,question)) {
    fields.set("legacy",{text:state.notes[question],createdAt:0});
  }
  for (const [id,field] of questionNoteDrafts.get(question) ?? []) fields.set(id,field);
  return [...fields].sort(([a,x],[b,y])=>x.createdAt-y.createdAt || a.localeCompare(b));
}

function loadNoteOrder(entries) {
  return Object.fromEntries([...entries ?? []].filter(([question,keys])=>
    byId.has(question) && Array.isArray(keys) && keys.every(key=>typeof key==="string" &&
      (key==="note:legacy" || /^(note|link):[0-9a-f-]{36}$/.test(key)))
  ).map(([question,keys])=>[question,[...new Set(keys)]]));
}

function orderedNoteBlocks(question) {
  const blocks=new Map();
  for (const [id,link] of Object.entries(state.noteLinks[question] ?? {})) blocks.set("link:"+id,{id,link});
  for (const [id,field] of editableNoteFields(question)) blocks.set("note:"+id,{id,field});
  const keys=new Set([...(state.noteOrder[question] ?? []),...blocks.keys()]);
  return [...keys].filter(key=>blocks.has(key)).map(key=>[key,blocks.get(key)]);
}

function noteMoveHandle(label) {
  return '<button type="button" class="secondary note-drag-handle" data-note-drag aria-label="移動'+escapeText(label)+
    '" title="拖曳排序，或用方向鍵移動"><span aria-hidden="true">⠿</span></button>';
}

function noteBlocksMarkup(question) {
  let noteCount=0;
  const blocks=orderedNoteBlocks(question);
  return blocks.length ? blocks.map(([key,{id,field,link}])=>{
    if (link) {
      const label=link.label || link.url;
      return '<div class="note-link-block" data-note-block="'+key+'">'+noteMoveHandle("連結")+
        '<a href="'+escapeText(link.url)+'" target="_blank" rel="noopener noreferrer">'+escapeText(label)+' ↗</a>'+
        '<button type="button" class="secondary" data-action="remove-note-link" data-value="'+id+
        '" aria-label="移除連結 '+escapeText(label)+'">移除</button></div>';
    }
    const label="筆記 "+(++noteCount);
    return '<div class="question-note-field" data-note-block="'+key+'"><div class="row note-field-tools">'+
      '<div class="note-block-label">'+noteMoveHandle(label)+'<span class="field-label">'+label+'</span></div>'+
      '<div class="note-field-buttons"><button type="button" class="secondary expand-note" data-action="expand-note" data-value="'+id+
      '" aria-label="展開編輯'+label+'">展開</button>'+
      '<button type="button" class="danger-outline" data-action="delete-note-field" data-value="'+id+
      '" aria-label="刪除'+label+'">刪除欄位</button></div></div>'+
      '<div class="rich-note-input note-preview">'+(field.text.trim() ? noteFieldHtml(field) : '<span class="muted">這段筆記尚無內容。</span>')+'</div></div>';
  }).join("") : '<p class="muted">還沒有筆記或連結。</p>';
}

function noteEditorContents(question) {
  return '<h3>題目筆記</h3><div class="note-blocks">'+noteBlocksMarkup(question)+'</div>'+
    '<div class="row note-actions"><div class="note-header-actions"><button type="submit" class="secondary">儲存筆記</button>'+
    '<button type="button" class="secondary" data-action="add-note-link">＋ 新增連結</button>'+
    '<button type="button" class="secondary" data-action="add-note-field">＋ 新增筆記欄位</button></div>'+
    '<span class="muted" role="status"></span></div>';
}

function openQuestionNoteReader(button) {
  openNoteField(button.closest("form").dataset.noteId,button.dataset.value);
}

function openNoteField(question,id,newField) {
  if (noteReader.open) return;
  const fields=orderedNoteBlocks(question).flatMap(([,block])=>block.field ? [block] : []);
  const index=newField ? fields.length : fields.findIndex(block=>block.id===id);
  if (index<0) return;
  const editor=noteReader.querySelector("[data-rich-note-editor]");
  noteReader.querySelector("h2").textContent="題目筆記 · "+(index+1);
  editor.innerHTML=noteFieldHtml(newField ?? fields[index].field);
  noteReader.querySelector("[data-note-save-status]").textContent="";
  noteReader.querySelector("[data-note-format-status]").textContent="";
  noteFormatSelection=undefined;
  openNote={question,id,newField,savedHtml:editor.innerHTML,hadDraft:questionNoteDrafts.get(question)?.has(id) ?? false};
  noteReader.showModal();
  noteReader.scrollTop=0;
  editor.focus({preventScroll:true});
}

const noteReader=document.querySelector("#question-note-reader");
const confirmNoteClose=document.querySelector("#confirm-note-close");

function saveOpenQuestionNote() {
  if (!openNote) return false;
  const {question,id}=openNote;
  const previous=openNote.newField ?? editableNoteFields(question).find(([fieldId])=>fieldId===id)?.[1];
  const status=noteReader.querySelector("[data-note-save-status]");
  if (!previous) {
    status.textContent="此筆記欄位已不存在。";
    return false;
  }
  const editor=noteReader.querySelector("[data-rich-note-editor]");
  const field=readRichNote(editor,previous);
  if (!noteFits(field)) {
    status.textContent="筆記太長，請分成兩段再儲存。";
    return false;
  }
  const saved=persistQuestionNoteChange(question,fields=>storeNoteField(fields,question,id,field));
  if (!saved) {
    status.textContent="儲存未完成，請再試一次。";
    return false;
  }
  const drafts=questionNoteDrafts.get(question);
  drafts?.delete(id);
  if (drafts?.size===0) questionNoteDrafts.delete(question);
  const migrated=id==="legacy" && field.html!==undefined;
  refreshNoteBlocks(question);
  openNote={question,id:migrated ? migratedLegacyNote : id,savedHtml:editor.innerHTML,hadDraft:false};
  status.textContent="已儲存這段筆記。";
  return true;
}

function requestNoteReaderClose() {
  const editor=noteReader.querySelector("[data-rich-note-editor]");
  if (openNote && (openNote.hadDraft || editor.innerHTML!==openNote.savedHtml)) {
    if (!confirmNoteClose.open) confirmNoteClose.showModal();
  } else {
    noteReader.close();
  }
}

noteReader.querySelector("[data-note-reader-editor]").addEventListener("submit",event=>{
  event.preventDefault();
  saveOpenQuestionNote();
});
noteReader.querySelector("[data-close-note-reader]").addEventListener("click",requestNoteReaderClose);
noteReader.addEventListener("cancel",event=>{
  event.preventDefault();
  requestNoteReaderClose();
});
confirmNoteClose.querySelector("[data-discard-note-close]").addEventListener("click",()=>{
  confirmNoteClose.close();
  noteReader.close();
});
confirmNoteClose.querySelector("[data-save-note-close]").addEventListener("click",()=>{
  if (saveOpenQuestionNote()) {
    confirmNoteClose.close();
    noteReader.close();
  } else {
    confirmNoteClose.close();
    noteReader.querySelector("[data-rich-note-editor]").focus();
  }
});
noteReader.addEventListener("close",()=>{openNote=undefined; noteFormatSelection=undefined;});

function startNoteFormatting() {
  noteReader.querySelector("[data-note-reader-toolbar]").innerHTML=noteToolbar();
  setupNoteFormatEvents(main);
  setupNoteFormatEvents(noteReader);
  document.addEventListener("selectionchange",()=>{
    const selection=window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range=selection.getRangeAt(0);
    const node=range.commonAncestorContainer;
    const editor=(node.nodeType===1 ? node : node.parentElement)?.closest("[data-rich-note-editor]");
    noteFormatSelection=editor ? {editor,range:range.cloneRange()} : undefined;
  });
}


function noteEditor(question) {
  return '<form class="note-editor" data-note-id="'+escapeText(question)+'" aria-label="題目筆記">'+
    noteEditorContents(question)+'</form>';
}

function setQuestionNoteDraft(question, id, field) {
  if (!questionNoteDrafts.has(question)) questionNoteDrafts.set(question,new Map());
  questionNoteDrafts.get(question).set(id,field);
}

function addQuestionNoteField(form) {
  const question=form.dataset.noteId;
  const id=crypto.randomUUID();
  openNoteField(question,id,{text:"",createdAt:Date.now()});
}

function editQuestionNoteField(input) {
  const question=input.closest("form").dataset.noteId;
  const id=input.dataset.noteField;
  const previous=questionNoteDrafts.get(question)?.get(id) ?? (id==="legacy"
    ? {text:state.notes[question],createdAt:0}
    : state.noteFields[question]?.[id]);
  if (!previous) return;
  setQuestionNoteDraft(question,id,readRichNote(input,previous));
}

function readRichNote(editor, previous) {
  const text=editor.innerText;
  const html=cleanNoteHtml(editor.innerHTML);
  return {createdAt:previous.createdAt,text,...(html.includes("<") ? {html} : {})};
}

function noteFits(field) {
  return field.text.length<=noteTextLimit && (field.html?.length ?? 0)<=richNoteLimit &&
    JSON.stringify(field).length<=120000;
}

function storeNoteField(fields,question,id,field) {
  if (id!=="legacy") {
    fields[id]=field;
  } else if (field.html===undefined) {
    state.notes[question]=field.text;
  } else {
    delete state.notes[question];
    fields[migratedLegacyNote]={...field,createdAt:1};
    if (state.noteOrder[question]) state.noteOrder[question]=state.noteOrder[question].map(
      key=>key==="note:legacy" ? "note:"+migratedLegacyNote : key
    );
  }
}

function persistQuestionNoteChange(question, update) {
  const previousFields=state.noteFields[question];
  const previousLegacy=state.notes[question];
  const previousOrder=state.noteOrder[question];
  const fields={...previousFields};
  update(fields);
  if (Object.keys(fields).length) state.noteFields[question]=fields;
  else delete state.noteFields[question];
  if (save()) return true;
  if (previousFields) state.noteFields[question]=previousFields;
  else delete state.noteFields[question];
  if (previousLegacy!==undefined) state.notes[question]=previousLegacy;
  else delete state.notes[question];
  if (previousOrder) state.noteOrder[question]=previousOrder;
  else delete state.noteOrder[question];
  try { localStorage.setItem(storageKey,JSON.stringify(state)); } catch {}
  return false;
}

function saveQuestionNoteFields(form) {
  const question=form.dataset.noteId;
  const drafts=questionNoteDrafts.get(question);
  if (drafts && [...drafts.values()].some(field=>!noteFits(field))) {
    form.querySelector(".note-actions [role=status]").textContent="筆記太長，請分成兩段再儲存。";
    return;
  }
  const migrated=drafts?.get("legacy")?.html!==undefined;
  const saved=!drafts?.size || persistQuestionNoteChange(question,fields=>{
    for (const [id,field] of drafts) storeNoteField(fields,question,id,field);
  });
  if (saved) {
    questionNoteDrafts.delete(question);
    if (migrated) form.innerHTML=noteEditorContents(question);
  }
  form.querySelector(".note-actions [role=status]").textContent=saved ? "已儲存全部筆記。" : "儲存未完成，請再試一次。";
}

function deleteQuestionNoteField(form, id) {
  const question=form.dataset.noteId;
  const saved=id==="legacy" ? Object.hasOwn(state.notes,question) : Boolean(state.noteFields[question]?.[id]);
  const drafts=questionNoteDrafts.get(question);
  const fieldText = drafts?.get(id)?.text ?? (id==="legacy" ? state.notes[question] : state.noteFields[question]?.[id]?.text);
  if (fieldText?.trim() && !window.confirm("要刪除這段筆記嗎？")) return;
  if (saved && !persistQuestionNoteChange(question,fields=>{
    if (id==="legacy") delete state.notes[question];
    else delete fields[id];
  })) {
    form.querySelector(".note-actions [role=status]").textContent="刪除未完成，請再試一次。";
    return;
  }
  drafts?.delete(id);
  if (drafts?.size===0) questionNoteDrafts.delete(question);
  form.innerHTML=noteEditorContents(question);
  form.querySelector('[data-action="add-note-field"]')?.focus({preventScroll:true});
  form.querySelector(".note-actions [role=status]").textContent="已刪除筆記欄位。";
}

function refreshQuestionNoteEditors(previousLegacy, previousFields) {
  for (const form of main.querySelectorAll("[data-note-id]")) {
    const id=form.dataset.noteId;
    if (form.contains(document.activeElement)) continue;
    if (previousLegacy[id]!==state.notes[id] ||
        JSON.stringify(previousFields[id])!==JSON.stringify(state.noteFields[id])) {
      form.querySelector(".note-blocks").innerHTML=noteBlocksMarkup(id);
    }
  }
}

function validNoteUrl(input) {
  if (typeof input!=="string" || input.length>2000) return "";
  try {
    const url=new URL(input.trim());
    return (url.protocol==="https:" || url.protocol==="http:") && url.href.length<=2000 ? url.href : "";
  } catch {
    return "";
  }
}

function loadNoteLinks(entries) {
  const groups={};
  for (const [key,link] of entries ?? []) {
    const separator=key.lastIndexOf("_");
    const question=key.slice(0,separator), id=key.slice(separator+1);
    if (separator<0 || !byId.has(question) || !noteFieldId.test(id)) continue;
    const url=validNoteUrl(link?.url);
    if (!url || typeof link.label!=="string" || link.label.length>100) continue;
    (groups[question] ??= {})[id]={url,label:link.label};
  }
  return groups;
}

function flattenNoteLinks(groups) {
  return new Map(Object.entries(groups).flatMap(([question,links])=>
    Object.entries(links ?? {}).map(([id,link])=>[question+"_"+id,link])
  ));
}

function changeNoteLinks(question,id,link) {
  const previous=state.noteLinks[question];
  const previousOrder=state.noteOrder[question];
  const key="link:"+id;
  const order=orderedNoteBlocks(question).map(([blockKey])=>blockKey).filter(blockKey=>blockKey!==key);
  if (link) order.push(key);
  state.noteOrder[question]=order;
  const next={...previous};
  if (link) next[id]=link;
  else delete next[id];
  if (Object.keys(next).length) state.noteLinks[question]=next;
  else delete state.noteLinks[question];
  if (save()) return true;
  if (previous) state.noteLinks[question]=previous;
  else delete state.noteLinks[question];
  if (previousOrder) state.noteOrder[question]=previousOrder;
  else delete state.noteOrder[question];
  return false;
}

function refreshNoteBlocks(question) {
  for (const form of main.querySelectorAll("[data-note-id]")) {
    if (form.dataset.noteId===question) form.querySelector(".note-blocks").innerHTML=noteBlocksMarkup(question);
  }
}

function openNoteLink(form) {
  const dialog=document.querySelector("#note-link-dialog");
  const editor=dialog.querySelector("[data-note-link-form]");
  editor.reset();
  dialog.dataset.question=form.dataset.noteId;
  dialog.querySelector("[role=status]").textContent="";
  dialog.showModal();
}

function saveNoteLink(form) {
  const dialog=form.closest("dialog");
  const question=dialog.dataset.question;
  const status=dialog.querySelector("[role=status]");
  const url=validNoteUrl(form.elements.url.value);
  if (!byId.has(question) || !url) {
    status.textContent="請輸入有效的 http 或 https 網址。";
    return;
  }
  const label=form.elements.label.value.trim().slice(0,100);
  if (!changeNoteLinks(question,crypto.randomUUID(),{url,label})) {
    status.textContent="連結儲存未完成，請再試一次。";
    return;
  }
  refreshNoteBlocks(question);
  dialog.close();
}

function removeNoteLink(form,id) {
  const question=form.dataset.noteId;
  if (!Object.hasOwn(state.noteLinks[question] ?? {},id)) return;
  if (!changeNoteLinks(question,id,null)) {
    form.querySelector(".note-actions [role=status]").textContent="未能移除連結，請再試一次。";
    return;
  }
  refreshNoteBlocks(question);
  form.querySelector('[data-action="add-note-link"]').focus();
  form.querySelector(".note-actions [role=status]").textContent="已移除連結。";
}

function saveNoteOrder(form,keys,movedKey) {
  const question=form.dataset.noteId;
  const previous=state.noteOrder[question];
  state.noteOrder[question]=keys;
  const saved=save();
  if (saved) {
    refreshNoteBlocks(question);
    const block=[...form.querySelectorAll("[data-note-block]")].find(row=>row.dataset.noteBlock===movedKey);
    block?.querySelector("[data-note-drag]").focus({preventScroll:true});
  } else {
    if (previous) state.noteOrder[question]=previous;
    else delete state.noteOrder[question];
  }
  form.querySelector(".note-actions [role=status]").textContent=saved
    ? "已儲存區塊順序。" : "順序儲存未完成，請再試一次。";
}

function startNoteDrag() {
  let drag;

  function position() {
    if (!drag?.moved || !drag.list.isConnected) return;
    drag.target?.classList.remove("note-drop-before","note-drop-after");
    const bounds=drag.list.getBoundingClientRect();
    const speed=drag.y<60 && bounds.top<0 ? -12 : drag.y>window.innerHeight-60 && bounds.bottom>window.innerHeight ? 12 : 0;
    if (speed) window.scrollBy(0,speed);
    const others=drag.blocks.filter(row=>row!==drag.source);
    drag.index=others.findIndex(row=>{
      const rect=row.getBoundingClientRect();
      return drag.y<rect.top+rect.height/2;
    });
    if (drag.index<0) drag.index=others.length;
    drag.target=others[drag.index] ?? others.at(-1);
    drag.target.classList.add(drag.index===others.length ? "note-drop-after" : "note-drop-before");
    drag.frame=requestAnimationFrame(position);
  }

  main.addEventListener("pointerdown",event=>{
    const handle=event.target.closest("[data-note-drag]");
    if (!handle || event.button!==0 || drag) return;
    const list=handle.closest(".note-blocks");
    const blocks=[...list.querySelectorAll("[data-note-block]")];
    if (blocks.length<2) return;
    drag={list,blocks,source:handle.closest("[data-note-block]"),pointer:event.pointerId,startY:event.clientY};
    list.setPointerCapture(event.pointerId);
  });
  main.addEventListener("pointermove",event=>{
    if (!drag || event.pointerId!==drag.pointer) return;
    drag.y=event.clientY;
    if (!drag.moved && Math.abs(drag.y-drag.startY)>=5) {
      drag.moved=true;
      drag.source.classList.add("note-dragging");
      position();
    }
  });

  function end(event,commit) {
    if (!drag || event.pointerId!==drag.pointer) return;
    const {list,blocks,source,target,index,frame,moved}=drag;
    drag=undefined;
    cancelAnimationFrame(frame);
    target?.classList.remove("note-drop-before","note-drop-after");
    source.classList.remove("note-dragging");
    if (!commit || !moved || !source.isConnected || index===undefined || index===blocks.indexOf(source)) return;
    const keys=blocks.filter(row=>row!==source).map(row=>row.dataset.noteBlock);
    keys.splice(index,0,source.dataset.noteBlock);
    saveNoteOrder(list.closest("form"),keys,source.dataset.noteBlock);
  }
  main.addEventListener("pointerup",event=>end(event,true));
  main.addEventListener("pointercancel",event=>end(event,false));
  main.addEventListener("lostpointercapture",event=>end(event,false));

  main.addEventListener("keydown",event=>{
    const handle=event.target.closest("[data-note-drag]");
    if (!handle || !["ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const block=handle.closest("[data-note-block]");
    const form=block.closest("form");
    const key=block.dataset.noteBlock;
    const keys=[...form.querySelectorAll("[data-note-block]")].map(row=>row.dataset.noteBlock);
    const from=keys.indexOf(key);
    const to=from+(event.key==="ArrowUp" ? -1 : 1);
    if (to<0 || to>=keys.length) return;
    keys.splice(from,1);
    keys.splice(to,0,key);
    saveNoteOrder(form,keys,key);
  });
}
