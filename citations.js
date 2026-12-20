"use strict";
// 自動產生：法規名稱對照（只含題庫與考點用到的法規）。資料來源：全國法規資料庫（20261204）。
const CITE_NAMES = {"股票上市或於證券商營業處所買賣公司薪資報酬委員會設置及行使職權辦法":"G0400149","公開發行公司獨立董事設置及應遵循事項辦法":"G0400125","公開發行公司出席股東會使用委託書規則":"G0400056","公開發行公司審計委員會行使職權辦法":"G0400126","臺灣地區與大陸地區人民關係條例":"Q0010001","經濟社會文化權利國際公約":"EXT7","中央行政機關組織基準法":"A0010036","公民與政治權利國際公約":"EXT6","司法院大法官審理案件法":"EXT8","中央選舉委員會組織法":"D0000153","中華民國憲法增修條文":"A0000002","原住民族工作權保障法":"D0130006","槍砲彈藥刀械管制條例":"D0080047","道路交通管理處罰條例":"K0040012","公職人員選舉罷免法":"D0020010","涉外民事法律適用法":"B0000007","耕地三七五減租條例":"D0060008","證券交易法施行細則":"G0400002","食品安全衛生管理法":"L0040001","公寓大廈管理條例":"D0070118","性侵害犯罪防治法":"D0080079","毒品危害防制條例":"C0000008","立法院職權行使法":"A0020058","維也納條約法公約":"EXT5","聯合國海洋法公約":"EXT4","通訊保障及監察法":"K0060044","保險法施行細則":"G0390003","全民健康保險法":"L0060001","公務人員保障法":"S0120001","家庭暴力防治法":"D0050071","性別工作平等法":"N0030014","性別平等工作法":"N0030014","政府資訊公開法":"I0020026","有線廣播電視法":"P0050008","檢察官倫理規範":"EXT3","社會秩序維護法":"D0080067","中華民國刑法":"C0000001","中華民國憲法":"A0000001","公務員懲戒法":"A0030155","公務員服務法":"S0020038","國際法院規約":"EXT10","土地徵收條例":"D0060058","土地登記規則":"D0060003","廢棄物清理法":"O0050001","律師倫理規範":"EXT1","憲法增修條文":"A0000002","懲治走私條例":"C0000006","法官倫理規範":"EXT2","貪污治罪條例":"C0000007","都市更新條例":"D0070008","企業併購法":"J0080041","刑事訴訟法":"C0010001","動物保護法":"M0060027","商品檢驗法":"J0100001","噪音管制法":"O0030001","國家賠償法":"I0020004","國有財產法":"G0370001","國民法官法":"A0030320","地方制度法":"A0040003","家事事件法":"B0010048","強制執行法":"B0010004","憲法訴訟法":"A0030159","政府採購法":"A0030057","條約締結法":"E0020021","民事訴訟法":"B0010001","法院組織法":"A0010053","聯合國憲章":"EXT9","菸害防制法":"L0070021","藥害救濟法":"L0030023","行政執行法":"A0030023","行政法人法":"A0010102","行政程序法":"A0030055","行政訴訟法":"A0030154","證券交易法":"G0400001","軍事審判法":"F0120008","我國刑法":"C0000001","我國憲法":"A0000001","行政罰法":"A0030210","仲裁法":"I0020001","保險法":"G0390002","公司法":"J0080001","公證法":"B0010010","兵役法":"F0040001","國籍法":"D0030001","土地法":"D0060001","大學法":"H0030001","建築法":"D0070109","引渡法":"I0030001","律師法":"I0020006","政黨法":"D0020078","教師法":"H0020040","法官法":"A0030243","海商法":"K0070002","票據法":"G0380028","藥事法":"L0030001","訴願法":"A0030020","通保法":"K0060044","郵政法":"K0050001","預算法":"T0020001","刑法":"C0000001","憲法":"A0000001","民法":"B0000001"};
// 法條與釋字辨識（建置腳本與網站共用同一套邏輯）
// NAMES：{法規名稱或簡稱: 法規代碼}，由建置腳本產生
const CITE_DIGIT = {"零":0,"〇":0,"○":0,"０":0,"一":1,"二":2,"兩":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9};
function citeNumber(raw) {
  const s = String(raw).replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0) - 0xFEE0));
  if (/^\d+$/.test(s)) return Number(s);
  // 「一○九」這類逐字寫法
  if (/^[零〇○一二三四五六七八九0-9]{2,}$/.test(s)) return Number([...s].map(ch => /\d/.test(ch) ? ch : CITE_DIGIT[ch]).join(""));
  let total = 0, section = 0, digit = 0;
  for (const ch of s) {
    if (ch in CITE_DIGIT) digit = CITE_DIGIT[ch];
    else if (ch === "十") { section += (digit || 1) * 10; digit = 0; }
    else if (ch === "百") { section += (digit || 1) * 100; digit = 0; }
    else if (ch === "千") { section += (digit || 1) * 1000; digit = 0; }
    else return NaN;
  }
  return total + section + digit;
}
const CITE_NUM = "[0-9０-９]+|[零〇○一二兩三四五六七八九十百千]+";
const CITE_ARTICLE = new RegExp("第\\s*("+CITE_NUM+")\\s*(?:[-－]\\s*("+CITE_NUM+")\\s*)?條(?:\\s*之\\s*("+CITE_NUM+"))?", "g");
const CITE_JY = new RegExp("(?:釋字|大法官解釋|司法院解釋)第\\s*("+CITE_NUM+")\\s*號", "g");
const CITE_LINKERS = /^[、及與或暨至，,和]$/;

function makeCitationFinder(NAMES) {
  const maxLen = Math.max(...Object.keys(NAMES).map(n => n.length));
  return function findCitations(text) {
    const out = [];
    if (!text) return out;
    let last = null;
    let lastEnd = -100;
    for (const m of text.matchAll(CITE_ARTICLE)) {
      const start = m.index;
      let law = null, from = start;
      for (let len = Math.min(maxLen, start); len >= 2; len--) {
        const name = text.slice(start - len, start);
        if (Object.hasOwn(NAMES, name)) { law = NAMES[name]; from = start - len; break; }
      }
      if (!law && last) {
        const before = text.slice(Math.max(0, start - 2), start);
        const prevChar = text.slice(start - 1, start);
        if (before === "同法" || before === "本法") { law = last; from = start - 2; }
        else if (CITE_LINKERS.test(prevChar) && start - lastEnd <= 3) law = last;
      }
      if (!law) continue;
      const main = citeNumber(m[1]);
      const subRaw = m[2] ?? m[3];
      const sub = subRaw ? citeNumber(subRaw) : null;
      if (!Number.isFinite(main) || (subRaw && !Number.isFinite(sub))) continue;
      const no = String(main) + (sub ? "-" + sub : "");
      last = law;
      lastEnd = start + m[0].length;
      out.push({type: "law", key: law + ":" + no, pcode: law, no, start: from, end: lastEnd, label: text.slice(from, lastEnd)});
    }
    for (const m of text.matchAll(CITE_JY)) {
      const num = citeNumber(m[1]);
      if (!Number.isFinite(num)) continue;
      out.push({type: "jy", key: "jy:" + num, no: String(num), start: m.index, end: m.index + m[0].length, label: m[0]});
    }
    return out.sort((a, b) => a.start - b.start);
  };
}


const findCitations = makeCitationFinder(CITE_NAMES);
