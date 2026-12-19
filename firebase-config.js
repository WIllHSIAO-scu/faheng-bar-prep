// Firebase 網頁應用程式設定（Firebase 控制台 > 專案設定 > 你的應用程式 > SDK 設定）。
// 這些是公開的用戶端識別碼，不是密碼；資料存取由 firestore.rules 控管。
window.FAHENG_FIREBASE_CONFIG = (() => {
  const snippet = String.raw`
PASTE_FIREBASE_SNIPPET_HERE
`;
  const match = snippet.match(/firebaseConfig\s*=\s*(\{[\s\S]*?\})/);
  return match ? Function("return "+match[1])() : null;
})();
