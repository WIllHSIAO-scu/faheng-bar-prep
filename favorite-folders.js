"use strict";

const legacyFavoriteFoldersKey = "faheng.favorite-folders.v1";
const favoriteFoldersKey = progressStorageKey(legacyFavoriteFoldersKey);
const maxFavoriteFolders = 10;
const unfiledFolder = "unfiled";
const favoriteFlagGroups = {uncertain:"不確定 ✅",incorrect:"錯誤 ❌"};

function loadFavoriteFlags(entries) {
  return Object.fromEntries([...entries ?? []].filter(([id,flag])=>byId.has(id) && Object.hasOwn(favoriteFlagGroups,flag)));
}

const favoriteFilters = {year:"",subject:""};

function readFavoriteFolders(fallback = {folders:[],assignments:{},records:{}}, key = favoriteFoldersKey) {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    const folders = Array.isArray(data?.folders) ? data.folders.filter(folder=>
      typeof folder?.id==="string" && /^[a-f0-9-]{36}$/.test(folder.id) && typeof folder.name==="string" && folder.name.trim()
    ) : [];
    const ids = new Set(folders.map(folder=>folder.id));
    const assignments = Object.fromEntries(Object.entries(data?.assignments ?? {}).filter(([id,folder])=>byId.has(id) && ids.has(folder)));
    const records = Object.fromEntries(Object.entries(data?.records ?? {})
      .filter(([id,folder])=>/^(\d{1,16}|[a-f0-9-]{36})$/.test(id) && typeof folder==="string")
      .map(([id,folder])=>[id,ids.has(folder)?folder:""]));
    return {folders,assignments,records};
  } catch {
    return fallback;
  }
}

function writeFavoriteFolders(data) {
  const previous = favoriteFolders;
  const next = {records:previous.records,...data};
  try {
    localStorage.setItem(favoriteFoldersKey,JSON.stringify(next));
    favoriteFolders=next;
    recordProgress();
    return true;
  } catch {
    favoriteFolders=previous;
    try {
      localStorage.setItem(favoriteFoldersKey,JSON.stringify(previous));
    } catch {
      // The last in-memory value remains available if browser storage is full.
    }
    return false;
  }
}

function activeFavoriteFolder() {
  const id = location.hash.split("/")[1];
  return id===unfiledFolder || Object.hasOwn(favoriteFlagGroups,id) || favoriteFolders.folders.some(folder=>folder.id===id) ? id : "";
}

function favoriteFolderName(id) {
  return favoriteFlagGroups[id] ?? favoriteFolders.folders.find(folder=>folder.id===id)?.name ?? "未分類";
}

function favoriteQuestionFolder(id) {
  return favoriteFolders.assignments[id] ?? unfiledFolder;
}

function favoriteQuestionPool(folder = activeFavoriteFolder()) {
  const autoGroup=Object.hasOwn(favoriteFlagGroups,folder);
  return [...favorites].reverse().filter(id=>!folder ||
    (autoGroup ? state.favoriteFlags[id]===folder : favoriteQuestionFolder(id)===folder)).map(id=>byId.get(id));
}

function matchesFavoriteFilters(question) {
  return question && (!favoriteFilters.year || questionYear(question)===favoriteFilters.year) &&
    (!favoriteFilters.subject || question.subject===favoriteFilters.subject);
}

function favoriteFilterPanel(questions, records, count) {
  const available = [...questions,...records.flatMap(record=>record.items.map(item=>byId.get(item.id)).filter(Boolean))];
  const yearsAvailable = questionYearChoices(available,favoriteFilters.year);
  const subjectsAvailable = new Set(available.map(q=>q.subject));
  const subjectChoices = subjects.filter(s=>subjectsAvailable.has(s.id) || s.id===favoriteFilters.subject).map(s=>[s.id,s.name]);
  return '<section class="panel setup" aria-labelledby="favorite-filter-title"><div class="section-heading">'+
    '<h2 id="favorite-filter-title">篩選收藏</h2><p>符合篩選 '+tally(count)+' 題 · 共 '+tally(questions.length)+' 題</p></div>'+
    '<div class="wrong-filters">'+questionFilterSelect("favorite","year","年份",yearsAvailable,favoriteFilters.year)+
      questionFilterSelect("favorite","subject","科目",subjectChoices,favoriteFilters.subject)+'</div>'+
    '<div class="setup-actions"><button type="button" class="secondary" data-action="reset-favorite-filters" '+
      (favoriteFilters.year || favoriteFilters.subject ? "" : "disabled")+'>清除篩選</button></div></section>';
}

function favoritesPage() {
  const current = activeFavoriteFolder();
  const all = [...favorites].reverse();
  const records = state.history.filter(record=>Object.hasOwn(favoriteFolders.records,recordKey(record)));
  const recordFolder = record => favoriteFolders.records[recordKey(record)] || unfiledFolder;
  const inFolder = favoriteQuestionPool(current);
  const list = inFolder.filter(matchesFavoriteFilters);
  const recordsInFolder = records.filter(record=>!current || recordFolder(record)===current);
  const recordList = favoriteFilters.year || favoriteFilters.subject
    ? recordsInFolder.filter(record=>record.items.some(item=>matchesFavoriteFilters(byId.get(item.id))))
    : recordsInFolder;
  const counts = new Map();
  for (const folder of [...all.map(favoriteQuestionFolder),...records.map(recordFolder)]) {
    counts.set(folder,(counts.get(folder) ?? 0)+1);
  }
  const links = [["","全部收藏",all.length+records.length],[unfiledFolder,"未分類",counts.get(unfiledFolder) ?? 0],
    ...favoriteFolders.folders.map(({id,name})=>[id,name,counts.get(id) ?? 0])];
  const editing = favoriteFolders.folders.some(folder=>folder.id===current);
  const flagLinks=Object.entries(favoriteFlagGroups).map(([id,label])=>[id,label,all.filter(question=>state.favoriteFlags[question]===id).length]);
  const limit = favoriteFolders.folders.length>=maxFavoriteFolders;
  return title("練習中心","收藏題目","查看收藏的題目與整回作答，並依資料夾整理。",
    inFolder.length ? '<button class="primary" data-action="practice-favorites" '+(list.length?"":"disabled")+'>只做收藏題</button>' : "")+
    '<section class="panel favorite-folders"><div class="row"><h2>資料夾 <small>'+favoriteFolders.folders.length+' / '+maxFavoriteFolders+'</small></h2>'+
    '<button type="button" class="secondary" data-action="new-favorite-folder" '+(limit?"disabled":"")+'>新增資料夾</button></div>'+
    '<nav aria-label="收藏資料夾">'+[...links.slice(0,1),...flagLinks,...links.slice(1)].map(([id,name,count])=>'<a href="#favorites'+(id?"/"+id:"")+'" '+(id===current?'aria-current="page"':'')+
      '><span>'+escapeText(name)+'</span><span class="folder-count">'+tally(count)+'</span></a>').join("")+'</nav></section>'+
    favoriteFilterPanel(inFolder,recordsInFolder,list.length)+
    '<p id="favorite-message" class="history-message" role="status" tabindex="-1">'+escapeText(favoriteMessage)+'</p>'+
    '<div class="row favorite-list-heading"><h2>'+escapeText(current?favoriteFolderName(current):"全部收藏")+' <small>'+tally(list.length)+' 題 · '+tally(recordList.length)+' 回</small></h2>'+
    (editing ? '<div class="folder-tools"><button type="button" class="secondary" data-action="rename-favorite-folder" data-value="'+current+'">重新命名</button>'+
      '<button type="button" class="danger-outline" data-action="remove-favorite-folder" data-value="'+current+'">刪除資料夾</button></div>' : "")+'</div>'+
    (recordList.length ? '<section class="panel favorite-records" aria-labelledby="favorite-records-title">'+
      '<h3 id="favorite-records-title">收藏的作答紀錄</h3>'+recordList.map(record=>recordCard(record,true)).join("")+'</section>' : "")+
    (list.length ? readingToolbar()+'<div class="result-list">'+list.map((question,i)=>reviewQuestion(question,i,true)).join("")+'</div>' : "")+
    (recordList.length || list.length ? "" : '<section class="panel"><p class="empty">'+
      (favoriteFilters.year || favoriteFilters.subject ? "這組篩選沒有符合的收藏。"
        : current ? "這個資料夾還沒有收藏。" : "目前還沒有收藏。可從題目詳解或作答紀錄加入。")+'</p>'+
      (!current ? '<a class="primary" href="#home">回練習總覽</a>' : "")+'</section>');
}

function favoriteFolderOptions(current, folders = favoriteFolders.folders) {
  return '<option value="">未分類</option>'+folders.map(folder=>
    '<option value="'+folder.id+'" '+(folder.id===current?'selected':'')+'>'+escapeText(folder.name)+'</option>'
  ).join("");
}

function favoriteFolderActions(id, order, highlighter) {
  const mover = favoriteFolders.folders.length
    ? '<form class="folder-move" data-favorite-move="'+id+'"><label for="folder-'+id+'">移至資料夾</label>'+
      '<select class="folder-input" id="folder-'+id+'" name="folder">'+favoriteFolderOptions(favoriteFolders.assignments[id])+
      '</select><button type="submit" class="secondary">移動</button></form>'
    : "";
  return '<div class="row favorite-actions">'+mover+'<div class="favorite-question-buttons"><button type="button" class="secondary" data-action="toggle-favorite" data-value="'+id+'">取消收藏</button>'+questionCopyButton(id,order)+highlighter+'</div></div>';
}

function favoriteTarget(id, wholeRecord) {
  const saved = wholeRecord ? Object.hasOwn(favoriteFolders.records,id) : favorites.has(id);
  const destination = (wholeRecord ? favoriteFolders.records[id] : favoriteFolders.assignments[id]) ?? "";
  return {saved,destination};
}

function destinationLabel({saved,destination}, wholeRecord) {
  if (saved) return (wholeRecord ? "★ 已收藏整回" : "★ 已收藏")+" · "+favoriteFolderName(destination);
  return wholeRecord ? "☆ 收藏整回" : "☆ 收藏題目";
}

function destinationButton(id, wholeRecord = false) {
  const target = favoriteTarget(id,wholeRecord);
  const action = wholeRecord ? "record-favorite" : "question-favorite";
  const attributes = target.saved ? ' aria-label="'+escapeText(destinationLabel(target,wholeRecord))+'，點選取消收藏" title="取消收藏"' : ' aria-haspopup="dialog"';
  return '<button type="button" class="secondary favorite-button" data-action="'+action+'" data-value="'+escapeText(id)+
    '" data-saved="'+target.saved+'"'+attributes+'>'+escapeText(destinationLabel(target,wholeRecord))+'</button>';
}

function favoriteDestinationStatus() {
  return '<p id="favorite-destination-status" class="muted" role="status"></p>';
}

function questionFavoriteAction(id, order, highlighter, extra = "") {
  return '<div class="wrong-favorite-actions"><span class="muted" role="status"></span>'+destinationButton(id)+questionCopyButton(id,order)+highlighter+extra+'</div>';
}

function updateDestinationButtons() {
  for (const button of main.querySelectorAll('[data-action="question-favorite"],[data-action="record-favorite"]')) {
    const wholeRecord = button.dataset.action==="record-favorite";
    const target = favoriteTarget(button.dataset.value,wholeRecord);
    button.dataset.saved=String(target.saved);
    const label=destinationLabel(target,wholeRecord);
    button.textContent=label;
    if (target.saved) {
      button.removeAttribute("aria-haspopup");
      button.setAttribute("aria-label",label+"，點選取消收藏");
      button.title="取消收藏";
    } else {
      button.setAttribute("aria-haspopup","dialog");
      button.removeAttribute("aria-label");
      button.removeAttribute("title");
    }
  }
}

function saveQuestionFavorite(id, destination) {
  const previous = readFavoriteFolders(favoriteFolders);
  if (destination && !previous.folders.some(folder=>folder.id===destination)) return "這個資料夾已變更，請關閉後重新選擇。";
  const next = readFavorites(favorites);
  const data = {...previous,assignments:{...previous.assignments}};
  const oldDestination = data.assignments[id] ?? "";
  const changed = destination!==oldDestination;
  if (destination) data.assignments[id]=destination;
  else delete data.assignments[id];
  if (changed && !writeFavoriteFolders(data)) return "收藏儲存未完成，請再試一次。";
  if (!next.has(id)) {
    next.add(id);
    if (!writeFavorites(next)) {
      if (changed) writeFavoriteFolders(previous);
      return "收藏儲存未完成，請再試一次。";
    }
  }
  favoriteFolders=data;
  favorites=next;
  return "";
}

function saveRecordFavorite(id, destination, remove = false) {
  if (!state.history.some(record=>recordKey(record)===id)) return "找不到這筆作答紀錄。";
  const data = readFavoriteFolders(favoriteFolders);
  if (destination && !data.folders.some(folder=>folder.id===destination)) {
    return "這個資料夾已變更，請關閉後重新選擇。";
  }
  if (remove) delete data.records[id];
  else data.records[id]=destination;
  return writeFavoriteFolders(data) ? "" : "收藏儲存未完成，請再試一次。";
}

function reportFavoriteDestination(button, wholeRecord, message) {
  if (currentPage()==="favorites") {
    showFolderMessage(message);
    return;
  }
  updateDestinationButtons();
  const status = wholeRecord ? document.querySelector("#favorite-destination-status")
    : button.closest(".wrong-favorite-actions")?.querySelector('[role="status"]');
  if (status) status.textContent=message;
}

function activateFavoriteDestination(id, wholeRecord, button) {
  favoriteFolders=readFavoriteFolders(favoriteFolders);
  favorites=readFavorites(favorites);
  if (!favoriteTarget(id,wholeRecord).saved) {
    openFavoriteDestination(id,wholeRecord,button);
    return;
  }
  const next=new Set(favorites);
  next.delete(id);
  const error=wholeRecord ? saveRecordFavorite(id,"",true)
    : writeFavorites(next,id) ? "" : "收藏儲存未完成，請再試一次。";
  reportFavoriteDestination(button,wholeRecord,error || (wholeRecord ? "已取消收藏整回作答。" : "已取消收藏題目。"));
}

function openFavoriteDestination(id, wholeRecord, button) {
  if (wholeRecord ? !state.history.some(record=>recordKey(record)===id) : !byId.has(id)) return;
  favoriteFolders=readFavoriteFolders(favoriteFolders);
  favorites=readFavorites(favorites);
  const {saved,destination} = favoriteTarget(id,wholeRecord);
  const dialog = document.querySelector("#wrong-favorite-dialog");
  const heading = saved ? "變更收藏資料夾" : wholeRecord ? "收藏整回作答" : "收藏題目";
  dialog.innerHTML = '<h2 id="wrong-favorite-title">'+heading+'</h2>'+
    '<form><label for="wrong-favorite-folder" class="field-label">收藏到資料夾</label>'+
    '<select id="wrong-favorite-folder" class="folder-input" name="folder" autofocus>'+favoriteFolderOptions(destination)+'</select>'+
    (!favoriteFolders.folders.length ? '<p>可先儲存到「未分類」，之後再到收藏題目建立資料夾。</p>' : "")+
    '<p class="wrong-favorite-error" role="status"></p><div class="row dialog-actions">'+
    (wholeRecord && saved ? '<button type="submit" value="remove" class="danger-outline">取消收藏整回</button>' : "")+
    '<button type="button" data-folder-cancel>關閉</button><button type="submit" value="save" class="primary">儲存收藏</button></div></form>';
  const form = dialog.querySelector("form");
  dialog.querySelector("[data-folder-cancel]").addEventListener("click",()=>dialog.close());
  form.addEventListener("submit",event=>{
    event.preventDefault();
    const remove = wholeRecord && event.submitter?.value==="remove";
    const folder = form.elements.folder.value;
    const error = wholeRecord ? saveRecordFavorite(id,remove?"":folder,remove) : saveQuestionFavorite(id,folder);
    if (error) {
      dialog.querySelector('[role="status"]').textContent=error;
      return;
    }
    dialog.close();
    const message = remove ? "已取消收藏整回作答。" : "已收藏至「"+favoriteFolderName(folder)+"」。";
    reportFavoriteDestination(button,wholeRecord,message);
  });
  dialog.showModal();
}

function showFolderMessage(message) {
  favoriteMessage=message;
  render();
  document.querySelector("#favorite-message").focus({preventScroll:true});
}

function editFavoriteFolder(id) {
  const current = readFavoriteFolders(favoriteFolders);
  const folder = current.folders.find(item=>item.id===id);
  if (id && !folder || !id && current.folders.length>=maxFavoriteFolders) return;
  const dialog = document.querySelector("#favorite-folder-dialog");
  dialog.innerHTML = '<h2 id="favorite-folder-dialog-title">'+(folder?"重新命名資料夾":"新增資料夾")+'</h2>'+
    '<form><label class="field-label" for="favorite-folder-name">資料夾名稱</label>'+
    '<input class="folder-input" id="favorite-folder-name" name="folderName" required autofocus autocomplete="off">'+
    '<p role="status" data-folder-error></p><div class="row dialog-actions">'+
    '<button type="button" data-folder-cancel>取消</button><button class="primary">儲存資料夾</button></div></form>';
  const form = dialog.querySelector("form");
  const input = form.elements.folderName;
  input.value=folder?.name ?? "";
  dialog.querySelector("[data-folder-cancel]").addEventListener("click",()=>dialog.close());
  form.addEventListener("submit",event=>{
    event.preventDefault();
    const name = input.value.trim();
    const data = readFavoriteFolders(favoriteFolders);
    const editing = data.folders.find(item=>item.id===id);
    const error = dialog.querySelector("[data-folder-error]");
    if (!name) {error.textContent="請輸入資料夾名稱。";return;}
    if (data.folders.some(item=>item.id!==id && item.name.toLocaleLowerCase()===name.toLocaleLowerCase())) {
      error.textContent="已有同名資料夾。";
      return;
    }
    if (id && !editing || !id && data.folders.length>=maxFavoriteFolders) {
      error.textContent="資料夾已變更，請關閉後再試一次。";
      return;
    }
    if (editing) editing.name=name;
    else data.folders.push({id:crypto.randomUUID(),name});
    if (!writeFavoriteFolders(data)) {error.textContent="儲存未完成，請再試一次。";return;}
    dialog.close();
    showFolderMessage(editing?"已重新命名資料夾。":"已新增資料夾。");
  });
  dialog.showModal();
}

function confirmFavoriteFolderRemoval(id) {
  const folder = favoriteFolders.folders.find(item=>item.id===id);
  if (!folder) return;
  const dialog = document.querySelector("#favorite-folder-dialog");
  dialog.innerHTML = '<h2 id="favorite-folder-dialog-title">刪除資料夾？</h2><p>「'+escapeText(folder.name)+'」裡的收藏題目與作答紀錄會移到「未分類」。</p>'+
    '<form method="dialog" class="row dialog-actions"><button value="cancel" autofocus>取消</button>'+
    '<button class="danger-outline" value="remove">刪除資料夾</button></form>';
  dialog.returnValue="";
  dialog.addEventListener("close",()=>{
    if (dialog.returnValue!=="remove") return;
    const data = readFavoriteFolders(favoriteFolders);
    data.folders=data.folders.filter(item=>item.id!==id);
    for (const [question,folderId] of Object.entries(data.assignments)) {
      if (folderId===id) delete data.assignments[question];
    }
    for (const [record,folderId] of Object.entries(data.records)) {
      if (folderId===id) data.records[record]="";
    }
    showFolderMessage(writeFavoriteFolders(data)?"已刪除資料夾，收藏已移至未分類。":"儲存未完成，請再試一次。");
  },{once:true});
  dialog.showModal();
}

function moveFavorite(form) {
  const id = form.dataset.favoriteMove;
  if (!readFavorites(favorites).has(id)) return;
  const data = readFavoriteFolders(favoriteFolders);
  const destination = form.elements.folder.value;
  if (destination && !data.folders.some(folder=>folder.id===destination)) {
    showFolderMessage("這個資料夾已變更，請重新選擇。");
    return;
  }
  if (destination) data.assignments[id]=destination;
  else delete data.assignments[id];
  showFolderMessage(writeFavoriteFolders(data)?"已移至「"+favoriteFolderName(destination)+"」。":"儲存未完成，請再試一次。");
}
