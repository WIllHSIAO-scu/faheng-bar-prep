"use strict";

// 作答狀態標籤：作答時按「不確定」的題目，交卷後系統自動歸入「不確定 ✅（答對）」或「錯誤 ❌（答錯）」。
// 1. 題目卡片標頭顯示「不確定・答對 ✅／不確定・答錯 ❌」。
// 2. 收藏按鈕：沒有放進自訂資料夾時，顯示作答狀態，不再顯示「未分類」。
// 3. 「未分類」只計算：沒有自訂資料夾、也沒有作答狀態標籤的收藏題。
// 依賴：favorite-folders.js 的 favoriteFlagGroups、favoriteFolders、unfiledFolder、favoriteFolderName、favorites；
// app.js 的 state、escapeText、questionCountBadge、currentPage。

const favoriteFlagStatus = {
  uncertain: {label: "不確定・答對 ✅", tone: "is-right"},
  incorrect: {label: "不確定・答錯 ❌", tone: "is-wrong"}
};

function questionFlagStatus(id) {
  return favorites.has(id) ? favoriteFlagStatus[state.favoriteFlags[id]] ?? null : null;
}

// 未分類 = 沒有自訂資料夾，且不在作答狀態群組
favoriteQuestionFolder = function (id) {
  const assigned = favoriteFolders.assignments[id];
  if (assigned) return assigned;
  return questionFlagStatus(id) ? "flagged" : unfiledFolder;
};

favoriteTarget = function (id, wholeRecord) {
  const saved = wholeRecord ? Object.hasOwn(favoriteFolders.records, id) : favorites.has(id);
  const destination = (wholeRecord ? favoriteFolders.records[id] : favoriteFolders.assignments[id]) ?? "";
  return {saved, destination, status: wholeRecord ? null : questionFlagStatus(id)};
};

destinationLabel = function ({saved, destination, status}, wholeRecord) {
  if (!saved) return wholeRecord ? "☆ 收藏整回" : "☆ 收藏題目";
  if (wholeRecord) return "★ 已收藏整回 · " + favoriteFolderName(destination);
  // 放進自訂資料夾就顯示資料夾；否則有作答狀態就顯示狀態，兩者都沒有才是未分類
  if (destination) return "★ 已收藏 · " + favoriteFolderName(destination);
  return "★ 已收藏 · " + (status ? status.label : "未分類");
};

// 題目卡片標頭的作答狀態標籤（作答中不顯示，避免提前透露對錯）
const baseQuestionCountBadge = questionCountBadge;
questionCountBadge = function (id) {
  const base = baseQuestionCountBadge(id);
  if (currentPage() === "quiz") return base;
  const status = questionFlagStatus(id);
  if (!status) return base;
  return '<span class="flag-status ' + status.tone + '" title="作答時按了「不確定」，交卷後自動歸類">' +
    escapeText(status.label) + '</span>' + base;
};

if (typeof render === "function") render();
