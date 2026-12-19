(() => {
  "use strict";

  const storageKey = "faheng.theme.v1";
  const palette = {
    gold: "#f7cf51",
    blue: "#63aaff",
    green: "#62dba3",
    purple: "#b9a0ff",
    orange: "#ffaa66",
    pink: "#f58fc3",
    teal: "#5cd8d3"
  };
  const validColor = value => typeof value==="string" && /^#[0-9a-f]{6}$/i.test(value);
  const root = document.documentElement;
  const dialog = document.querySelector("#theme-settings");
  const choice = document.querySelector("#theme-choice");
  const picker = document.querySelector("#theme-color");
  const appearanceButtons = [...document.querySelectorAll("[data-appearance-choice]")];
  const browserColor = document.querySelector('meta[name="theme-color"]');
  let appearance = "dark";

  function buttonTextColor(color) {
    const linear = color.slice(1).match(/../g).map(hex=>{
      const s = parseInt(hex,16)/255;
      return s<=0.04045 ? s/12.92 : ((s+0.055)/1.055)**2.4;
    });
    const luminance = linear[0]*0.2126+linear[1]*0.7152+linear[2]*0.0722;
    return luminance>0.179 ? "#000" : "#fff";
  }

  function applyTheme() {
    const accent = choice.value==="custom" ? picker.value : palette[choice.value];
    root.dataset.theme = choice.value;
    root.style.setProperty("--accent",accent);
    const ink = buttonTextColor(accent);
    root.style.setProperty("--accent-ink",ink);
    root.style.setProperty("--accent-hover-tint",ink==="#000" ? "#fff" : "#000");
    root.dataset.appearance = appearance;
    browserColor.content = appearance==="light" ? "#ffffff" : "#000000";
    for (const button of appearanceButtons) {
      button.setAttribute("aria-pressed",String(button.dataset.appearanceChoice===appearance));
    }
    picker.closest("label").hidden = choice.value!=="custom";
  }

  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.choice==="custom" || Object.hasOwn(palette,saved?.choice)) choice.value=saved.choice;
    if (validColor(saved?.custom)) picker.value=saved.custom;
    if (saved?.appearance==="light") appearance="light";
  } catch {
    // The preset still works when storage is unavailable.
  }
  applyTheme();

  function changeTheme() {
    applyTheme();
    try {
      localStorage.setItem(storageKey,JSON.stringify({choice:choice.value,custom:picker.value,appearance}));
    } catch {
      // The color remains applied until the page reloads.
    }
  }

  document.querySelector("#pick-theme").addEventListener("click",()=>dialog.showModal());
  for (const button of appearanceButtons) {
    button.addEventListener("click",()=>{
      appearance=button.dataset.appearanceChoice;
      changeTheme();
    });
  }
  choice.addEventListener("change",changeTheme);
  picker.addEventListener("input",changeTheme);
  picker.addEventListener("change",changeTheme);
})();
