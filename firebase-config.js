// Firebase 網頁應用程式設定（Firebase 控制台 > 專案設定 > 你的應用程式 > SDK 設定）。
// 這些是公開的用戶端識別碼，不是密碼；資料存取由 firestore.rules 控管。
window.FAHENG_FIREBASE_CONFIG = (() => {
  const snippet = String.raw`
// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyAdi5vuyRQ_ly0F7c7wHQlwAndHVgNJt0s",
  authDomain: "faheng-bar-prep.firebaseapp.com",
  projectId: "faheng-bar-prep",
  storageBucket: "faheng-bar-prep.firebasestorage.app",
  messagingSenderId: "1077523398385",
  appId: "1:1077523398385:web:a7c995ee51cba8ea173350"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
`;
  const match = snippet.match(/firebaseConfig\s*=\s*(\{[\s\S]*?\})/);
  return match ? Function("return "+match[1])() : null;
})();
