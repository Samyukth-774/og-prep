/* OG-Prep: all page logic. One page (index.html) holds Quant, Verbal and Data Insights;
   each section still has its own save. di.html and verbal.html only redirect here. */
"use strict";
/* ───────────────────────── data ───────────────────────── */
/* `data` keys must never change (they hold people's history) */
const SECTIONS = {
  quant:  {label:"Quantitative Reasoning", short:"Quant",  n:21, data:"gp-data",  active:"gp-active",  types:"PS=Problem Solving"},
  verbal: {label:"Verbal Reasoning",       short:"Verbal", n:23, data:"gpv-data", active:"gpv-active", types:"RC=Reading Comprehension, CR=Critical Reasoning"},
  di:     {label:"Data Insights",          short:"DI",     n:20, data:"gpd-data", active:"gpd-active", types:"DS=Data Sufficiency, TPA=Two-Part Analysis"},
};
const SECS = Object.keys(SECTIONS);
const SEC_SHORT = Object.fromEntries(SECS.map(s => [s, SECTIONS[s].short]));
/* questions.js knows section, topic, difficulty and key; text.js holds what the reader sees */
const TEXT = window.GMAT_TEXT || {}, PASSAGES = window.GMAT_PASSAGES || {};
for (const q of window.GMAT_BANK || []){
  const t = TEXT[q.id], c = (window.GMAT_CONCEPTS || {})[q.id];
  if (t) q.opts = t.o;
  if (t && t.c2) Object.assign(q, {mode:"tpa", cols:t.c2, answer:t.a});
  if (c) q.concept = c;          // the index is the source of truth, not extract.py's OCR
}
const BANK = (window.GMAT_BANK || []).filter(q => TEXT[q.id] && SECTIONS[q.section]);
const byId = Object.fromEntries(BANK.map(q => [q.id, q]));
const SESSION_MINS = 45;             // default quiz length; drives the sessions-to-finish estimate
const DIFFS = ["easy","medium","hard"];
const TYPE_LABEL = {PS:"Problem Solving", DS:"Data Sufficiency", TPA:"Two-Part Analysis", RC:"Reading Comprehension", CR:"Critical Reasoning"};
const BOOK_LABEL = {og:"Official Guide 2024–25", qr:"Quant Review 2024–25", di:"DI Review 2024–25"};
const BOOK_RANK = {qr:0, di:1, og:2};        // review books before OG, so qr-1 sorts before og-1
const qKey = q => (BOOK_RANK[q.book] ?? 9) * 1e5 + (q.num || 0);   // numeric ID sort: book-rank then question number
const DS_TEXT = [
  "Statement (1) ALONE is sufficient, but statement (2) alone is not sufficient.",
  "Statement (2) ALONE is sufficient, but statement (1) alone is not sufficient.",
  "BOTH statements TOGETHER are sufficient, but NEITHER statement ALONE is sufficient.",
  "EACH statement ALONE is sufficient.",
  "Statements (1) and (2) TOGETHER are NOT sufficient.",
];
const LETTERS = ["A","B","C","D","E"];
/* ── two-part analysis ──
   A TPA answer is two row letters, column 1 then column 2 ("EB" = col-1 row E,
   col-2 row B), with "_" for a column not yet picked. One string keeps the
   answer/error-log/review plumbing identical to the single-letter choice types.
   Rows can exceed 5 (some tables add "Undeterminable"), so letters are computed. */
const RL = i => String.fromCharCode(65 + i);
const tpaDone = a => !!a && a.length === 2 && !a.includes("_");
const isAnswered = id => { const a = quiz.answers[id];
  return byId[id].mode === "tpa" ? tpaDone(a) : !!a; };
const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + "…" : s;
function ansLabel(q, a){                    // "EB" → "322,000 / 238,000"
  if (q.mode !== "tpa" || !a) return a || "";
  return a.split("").map(c => c === "_" ? "—" : trunc(plain(q.opts[c.charCodeAt(0) - 65] || c), 30)).join(" / ");
}

function load(k){ try{ return JSON.parse(localStorage.getItem(k)); }catch(e){ return null; } }
/* one save per section on disk, one merged `store` in memory */
const SEC_OF = Object.fromEntries((window.GMAT_BANK || []).map(q => [q.id, q.section]));
function pick(s, secs){            // Quant's save also keeps ids the bank no longer knows, so stale notes are never dropped
  const mine = id => secs.includes(SEC_OF[id]) || (secs.includes("quant") && !SEC_OF[id]);
  const f = o => Object.fromEntries(Object.entries(o||{}).filter(([id]) => mine(id)));
  return {attempts:(s.attempts||[]).filter(a => secs.includes(a.section)), errors:f(s.errors), seen:f(s.seen)};
}
const merge = parts => ({attempts: parts.flatMap(p => p.attempts).sort((a,b) => a.ts-b.ts),
  errors: Object.assign({}, ...parts.map(p => p.errors)), seen: Object.assign({}, ...parts.map(p => p.seen))});
/* very old saves kept every section in gp-data: hand each section its rows once */
{ const old = load("gp-data");
  for (const s of ["di","verbal"]) if (old && !localStorage.getItem(SECTIONS[s].data))
    localStorage.setItem(SECTIONS[s].data, JSON.stringify(pick(old, [s]))); }
let store = merge(SECS.map(s => pick(load(SECTIONS[s].data) || {}, [s])));
function save(){ buildQLog(); SECS.forEach(s => localStorage.setItem(SECTIONS[s].data, JSON.stringify(pick(store, [s])))); }
function saveActive(){ if (quiz) localStorage.setItem(SECTIONS[quiz.section].active, JSON.stringify(quiz)); }
const dropActive = s => localStorage.removeItem(SECTIONS[s].active);

/* Errors, History and Analytics share one section filter: pick Quant in one and it stays picked */
let scope = "all";
const inScope = s => scope === "all" || scope === s;
function tabs(host, count, redraw){
  el(host).innerHTML = ["all", ...SECS].map(s => `<button type="button" data-s="${s}" aria-pressed="${s===scope}">${s==="all" ? "All" : SEC_SHORT[s]}<b>${count(s)}</b></button>`).join("");
  el(host).onclick = e => { const b = e.target.closest("button"); if (!b) return;
    scope = b.dataset.s; redraw(); el(host).querySelector("[aria-pressed=true]").focus({preventScroll:true}); };
}
const fmtT = s => Math.floor(s/60) + ":" + String(Math.floor(s%60)).padStart(2,"0");
const fmtClock = s => (s>=3600? Math.floor(s/3600)+":" : "") +
  String(Math.floor(s/60)%60).padStart(s>=3600?2:1,"0") + ":" + String(s%60).padStart(2,"0");
const esc = t => (t||"").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const el = id => document.getElementById(id);

/* ── question text → HTML ── markup is described at the top of bank/text.js */
const plain = s => s.replace(/<\/?[bu]>/g,"").replace(/([\^_])\{([^{}]*)\}/g,"$1$2").replace(/\{([^{}]*)\}/g,"$1");
function tx(s, math){
  let out = "", i = 0, raw = "";
  const words = t => { t = esc(t).replace(/&lt;(\/?[bu])&gt;/g, "<$1>");
    // lone letters are variables; the look-arounds skip a.m., i.e., km/h, 1990s and possessives
    return math ? t.replace(/(?<![A-Za-z&’;<\/]|[a-z]\.|\d(?=s))([b-z])(?![A-Za-z’>]|\.[a-z])/g, "<i>$1</i>")
      .replace(/(?<![A-Za-z>])(?:[w-z]{2,3}|[abc]x)(?![A-Za-z])/g, "<i>$&</i>")
      .replace(/(?<![A-Za-z’;<])a(?=\s?[=≤≥≠+−×)]|\s?&[lg]t;|,? (?:and )?<i>b)|(?<=[=(+−×]\s?)a(?![A-Za-z ])/g, "<i>a</i>") : t; };
  const flush = () => { out += words(raw); raw = ""; };
  const group = () => { let d = 0, j = i; do { if (s[j]==="{") d++; if (s[j]==="}") d--; j++; } while (d && j < s.length);
    const g = s.slice(i+1, j-1); i = j; return g; };
  const slash = g => { let d = 0; for (let j=0;j<g.length;j++){ if (g[j]==="{") d++; if (g[j]==="}") d--; if (!d && g[j]==="/") return j; } return -1; };
  const frac = g => { const k = slash(g); return k < 0 ? null : `<span class="fr"><span>${tx(g.slice(0,k),math)}</span><s>/</s><span>${tx(g.slice(k+1),math)}</span></span>`; };
  // a built-up fraction or root is a box, and a line may break after a box: keep "?" or "," attached
  const box = h => { const p = /^[?.,;:)]+/.exec(s.slice(i)); if (p) i += p[0].length;
    out += p ? `<span class="nb">${h}${p[0]}</span>` : h; };
  while (i < s.length){
    const c = s[i], m = c === "_" && /^_{3,}(?:(\w{1,2})_{3,})?/.exec(s.slice(i));
    if (m){ flush(); out += `<span class="blank">${m[1]||"&nbsp;"}</span>`; i += m[0].length; }
    else if (s.startsWith("[[", i)){ flush(); const e = s.indexOf("]]", i);
      out += `<span class="det">${s.slice(i+2,e).split(";").map(r => r.trim().split(/\s+/).map(v => `<span>${tx(v,math)}</span>`).join("")).join("")}</span>`; i = e+2; }
    else if (c === "{"){ const at = i, g = group(), f = frac(g); if (f){ flush(); box(f); } else raw += s.slice(at, i); }
    else if (c === "√" && s[i+1] === "{"){ const deg = /[³⁴]$/.test(raw) ? raw.slice(-1) : ""; if (deg) raw = raw.slice(0,-1);
      flush(); i++; const g = group(); box(`<span class="rt">${deg}√<span>${tx(g,math)}</span></span>`); }
    else if ((c === "^" || c === "_") && i+1 < s.length){ flush(); i++; const g = s[i]==="{" ? group() : s[i++], t = c==="^" ? "sup" : "sub"; out += `<${t}>${tx(g,math)}</${t}>`; }
    else { raw += c; i++; }
  }
  flush(); return out;
}
const isMath = q => q.section !== "verbal";
const paras = (s, m) => s.split("\n").map(l => `<p>${tx(l,m)}</p>`).join("");
function qHTML(q){                          // everything above the answer choices
  const t = TEXT[q.id], m = isMath(q); let h = "";
  if (t.f) h += `<img class="qfig" src="${t.f}" alt="Figure for this question">`;
  if (t.p) h += `<div class="qform">${paras(t.p, m)}</div>`;
  if (t.t){ const rows = t.t.map((r,n) => "<tr>" + r.map(c => n===0 && t.h ? `<th>${tx(c,m)}</th>` : `<td>${tx(c,m)}</td>`).join("") + "</tr>");
    h += `<div class="qtab"><table>${t.c ? `<caption>${tx(t.c,m)}</caption>` : ""}${rows.join("")}</table></div>`; }
  h += paras(t.s, m);
  if (q.type === "DS") h += `<ol class="stmts">${t.o.map(o => `<li>${tx(o,m)}</li>`).join("")}</ol>`;
  return h;
}
/* passages keep the book's own lines: questions say "line 14" */
const passHTML = q => (PASSAGES[q.stim]||[]).map((l,i) => { const p = l[0] === "¶";
  return `<span class="ln${p?" in":""}"${(i+1)%5 ? "" : ` data-n="${i+1}"`}>${tx(p ? l.slice(1) : l)} </span>`; }).join("");

/* graded = this perQ row counts as a real attempt.
   old records stored unanswered-choice as {ans:null, correct:false, no self key} — exclude;
   self-marked TPA is {ans:null, self:true/false} — keep. */
const graded = p => p.correct != null && (p.ans != null || p.self !== undefined);

let qlog = {};                       // {qid: [{ts, correct, time}]} — derived, never persisted
function buildQLog(){                // ponytail: full rescan per save; index incrementally if attempts ever get huge
  qlog = {};
  for (const a of store.attempts) for (const p of a.perQ)
    if (graded(p)) (qlog[p.id] = qlog[p.id] || []).push({ts:a.ts, correct:p.correct, time:p.time});
}
const qStatus = id => { const l = qlog[id];
  return !l ? "unattempted" : l[l.length-1].correct ? "correct" : "wrong"; };
/* how many times this question has been answered WRONG — not the same as attempts:
   the error log's "missed N+ times" filter wants repeat offenders, not busy questions */
const misses = id => (qlog[id]||[]).filter(e => !e.correct).length;

/* ── generic table sort + filter (rows are plain DOM nodes, so both compose) ── */
/* one book label can name several topics ("Applied Problems; Percents") — every
   grouping splits them, so a question counts under each topic it exercises.
   Display keeps the label whole. */
const conceptsOf = q => (q.concept || "").split(";").map(s => s.trim()).filter(Boolean)
                        .slice(0, 4).concat(q.concept ? [] : [TYPE_LABEL[q.type]]);
const DIFF_RANK = {easy:0, medium:1, hard:2};
function cellVal(td){                 // number if the cell is numeric (via data-sortval or plain digits), else lowercased text
  const raw = td.dataset.sortval;
  const t = (raw != null ? raw : td.textContent).trim();
  const n = parseFloat(t);
  return (t!=="" && !isNaN(n) && (raw!=null || /^[\d.,%\s-]+$/.test(t))) ? n : t.toLowerCase();
}
function makeSortable(table){         // click a <th> to sort; skips headers marked data-nosort. Idempotent.
  if (table.dataset.sortWired) return;
  table.dataset.sortWired = "1";
  const ths = [...table.tHead.rows[0].cells];
  ths.forEach((th,ci) => {
    if (th.dataset.nosort != null) return;
    th.classList.add("sortable");
    th.onclick = () => {
      const asc = th.dataset.dir !== "asc";
      ths.forEach(t => t.removeAttribute("data-dir"));
      th.dataset.dir = asc ? "asc" : "desc";
      const body = table.tBodies[0];
      [...body.rows].sort((a,b) => {
        const x = cellVal(a.cells[ci]), y = cellVal(b.cells[ci]);
        return x<y ? (asc?-1:1) : x>y ? (asc?1:-1) : 0;
      }).forEach(r => body.appendChild(r));
    };
  });
}
const clearSort = table => [...table.tHead.rows[0].cells].forEach(th => th.removeAttribute("data-dir"));
function fillSelect(sel, vals, labelFn){   // repopulate a filter <select>, keeping the current pick (reverts to "" if gone)
  const cur = sel.value;
  sel.innerHTML = sel.options[0].outerHTML + vals.map(v => `<option value="${v}">${labelFn(v)}</option>`).join("");
  sel.value = cur; if (sel.selectedIndex < 0) sel.value = "";
}
function wireFilter(table, sels, countEl){  // hide rows whose data-<fkey> ≠ the matching select; returns the apply fn
  const run = () => {
    const rows = [...table.tBodies[0].rows];
    rows.forEach(tr => tr.classList.toggle("filtered-out",
      sels.some(s => s.value && (tr.dataset[s.dataset.fkey]||"") !== s.value)));
    if (countEl) countEl.textContent =
      `${rows.filter(r => !r.classList.contains("filtered-out")).length} of ${rows.length} shown`;
  };
  sels.forEach(s => { if (!s.dataset.fwired){ s.dataset.fwired = "1"; s.onchange = run; } });
  return run;
}

/* ───────────────────────── views / chrome ───────────────────────── */
const VIEWS = ["home","setup","exam","review","results","errors","analytics","history","ask","mock","deadlines","guide"];
/* one constant nav in every portal view (dock never reshuffles); exam/review keep their own controls */
const NAV = ["bb-home","bb-start","bb-errors","bb-history","bb-analytics","bb-ask","bb-deadlines"];
const BB = {
  home:      NAV,
  setup:     NAV.concat("bb-begin"),
  exam:      ["bb-pause","bb-end","bb-prev","bb-next","bb-review"],
  review:    ["bb-return","bb-submit"],
  results:   NAV,
  errors:    NAV,
  analytics: NAV,
  history:   NAV,
  ask:       NAV,
  mock:      NAV,
  deadlines: NAV,
  guide:     NAV,
};
/* a mock follows the real rules: forward only, then one review with three changes */
const bbFor = v => quiz && quiz.mock && v==="exam" ? ["bb-quit", quiz.locked ? "bb-review" : "bb-next"]
  : quiz && quiz.mock && v==="review" ? ["bb-quit","bb-submit"] : BB[v] || [];
let view = "home";
function show(v){
  view = v;
  document.body.classList.toggle("exam", v==="exam"||v==="review");
  VIEWS.forEach(x => el("v-"+x).classList.toggle("hidden", x!==v));
  document.querySelectorAll("#bottombar .bb-btn").forEach(b => {
    b.classList.toggle("hidden", !bbFor(v).includes(b.id));
  });
  el("sb-timer").classList.toggle("hidden", !(v==="exam"||v==="review"));
  if (v!=="exam") el("sb-qtimer").classList.add("hidden");
  el("sb-qcount").textContent = "";
  el("sb-title").textContent =
    v==="home" ? "Home" :
    v==="setup" ? "New Quiz" :
    v==="exam"||v==="review" ? SECTIONS[quiz.section].label :
    v==="results" ? "Quiz Results" :
    v==="errors" ? "Error Log" :
    v==="history" ? "Attempt History" :
    v==="ask" ? "Ask AI" : v==="mock" ? "Full mock" : v==="deadlines" ? "Deadlines" : v==="guide" ? "Guide" : "Analytics";
  if (v==="home") renderHome();
  if (v==="errors") renderErrors();
  if (v==="analytics") renderAnalytics();
  if (v==="history") renderHistory();
  if (v==="ask") renderAsk();
  if (v==="mock") renderMock();
  if (v==="deadlines") renderDeadlines();
  if (v!=="exam" && v!=="review") UI.track("open-" + v);
}

/* ───────────────────────── home ───────────────────────── */
function statsFor(pred){
  let att=0, cor=0;
  for (const a of store.attempts) for (const p of a.perQ){
    const q = byId[p.id]; if (!q || !pred(q) || !graded(p)) continue;
    att++; if (p.correct) cor++;
  }
  return {att, cor, acc: att? cor/att : null};
}
function conceptStats(pred = () => true){
  const m = {};
  for (const a of store.attempts) for (const p of a.perQ){
    const q = byId[p.id]; if (!q || !graded(p) || !pred(q)) continue;
    for (const key of conceptsOf(q)){
      (m[key] = m[key] || {att:0,cor:0,t:0,sec:q.section}).att++;
      if (p.correct) m[key].cor++;
      m[key].t += p.time || 0;
    }
  }
  return m;
}
function renderHome(){
  UI.hero();
  const cards = el("home-cards"); cards.innerHTML = "";
  for (const [sec,meta] of Object.entries(SECTIONS)){
    const pool = BANK.filter(q => q.section===sec);
    const tried = pool.filter(q => qlog[q.id]).length;
    const st = statsFor(q => q.section===sec);
    const open = pool.filter(q => qStatus(q.id)==="wrong").length;
    const c = document.createElement("div");
    c.className = "card home-sec sec-" + sec;
    c.innerHTML = `<h3>${meta.label}</h3>
      <div class="big">${st.acc==null ? pool.length : Math.round(st.acc*100)+"%"}</div>
      <div class="mini">${st.att ? `right, from ${st.att} answers` : "questions, no answers yet"}</div>
      ${UI.meter(pool.length ? tried/pool.length : 0)}
      <div class="mini">${tried} of ${pool.length} questions tried</div>
      <div class="home-act"><button class="btn">Practise ${SEC_SHORT[sec]}</button>${open ? `<button class="btn ghost">Drill ${open} mistake${open>1?"s":""}</button>` : ""}</div>`;
    const [go, fix] = c.querySelectorAll("button");
    go.onclick = () => openSetup(sec); if (fix) fix.onclick = () => drill(sec);
    cards.appendChild(c);
  }
  const mk = mockNow(), past = mockList(), m = document.createElement("div");
  m.className = "card home-sec sec-mock";
  m.innerHTML = `<h3>Full mock</h3><div class="big">${mk ? mk.step+"/3" : MOCK_N}</div>
    <div class="mini">${mk ? "sections done" : "questions, in 2 h 15 min"}</div>
    <div class="mock-segs" aria-hidden="true">${(mk ? mk.order : SECS).map((s,i) => `<i class="sec-${s}${mk && i < mk.step ? " on" : ""}"></i>`).join("")}</div>
    <div class="mini">${past.length ? `${past.length} mock${past.length>1?"s":""} taken` : "All three sections, like test day"}</div>
    <div class="home-act"><button class="btn">${mk ? "Continue the mock" : "Take a mock"}</button></div>`;
  m.querySelector("button").onclick = () => show("mock");
  cards.appendChild(m);
  const rec = store.attempts.slice(-8).reverse();
  el("home-norecent").classList.toggle("hidden", rec.length>0);
  const htb = el("home-recent").querySelector("tbody"); htb.innerHTML = "";
  rec.forEach(a => htb.appendChild(attemptTr(a, false)));
  makeSortable(el("home-recent")); clearSort(el("home-recent"));   // rows were just re-appended in default order
  // weak/strong chips
  const cs = Object.entries(conceptStats()).filter(([,v]) => v.att>=4);
  if (cs.length){
    cs.sort((a,b) => a[1].cor/a[1].att - b[1].cor/b[1].att);
    /* the halves must not overlap: slice(-5) reaches back into the weak end below 10
       topics, so early on the same topic was listed as both Needs work and Solid */
    const weak = cs.slice(0, Math.min(5, Math.ceil(cs.length/2)));
    const strong = cs.slice(Math.max(weak.length, cs.length-5)).reverse();
    const topics = (list, cls, hd) => list.length ? `<div class="hd mini">${hd}</div>` +
      list.map(([k,v]) => { const f = Math.round(100*v.cor/v.att);
        return `<div class="topic ${cls}"><span>${esc(k)}</span><b>${f}%</b><i style="--v:${f}%"></i></div>`; }).join("") : "";
    el("home-weak").innerHTML = topics(weak,"w","Needs work") + topics(strong,"s","Solid");
  }
}
function attemptTr(a, withSkip){          // shared row: home recent + full history, click → full report
  const answered = a.perQ.filter(graded).length;
  const skipped = a.perQ.filter(p => !graded(p) && p.self !== "pending").length;
  const acc = answered ? Math.round(100*a.score/answered) : null;
  const when = new Date(a.ts).toLocaleDateString("en-IN",{day:"numeric",month:"short"}) + " " +
    new Date(a.ts).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"});
  const tr = document.createElement("tr");
  tr.className = "click"; tr.dataset.section = a.section;
  tr.innerHTML = `<td data-sortval="${a.ts}">${when}</td>
    <td>${SEC_SHORT[a.section]}${a.mock ? ' <span class="chip">Mock</span>' : ""}</td>
    <td data-sortval="${answered ? a.score/answered : -1}">${a.score}/${answered}</td>
    <td data-sortval="${acc==null?-1:acc}">${acc==null?"—":acc+"%"}</td>` +
    (withSkip ? `<td data-sortval="${skipped}">${skipped
        ? `<button class="pill retry-skip" title="Quiz just these skipped questions">Retake ${skipped}</button>`
        : "—"}</td>` : "") +
    `<td data-sortval="${a.timeUsed}">${fmtT(a.timeUsed)}</td><td>${UI.strip(a.perQ)}</td>`;
  tr.onclick = () => renderResults(a);
  const rb = tr.querySelector(".retry-skip");
  if (rb) rb.onclick = e => { e.stopPropagation(); retrySkipped(a); };
  return tr;
}
/* retake the questions left blank in one past attempt — an explicit qid list, so it
   bypasses setup (no filter can express "these exact questions") */
async function retrySkipped(a){
  const pool = a.perQ.filter(p => !graded(p) && p.self !== "pending")
                     .map(p => byId[p.id]).filter(Boolean);
  if (!pool.length) return UI.tell("Those questions are gone", "They are no longer in the question bank.");
  const mins = Math.round(await UI.dlg({title:`Retake ${pool.length} skipped question${pool.length>1?"s":""}`,
    body:"Only the ones you left blank in this quiz.", input:Math.max(5, pool.length * 2), ok:"Start"}));
  if (!(mins > 0)) return;   // cancelled, blank or non-numeric
  su = {...su, unseen:false};
  startQuiz(pool, pool.length, mins, a.section);
}
function renderHistory(){
  const tb = el("hist-table").querySelector("tbody"); tb.innerHTML = "";
  tabs("hist-tabs", s => store.attempts.filter(a => s==="all" || a.section===s).length, renderHistory);
  const rows = store.attempts.filter(a => inScope(a.section)).reverse();
  rows.forEach(a => tb.appendChild(attemptTr(a, true)));
  el("hist-empty").classList.toggle("hidden", rows.length>0);
  makeSortable(el("hist-table")); clearSort(el("hist-table"));
  wireFilter(el("hist-table"), [], el("hist-count"))();
}

/* ───────────────────────── setup ───────────────────────── */
let su = {section:"quant", types:new Set(), diffs:new Set(["easy","medium","hard"]),
          concepts:new Set(), books:new Set(), unseen:false, status:"all"};
function openSetup(sec){
  su.section = sec || su.section;
  su.types = new Set(BANK.filter(q => q.section===su.section).map(q => q.type));
  su.books = new Set(BANK.filter(q => q.section===su.section).map(q => q.book));
  su.concepts = new Set(); su.status = "all";
  el("su-count").value = SECTIONS[su.section].n;
  el("su-mins").value = 45;
  renderSetup(); show("setup");
}
function pillbtn(txt, on, cb, cls="pill"){
  const b = document.createElement("button");
  b.type = "button"; b.setAttribute("aria-pressed", !!on);
  b.className = cls + (on ? " on":""); b.innerHTML = (cls==="pill" ? '<i class="bub"></i>' : "") + txt;
  b.onclick = () => { const box = b.parentNode, i = [...box.children].indexOf(b), y = box.scrollTop;
    cb(); renderSetup(); box.scrollTop = y;
    const n = box.children[i]; if (n){ n.focus({preventScroll:true}); if (n.classList.contains("on")) n.classList.add("pop"); } };
  return b;
}
function setupBase(){    // every filter except pool status
  return BANK.filter(q => q.section===su.section && su.types.has(q.type) && su.diffs.has(q.difficulty)
    && su.books.has(q.book)
    && (!su.concepts.size || conceptsOf(q).some(c => su.concepts.has(c))));
}
/* pool filters, keyed by qid. Each reads the LATEST result on a question ("wrong" =
   the error is still open); the miss levels sub-divide the open errors by how many
   times you have missed that question, so drilling never serves back ones you fixed.
   The error log filters open/fixed and miss-count independently — there they compose. */
const STATUS_MATCH = {
  all:         () => true,
  unattempted: id => qStatus(id)==="unattempted",
  attempted:   id => qStatus(id)!=="unattempted",
  wrong:       id => qStatus(id)==="wrong",
  miss1:       id => qStatus(id)==="wrong" && misses(id)===1,
  miss2:       id => qStatus(id)==="wrong" && misses(id)>=2,
  miss3:       id => qStatus(id)==="wrong" && misses(id)>=3,
  miss4:       id => qStatus(id)==="wrong" && misses(id)>=4,
  miss5:       id => qStatus(id)==="wrong" && misses(id)>=5,
  correct:     id => qStatus(id)==="correct",
};
const STATUS_LABEL = {all:"All (mixed)", unattempted:"Unattempted", attempted:"Attempted",
  wrong:"Errors only", correct:"Correct only", miss1:"Errors · missed once",
  miss2:"Errors · missed 2+ times", miss3:"Errors · missed 3+ times",
  miss4:"Errors · missed 4+ times", miss5:"Errors · missed 5+ times"};
function setupPool(){
  return setupBase().filter(q => STATUS_MATCH[su.status](q.id));
}
function renderSetup(){
  const secQ = BANK.filter(q => q.section===su.section);
  el("su-secs").innerHTML = "";
  SECS.forEach(s => { const b = document.createElement("button"); b.type = "button";
    b.className = s===su.section ? "on" : ""; b.setAttribute("aria-pressed", s===su.section);
    b.innerHTML = `<b>${SEC_SHORT[s]}</b><span>${SECTIONS[s].n} questions, ${SESSION_MINS} min</span>`;
    b.onclick = () => openSetup(s); el("su-secs").appendChild(b); });
  const types = [...new Set(secQ.map(q => q.type))];
  el("su-types").innerHTML = "";
  types.forEach(t => el("su-types").appendChild(pillbtn(
    `${TYPE_LABEL[t]} (${secQ.filter(q=>q.type===t).length})`, su.types.has(t),
    () => su.types.has(t) ? su.types.delete(t) : su.types.add(t))));
  el("su-diffs").innerHTML = "";
  ["easy","medium","hard"].forEach(d => el("su-diffs").appendChild(pillbtn(
    d[0].toUpperCase()+d.slice(1) + ` (${secQ.filter(q=>q.difficulty===d).length})`, su.diffs.has(d),
    () => su.diffs.has(d) ? su.diffs.delete(d) : su.diffs.add(d))));
  const books = [...new Set(secQ.map(q => q.book))];
  el("su-books-grp").classList.toggle("hidden", books.length < 2);
  el("su-books").innerHTML = "";
  books.forEach(b => el("su-books").appendChild(pillbtn(
    `${BOOK_LABEL[b]} (${secQ.filter(q=>q.book===b).length})`, su.books.has(b),
    () => su.books.has(b) ? su.books.delete(b) : su.books.add(b))));
  const cmap = {};
  secQ.forEach(q => conceptsOf(q).forEach(k => cmap[k] = (cmap[k]||0)+1));
  el("su-concepts").innerHTML = "";
  Object.entries(cmap).sort((a,b) => b[1]-a[1]).forEach(([k,n]) =>
    el("su-concepts").appendChild(pillbtn(`${esc(k)} (${n})`, su.concepts.has(k),
      () => su.concepts.has(k) ? su.concepts.delete(k) : su.concepts.add(k))));
  const base = setupBase();
  const cnt = Object.fromEntries(Object.keys(STATUS_MATCH).map(k =>
    [k, base.filter(q => STATUS_MATCH[k](q.id)).length]));
  el("su-status").innerHTML = "";
  Object.keys(STATUS_MATCH)
    /* hide miss levels you have not reached yet — but never hide the one you have picked */
    .filter(k => !k.startsWith("miss") || cnt[k] || su.status===k)
    .forEach(k => el("su-status").appendChild(
      pillbtn(`${STATUS_LABEL[k]} (${cnt[k]})`, su.status===k, () => su.status=k)));
  el("su-unseen").className = "pill" + (su.unseen ? " on":"");
  const pool = setupPool();
  el("setup-pool").textContent = pool.length;
  el("setup-pool").className = pool.length < +el("su-count").value ? "short" : "";
}
el("su-unseen").onclick = () => { su.unseen = !su.unseen; renderSetup(); };
el("su-count").oninput = renderSetup;

/* ───────────────────────── exam engine ───────────────────────── */
let quiz = null, timerInt = null, qShownAt = null, shownQid = null;

function startQuiz(pool, count, mins, section, mock){
  // prefer least-seen, shuffle within seen-count groups; a mock arrives already picked and in order
  const shuffled = mock ? pool : pool.map(q => [Math.random(), store.seen[q.id]||0, q])
    .sort((a,b) => su.unseen ? (a[1]-b[1] || a[0]-b[0]) : a[0]-b[0])
    .slice(0, count).map(x => x[2]);
  if (!shuffled.length) return void UI.tell("No questions match", "Loosen a filter and try again.");
  quiz = {
    ts: Date.now(), section, qids: shuffled.map(q => q.id),
    answers:{}, flags:{}, times:{}, attempted:{},
    secsLeft: mins*60, plannedSecs: mins*60, total: shuffled.length, idx: 0, paused:false, mock,
  };
  UI.track((mock ? "mock-section-" : "quiz-start-") + section);
  shuffled.forEach(q => store.seen[q.id] = (store.seen[q.id]||0)+1);
  /* a new quiz must not inherit the previous one's clock: renderQ stamps Date.now()-qShownAt
     onto its first question, which would bank all the wall-clock time since the last quiz */
  qShownAt = null; shownQid = null;
  save(); saveActive();
  show("exam"); renderQ(); startTimer();
}
function resumeQuiz(act){
  quiz = act; quiz.qids = act.qids.filter(id => byId[id]); quiz.total = quiz.qids.length;
  quiz.idx = Math.min(quiz.idx || 0, quiz.total - 1); quiz.paused = false;
  qShownAt = null; shownQid = null;
  show("exam"); renderQ(); startTimer();
}
/* every answer goes through here, so the mock's three-change limit holds for clicks, keys and two-part tables */
const changed = id => (quiz.locked[id]||"") !== (quiz.answers[id]||"");
const changesLeft = () => 3 - quiz.qids.filter(changed).length;
function setAnswer(id, v){
  if (quiz.locked && !changed(id) && changesLeft() < 1) return UI.toast("You have used your three changes");
  if (v) quiz.answers[id] = v; else delete quiz.answers[id];
  saveActive(); renderQ();
}
function startTimer(){
  clearInterval(timerInt);
  timerInt = setInterval(() => {
    if (!quiz || quiz.paused) return;
    quiz.secsLeft--;
    updateTimer();
    if (quiz.secsLeft % 15 === 0) saveActive();
    if (quiz.secsLeft <= 0){ stampTime(); submitQuiz(true); }
  }, 1000);
  updateTimer();
}
function updateTimer(){
  const t = el("sb-timer");
  t.textContent = fmtClock(Math.max(quiz.secsLeft,0));
  t.classList.toggle("low", quiz.secsLeft <= 300);
  const inQ = view==="exam" && qShownAt != null;
  el("sb-qtimer").classList.toggle("hidden", !inQ);
  if (inQ) el("sb-qtimer").textContent =
    "Q " + fmtT((quiz.times[quiz.qids[quiz.idx]]||0) + (Date.now()-qShownAt)/1000);
}
function stampTime(){
  if (qShownAt == null) return;
  const id = quiz.qids[quiz.idx];
  quiz.times[id] = (quiz.times[id]||0) + Math.round((Date.now()-qShownAt)/1000);
  qShownAt = null;
}
function renderQ(){
  const id = quiz.qids[quiz.idx], q = byId[id];
  stampTime();          // bank elapsed time before re-arming the clock (a same-question re-render — option click, flag, keyboard — otherwise discards it). No-ops after nav, which already stamped.
  qShownAt = Date.now();
  el("ex-qnum").textContent = `Question ${quiz.idx+1} of ${quiz.total}`;
  el("sb-qcount").textContent = `· Question ${quiz.idx+1} of ${quiz.total}`;
  el("ex-type").textContent = TYPE_LABEL[q.type];
  el("ex-diff").textContent = q.difficulty; el("ex-diff").className = "chip "+q.difficulty;
  el("ex-book").textContent = BOOK_LABEL[q.book];
  el("ex-flag").classList.toggle("on", !!quiz.flags[id]);
  if (id !== shownQid){            // options and the flag re-render this view; leave the reader's scroll alone
    shownQid = id; el("ex-q").innerHTML = qHTML(q);
    const two = !!q.stim;
    el("ex-split").className = two ? "two" : "";
    el("ex-stim").classList.toggle("hidden", !two);
    el("ex-stim").innerHTML = two ? passHTML(q) : ""; el("ex-stim").scrollTop = 0;
  }
  // options
  const opts = el("ex-opts"); opts.innerHTML = "";
  if (q.mode === "choice"){
    LETTERS.forEach((L,i) => {
      const o = document.createElement("div");
      o.className = "opt" + (quiz.answers[id]===L ? " sel":"");
      o.innerHTML = `<span class="rad"></span><b>${L}</b>` + `<span>${q.type==="DS" ? DS_TEXT[i] : tx(q.opts[i], isMath(q))}</span>`;
      o.onclick = () => setAnswer(id, quiz.answers[id]===L ? null : L);
      opts.appendChild(o);
    });
  } else if (q.mode === "tpa"){
    renderTPA(q, opts);
  }
  el("bb-prev").disabled = quiz.idx===0;
  el("bb-next").disabled = !quiz.mock && quiz.idx===quiz.total-1;
  updateTimer();
}
/* the real TPA control: two radio columns over shared option rows, exactly one
   pick per column. Clicking the picked radio again clears that column. */
function renderTPA(q, host){
  const cur = (quiz.answers[q.id] || "__").padEnd(2, "_");
  const t = document.createElement("table");
  t.className = "tpa";
  t.innerHTML = `<thead><tr><th>${tx(q.cols[0],true)}</th><th>${tx(q.cols[1],true)}</th><th></th></tr></thead>`;
  const tb = document.createElement("tbody");
  q.opts.forEach((o, i) => {
    const L = RL(i), tr = document.createElement("tr");
    if (cur.includes(L)) tr.className = "picked";
    tr.innerHTML = `<td class="pick"><span class="rad${cur[0]===L?" on":""}"></span></td>
      <td class="pick"><span class="rad${cur[1]===L?" on":""}"></span></td><td class="ov">${tx(o,true)}</td>`;
    [0,1].forEach(c => tr.children[c].onclick = () => pickTPA(q.id, c, L));
    tb.appendChild(tr);
  });
  t.appendChild(tb);
  host.appendChild(t);
  const hint = document.createElement("div");
  hint.className = "tpa-hint";
  hint.textContent = "Make only two selections, one in each column.";
  host.appendChild(hint);
}
function pickTPA(id, col, L){
  const a = (quiz.answers[id] || "__").padEnd(2, "_").split("");
  a[col] = a[col] === L ? "_" : L;
  const v = a.join("");
  setAnswer(id, v === "__" ? null : v);
}
function nav(d){
  if (quiz.mock){
    if (d < 0 || quiz.locked) return;
    if (!isAnswered(quiz.qids[quiz.idx])) return UI.toast("Answer this question to move on");
    if (quiz.idx === quiz.total-1) return renderReview();
  }
  stampTime();
  quiz.idx = Math.max(0, Math.min(quiz.total-1, quiz.idx+d));
  saveActive(); renderQ();
}
function renderReview(){
  stampTime();
  if (quiz.mock && !quiz.locked){ quiz.locked = {...quiz.answers}; saveActive(); }
  el("rev-note").textContent = quiz.mock
    ? `Open any question to check it. You can change ${changesLeft()} more answer${changesLeft()===1?"":"s"}, as in the real exam.`
    : "Click a question to return to it, or submit the section. Flagged questions show a gold stripe.";
  const g = el("rev-grid"); g.innerHTML = "";
  quiz.qids.forEach((id,i) => {
    const c = document.createElement("div");
    const done = isAnswered(id) || quiz.attempted[id];
    c.className = "rev-cell" + (done ? " answered":"") + (quiz.flags[id] ? " flagged":"");
    c.innerHTML = `<div class="n">${i+1}</div><div class="st">${done ? (quiz.answers[id]||"✓") : "—"}</div>`;
    c.onclick = () => { quiz.idx = i; show("exam"); renderQ(); };
    g.appendChild(c);
  });
  show("review");
}
function submitQuiz(auto){
  clearInterval(timerInt);
  const perQ = quiz.qids.map(id => {
    const q = byId[id], ans = quiz.answers[id] || null;
    let correct = null;
    /* a half-filled TPA ("E_") is not an attempt — it grades as skipped, like a blank */
    if (q.answer) correct = isAnswered(id) ? ans === q.answer : null;
    return {id, ans, correct, time: quiz.times[id]||0, flag: !!quiz.flags[id],
            self: q.mode==="self" ? (quiz.attempted[id] ? "pending" : false) : undefined};
  });
  const attempt = {
    ts: quiz.ts, section: quiz.section, total: quiz.total,
    timeUsed: quiz.plannedSecs - Math.max(0, quiz.secsLeft),
    perQ, score: perQ.filter(p => p.correct===true).length, mock: quiz.mock,
  };
  // error log
  for (const p of perQ){
    const q = byId[p.id];
    if (p.correct === false){
      store.errors[p.id] = Object.assign(store.errors[p.id] || {note:"",reviewed:false},
        {ts: Date.now(), yourAns: p.ans, time: p.time, fixed: false});
    } else if (p.correct === true && store.errors[p.id]) store.errors[p.id].fixed = true;
  }
  store.attempts.push(attempt);
  save();
  dropActive(quiz.section); quiz = null;
  UI.track("quiz-finish-" + attempt.section);
  if (attempt.mock) mockStep(attempt); else { UI.submitted(); renderResults(attempt); }
  if (auto){ UI.closeDialogs(); UI.tell("Time is up", "The section was submitted for you."); }
}
/* ───────────────────────── results ───────────────────────── */
let lastAttempt = null;
function renderResults(a){
  lastAttempt = a;
  const answered = a.perQ.filter(graded);
  const skipped = a.perQ.filter(p => !graded(p) && p.self !== "pending").length;
  el("res-title").textContent = SEC_SHORT[a.section] + ", " +
    new Date(a.ts).toLocaleDateString("en-IN",{day:"numeric",month:"short"}) + " " +
    new Date(a.ts).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"});
  el("res-score").textContent = a.score + "/" + answered.length;   // ponytail: denominator = graded only; skipped gets its own card
  el("res-score-sub").textContent = "of answers right";
  el("res-skipped").textContent = skipped;
  el("res-retry").classList.toggle("hidden", !skipped);
  el("res-acc").textContent = answered.length ? Math.round(100*a.score/answered.length) + "%" : "—";
  el("res-time").textContent = fmtT(a.timeUsed);
  el("res-avg").textContent = fmtT(a.total ? a.timeUsed/a.total : 0);
  el("res-selfgrade-note").classList.toggle("hidden", !a.perQ.some(p => p.self==="pending"));
  /* an extract.py rerun can drop questions an older attempt referenced. Every other
     render guards on byId; the blocks below need q, so they read `known`. The counts
     above don't — they stay on a.perQ so the score still reflects what you sat. */
  const known = a.perQ.filter(p => byId[p.id]);
  const groupBars = (fn, tgt) => {
    const m = {};
    known.forEach(p => { const q=byId[p.id]; const k = fn(q);
      (m[k]=m[k]||{a:0,c:0}); if(graded(p)){m[k].a++; if(p.correct)m[k].c++;} });
    el(tgt).innerHTML = Object.entries(m).map(([k,v]) => bar(k, v.a? v.c/v.a : 0, `${v.c}/${v.a}`)).join("");
  };
  groupBars(q => q.difficulty, "res-bydiff");
  groupBars(q => TYPE_LABEL[q.type], "res-bytype");
  const slow = [...known].sort((x,y) => y.time-x.time).slice(0,5);
  el("res-slow").innerHTML = slow.map(p => { const q = byId[p.id];
    return bar(`${q.id} · ${q.difficulty}`, Math.min(p.time/240,1), fmtT(p.time)); }).join("");
  const tb = el("res-table").querySelector("tbody"); tb.innerHTML = "";
  const RES_RANK = {wrong:0, skipped:1, self:2, correct:3};
  known.forEach((p,i) => {
    const q = byId[p.id];
    const st = p.self==="pending" ? "self" : !graded(p) ? "skipped" : p.correct ? "correct" : "wrong";
    const res = st==="self" ? `<span class="chip">self-mark</span>` :
                st==="skipped" ? `<span class="chip">skipped</span>` :
                st==="correct" ? `<span class="ok">✓</span>` : `<span class="bad">✗</span>`;
    const tr = document.createElement("tr");
    tr.className = "click"; tr.dataset.result = st; tr.dataset.type = q.type;
    tr.innerHTML = `<td>${i+1}</td><td data-sortval="${qKey(q)}">${q.id}</td><td class="mini">${BOOK_LABEL[q.book].replace(" 2024–25","")}</td><td>${q.type}</td>
      <td data-sortval="${DIFF_RANK[q.difficulty]??9}">${q.difficulty}</td>
      <td>${esc(ansLabel(q, p.ans))||"—"}</td><td>${esc(ansLabel(q, q.answer))||"see expl."}</td>
      <td data-sortval="${RES_RANK[st]}">${res}</td><td data-sortval="${p.time}">${fmtT(p.time)}</td><td class="mini">Open</td>`;
    tr.onclick = () => openQModal(q, p, a, tr);
    tb.appendChild(tr);
  });
  UI.results(a, known, [...tb.rows]);
  fillSelect(el("res-ftype"), [...new Set(known.map(p => byId[p.id].type))], t => TYPE_LABEL[t]);
  makeSortable(el("res-table")); clearSort(el("res-table"));
  wireFilter(el("res-table"), [el("res-fresult"), el("res-ftype")], el("res-fcount"))();
  show("results");
}
function bar(lbl, frac, val, cls){
  return `<div class="bar-row${cls?" "+cls:""}"><span class="lbl" title="${esc(lbl)}">${esc(lbl)}</span>
    <span class="trk"><span class="fil" style="width:${Math.round(frac*100)}%"></span></span>
    <span class="val">${val}</span></div>`;
}

/* ───────────────────────── question modal ───────────────────────── */
/* Verbal explanations are text (bank/expl.js); Quant and DI ones are maths, so one clean cut from the book each */
const explHTML = q => q.section === "verbal"
  ? `<div class="expl">${(window.GMAT_EXPL[q.id]||[]).map(([a,t]) =>
      `<p${a.length===1 ? ` class="why${a===q.answer?" key":""}"` : ""}>${a ? `<b>${a}</b>` : ""}<span>${esc(t).replace(/^Correct\./,"<strong>Correct.</strong>")}</span></p>`).join("")}</div>`
  : `<div class="escroll"><img class="eimg" loading="lazy" src="bank/ex/${q.id}.png" alt="Worked explanation from the book" onload="this.classList.toggle('wide',this.naturalWidth>850)"></div>`;
let qmRow = null;                       // the table row the modal was opened from (drives ‹ ›)
function openQModal(q, p, attempt, row){
  qmRow = row || null;
  el("m-title").textContent = q.id + " — " + TYPE_LABEL[q.type];
  el("m-chips").textContent = BOOK_LABEL[q.book] + " · " + (q.difficulty||"") + (q.concept ? " · " + q.concept : "");
  let h = "";
  if (q.stim) h += `<div class="pass">${passHTML(q)}</div>`;
  h += `<div class="qtext">${qHTML(q)}</div>`;
  if (q.type === "PS" || !isMath(q)) h += `<ol class="olist">${q.opts.map(o => `<li>${tx(o,isMath(q))}</li>`).join("")}</ol>`;
  if (q.mode === "tpa") h += `<ul class="olist">${q.opts.map(o => `<li>${tx(o,true)}</li>`).join("")}</ul>`;
  if (p) h += `<div class="ans-line">Your answer: <b>${esc(ansLabel(q, p.ans))||"—"}</b></div>`;
  const hist = qlog[q.id] || [];
  if (hist.length) h += `<div class="ans-line mini">History: ` +
    hist.map(e => `<span class="${e.correct?'ok':'bad'}">${e.correct?'✓':'✗'}</span> ` +
      `${new Date(e.ts).toLocaleDateString("en-IN",{day:"numeric",month:"short"})} · ${fmtT(e.time)}`).join(" &nbsp;·&nbsp; ") +
    ` &nbsp;(${hist.filter(e=>e.correct).length} right / ${hist.filter(e=>!e.correct).length} wrong of ${hist.length})</div>`;
  // correct answer + explanation stay hidden until revealed (try the question again first)
  h += `<details class="reveal"><summary>Show the answer and explanation</summary>
    <div class="ans-line">Correct answer: <b>${esc(ansLabel(q, q.answer))||"see explanation"}</b></div>` +
    explHTML(q) +
    `</details>`;
  if (p && p.self === "pending" && attempt){
    h += `<div class="selfgrade"><b>Self-mark:</b>
      <button class="btn" id="sg-right">I got it right</button>
      <button class="btn ghost" id="sg-wrong">I got it wrong</button></div>`;
  }
  el("m-body").innerHTML = h;
  if (p && p.self === "pending" && attempt){
    el("sg-right").onclick = () => selfMark(p, attempt, true);
    el("sg-wrong").onclick = () => selfMark(p, attempt, false);
  }
  el("modal").classList.remove("hidden");
  qmSync();
}
/* step to the adjacent visible row and let its own click handler reopen the modal —
   works for any table (results, error log) and follows the live sort/filter order */
const qmSibs = () => [...qmRow.parentNode.rows].filter(r => !r.classList.contains("filtered-out"));
function qmSync(){
  const rows = qmRow ? qmSibs() : [], i = rows.indexOf(qmRow);
  el("m-nav").classList.toggle("hidden", rows.length < 2);
  el("m-prev").disabled = i <= 0;
  el("m-next").disabled = i < 0 || i >= rows.length - 1;
}
function qmStep(d){
  if (!qmRow) return;
  const rows = qmSibs(), nxt = rows[rows.indexOf(qmRow) + d];
  if (nxt) (nxt.querySelector("a") || nxt).click();
}
el("m-prev").onclick = () => qmStep(-1);
el("m-next").onclick = () => qmStep(1);
/* self-marking a still-pending TPA is allowed even on a historic attempt — it completes
   the grading; already-graded rows never show the buttons, so history is never rewritten */
function selfMark(p, attempt, right){
  p.self = right; p.correct = right;
  if (right) attempt.score++;
  const q = byId[p.id];
  if (!right) store.errors[p.id] = Object.assign(store.errors[p.id]||{note:"",reviewed:false},
    {ts:Date.now(), yourAns:p.ans, time:p.time, fixed:false});
  else if (store.errors[p.id]) store.errors[p.id].fixed = true;
  save();
  el("modal").classList.add("hidden");
  renderResults(attempt);
}
el("m-close").onclick = () => el("modal").classList.add("hidden");
el("modal").onclick = e => { if (e.target === el("modal")) el("modal").classList.add("hidden"); };

/* ───────────────────────── error log ───────────────────────── */
let elShown = [];                     // the questions the error-log filters are currently showing
function renderErrors(){
  fillSelect(el("el-type"), [...new Set(BANK.filter(q => inScope(q.section)).map(q => q.type))], t => TYPE_LABEL[t]);
  const all = Object.entries(store.errors).map(([id,e]) => ({id, e, q: byId[id]}));
  const rows = all.filter(r => r.q);
  const gone = all.length - rows.length;   // ids the bank no longer has (extract.py rerun) — kept in storage, unrenderable; say so instead of silently dropping them
  const f = {type: el("el-type").value, diff: el("el-diff").value,
             state: el("el-state").value};
  /* miss filter: "" = any, "=N" = exactly N times wrong, "N" = N or more */
  const mv = el("el-miss").value;
  const missOk = !mv ? () => true
    : mv[0] === "=" ? id => misses(id) === +mv.slice(1)
    : id => misses(id) >= +mv;
  /* the breakdown IS the difficulty view, so it ignores the difficulty filter —
     feeding it diff-filtered rows leaves medium/hard structurally 0 */
  const stateOk = r => (!f.state || (f.state==="open" ? !r.e.fixed : r.e.fixed)) && missOk(r.id);
  tabs("el-tabs", s => rows.filter(r => (s==="all" || r.q.section===s) && stateOk(r) && (!f.diff || r.q.difficulty===f.diff)).length, renderErrors);
  const pre = rows.filter(r => inScope(r.q.section) &&
    (!f.type || r.q.type===f.type) &&
    stateOk(r));
  const shown = pre.filter(r => !f.diff || r.q.difficulty===f.diff)
    .sort((a,b) => b.e.ts - a.e.ts);
  elShown = shown.map(r => r.q);            // exactly what "↻ Quiz these" will quiz
  el("el-quiz").classList.toggle("hidden", !shown.length);
  el("el-count").textContent = `${shown.length} shown · ${rows.filter(r => inScope(r.q.section) && !r.e.fixed).length} still open` +
    (gone ? ` · ${gone} no longer in the bank` : "");
  renderErrBreakdown(pre, f.diff);
  el("el-empty").classList.toggle("hidden", shown.length>0);
  const tb = el("el-table").querySelector("tbody"); tb.innerHTML = "";
  shown.forEach(({id,e,q}) => {
    const cnt = (qlog[id]||[]).length, miss = misses(id);
    const tr = document.createElement("tr");
    tr.innerHTML = `<td data-sortval="${qKey(q)}"><a href="#" style="color:var(--blue-dk);font-weight:600">${id}</a></td>
      <td class="mini">${BOOK_LABEL[q.book].replace(" 2024–25","")}</td>
      <td>${q.type}</td><td data-sortval="${DIFF_RANK[q.difficulty]??9}">${q.difficulty}</td><td>${esc(q.concept||"—")}</td>
      <td class="mini" data-sortval="${e.ts}">${new Date(e.ts).toLocaleDateString("en-IN",{day:"numeric",month:"short"})}</td>
      <td>${esc(ansLabel(q, e.yourAns))||"—"} → ${esc(ansLabel(q, q.answer))||"?"}</td>
      <td data-sortval="${miss}">${cnt}${cnt ? " · " + qlog[id].slice(-3).map(x =>
        `<span class="${x.correct?'ok':'bad'}">${x.correct?'✓':'✗'}</span>`).join("") : ""}${
        miss > 1 ? ` <b class="bad">×${miss}</b>` : ""}</td>
      <td>${e.fixed ? '<span class="ok">fixed</span>' : '<span class="bad">open</span>'}</td>
      <td><input type="text" class="note-in" aria-label="Note" placeholder="Add a note" value="${esc(e.note||"")}"></td>
      <td style="text-align:center"><input type="checkbox" aria-label="Reviewed" ${e.reviewed?"checked":""}></td>`;
    /* the log already stores what you answered — pass it so the modal shows it (no attempt ⇒ no self-mark buttons) */
    tr.querySelector("a").onclick = ev => { ev.preventDefault(); openQModal(q, {ans:e.yourAns, time:e.time}, null, tr); };
    tr.querySelector(".note-in").onchange = ev => { e.note = ev.target.value; save(); };
    tr.querySelector("[type=checkbox]").onchange = ev => { e.reviewed = ev.target.checked; save(); };
    tb.appendChild(tr);
  });
  makeSortable(el("el-table")); clearSort(el("el-table"));
}
// error counts by book × difficulty (per section) and by topic — built from the filtered rows
function renderErrBreakdown(shown, diff){
  const box = el("el-break");
  const dh = d => d === diff ? `<th style="color:var(--blue-dk)">${d} ▾</th>` : `<th>${d}</th>`;
  if (!shown.length){ box.innerHTML = `<div class="mini">Nothing to break down.</div>`; return; }
  const bySec = {};
  shown.forEach(({q}) => (bySec[q.section] ||= []).push(q));
  const cell = n => n ? `<td>${n}</td>` : `<td class="mini">·</td>`;
  box.innerHTML = Object.keys(SECTIONS).filter(s => bySec[s]).map(s => {
    const qs = bySec[s], books = [...new Set(qs.map(q => q.book))].sort((a,b) => BOOK_RANK[a]-BOOK_RANK[b]);
    const n = (b,d) => qs.filter(q => (!b || q.book===b) && (!d || q.difficulty===d)).length;
    const topics = {};
    qs.forEach(q => conceptsOf(q).forEach(k => topics[k] = (topics[k]||0) + 1));
    return `<div style="margin-bottom:14px">
      <div class="mini" style="font-weight:700;margin-bottom:4px">${SEC_SHORT[s]} · ${qs.length} error${qs.length>1?"s":""}</div>
      <table class="tbl"><thead><tr><th>Book</th>${DIFFS.map(dh).join("")}<th>total</th></tr></thead><tbody>
        ${books.map(b => `<tr><td class="mini">${BOOK_LABEL[b].replace(" 2024–25","")}</td>
          ${DIFFS.map(d => cell(n(b,d))).join("")}<td><b>${n(b,null)}</b></td></tr>`).join("")}
        <tr><td class="mini"><b>all books</b></td>${DIFFS.map(d => `<td><b>${n(null,d)}</b></td>`).join("")}
          <td><b>${qs.length}</b></td></tr>
      </tbody></table>
      <div class="mini" style="margin-top:6px">${Object.entries(topics).sort((a,b) => b[1]-a[1])
        .map(([t,c]) => `${esc(t)} <b>${c}</b>`).join(" · ")}</div>
    </div>`;
  }).join("");
}
["el-type","el-diff","el-state","el-miss"].forEach(id => el(id).onchange = renderErrors);
/* quiz exactly the rows the filters are showing — an explicit qid list, so like
   retrySkipped it bypasses setup (no setup filter can express "these exact questions") */
el("el-quiz").onclick = async () => {
  const qs = elShown;
  if (!qs.length) return UI.tell("Nothing to quiz", "No questions match these filters.");
  const secs = [...new Set(qs.map(q => q.section))];
  /* startQuiz files the attempt under one section; with a mixed pool pick the majority
     and say so, rather than silently mislabelling it in History */
  const sec = secs.map(s => [qs.filter(q => q.section===s).length, s]).sort((a,b) => b[0]-a[0])[0][1];
  const mins = Math.round(await UI.dlg({title:`Quiz ${qs.length} question${qs.length>1?"s":""}`,
    body: secs.length > 1 ? `This mixes ${secs.map(s => SEC_SHORT[s]).join(" and ")}. It will be saved under ${SEC_SHORT[sec]}.` : "Exactly the questions in the list.",
    input:Math.max(5, qs.length * 2), ok:"Start"}));
  if (!(mins > 0)) return;   // cancelled, blank or non-numeric
  su = {...su, unseen:false};
  startQuiz(qs, qs.length, mins, sec);
};
// results column toggles (Your ans. / Correct hidden by default via the table's hide-* classes)
el("res-col-ans").onchange = e => el("res-table").classList.toggle("hide-ans", !e.target.checked);
el("res-col-correct").onchange = e => el("res-table").classList.toggle("hide-correct", !e.target.checked);
el("el-col-yc").onchange = e => el("el-table").classList.toggle("hide-yc", !e.target.checked);  // Your→Correct hidden by default

/* ───────────────────────── analytics v3 — D3 chart studio ───────────────────────── */
let AN3 = {};                              // chart inks, re-read from the theme on every render
const an3Inks = () => { const c = getComputedStyle(document.documentElement), v = n => c.getPropertyValue("--"+n).trim();
  AN3 = {ink:v("txt"), mut:v("muted"), line:v("line"), soft:v("sunk"), acc:v("blue"), red:v("neg"), on:v("on-mark"),
         quant:v("quant"), di:v("di"), verbal:v("verbal")}; };
let an3TipEl = null;                       // one shared tooltip node for every chart
function an3Tip(){
  if (!an3TipEl){ an3TipEl = document.createElement("div"); an3TipEl.className = "an3-tip";
    document.body.appendChild(an3TipEl); }
  return an3TipEl;
}
function an3Bind(sel, html){               // hover tooltip on a d3 selection; html(datum, element)
  sel.classed("hov", true)
    .on("pointerenter", function(e,d){ an3Tip().innerHTML = html(d, this); an3Tip().style.opacity = 1; })
    .on("pointermove",  e => { const t = an3Tip();
      t.style.left = Math.min(e.clientX+14, innerWidth-260)+"px"; t.style.top = (e.clientY-12)+"px"; })
    .on("pointerleave", () => an3Tip().style.opacity = 0);
}
function renderAnalytics(){
  an3Inks();
  tabs("an-tabs", s => { const st = statsFor(q => s==="all" || q.section===s); return st.acc==null ? "" : Math.round(st.acc*100)+"%"; }, renderAnalytics);
  const A = store.attempts.filter(a => inScope(a.section)), bank = BANK.filter(q => inScope(q.section)), secsIn = SECS.filter(inScope);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const agg = fn => {                  // {key:{a: attempted, c: correct, t: seconds}} over all graded rows
    const m = {};
    for (const a of A) for (const p of a.perQ){
      const q = byId[p.id]; if (!q || !graded(p)) continue;
      const k = fn(q, p); (m[k]=m[k]||{a:0,c:0,t:0}).a++; if (p.correct) m[k].c++; m[k].t += p.time || 0;
    }
    return m;
  };
  // hero: KPI tiles + 3D coverage ring
  const ov = statsFor(q => inScope(q.section));
  let totT = 0, totG = 0;
  for (const a of A) for (const p of a.perQ) if (graded(p)){ totG++; totT += p.time || 0; }
  const seen = bank.filter(q => qlog[q.id]).length;
  const kpi = (num, lbl, sub) => `<div class="an3-stat"><div class="kpi-num">${num}</div>
    <div class="kpi-lbl">${lbl}</div><div class="kpi-sub">${sub}</div></div>`;
  el("an3-kpis").innerHTML =
    kpi(ov.acc==null ? "0%" : Math.round(ov.acc*100)+"%", "Overall accuracy", `${ov.cor}/${ov.att} correct`) +
    kpi(seen, "Questions seen", `of ${bank.length} in bank`) +
    kpi(totG ? fmtT(totT/totG) : "0:00", "Avg / question", "across all attempts") +
    kpi(A.length, "Quizzes taken", `${totG} answered`);
  el("an3-cov").textContent = Math.round(100*seen/bank.length) + "%";
  el("an3-cov-sub").textContent = `${seen} of ${bank.length}`;
  const covDeg = seen ? Math.max(seen/bank.length, 0.004) * 360 : 0;   // static conic donut — no animation
  el("an3-donut").style.background =
    `conic-gradient(${AN3.acc} ${covDeg}deg, ${AN3.soft} ${covDeg}deg)`;

  if (!window.d3){ el("an3-heat").innerHTML = '<div class="an3-empty">Charts unavailable — vendor/d3.min.js missing.</div>'; return; }
  const svgIn = (id, W, H) => d3.select("#"+id).html("").append("svg")
    .attr("viewBox", `0 0 ${W} ${H}`).attr("preserveAspectRatio", "xMidYMid meet");
  const wide = id => Math.max(300, Math.min(620, el(id).clientWidth || 560));   // draw at real pixels so type never shrinks
  const emptyMsg = (id, msg) => { el(id).innerHTML = `<div class="an3-empty">${msg}</div>`; };

  // accuracy — one bubble per section × difficulty, filled to the share you got right
  try{
    const sd = agg(q => q.section+"|"+q.difficulty), secs = secsIn;
    const W=wide("an3-heat"), left=64, cw=(W-left)/3, R=Math.min(44,cw/2-10), rh=R*2+44, H=26+secs.length*rh;
    const sv = svgIn("an3-heat", W, H);
    DIFFS.forEach((d,i) => sv.append("text").attr("x",left+i*cw+cw/2).attr("y",14).attr("text-anchor","middle")
      .attr("font-size",13).attr("fill",AN3.mut).text(d));
    secs.forEach((s,r) => { const cy = 32+r*rh+R;
      sv.append("text").attr("x",0).attr("y",cy+5).attr("font-size",15).attr("font-weight",650).attr("fill",AN3.ink).text(SEC_SHORT[s]);
      DIFFS.forEach((d,c) => { const v = sd[s+"|"+d], cx = left+c*cw+cw/2, f = v ? v.c/v.a : 0, id = `f-${s}-${d}`, g = sv.append("g");
        g.append("clipPath").attr("id",id).append("circle").attr("cx",cx).attr("cy",cy).attr("r",R-4);
        g.append("circle").attr("cx",cx).attr("cy",cy).attr("r",R).attr("fill","transparent").attr("stroke",v ? AN3[s] : AN3.line).attr("stroke-width",2);
        const lvl = g.append("rect").attr("class","lvl").attr("clip-path",`url(#${id})`).attr("x",cx-R).attr("width",R*2)
          .attr("y",cy+R-4-2*(R-4)*f).attr("height",2*(R-4)*f).attr("fill",AN3[s]);
        if (window.gsap && !reduce && v) gsap.from(lvl.node(), {attr:{y:cy+R, height:0}, duration:1.1, delay:.06*c+.1*r, ease:"power3.out"});
        g.append("text").attr("x",cx).attr("y",cy+R+20).attr("text-anchor","middle").attr("font-size",15).attr("font-weight",650)
          .attr("fill",v ? AN3.ink : AN3.mut).text(v ? Math.round(f*100)+"%" : "none yet");
        an3Bind(g, () => `<b>${SEC_SHORT[s]}, ${d}</b><br>${v ? `${v.c} of ${v.a} right, ${fmtT(v.t/v.a)} on average` : "no attempts yet"}`); }); });
  }catch(e){ emptyMsg("an3-heat","Couldn't draw this chart."); console.error(e); }

  // pace gap dumbbell — avg time when correct vs wrong, per section × difficulty
  try{
    const cw2 = agg((q,p) => q.section+"|"+q.difficulty+"|"+(p.correct?1:0));
    const rows = [];
    secsIn.forEach(s => DIFFS.forEach(d => {
      const ok = cw2[s+"|"+d+"|1"], bad = cw2[s+"|"+d+"|0"];
      if (ok || bad) rows.push({lbl:`${SEC_SHORT[s]} ${d}`,
        ok: ok ? ok.t/ok.a : null, bad: bad ? bad.t/bad.a : null});
    }));
    if (!rows.length) emptyMsg("an3-dumbbell", "No data yet.");
    else {
      const W=wide("an3-dumbbell"), rh=34, top=26, H=top+rows.length*rh+28, left=112;
      const sv = svgIn("an3-dumbbell", W, H);
      const max = d3.max(rows, r => Math.max(r.ok||0, r.bad||0));
      const x = d3.scaleLinear().domain([0, max*1.15]).range([left, W-16]);
      x.ticks(4).forEach(t => { if (!t) return;
        sv.append("line").attr("x1",x(t)).attr("x2",x(t)).attr("y1",top).attr("y2",H-24).attr("stroke",AN3.line);
        sv.append("text").attr("x",x(t)).attr("y",H-9).attr("text-anchor","middle")
          .attr("font-size",12).attr("fill",AN3.mut).text(fmtT(t));
      });
      [["right",AN3.ink,40],["wrong",AN3.red,104]].forEach(([t,c,dx]) => {
        sv.append("circle").attr("cx",W-165+dx).attr("cy",9).attr("r",4.5).attr("fill",c);
        sv.append("text").attr("x",W-157+dx).attr("y",13).attr("font-size",12).attr("fill",AN3.mut).text(t);
      });
      rows.forEach((r,i) => {
        const cy = top+i*rh+rh/2, g = sv.append("g").attr("class","an3-row");
        g.append("text").attr("x",left-10).attr("y",cy+4).attr("text-anchor","end")
          .attr("font-size",13.5).attr("fill",AN3.ink).text(r.lbl);
        if (r.ok!=null && r.bad!=null)
          g.append("line").attr("x1",x(r.ok)).attr("x2",x(r.bad)).attr("y1",cy).attr("y2",cy)
            .attr("stroke",AN3.line).attr("stroke-width",3);
        if (r.ok!=null) an3Bind(g.append("circle").attr("cx",x(r.ok)).attr("cy",cy).attr("r",7).attr("fill",AN3.ink),
          () => `<b>${r.lbl}</b><br>correct avg ${fmtT(r.ok)}`);
        if (r.bad!=null) an3Bind(g.append("circle").attr("cx",x(r.bad)).attr("cy",cy).attr("r",7).attr("fill",AN3.red),
          () => `<b>${r.lbl}</b><br>wrong avg ${fmtT(r.bad)}${r.ok==null ? "" :
            r.bad>=r.ok ? " · "+fmtT(r.bad-r.ok)+" slower than correct" : " · "+fmtT(r.ok-r.bad)+" faster than correct"}`);
      });
    }
  }catch(e){ emptyMsg("an3-dumbbell","Couldn't draw this chart."); console.error(e); }

  // topic accuracy — weakest first (≥4 attempts; labels come from the book's index)
  const most = Math.floor(Math.min(170,wide("an3-topics")*.36)/7.4), trunc = k => k.length>most ? k.slice(0,most-1)+"…" : k;
  let cs = [];
  try{ cs = Object.entries(conceptStats(q => inScope(q.section))).filter(([,v]) => v.att >= 4)
    .sort((a,b) => a[1].cor/a[1].att - b[1].cor/b[1].att); }catch(e){ console.error(e); }
  try{
    if (!cs.length) emptyMsg("an3-topics", "Need ≥4 attempts per topic — keep practicing.");
    else {
      const rows = cs.slice(0,8);
      const W=wide("an3-topics"), rh=33, H=rows.length*rh+6, left=Math.min(170,W*.36), right=92;
      const sv = svgIn("an3-topics", W, H);
      const x = d3.scaleLinear().domain([0,1]).range([left, W-right]);
      const tone = f => f<.5 ? AN3.red : AN3.acc;
      rows.forEach(([k,v],i) => {
        const f = v.cor/v.att, cy = i*rh+rh/2, g = sv.append("g").attr("class","an3-row");
        g.append("text").attr("x",left-10).attr("y",cy+4).attr("text-anchor","end")
          .attr("font-size",13.5).attr("fill",AN3.ink).text(trunc(k));
        g.append("rect").attr("x",left).attr("y",cy-5).attr("width",x(1)-left).attr("height",10)
          .attr("rx",5).attr("fill",AN3.soft);
        g.append("rect").attr("x",left).attr("y",cy-5).attr("width",Math.max(x(f)-left,4))
          .attr("height",10).attr("rx",5).attr("fill",tone(f));
        g.append("text").attr("x",W-right+8).attr("y",cy+4).attr("font-size",12.5)
          .attr("fill",AN3.mut).text(`${Math.round(f*100)}% · ${v.cor}/${v.att}`);
        an3Bind(g, () => `<b>${esc(k)}</b><br>${Math.round(f*100)}% — ${v.cor}/${v.att} correct · avg ${fmtT(v.t/v.att)}`);
      });
    }
  }catch(e){ emptyMsg("an3-topics","Couldn't draw this chart."); console.error(e); }

  // slowest topics — lollipops
  try{
    const slow = cs.filter(([,v]) => v.t > 0).sort((a,b) => b[1].t/b[1].att - a[1].t/a[1].att).slice(0,8);
    if (!slow.length) emptyMsg("an3-slow", "Need ≥4 attempts per topic — keep practicing.");
    else {
      const W=wide("an3-slow"), rh=33, H=slow.length*rh+6, left=Math.min(170,W*.36), right=92;
      const sv = svgIn("an3-slow", W, H);
      const max = slow[0][1].t/slow[0][1].att;
      const x = d3.scaleLinear().domain([0, max*1.1]).range([left, W-right]);
      slow.forEach(([k,v],i) => {
        const avg = v.t/v.att, cy = i*rh+rh/2, g = sv.append("g").attr("class","an3-row");
        g.append("text").attr("x",left-10).attr("y",cy+4).attr("text-anchor","end")
          .attr("font-size",13.5).attr("fill",AN3.ink).text(trunc(k));
        g.append("line").attr("x1",left).attr("x2",x(avg)).attr("y1",cy).attr("y2",cy)
          .attr("stroke",AN3.acc).attr("stroke-width",2.5).attr("stroke-linecap","round");
        g.append("circle").attr("cx",x(avg)).attr("cy",cy).attr("r",5).attr("fill",AN3.acc);
        g.append("text").attr("x",W-right+8).attr("y",cy+4).attr("font-size",12.5)
          .attr("fill",AN3.mut).text(`${fmtT(avg)} · ${v.att}q`);
        an3Bind(g, () => `<b>${esc(k)}</b><br>avg ${fmtT(avg)} across ${v.att} attempts · ${Math.round(100*v.cor/v.att)}% accurate`);
      });
    }
  }catch(e){ emptyMsg("an3-slow","Couldn't draw this chart."); console.error(e); }

  // questions remaining — treemap: book → (DI: DS/TPA →) difficulty, tile area = questions left
  try{
    const Gb = {};
    for (const q of bank){
      const key = q.book+"|"+q.section;
      const g = Gb[key] = Gb[key] || {sec:q.section, isDI:q.section==="di", total:0, left:0, byDiff:{}, byType:{},
        label: q.book==="og" ? "OG "+SEC_SHORT[q.section] : BOOK_LABEL[q.book].replace(" 2024–25","")};
      const un = !qlog[q.id];
      const bump = o => { o.total++; if (un) o.left++; };
      bump(g);
      bump(g.byDiff[q.difficulty] = g.byDiff[q.difficulty] || {total:0,left:0});
      const tb = g.byType[q.type] = g.byType[q.type] || {total:0,left:0,byDiff:{}};
      bump(tb);
      bump(tb.byDiff[q.difficulty] = tb.byDiff[q.difficulty] || {total:0,left:0});
    }
    const ORDER = ["qr|quant","og|quant","di|di","og|di","og|verbal"];
    const keys = ORDER.concat(Object.keys(Gb).filter(k => !ORDER.includes(k))).filter(k => Gb[k]);
    const secC = d => AN3[Gb[d.data.key].sec];
    const DOP = {easy:.2, medium:.42, hard:1}, onT = n => n==="hard" ? AN3.on : AN3.ink;
    const kids = bd => DIFFS.filter(d => bd[d] && bd[d].left>0).map(d => ({name:d, value:bd[d].left, total:bd[d].total}));
    // finished books get a zero-area node that collapses onto the origin — its header would sit on the next book's
    const root = d3.hierarchy({children: keys.filter(k => Gb[k].left).map(k => { const g = Gb[k]; return {name:g.label, key:k,
      children: g.isDI
        ? ["DS","TPA"].filter(t => g.byType[t]).map(t => ({name:TYPE_LABEL[t], children:kids(g.byType[t].byDiff)}))
        : kids(g.byDiff)};})}).sum(d => d.value||0);
    if (!root.value) el("an3-map").innerHTML = '<div class="an3-empty">Nothing left. You have tried every question.</div>';
    else {
      const W=Math.max(300, el("an3-map").clientWidth || 1140), H=W<640 ? 460 : 330;
      d3.treemap().size([W,H]).paddingInner(3).paddingOuter(3).paddingTop(d => d.depth===1 ? 21 : 3)(root);
      const sv = svgIn("an3-map", W, H);
      const bookOf = d => { let n=d; while (n.depth>1) n=n.parent; return n; };
      sv.selectAll("g.an3-tile").data(root.leaves()).join("g").attr("class","an3-tile")
        .each(function(d){
          const g = d3.select(this), bk = bookOf(d), colr = secC(bk);
          g.append("rect").attr("x",d.x0).attr("y",d.y0)
            .attr("width",Math.max(d.x1-d.x0,1)).attr("height",Math.max(d.y1-d.y0,1))
            .attr("rx",6).attr("fill",colr).attr("fill-opacity",DOP[d.data.name]||.8);
          if (d.x1-d.x0 > 60 && d.y1-d.y0 > 32){
            g.append("text").attr("x",d.x0+8).attr("y",d.y0+16).attr("font-size",12.5)
              .attr("font-weight",600).attr("fill",onT(d.data.name)).text(d.data.name);
            g.append("text").attr("x",d.x0+8).attr("y",d.y0+30).attr("font-size",12)
              .attr("fill",onT(d.data.name)).text(d.data.value+" left");
          }
          an3Bind(g, () => `<b>${bk.data.name}${d.parent!==bk ? " · "+d.parent.data.name : ""} · ${d.data.name}</b><br>${d.data.value} left of ${d.data.total}`);
        });
      sv.selectAll("text.an3-bh").data(root.children||[]).join("text").attr("class","an3-bh")
        .attr("x",d=>d.x0+4).attr("y",d=>d.y0+14).attr("font-size",13.5).attr("font-weight",700)
        .attr("fill",AN3.ink).text(d=>d.data.name);
    }
    el("an3-chips").innerHTML = keys.map(k => { const g = Gb[k];
      const sess = Math.ceil(g.left/SECTIONS[g.sec].n);
      return `<span class="an3-chip">${g.label}: <b>${g.left ? `${g.left} left, ${sess} session${sess>1?"s":""}` : "done"}</b></span>`; }).join("");
  }catch(e){ emptyMsg("an3-map","Couldn't draw this chart."); console.error(e); }

  // entrance choreography (count-ups, line draw-on, staggers) — skipped under reduced motion
  if (window.gsap && !reduce){
    const g = window.gsap;
    document.querySelectorAll("#an3-kpis .kpi-num").forEach(n => {   // bank-covered donut stays static by request
      const t = n.textContent.trim(); let end, fmt;
      if (t.includes(":")){ const a = t.split(":"); end = +a[0]*60 + +a[1]; fmt = v => fmtT(v); }
      else if (t.endsWith("%")){ end = parseFloat(t); fmt = v => Math.round(v)+"%"; }
      else if (/^\d+$/.test(t)){ end = +t; fmt = v => Math.round(v); }
      else return;
      if (isNaN(end)) return;
      const o = {v:0};
      g.to(o,{v:end, duration:1, ease:"power2.out", onUpdate:()=>n.textContent=fmt(o.v), onComplete:()=>n.textContent=t});
    });
  }
}

// collapsible analytics sections — click a heading to fold its chart
document.querySelectorAll(".an3-sec > h3").forEach(h =>
  h.onclick = () => h.parentElement.classList.toggle("closed"));

/* ───────────────────────── backup ───────────────────────── */
el("bb-export").onclick = () => {
  const blob = new Blob([JSON.stringify({v:2, store, saved})], {type:"application/json"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "og-prep-backup-" + new Date().toISOString().slice(0,10) + ".json";
  a.click(); URL.revokeObjectURL(a.href);
};
el("bb-import").onclick = () => el("import-file").click();
el("import-file").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  f.text().then(async t => {
    const d = JSON.parse(t);
    if (!d.store || !Array.isArray(d.store.attempts)) throw new Error("bad file");
    /* v1 files came from one section's portal: restore the sections they hold, leave the others alone */
    const secs = d.v >= 2 ? SECS : SECS.filter(s => d.store.attempts.some(a => a.section===s));
    if (!secs.length) return UI.tell("That backup is empty", "It has no quizzes in it.");
    if (!await UI.dlg({title:"Replace your progress?", body:`Your saved ${secs.length===3 ? "history" : secs.map(s => SEC_SHORT[s]).join(" and ") + " history"} in this browser will be replaced by the backup.`, ok:"Replace"})) return;
    store = merge([pick(store, SECS.filter(s => !secs.includes(s))), pick(d.store, secs)]);
    if (Array.isArray(d.saved)){ saved = d.saved.map(String); localStorage.setItem("gp-saved", JSON.stringify(saved)); }
    save(); show("home");
  }).catch(() => UI.tell("That file did not work", "It does not look like a portal backup."));
  e.target.value = "";
};

/* ───────────────────────── wiring ───────────────────────── */
el("brand").onclick = e => { e.preventDefault(); show("home"); };
el("bb-start").onclick = () => openSetup();
el("bb-home").onclick = () => { if (view==="results") lastAttempt=null; show("home"); };
el("bb-errors").onclick = () => show("errors");
el("bb-history").onclick = () => show("history");
el("bb-analytics").onclick = () => show("analytics");
el("bb-ask").onclick = () => show("ask");
el("bb-deadlines").onclick = () => show("deadlines");
el("bb-guide").onclick = () => show("guide");
el("guide-tour").onclick = () => UI.tour();
async function beginSection(){
  const pool = setupPool();
  const count = Math.max(1, Math.min(60, +el("su-count").value || SECTIONS[su.section].n));
  if (pool.length && pool.length < count && !await UI.dlg({title:`Only ${pool.length} question${pool.length>1?"s":""} match`, body:`You asked for ${count}. Start with what there is?`, ok:"Start"})) return;
  startQuiz(pool, count, Math.max(5, +el("su-mins").value || 45), su.section);
}
el("bb-begin").onclick = beginSection;
el("su-begin").onclick = beginSection;   // in-content CTA — always reachable, even with the rail collapsed
el("bb-prev").onclick = () => nav(-1);
el("bb-next").onclick = () => nav(1);
el("bb-review").onclick = renderReview;
el("bb-return").onclick = () => { show("exam"); renderQ(); };
el("bb-submit").onclick = async () => {
  const blank = quiz.qids.filter(id => !quiz.answers[id] && !quiz.attempted[id]).length;
  if (!await UI.dlg({title:"Submit this section?", ok:"Submit",
    body: blank ? `${blank} unanswered question${blank>1?"s":""} will count as skipped.` : "Every question has an answer."})) return;
  if (!quiz) return;                     // the clock ran out while the dialog was open
  submitQuiz(false);
};
el("bb-end").onclick = () => { stampTime(); renderReview(); };
el("ex-flag").onclick = () => { const id = quiz.qids[quiz.idx];
  quiz.flags[id] = !quiz.flags[id]; saveActive(); renderQ(); };
el("bb-pause").onclick = () => { stampTime();   // bank the time first: resume re-arms qShownAt, so an unstamped question loses everything spent on it
  quiz.paused = true; saveActive(); el("pause-overlay").classList.remove("hidden"); };
el("bb-resume").onclick = () => { quiz.paused = false; qShownAt = Date.now(); saveActive(); el("pause-overlay").classList.add("hidden"); };
el("res-retry").onclick = () => retrySkipped(lastAttempt);
/* an attempt is filed under one section, so without one drill the section you owe the most to */
function drill(sec){
  const open = BANK.filter(q => qStatus(q.id)==="wrong");
  if (!open.length) return UI.tell("No mistakes to drill", "Every question you have missed is fixed.");
  const owed = s => open.filter(q => q.section===s).length;
  sec = sec || [...SECS].sort((a,b) => owed(b)-owed(a))[0];
  const secQ = open.filter(q => q.section===sec);
  su = {...su, section: sec, types:new Set(secQ.map(q=>q.type)), diffs:new Set(["easy","medium","hard"]),
        books:new Set(secQ.map(q=>q.book)), concepts:new Set(), unseen:false, status:"wrong"};
  el("su-count").value = Math.min(secQ.length, SECTIONS[sec].n); el("su-mins").value = 45;
  renderSetup(); show("setup");
}
el("hero-drill").onclick = () => drill();

/* ───────────────────────── Ask the Portal — AI assistant over your own data ───────────────────────── */
const ASK_MODEL = "claude-haiku-4-5-20251001";
let askBusy = false;
const askKey = () => localStorage.getItem("gp-key") || "";

/* persistent conversations (like Claude's chat list). gp-chats: [{id,title,msgs:[{role,content}],ts}].
   `cur` is the active chat object; a fresh chat is kept out of `chats` until its first message. */
let chats = load("gp-chats") || [];
let cur = null;
let askThread = [];                    // === cur.msgs, the turns sent to the API
const saveChats = () => localStorage.setItem("gp-chats", JSON.stringify(chats));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,6);

function newChat(){
  if (cur && !cur.msgs.length){ askThread = cur.msgs; renderChatList(); renderThread(); return; } // reuse empty draft
  cur = {id:uid(), title:"New chat", msgs:[], ts:Date.now()};
  askThread = cur.msgs;
  renderChatList(); renderThread();
  const f = el("ask-in"); f && f.focus();
}
function openChat(id){
  cur = chats.find(c => c.id === id) || cur;
  askThread = cur ? cur.msgs : [];
  renderChatList(); renderThread();
}
function delChat(id){
  chats = chats.filter(c => c.id !== id); saveChats();
  if (cur && cur.id === id){ cur = null; renderAsk(); } else renderChatList();
}
function renderChatList(){
  const box = el("ask-list"); if (!box) return;
  box.innerHTML = "";
  if (!chats.length){ box.innerHTML = '<div class="mini">No saved chats yet.</div>'; return; }
  chats.forEach(c => {
    const d = document.createElement("div");
    d.className = "ask-item" + (cur && c.id===cur.id ? " on" : "");
    d.innerHTML = `<span class="t">${esc(c.title||"New chat")}</span><span class="del" title="Delete chat">✕</span>`;
    d.onclick = e => { if (!e.target.classList.contains("del")) openChat(c.id); };
    d.querySelector(".del").onclick = async e => { e.stopPropagation(); if (await UI.dlg({title:"Delete this chat?", ok:"Delete"})) delChat(c.id); };
    box.appendChild(d);
  });
}
function renderThread(){
  const log = el("ask-log"); if (!log) return;
  log.innerHTML = "";
  if (cur && cur.msgs.length) cur.msgs.forEach(m => askPush(m.role==="assistant" ? "bot" : "user", m.content));
  else if (askKey()) askPush("bot", "Hi — I can see your full practice history: every attempt with its timing, topic, difficulty and result. Ask me anything, or tap a suggestion.");
}

function renderAsk(){
  el("ask-keyrow").classList.toggle("hidden", !!askKey()); el("ask-key-del").classList.toggle("hidden", !askKey());
  el("ask-wrap").classList.toggle("hidden", !askKey() && !chats.length);      // no key and no old chats: nothing to show
  if (!cur){ chats.length ? openChat(chats[0].id) : newChat(); }
  else { renderChatList(); renderThread(); }
  setTimeout(() => { const f = el(askKey() ? "ask-in" : "ask-key"); f && f.focus(); }, 60);
}
el("ask-new").onclick = newChat;
el("ask-key-del").onclick = async () => {
  if (await UI.dlg({title:"Remove your key?", body:"It is deleted from this browser. Your chats stay.", ok:"Remove"})){ localStorage.removeItem("gp-key"); renderAsk(); } };
/* the same history Ask AI reads, as a file for any other AI. Never add question text here: the file is made to be uploaded elsewhere */
function progressFile(){
  const answers = store.attempts.flatMap(a => a.perQ.filter(p => graded(p) && byId[p.id]).map(p => { const q = byId[p.id];
    return {date:new Date(a.ts).toISOString().slice(0,10), question:p.id, section:SECTIONS[q.section].label, type:TYPE_LABEL[q.type], difficulty:q.difficulty,
      topic:q.concept, seconds:Math.round(p.time||0), correct:p.correct, ...(a.mock ? {full_mock:true} : {})}; }));
  const notes = Object.entries(store.errors).filter(([id,e]) => e.note && byId[id]).map(([id,e]) => ({question:id, note:e.note}));
  return {about:"My GMAT practice history from OG-Prep, one entry per answer. Question text is not included. Please tell me my accuracy and pace by section, topic and difficulty, where I lose the most marks, and what to practise next. Use only this data, and say so when there is too little to judge.", answers, notes};
}
el("ask-dl").onclick = () => {
  const d = progressFile(); if (!d.answers.length) return UI.tell("Nothing to download yet", "Finish one quiz first. Then this file has something for an AI to read.");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], {type:"application/json"}));
  a.download = "og-prep-progress-" + new Date().toISOString().slice(0,10) + ".json"; a.click(); URL.revokeObjectURL(a.href); UI.track("progress-download");
};
el("ask-key-save").onclick = () => {
  const k = el("ask-key").value.trim(); if (!k) return;
  localStorage.setItem("gp-key", k); el("ask-key").value = ""; renderAsk();
};

// flatten every graded attempt into a compact TSV the model reasons over (complete access to the log)
function askDataset(){
  const rows = [];
  for (const a of store.attempts) for (const p of a.perQ){
    const q = byId[p.id]; if (!graded(p) || !q) continue;
    rows.push([new Date(a.ts).toISOString().slice(0,10), p.id, SEC_SHORT[q.section]||q.section,
      q.type, q.difficulty||"?", (q.concept||"—").replace(/\s+/g," ").slice(0,44),
      Math.round(p.time||0), p.correct ? 1 : 0].join("\t"));
  }
  const cap = 4000, cut = rows.length > cap;   // ponytail: cap context; bump if a heavy user ever exceeds it
  const notes = Object.entries(store.errors).filter(([id,e]) => e.note && byId[id])
    .map(([id,e]) => `${id}: ${e.note.replace(/\s+/g," ")}`);
  return [
    `TOTALS: ${rows.length} graded attempts across ${store.attempts.length} quizzes · ${Object.keys(qlog).length} of ${BANK.length} bank questions seen.`,
    cut ? `(showing the most recent ${cap} attempt rows)` : "",
    "", "ATTEMPTS (tab-separated: date  id  section  type  difficulty  topic  time_seconds  correct[1/0]):",
    (cut ? rows.slice(-cap) : rows).join("\n"),
    notes.length ? "\nYOUR NOTES ON MISSED QUESTIONS:\n" + notes.join("\n") : "",
  ].filter(Boolean).join("\n");
}

const ASK_SYSTEM = `You are the built-in analytics assistant inside a GMAT Focus practice portal, answering the student about THEIR OWN practice data (given below).

Schema:
- section: ${SECS.map(s => SEC_SHORT[s]).join(" | ")}.
- type: ${SECS.map(s => SECTIONS[s].types).join(", ")}.
- difficulty: easy | medium | hard.
- topic: the book's own index concept(s); one question may list several, semicolon-joined.
- time_seconds: time that attempt took. 3 min = 180s, 2.5 min = 150s.
- correct: 1 right / 0 wrong. A question can recur (one row per attempt).

Rules:
- Answer ONLY from the data. Count/average carefully and show the numbers.
- Reference questions by their exact id (e.g. qr-42, og-105) so the student can click them.
- When listing questions, use a markdown pipe table (Question | Topic | Time | Result), most-relevant first, cap ~25 rows and note if more.
- Be concise. Markdown only: short headings, bold, bullets, tables. No filler preamble.
- If the data can't answer it, say so briefly.

STUDENT DATA:
`;

function askPush(role, content){
  const d = document.createElement("div");
  d.className = "ask-msg " + role;
  d.innerHTML = role === "bot" ? mdToHtml(content) : esc(content);
  const log = el("ask-log"); log.appendChild(d); log.scrollTop = log.scrollHeight;
  return d;
}

async function askSend(){
  const q = el("ask-in").value.trim();
  if (!q || askBusy) return;
  if (!askKey()){ el("ask-keyrow").classList.remove("hidden"); el("ask-key").focus(); return; }
  askBusy = true; el("ask-send").disabled = true;
  el("ask-in").value = ""; el("ask-in").style.height = "auto";
  const first = !askThread.length;
  if (first) el("ask-log").innerHTML = "";                 // drop the greeting on the first real turn
  askPush("user", q); askThread.push({role:"user", content:q});
  if (first){                                              // promote the draft into the saved chat list + title it
    if (!chats.includes(cur)) chats.unshift(cur);
    cur.title = q.length > 44 ? q.slice(0,44) + "…" : q;
    cur.ts = Date.now(); renderChatList();
  }
  saveChats();
  const typing = document.createElement("div");
  typing.className = "ask-typing"; typing.textContent = "Thinking";
  el("ask-log").appendChild(typing); el("ask-log").scrollTop = el("ask-log").scrollHeight;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method:"POST",
      headers:{"content-type":"application/json","x-api-key":askKey(),
               "anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"},
      body: JSON.stringify({model:ASK_MODEL, max_tokens:4096,
        system: ASK_SYSTEM + askDataset(), messages: askThread.slice(-12)}),
    });
    const data = await res.json();
    typing.remove();
    if (!res.ok || data?.type === "error")
      askPush("bot", `**Error ${res.status}.** ${data?.error?.message || "Check your API key and try again."}`);
    else {
      const text = (data.content||[]).map(b => typeof b.text === "string" ? b.text : "").join("\n").trim();
      if (text){ askThread.push({role:"assistant", content:text}); askPush("bot", text); }
      else {
        // 200 but no text block — surface why (stop_reason + raw) instead of a silent "(no answer)"
        const why = data?.stop_reason === "max_tokens"
          ? "The reply hit the length limit before any text came back — try a narrower question."
          : `No text in the reply (stop_reason: ${data?.stop_reason || "unknown"}).`;
        askPush("bot", `**${why}**\n\n\`${JSON.stringify(data).slice(0,500)}\``);
      }
    }
  } catch(e){ typing.remove(); askPush("bot", "**Network error** — couldn't reach the API. Are you online?"); }
  saveChats();                                             // persist the assistant reply (user turn already saved)
  askBusy = false; el("ask-send").disabled = false; el("ask-in").focus();
}
el("ask-send").onclick = askSend;
el("ask-in").oninput = e => { e.target.style.height="auto"; e.target.style.height=Math.min(e.target.scrollHeight,140)+"px"; };
el("ask-in").onkeydown = e => { if (e.key==="Enter" && !e.shiftKey){ e.preventDefault(); askSend(); } };
el("ask-chips").onclick = e => { if (e.target.classList.contains("ask-chip")){ el("ask-in").value = e.target.textContent; askSend(); } };
el("ask-log").onclick = e => { const a = e.target.closest("a.qref");
  if (a && byId[a.dataset.qid]) openQModal(byId[a.dataset.qid], null, null); };

// tiny markdown → HTML: headings, bold, code, bullet lists, pipe tables, and clickable question ids
function mdToHtml(md){
  const lines = esc(md).split("\n");
  let html = "", inList = false, tbl = null;
  const flushList = () => { if (inList){ html += "</ul>"; inList = false; } };
  const flushTbl = () => { if (tbl){
    html += "<table><thead><tr>" + tbl.head.map(c=>`<th>${c}</th>`).join("") + "</tr></thead><tbody>" +
      tbl.rows.map(r=>"<tr>"+r.map(c=>`<td>${c}</td>`).join("")+"</tr>").join("") + "</tbody></table>";
    tbl = null; } };
  for (const ln of lines){
    const m = ln.trim().match(/^\|(.+)\|$/);
    if (m){
      const parts = m[1].split("|").map(s=>s.trim());
      if (/^:?-{2,}/.test(parts[0])) continue;                 // header/body separator
      flushList();                                             // a table must not open inside an unclosed <ul>
      if (!tbl) tbl = {head:parts, rows:[]}; else tbl.rows.push(parts);
      continue;
    }
    flushTbl();
    if (/^#{1,6}\s/.test(ln)){ flushList(); html += `<h4>${ln.replace(/^#{1,6}\s/,"")}</h4>`; continue; }
    if (/^\s*[-*]\s/.test(ln)){ if(!inList){ html+="<ul>"; inList=true; } html += `<li>${ln.replace(/^\s*[-*]\s/,"")}</li>`; continue; }
    flushList();
    if (ln.trim()) html += `<p>${ln}</p>`;
  }
  flushList(); flushTbl();
  return html
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\b((?:og|qr|di)-\d+)\b/g, '<a class="qref" data-qid="$1">$1</a>');
}
document.addEventListener("keydown", e => {
  if (document.querySelector("dialog[open]")) return;      // a dialog owns the keyboard
  if (e.target.matches("input,textarea,select")) return;
  if (e.key === "Escape") el("modal").classList.add("hidden");
  if (!el("modal").classList.contains("hidden")){
    if (e.key === "ArrowLeft"){ qmStep(-1); return; }
    if (e.key === "ArrowRight"){ qmStep(1); return; }
  }
  if (view !== "exam" || !quiz || quiz.paused) return;
  const id = quiz.qids[quiz.idx], q = byId[id];
  const k = e.key.toUpperCase();
  if (q.mode==="choice" && (LETTERS.includes(k) || "12345".includes(e.key))){
    const L = LETTERS.includes(k) ? k : LETTERS[+e.key-1];
    setAnswer(id, quiz.answers[id]===L ? null : L);
  }
  if (e.key==="ArrowLeft") nav(-1);
  if (e.key==="ArrowRight") nav(1);
  if (k==="F"){ quiz.flags[id] = !quiz.flags[id]; saveActive(); renderQ(); }
});

/* ───────────────────────── full mock ─────────────────────────
   Three 45-minute sections in the order you pick, one optional 10-minute break.
   gp-mock = {ts, order, step, broke, rest}: only the mock in progress. Finished sections are
   ordinary attempts tagged `mock: ts`, so history, errors and backups need nothing extra. */
const MOCK_N = SECS.reduce((n,s) => n + SECTIONS[s].n, 0);
const mockNow = () => load("gp-mock");
const saveMock = m => m ? localStorage.setItem("gp-mock", JSON.stringify(m)) : localStorage.removeItem("gp-mock");
function mockList(){                       // newest first, leaving out the one in progress
  const m = {}, now = mockNow();
  for (const a of store.attempts) if (a.mock && !(now && now.ts===a.mock)) (m[a.mock] = m[a.mock] || []).push(a);
  return Object.entries(m).map(([ts,parts]) => ({ts:+ts, parts})).sort((a,b) => b.ts-a.ts);
}
const fresh = qs => qs.map(q => [store.seen[q.id]||0, Math.random(), q]).sort((a,b) => a[0]-b[0] || a[1]-b[1]).map(x => x[2]);
const shuffle = a => a.map(x => [Math.random(), x]).sort((p,q) => p[0]-q[0]).map(x => x[1]);
function mixed(pool, n){                   // about 1/4 easy, 2/5 medium, the rest hard; least-seen first
  const want = {easy:Math.round(n*.25), medium:Math.round(n*.4)}; want.hard = n - want.easy - want.medium;
  const f = fresh(pool), out = DIFFS.flatMap(d => f.filter(q => q.difficulty===d).slice(0, want[d]));
  return out.concat(f.filter(q => !out.includes(q))).slice(0, n);   // top up if a difficulty runs short
}
function mockPick(sec){
  const pool = BANK.filter(q => q.section===sec), n = SECTIONS[sec].n, of = t => pool.filter(q => q.type===t);
  if (sec==="quant") return shuffle(mixed(pool, n));
  if (sec==="di") return shuffle([...mixed(of("DS"), 12), ...mixed(of("TPA"), n-12)]);
  /* verbal: four whole passages (4+3+3+3 questions) scattered among the critical reasoning */
  const sets = {}; fresh(of("RC")).forEach(q => (sets[q.stim] = sets[q.stim] || []).push(q));
  const use = Object.values(sets), rc = [];
  for (const k of [4,3,3,3]){ const i = use.findIndex(s => s.length >= k); if (i >= 0) rc.push(use.splice(i,1)[0].slice(0,k).sort((a,b) => a.num-b.num)); }
  const got = rc.flat().length;
  return shuffle([...rc, ...mixed(of("CR"), n-got).map(q => [q])]).flat();
}
let mockOrder = [...SECS], restInt = null;
const ORDERS = SECS.flatMap(a => SECS.filter(b => b!==a).map(b => [a, b, SECS.find(c => c!==a && c!==b)]));
function beginMockSection(){
  const m = mockNow(), sec = m.order[m.step], act = load(SECTIONS[sec].active);
  m.rest = 0; saveMock(m);
  if (act && act.mock===m.ts) return resumeQuiz(act);
  const qs = mockPick(sec); startQuiz(qs, qs.length, SESSION_MINS, sec, m.ts);
}
function mockStep(attempt){                // a section was just handed in
  const m = mockNow();
  if (m && m.ts===attempt.mock && ++m.step < 3) saveMock(m); else { saveMock(null); UI.track("mock-finish"); }
  mockOpen = attempt.mock; show("mock");
}
let mockOpen = null;                       // the finished mock whose report is on screen
function mockReport(parts){
  const by = Object.fromEntries(parts.map(a => [a.section, a]));
  return `<div class="mock-rep">${SECS.map(s => { const a = by[s]; if (!a) return `<div class="card home-sec sec-${s}"><h3>${SEC_SHORT[s]}</h3><p class="mini">Not taken</p></div>`;
    const ans = a.perQ.filter(graded).length;
    return `<div class="card home-sec sec-${s}"><h3>${SEC_SHORT[s]}</h3><div class="big">${a.score}/${a.total}</div>
      <div class="mini">right in ${fmtT(a.timeUsed)}${ans<a.total ? `, ${a.total-ans} left blank` : ""}</div>${UI.strip(a.perQ)}
      <div class="home-act"><button class="btn ghost" data-a="${a.ts}">See every question</button></div></div>`; }).join("")}</div>`;
}
function renderMock(){
  clearInterval(restInt);
  const m = mockNow(), box = el("mock-body"), list = mockList();
  const past = list.length ? `<div class="card"><h3>Your mocks</h3><div class="tscroll"><table class="tbl"><thead><tr><th>When</th>${SECS.map(s => `<th>${SEC_SHORT[s]}</th>`).join("")}<th>Total right</th></tr></thead><tbody>${
    list.map(k => `<tr class="click" data-m="${k.ts}"><td>${new Date(k.ts).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})}</td>${
      SECS.map(s => { const a = k.parts.find(a => a.section===s); return `<td>${a ? a.score+"/"+a.total : "Not taken"}</td>`; }).join("")}<td>${
      k.parts.reduce((n,a) => n+a.score, 0)}/${k.parts.reduce((n,a) => n+a.total, 0)}</td></tr>`).join("")}</tbody></table></div></div>` : "";
  if (m){
    const sec = m.order[m.step], done = store.attempts.filter(a => a.mock===m.ts), resting = m.rest > Date.now();
    box.innerHTML = `<p class="lead">${m.step ? `${m.step} of 3 sections done.` : "Ready when you are."} Next is <b>${SECTIONS[sec].label}</b>: ${SECTIONS[sec].n} questions in ${SESSION_MINS} minutes.</p>
      ${resting ? `<div class="big rest" id="mock-rest" role="timer"></div>` : ""}
      <div class="home-act"><button class="btn" id="mock-go">${resting ? "End the break and start" : "Start"} ${SEC_SHORT[sec]}</button>
      ${m.step && !m.broke ? `<button class="btn ghost" id="mock-break">Take the 10-minute break</button>` : ""}
      <button class="btn ghost" id="mock-stop">Stop this mock</button></div>${done.length ? mockReport(done) : ""}`;
    el("mock-go").onclick = beginMockSection;
    if (el("mock-break")) el("mock-break").onclick = () => { saveMock({...m, broke:true, rest:Date.now()+6e5}); renderMock(); };
    el("mock-stop").onclick = quitMock;
    if (resting){ const tick = () => { const left = Math.ceil((m.rest-Date.now())/1000), t = el("mock-rest");
        if (!t) return clearInterval(restInt);
        t.textContent = left > 0 ? fmtClock(left) : "Break over"; if (left <= 0) clearInterval(restInt); };
      tick(); restInt = setInterval(tick, 500); }
  } else {
    const shown = mockOpen && list.find(k => k.ts===mockOpen);
    box.innerHTML = (shown ? `<p class="lead">${shown.parts.length===3 ? "Mock done." : "This mock was stopped early."} You got <b>${shown.parts.reduce((n,a) => n+a.score, 0)} of ${shown.parts.reduce((n,a) => n+a.total, 0)}</b> right. Your mistakes are in Errors.</p>${mockReport(shown.parts)}
        <p class="mini">This is a count of right answers, not a GMAT score. The real exam adapts to you, and only the official mocks can estimate a score.</p>` : "") +
      `<div class="card"><h3>${shown ? "Take another mock" : "Choose your section order"}</h3>
        <div id="mock-orders">${ORDERS.map(o => { const on = o.join()===mockOrder.join(); return `<button type="button" class="pill${on ? " on" : ""}" aria-pressed="${on}" data-o="${o}"><i class="bub"></i>${o.map(s => SEC_SHORT[s]).join(", ")}</button>`; }).join("")}</div>
        <ul class="plain"><li>Quant has 21 questions, Verbal 23 and DI 20. Each section is 45 minutes.</li>
        <li>You cannot skip a question or go back. At the end of a section you can review it and change up to three answers.</li>
        <li>You can take one 10-minute break, after the first or second section.</li>
        <li>The questions come from your books. Ones you have not seen come first. The books only have two of the five DI question types, so real DI will feel more varied.</li></ul>
        <button class="btn" id="mock-new">Start the mock</button></div>${past}`;
    box.querySelectorAll("[data-o]").forEach(b => b.onclick = () => { mockOrder = b.dataset.o.split(","); renderMock();
      box.querySelector("#mock-orders .on").focus({preventScroll:true}); });
    el("mock-new").onclick = () => { mockOpen = null; saveMock({ts:Date.now(), order:mockOrder, step:0}); UI.track("mock-start"); beginMockSection(); };
    box.querySelectorAll("[data-m]").forEach(r => r.onclick = () => { mockOpen = +r.dataset.m; renderMock(); el("content").scrollTop = 0; });
  }
  box.querySelectorAll("[data-a]").forEach(b => b.onclick = () => renderResults(store.attempts.find(a => a.ts===+b.dataset.a)));
}
async function quitMock(){
  if (!await UI.dlg({title:"Stop this mock?", body:"Sections you finished stay in History." + (quiz ? " The section you are in will not be saved." : ""), ok:"Stop the mock", cancel:"Keep going"})) return;
  const m = mockNow(); clearInterval(timerInt);
  if (quiz && !quiz.mock) return;          // the clock ran out behind the dialog
  quiz = null; if (m) m.order.forEach(s => { const a = load(SECTIONS[s].active); if (a && a.mock===m.ts) dropActive(s); });
  saveMock(null); mockOpen = m && m.ts; show("mock");
}
el("bb-quit").onclick = quitMock;

/* ───────────────────────── deadlines ───────────────────────── data in data/deadlines.js ── */
let saved = (load("gp-saved") || []), dlKind = "all";
const DL = window.GMAT_DEADLINES || {checked:"", programs:[]};
const DL_KINDS = {all:"All programs", saved:"My list", mba:"MBA", mim:"Master in Management", mif:"Master in Finance", other:"Other GMAT programs"};
const DL_TEST = {required:"GMAT or another test needed", optional:"Test optional", accepted:"GMAT accepted", check:"Ask the school about tests"};
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth()+1, d.getDate()].map(n => String(n).padStart(2,"0")).join("-"); };
const dayGap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);   // both plain YYYY-MM-DD, so no time-zone slip
const dlNext = (p, now = today()) => p.rounds.find(r => r[1] >= now);
const dlDate = d => new Date(d+"T12:00").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});
const dlId = p => p.school + "|" + p.name;
function renderDeadlines(){
  const now = today(), find = el("dl-find").value.trim().toLowerCase(), reg = el("dl-region").value;
  if (el("dl-region").options.length===1) fillSelect(el("dl-region"), [...new Set(DL.programs.map(p => p.region))].sort(), r => r);
  const base = DL.programs.filter(p => (!reg || p.region===reg) && (!find || (p.school+" "+p.name+" "+p.region).toLowerCase().includes(find)));
  const inKind = (p, k) => k==="all" || (k==="saved" ? saved.includes(dlId(p)) : p.kind===k);
  el("dl-kinds").innerHTML = Object.entries(DL_KINDS).map(([k,l]) => `<button type="button" data-k="${k}" aria-pressed="${k===dlKind}">${l}<b>${base.filter(p => inKind(p,k)).length}</b></button>`).join("");
  el("dl-kinds").onclick = e => { const b = e.target.closest("button"); if (!b) return; dlKind = b.dataset.k; renderDeadlines(); el("dl-kinds").querySelector("[aria-pressed=true]").focus({preventScroll:true}); };
  const when = p => (dlNext(p, now) || [0,"9999"])[1];
  const rows = base.filter(p => inKind(p, dlKind)).sort((a,b) => when(a).localeCompare(when(b)) || a.school.localeCompare(b.school));
  const age = DL.checked ? dayGap(DL.checked, now) : 999;
  el("dl-note").innerHTML = `Dates were read from the schools' own pages on ${DL.checked ? dlDate(DL.checked) : "an unknown date"}. Schools can change them, so check the school's page before you apply.` +
    (age > 120 ? ` <b class="bad">This list is ${Math.round(age/30)} months old and needs an update.</b>` : "");
  el("dl-list").innerHTML = rows.map(p => { const n = dlNext(p, now), g = n && dayGap(now, n[1]), star = saved.includes(dlId(p));
    return `<article class="dl${n && g <= 14 ? " soon" : ""}"><div class="dl-when">${n
        ? `<b>${g===0 ? "Today" : g===1 ? "1 day" : g+" days"}</b><span>${dlDate(n[1])}</span><span>${esc(n[0])}</span>`
        : `<b class="none">${p.rolling ? "Rolling" : p.rounds.length ? "Closed" : "No date"}</b><span>${p.rolling ? "No fixed deadline" : p.rounds.length ? "New dates usually come out in summer" : "See the school's page"}</span>`}</div>
      <div class="dl-main"><h3>${esc(p.school)}</h3><p>${esc(p.name)}${p.intake ? `, ${esc(p.intake)}` : ""}</p>
        <p class="mini">${esc(p.region)}. ${DL_TEST[p.gmat]}.${p.unconfirmed ? ` <b class="warn">These dates are from other sites, not the school.</b>` : ""}${p.note ? " "+esc(p.note) : ""}</p>
        ${p.rounds.length ? `<div class="dl-rounds">${p.rounds.map(r => `<span class="${r[1] < now ? "past" : n && r===n ? "next" : ""}">${esc(r[0])} <b>${dlDate(r[1])}</b></span>`).join("")}</div>` : ""}</div>
      <div class="dl-act"><button type="button" class="pill${star ? " on" : ""}" aria-pressed="${star}" data-save="${esc(dlId(p))}"><i class="bub"></i>${star ? "In my list" : "Add to my list"}</button>
        <a href="${esc(p.url)}" target="_blank" rel="noopener">School page</a></div></article>`; }).join("") ||
    `<p class="mini">${dlKind==="saved" ? "Your list is empty. Press “Add to my list” on any program to follow it here." : "No programs match. Clear the search or pick another region."}</p>`;
}
el("dl-find").oninput = el("dl-region").onchange = renderDeadlines;
el("dl-list").onclick = e => { const b = e.target.closest("[data-save]");
  if (!b){ if (e.target.closest("a")) UI.track("deadline-visit"); return; }
  const id = b.dataset.save; saved = saved.includes(id) ? saved.filter(x => x!==id) : [...saved, id];
  localStorage.setItem("gp-saved", JSON.stringify(saved)); renderDeadlines();
  const again = [...el("dl-list").querySelectorAll("[data-save]")].find(x => x.dataset.save===id); if (again) again.focus({preventScroll:true}); };

/* ───────────────────────── boot ───────────────────────── */
(function init(){
  buildQLog();
  if (!BANK.length){
    el("content").innerHTML = `<div class="card" style="max-width:560px;margin:60px auto;text-align:center">
      <h3>No question bank found</h3><div class="mini" style="margin-top:8px">
      Check that <code>bank/questions.js</code> and <code>bank/text.js</code> are next to this page, then reload.</div></div>`;
    return;
  }
  show("home");
  /* an extract.py rerun can drop questions out from under a saved quiz, and renderQ/submitQuiz
     index byId blind — check here, at the only way back in */
  const acts = SECS.map(s => load(SECTIONS[s].active)).filter(a => a && a.qids).sort((a,b) => b.ts-a.ts);
  (async () => { for (const act of acts){
    if (!act.qids.some(id => byId[id])){ dropActive(act.section); continue; }
    const yes = await UI.dlg({title:"Pick up where you left off?", body:`An unfinished ${SEC_SHORT[act.section]} ${act.mock ? "mock section" : "quiz"} with ${fmtClock(act.secsLeft)} left on the clock.`,
      ok:"Resume", cancel:"Discard it"});
    if (quiz || yes === null) return;      // Escape keeps it for next time
    if (yes) return resumeQuiz(act);
    dropActive(act.section);
  } })();
  const want = location.hash.slice(1);     // index.html#di opens that section; the old di.html and verbal.html land here
  if (SECTIONS[want] && !acts.length) openSetup(want);
  else if (["mock","deadlines","guide"].includes(want) && !acts.length) show(want);
})();
