// --- PWA service worker registration ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(() => {
      const badge = document.getElementById('offline-badge');
      badge && (badge.hidden = false);
    }).catch(() => {});
  });
}

// --- i18n strings ---
const I18N = {
  en: {
    placeholder: "Type occupation (e.g., electrician, बढ़ई, developer)",
    voice_placeholder: "Speak or type here...",
    image_placeholder: "Text extracted from image will appear here...",
    results: "Results",
    no_results: "No results. Try a different keyword or speak again.",
    relevant: "Relevant",
    not_relevant: "Not Relevant",
    ocr_progress: p => `OCR: ${p}%`,
    voice_listening: "Listening... speak now.",
    voice_not_supported: "SpeechRecognition not supported in this browser."
  },
  hi: {
    placeholder: "पेशा लिखें (जैसे electrician, बढ़ई, developer)",
    voice_placeholder: "यहाँ बोलें या टाइप करें...",
    image_placeholder: "चित्र से निकला पाठ यहाँ दिखेगा...",
    results: "परिणाम",
    no_results: "कोई परिणाम नहीं। अलग शब्द आज़माएं या फिर से बोलें।",
    relevant: "संबंधित",
    not_relevant: "असंबंधित",
    ocr_progress: p => `ओसीआर: ${p}%`,
    voice_listening: "सुन रहा हूँ... अब बोलें।",
    voice_not_supported: "इस ब्राउज़र में स्पीच रिकॉग्निशन उपलब्ध नहीं है।"
  }
};

// --- minimal Hindi lexicon for expansion ---
const HI_LEX = new Map([
  ["इलेक्ट्रीशियन", ["electrician"]],
  ["बढ़ई", ["carpenter"]],
  ["किसान", ["farmer"]],
  ["टीचर", ["teacher"]],
  ["नर्स", ["nurse"]],
  ["प्लंबर", ["plumber"]],
]);

const storeKey = "statathon_ps5_learning";
function getBoosts() { try { return JSON.parse(localStorage.getItem(storeKey) || "{}"); } catch { return {}; } }
function applyBoost(code, delta) {
  const boosts = getBoosts();
  boosts[code] = (boosts[code] || 0) + delta;
  localStorage.setItem(storeKey, JSON.stringify(boosts));
}
function clearBoosts() { localStorage.removeItem(storeKey); }

// --- utils ---
const tokenize = s => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
function buildIndex(rows) {
  const docs = rows.map(r => [r.title, ...(r.alt||[]), ...(r.hi||[])].join(" "));
  const tokens = docs.map(tokenize);
  const df = new Map();
  tokens.forEach(set => { const uniq = new Set(set); uniq.forEach(t => df.set(t, (df.get(t)||0)+1)); });
  const N = tokens.length;
  const idf = new Map(); df.forEach((d,term)=> idf.set(term, Math.log((N+1)/(d+1))+1));
  const tfidf = tokens.map(ts => {
    const tf = new Map(); ts.forEach(t => tf.set(t,(tf.get(t)||0)+1));
    const vec = new Map(); tf.forEach((freq,t) => vec.set(t,(freq/ts.length)*(idf.get(t)||0)));
    return vec;
  });
  return { tfidf, idf };
}
function cosineSim(vecA, vecB) {
  let dot=0, normA=0, normB=0; const keys = new Set([...vecA.keys(), ...vecB.keys()]);
  keys.forEach(k => { const a=vecA.get(k)||0, b=vecB.get(k)||0; dot+=a*b; normA+=a*a; normB+=b*b; });
  return dot===0 ? 0 : dot/(Math.sqrt(normA)*Math.sqrt(normB));
}
function levenshtein(a,b){
  const m=a.length,n=b.length; const dp=Array.from({length:m+1},()=>Array(n+1).fill(0));
  for(let i=0;i<=m;i++)dp[i][0]=i; for(let j=0;j<=n;j++)dp[0][j]=j;
  for(let i=1;i<=m;i++){for(let j=1;j<=n;j++){const c=a[i-1]===b[j-1]?0:1; dp[i][j]=Math.min(dp[i-1][j]+1, dp[i][j-1]+1, dp[i-1][j-1]+c);}}
  return dp[m][n];
}
function fuzzyScore(q, text){
  const a=q.toLowerCase(), b=text.toLowerCase(); const dist=levenshtein(a,b);
  const ml=Math.max(1, Math.max(a.length,b.length)); return 1 - dist/ml;
}
function expandQuery(q){
  const toks = tokenize(q); const extras=[];
  toks.forEach(t => { if(HI_LEX.has(t)) extras.push(...HI_LEX.get(t)); });
  return q + (extras.length?(" "+extras.join(" ")): "");
}
function vectorizeQuery(q, idf){
  const ts=tokenize(q); const tf=new Map(); ts.forEach(t=>tf.set(t,(tf.get(t)||0)+1));
  const vec=new Map(); ts.forEach(t=>vec.set(t,(tf.get(t)/ts.length)*(idf.get(t)||0))); return vec;
}

// --- state ---
let LANG = "en";
let DATA = [];
let INDEX = null;

// --- DOM refs ---
const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];

function setLang(lang){
  LANG = lang;
  $("#q").placeholder = I18N[lang].placeholder;
  $("#q-voice").placeholder = I18N[lang].voice_placeholder;
  $("#q-img").placeholder = I18N[lang].image_placeholder;
  $("#no-results").textContent = I18N[lang].no_results;
  $("#lang-en").classList.toggle("active", lang==="en");
  $("#lang-hi").classList.toggle("active", lang==="hi");
}

function renderResults(items){
  const container = $("#results");
  container.innerHTML = "";
  if(!items || items.length===0){
    $("#no-results").classList.remove("hidden");
    return;
  }
  $("#no-results").classList.add("hidden");
  items.forEach(r => {
    const el = document.createElement("div");
    el.className = "result";
    el.innerHTML = `
      <div>
        <div><strong>${r.title}</strong> <span class="meta">(${r.code})</span></div>
        <div class="meta">Alt: ${[...(r.alt||[]), ...(r.hi||[])].slice(0,4).join(", ")}</div>
        <div class="meta">${LANG==="hi"?"विश्वास":"Confidence"}: ${(r.score*100).toFixed(0)}%</div>
      </div>
      <div class="badges">
        <button class="btn-small" data-boost="+1">✅ ${I18N[LANG].relevant}</button>
        <button class="btn-small" data-boost="-1">🚫 ${I18N[LANG].not_relevant}</button>
      </div>
    `;
    el.querySelectorAll("button[data-boost]").forEach(btn => {
      btn.addEventListener("click", () => {
        const delta = Number(btn.getAttribute("data-boost"));
        applyBoost(r.code, delta);
      });
    });
    container.appendChild(el);
  });
}

function runSearch(rawQ){
  if(!rawQ || !INDEX){ renderResults([]); return; }
  const q = expandQuery(rawQ);
  const qVec = vectorizeQuery(q, INDEX.idf);
  const boosts = getBoosts();
  const scored = DATA.map((row, i) => {
    const title = [row.title, ...(row.alt||[]), ...(row.hi||[])].join(" ");
    const semantic = cosineSim(qVec, INDEX.tfidf[i]);
    const fuzzy = Math.max(
      fuzzyScore(rawQ, row.title),
      ...((row.alt||[]).map(a => fuzzyScore(rawQ, a))),
      ...((row.hi||[]).map(a => fuzzyScore(rawQ, a)))
    );
    const hybrid = 0.7*semantic + 0.3*fuzzy + (boosts[row.code]||0)*0.02;
    return { ...row, semantic, fuzzy, score: hybrid };
  }).filter(r => r.score > 0.05)
    .sort((a,b)=> b.score - a.score)
    .slice(0, 12);
  renderResults(scored);
}

// --- voice search ---
let rec = null;
function startVoice(){
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const status = $("#voice-status");
  if(!SR){ status.textContent = I18N[LANG].voice_not_supported; return; }
  rec = new SR();
  const text = $("#q-voice").value || "";
  rec.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
  rec.interimResults = false; rec.maxAlternatives=1;
  rec.onresult = e => {
    const t = e.results[0][0].transcript;
    $("#q-voice").value = t;
    runSearch(t);
    status.textContent = "";
  };
  rec.onerror = () => status.textContent = "";
  rec.onend = () => status.textContent = "";
  rec.start();
  status.textContent = I18N[LANG].voice_listening;
}

// --- image OCR ---
async function doOCR(file){
  const prog = $("#ocr-progress");
  prog.textContent = I18N[LANG].ocr_progress(1);
  const { data } = await Tesseract.recognize(file, "eng+hin", {
    logger: m => { if(m.status==="recognizing text" && m.progress){ prog.textContent = I18N[LANG].ocr_progress(Math.round(m.progress*100)); } }
  });
  const text = (data.text || "").trim();
  $("#q-img").value = text;
  runSearch(text);
  setTimeout(()=> prog.textContent = "", 1000);
}

// --- data & boot ---
async function loadData(){
  const res = await fetch("./data/nco-demo.json");
  DATA = await res.json();
  INDEX = buildIndex(DATA);
}
async function boot(){
  setLang("en");
  await loadData();
  wireUI();
}
function wireUI(){
  // tabs
  $$(".tab").forEach(btn => {
    btn.addEventListener("click", () => {
      $$(".tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.dataset.tab;
      $$(".panel").forEach(p => p.classList.add("hidden"));
      $(`[data-panel="${tab}"]`).classList.remove("hidden");
    });
  });

  // lang
  $("#lang-en").addEventListener("click", ()=> setLang("en"));
  $("#lang-hi").addEventListener("click", ()=> setLang("hi"));

  // text
  $("#btn-search").addEventListener("click", ()=> runSearch($("#q").value));
  $("#q").addEventListener("keydown", e => { if(e.key==="Enter") runSearch($("#q").value); });

  // voice
  $("#btn-voice").addEventListener("click", startVoice);
  $("#btn-search-voice").addEventListener("click", ()=> runSearch($("#q-voice").value));

  // image
  $("#img").addEventListener("change", e => { const f=e.target.files?.[0]; if(f) doOCR(f); });
  $("#btn-search-img").addEventListener("click", ()=> runSearch($("#q-img").value));

  // actions
  $("#btn-download").addEventListener("click", async ()=> {
    const blob = new Blob([JSON.stringify(DATA, null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "nco-demo-data.json"; a.click();
    URL.revokeObjectURL(url);
  });
  $("#btn-reset").addEventListener("click", ()=> { clearBoosts(); alert("Learning reset!"); });
}

boot();
