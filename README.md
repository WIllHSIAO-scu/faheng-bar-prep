# 法衡｜台灣律師一試題庫

從 ChatGPT Sites 版本（faheng-tw-bar-prep.adorablecucumber17.chatgpt.site）搬到 GitHub Pages 的靜態版本。

## 檔案
- `archive.js`：100–115 年第一試考古題（4,736 題）
- `exam-points.js`：依「司律第一試 · 考點全覽」492 個考點自動分類的結果（主考點／次考點／信心）。2026-12-19 產生，主考點抽查準確度約 70–75%。

## 靜態版的限制
原站以下功能依賴 ChatGPT Sites 後端（`/api/*`），在 GitHub Pages 上無法運作：
- 登入與跨裝置同步作答進度（`/api/progress`）
- 使用後台統計（`/api/usage`、`/api/admin/usage`）
- 站內代管詳解（`/api/explanation/`）

作答紀錄、收藏、筆記會改存在瀏覽器本機（localStorage）。
