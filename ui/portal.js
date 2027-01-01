/* OG-Prep — look and motion.
   Loaded in <head> so the theme is set before first paint; UI.boot() runs last.
   Reads the page script's globals (BANK, qlog, store, view, show …) only at call time.
   Motion rule for this project: never tween opacity FROM 0 on content — a throttled tab freezes it invisible. */
"use strict";
const UI = (() => {
  const root = document.documentElement, $ = id => document.getElementById(id);
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
  const css = n => getComputedStyle(root).getPropertyValue(n).trim();
  const get = k => { try{ return localStorage.getItem(k); }catch(e){ return null; } };
  root.dataset.theme = get("gp-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "black" : "light");

  let click = {x:innerWidth/2, y:innerHeight/2};        // where the last press landed: reveals open from there
  addEventListener("pointerdown", e => click = {x:e.clientX, y:e.clientY}, true);

  /* ── bubbles ── */
  const stateOf = p => graded(p) ? (p.correct ? "r" : "w") : "s";
  const NAME = {r:"right", w:"wrong", s:"skipped"};
  const strip = perQ => { const s = perQ.map(stateOf), n = k => s.filter(x => x===k).length;
    return `<span class="strip" role="img" aria-label="${n("r")} right, ${n("w")} wrong, ${n("s")} skipped">` +
      s.map(x => `<i class="bub ${x}"></i>`).join("") + "</span>"; };
  const meter = f => `<div class="meter" aria-hidden="true">` +
    Array.from({length:20}, (_,i) => `<i class="bub${i < Math.round(f*20) ? " r" : ""}"></i>`).join("") + "</div>";

  /* ── dialogs: resolve to true / the typed value; false = the cancel button, null = Escape ── */
  function dlg({title, body="", input, ok="OK", cancel="Cancel"}){
    return new Promise(done => {
      const d = document.createElement("dialog"); d.className = "dlg";
      d.innerHTML = `<form method="dialog"><h3></h3><p></p>` +
        (input != null ? `<label>Minutes<input type="number" min="1" max="600" required></label>` : "") +
        `<div class="dlg-act">${cancel ? `<button class="btn ghost" value="no" formnovalidate></button>` : ""}<button class="btn" value="ok"></button></div></form>`;
      d.querySelector("h3").textContent = title; d.querySelector("p").textContent = body;
      d.querySelector("[value=ok]").textContent = ok;
      if (cancel) d.querySelector("[value=no]").textContent = cancel;
      const inp = d.querySelector("input"); if (inp) inp.value = input;
      /* Enter in the field submits through the FIRST button, which is Cancel — route it to OK */
      if (inp) inp.onkeydown = e => { if (e.key==="Enter"){ e.preventDefault(); d.querySelector("[value=ok]").click(); } };
      d.onclose = () => { d.remove(); done(d.returnValue==="ok" ? (inp ? +inp.value : true) : d.returnValue==="no" ? false : null); };
      document.body.append(d); d.showModal(); (inp || d.querySelector("[value=ok]")).focus(); if (inp) inp.select();
    });
  }
  const tell = (title, body) => dlg({title, body, cancel:null});
  const closeDialogs = () => document.querySelectorAll("dialog[open]").forEach(d => d.close());
  function toast(t){ $("toast")?.remove();
    const n = document.createElement("div"); n.id = "toast"; n.setAttribute("role","status"); n.textContent = t;
    document.body.append(n); setTimeout(() => n.remove(), 2600); }

  /* ── theme: the new one opens out of the switch like a bubble being filled in ── */
  function setTheme(t){
    const apply = () => { root.dataset.theme = t; try{ localStorage.setItem("gp-theme", t); }catch(e){}
      label(); wall && wall.paint(); if (view==="analytics") renderAnalytics(); };
    if (!document.startViewTransition || still()) return apply();
    const {x,y} = click, R = Math.hypot(Math.max(x,innerWidth-x), Math.max(y,innerHeight-y));
    document.startViewTransition(apply).ready.then(() => root.animate(
      {clipPath:[`circle(0 at ${x}px ${y}px)`,`circle(${R}px at ${x}px ${y}px)`]},
      {duration:850, easing:"cubic-bezier(.7,0,.2,1)", pseudoElement:"::view-transition-new(root)"})).catch(() => {});
  }
  function label(){ const b = $("theme"), black = root.dataset.theme==="black";
    b.setAttribute("aria-label", b.title = black ? "Switch to light" : "Switch to black");
    document.querySelector("meta[name=theme-color]")?.setAttribute("content", black ? "#000000" : "#eaf3ec"); }

  /* ── the wall: one 3D bubble per question in the bank ── */
  let wall = null;
  function makeWall(canvas){
    const T = window.THREE; if (!T) return null;
    let R; try{ R = new T.WebGLRenderer({canvas, antialias:true, alpha:true}); }catch(e){ return null; }
    R.setPixelRatio(Math.min(devicePixelRatio||1, 1.75));
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(34, 1, .1, 200), G = new T.Group(); scene.add(G);
    scene.add(new T.AmbientLight(0xffffff, .62));
    const sun = new T.DirectionalLight(0xffffff, .85); sun.position.set(-6, 9, 14); scene.add(sun);

    const secs = Object.keys(SECTIONS), Q = [...BANK].sort((a,b) => secs.indexOf(a.section)-secs.indexOf(b.section));   // the bank is stored book by book
    const N = Q.length, dummy = new T.Color(), X = new Float32Array(N), Y = new Float32Array(N), D = new Float32Array(N),
      fill = new Float32Array(N), want = new Uint8Array(N), wrong = new Uint8Array(N), scr = new Float32Array(N);
    let cols, rows;
    const mk = (geo, mat, n=N) => { const m = new T.InstancedMesh(geo, mat, n); m.frustumCulled = false;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.setColorAt(0, dummy); G.add(m);
      for (let i=0;i<n;i++) m.instanceMatrix.array[i*16+15] = 1; return m; };
    const lit = new T.MeshStandardMaterial({roughness:.38, metalness:.05}), flat = new T.MeshBasicMaterial();
    const ring = mk(new T.TorusGeometry(.35,.032,6,26), new T.MeshBasicMaterial());
    const bead = mk(new T.SphereGeometry(.35,20,12), lit);
    const cut  = mk(new T.BoxGeometry(.6,.075,.04).rotateZ(Math.PI/4), new T.MeshBasicMaterial());
    const c = document.createElement("canvas"); c.width = c.height = 64; const cx = c.getContext("2d"), g = cx.createRadialGradient(32,32,6,32,32,32);
    g.addColorStop(0,"rgba(255,255,255,.55)"); g.addColorStop(.4,"rgba(255,255,255,.14)"); g.addColorStop(1,"rgba(255,255,255,0)"); cx.fillStyle = g; cx.fillRect(0,0,64,64);
    const halo = mk(new T.PlaneGeometry(2,2), new T.MeshBasicMaterial({map:new T.CanvasTexture(c), transparent:true, depthWrite:false, blending:T.AdditiveBlending}));

    function layout(){                    // section by section, a blank row between them
      const w = canvas.clientWidth||1, h = canvas.clientHeight||1, narrow = innerWidth <= 760;
      R.setSize(w, h, false); cam.aspect = w/h; cam.position.set(0,0,30); cam.updateProjectionMatrix();
      const Hv = 2*30*Math.tan(17*Math.PI/180), Wv = Hv*cam.aspect, tw = Wv*(narrow ? 1 : .64);
      cols = Math.max(12, Math.round(Math.sqrt(N*tw/Hv*.92)));
      let r = 0, k = 0, last = Q[0].section;
      Q.forEach((q,i) => { if (q.section !== last){ last = q.section; r += k ? 2 : 1; k = 0; }
        X[i] = k; Y[i] = -r; D[i] = (k + r)*.022; if (++k === cols){ k = 0; r++; } });
      rows = r + 1;
      for (let i=0;i<N;i++){ X[i] -= (cols-1)/2; Y[i] += (rows-1)/2; }
      const s = Math.min(tw/cols, Hv*1.06/rows); G.scale.setScalar(s);
      G.position.set(narrow ? 0 : Wv*.21, 0, 0); G.rotation.set(-.3, narrow ? -.12 : -.34, .05);
    }
    function paint(){                     // colours + right/wrong/blank, from the live theme and history
      const black = root.dataset.theme==="black", ink = new T.Color(css("--txt")), neg = new T.Color(css("--neg")),
        line = new T.Color(black ? "#5a564e" : "#8db39b"), acc = new T.Color(css("--blue")), bg = new T.Color(css("--bg")), dim = new T.Color("#ffd9a0");
      bead.material = black ? flat : lit; halo.visible = black;
      Q.forEach((q,i) => { const s = qStatus(q.id); want[i] = s==="unattempted" ? 0 : 1; wrong[i] = s==="wrong" ? 1 : 0;
        const k = wrong[i] ? neg : want[i] ? ink : acc;
        bead.setColorAt(i,k); ring.setColorAt(i, want[i] ? k : line); cut.setColorAt(i,bg); halo.setColorAt(i, wrong[i] ? neg : want[i] ? dim : acc); });
      [ring,bead,cut,halo].forEach(m => m.instanceColor.needsUpdate = true);
      draw(0);
    }
    const ptr = {x:99,y:99,tx:99,ty:99,on:false,i:-1}, ray = new T.Raycaster(), v2 = new T.Vector2(), inv = new T.Matrix4(), hit = new T.Vector3(), pl = new T.Plane(new T.Vector3(0,0,1),0);
    function aim(e){ const b = canvas.getBoundingClientRect();
      v2.set((e.clientX-b.left)/b.width*2-1, 1-(e.clientY-b.top)/b.height*2); ray.setFromCamera(v2, cam);
      ray.ray.applyMatrix4(inv.copy(G.matrixWorld).invert());
      if (!ray.ray.intersectPlane(pl, hit)) return; if (!ptr.on){ ptr.x = hit.x; ptr.y = hit.y; }
      ptr.tx = hit.x; ptr.ty = hit.y; ptr.on = true; ptr.i = -1; let best = .45;
      for (let i=0;i<N;i++){ const d = (X[i]-hit.x)**2 + (Y[i]-hit.y)**2; if (d < best){ best = d; ptr.i = i; } } }
    let t = 0, born = still() ? 99 : 0;
    const set = (m,i,x,y,z,s,sz) => { const a = m.instanceMatrix.array, o = i*16; a[o]=a[o+5]=s; a[o+10]=sz; a[o+12]=x; a[o+13]=y; a[o+14]=z; };
    function draw(dt){
      t += dt; born += dt; const snap = still(), e = Math.min(1, dt*9);
      ptr.x += (ptr.tx-ptr.x)*e; ptr.y += (ptr.ty-ptr.y)*e;
      for (let i=0;i<N;i++){
        const u = Math.min(1, Math.max(0, (born-D[i])/.9)), drop = (1-u)**3;
        const d = (X[i]-ptr.x)**2 + (Y[i]-ptr.y)**2, h = ptr.on ? Math.exp(-d/5) : 0;
        if (u===1) scr[i] = h > .55 && !want[i] ? 1 : Math.max(0, scr[i]-dt*.55);   // the cursor scribbles blanks in; they fade back
        fill[i] = snap ? want[i] : u===1 ? fill[i] + (want[i]-fill[i])*Math.min(1,dt*7) : 0;
        const z = .26*Math.sin(X[i]*.33+t*.9)*Math.cos(Y[i]*.29+t*.65) + h*1.5 + drop*16, s = Math.min(1,u*1.6), f = s*Math.max(fill[i], Math.min(1,scr[i]*1.6)*.86);
        set(ring,i,X[i],Y[i],z,s,s); set(bead,i,X[i],Y[i],z,f,f*.5);
        set(cut,i,X[i],Y[i],z+.18,wrong[i]*f,wrong[i]*f); set(halo,i,X[i],Y[i],z-.05,f*(1+h*.5),1);
      }
      [ring,bead,cut,halo].forEach(m => m.instanceMatrix.needsUpdate = true);
      R.render(scene, cam);
    }
    let seen = true, last = performance.now();
    new IntersectionObserver(e => seen = e[0].isIntersecting).observe(canvas);
    new ResizeObserver(() => { if (canvas.clientWidth){ layout(); draw(0); } }).observe(canvas);
    (function loop(now){ requestAnimationFrame(loop); const dt = Math.min(((now||last)-last)/1000, .05); last = now||last;
      if (seen && view==="home" && !still()) draw(dt); })();
    const tip = e => { const n = an3Tip();
      if (ptr.i < 0){ n.style.opacity = 0; return; }
      const q = Q[ptr.i], s = qStatus(q.id);
      n.innerHTML = `<b>${esc(q.id)}</b> · ${SEC_SHORT[q.section]}, ${q.difficulty}<br>${esc(conceptsOf(q).join(", "))}<br>${s==="unattempted" ? "Not tried yet" : s==="wrong" ? "Last answer: wrong" : "Last answer: right"}`;
      n.style.opacity = 1; n.style.left = Math.min(e.clientX+16, innerWidth-265)+"px"; n.style.top = Math.min(e.clientY+16, innerHeight-90)+"px"; };
    canvas.onpointermove = e => { aim(e); if (e.pointerType==="mouse") tip(e); };
    canvas.onpointerleave = () => { ptr.on = false; an3Tip().style.opacity = 0; };
    canvas.onclick = e => { aim(e); an3Tip().style.opacity = 0; if (ptr.i >= 0) openQModal(Q[ptr.i], null, null); };
    layout(); paint();
    return {paint};
  }

  function hero(){
    const n = BANK.length, seen = BANK.filter(q => qlog[q.id]).length, open = BANK.filter(q => qStatus(q.id)==="wrong").length;
    $("hero-h").innerHTML = seen ? `${seen} down,<br>${n-seen} to go.` : `${n} questions.<br>Fill them in.`;
    $("hero-p").textContent = seen ? "Every bubble is a question. Point at one to see what it is, or press it to open it."
      : "Every bubble is a question. Get it right and it stays filled in.";
    $("hero-drill").classList.toggle("hidden", !open);
    $("hero-drill").textContent = `Drill ${open} mistake${open===1?"":"s"}`;
    $("wall").setAttribute("aria-label", `A wall of ${n} bubbles, one per question: ${seen-open} right, ${open} wrong, ${n-seen} not tried.`);
    if (wall) wall.paint(); else if (window.THREE){ wall = makeWall($("wall")); if (!wall) $("wall").style.display = "none"; }
  }

  /* ── results: the sheet marks itself, one bubble at a time ── */
  let fresh = false, run = 0, shared = null;
  function results(a, known, rows){
    const mine = ++run, st = known.map(stateOf), sheet = $("res-sheet"), score = $("res-score"), final = score.textContent;
    shared = a;
    const tag = (p,i) => `Question ${i+1}, ${NAME[st[i]]}, ${fmtT(p.time)}`;
    sheet.innerHTML = known.map((p,i) => `<button aria-label="${tag(p,i)}"><i class="bub"></i><em>${i+1}</em></button>`).join("");
    const pace = Math.round(SESSION_MINS*60/SECTIONS[a.section].n), top = Math.max(pace*1.4, ...known.map(p => p.time)), H = 180;
    $("pace").innerHTML = known.map((p,i) => `<button class="${st[i]}" aria-label="${tag(p,i)}" style="--h:${Math.max(3,Math.round(H*p.time/top))}px"><i></i><em>${i+1}</em></button>`).join("") +
      `<div class="tgt" style="--t:${Math.round(H*pace/top)}px"><b>${fmtT(pace)}</b></div>`;
    const over = known.filter(p => p.time > pace).length;
    $("pace-note").textContent = `${over} of ${known.length} questions ran past the ${fmtT(pace)} pace for a 45-minute section.`;
    [sheet, $("pace")].forEach(box => box.querySelectorAll("button").forEach((b,i) => {
      b.onclick = () => rows[i].click();
      an3Hover(b, () => `<b>${esc(known[i].id)}</b><br>${NAME[st[i]]}, ${fmtT(known[i].time)}`); }));
    const bubs = [...sheet.querySelectorAll(".bub")], mark = i => bubs[i].className = "bub " + st[i];
    if (still() || !fresh) bubs.forEach((_,i) => mark(i));
    else {                                               // only a paper you just handed in gets marked live
      let right = 0; const tail = final.slice(final.indexOf("/")); score.textContent = "0" + tail;
      bubs.forEach((_,i) => setTimeout(() => { if (mine !== run) return; mark(i);
        if (st[i]==="r") score.textContent = ++right + tail; }, 350 + i*75));
      setTimeout(() => { if (mine !== run) return; score.textContent = final;
        const ans = st.filter(s => s!=="s").length;
        if (window.confetti && ans && right/ans >= .8 && !still())
          [.2,.8].forEach(x => confetti({particleCount:70, spread:75, startVelocity:48, origin:{x,y:.72}, shapes:["circle"], scalar:1.3,
            colors:[css("--txt"),css("--blue"),css("--"+a.section)]})); }, 500 + bubs.length*75);
      if (window.gsap) gsap.from("#pace button i", {scaleY:.02, duration:.7, stagger:.03, ease:"power3.out", clearProps:"transform"});
    }
    fresh = false;
  }
  function an3Hover(n, html){ n.onpointerenter = () => { const t = an3Tip(); t.innerHTML = html(); t.style.opacity = 1; };
    n.onpointermove = e => { const t = an3Tip(); t.style.left = Math.min(e.clientX+14, innerWidth-265)+"px"; t.style.top = (e.clientY+16)+"px"; };
    n.onpointerleave = () => an3Tip().style.opacity = 0; }

  /* ── share card: scores only — never question text, so it is safe to post ── */
  const site = () => /^(localhost|127\.|\[::1\])|^$/.test(location.hostname) ? "" : location.host;
  function shareText(a){ const s = a.perQ.map(stateOf), mark = {r:"⚫", w:"🔴", s:"⚪"}, out = [];
    for (let i=0;i<s.length;i+=7) out.push(s.slice(i,i+7).map(x => mark[x]).join(""));
    const n = s.filter(x => x!=="s").length;
    return `GMAT ${SEC_SHORT[a.section]} ${a.score}/${n}${n<s.length ? `, ${s.length-n} skipped` : ""}, ${fmtT(a.timeUsed)}\n${out.join("\n")}` + (site() ? `\n${location.origin}` : ""); }
  async function card(a, cv){
    await Promise.all(["760 100px Archivo","500 30px Archivo"].map(f => document.fonts.load(f))).catch(() => {});
    const W = cv.width = 1080, H = cv.height = 1350, x = cv.getContext("2d"), M = 76, ink = css("--txt"), bg = css("--bg"), neg = css("--neg"), mut = css("--muted");
    const font = (w,s,st) => { x.font = `${w} ${s}px Archivo, sans-serif`; if ("fontStretch" in x) x.fontStretch = st||"normal"; };
    const dot = (cx,cy,r,s,lw) => { x.lineWidth = lw; x.strokeStyle = x.fillStyle = s==="w" ? neg : s==="s" ? mut : ink; x.beginPath(); x.arc(cx,cy,r,0,7);
      if (s!=="s") x.fill(); x.stroke();
      if (s==="w"){ x.strokeStyle = bg; x.lineWidth = r*.2; x.beginPath(); x.moveTo(cx-r*.5,cy+r*.5); x.lineTo(cx+r*.5,cy-r*.5); x.stroke(); } };
    x.fillStyle = bg; x.fillRect(0,0,W,H); x.textBaseline = "alphabetic";
    dot(M+20, 104, 19, "r", 4); x.fillStyle = ink; font(700,38,"semi-expanded"); x.fillText("OG-Prep", M+58, 118);
    x.textAlign = "right"; x.fillStyle = css("--"+a.section); font(650,38); x.fillText(SECTIONS[a.section].label, W-M, 118); x.textAlign = "left";
    const ans = a.perQ.filter(graded).length, blank = a.perQ.length-ans, big = `${a.score}/${ans}`; let fs = 380; font(780,fs,"expanded"); x.letterSpacing = "-14px";
    while (x.measureText(big).width > W-2*M+20 && fs > 120) font(780, fs -= 8, "expanded");
    x.fillStyle = ink; x.fillText(big, M-14, 500); x.letterSpacing = "0px";
    font(500,40); x.fillStyle = mut; x.fillText(`${fmtT(a.timeUsed)} on the clock, ${fmtT(a.timeUsed/a.total)} a question${blank ? `, ${blank} skipped` : ""}`, M, 588);
    const s = a.perQ.map(stateOf), c = s.length <= 28 ? 7 : 10, step = (W-2*M)/c, r = step*.39, rows = Math.ceil(s.length/c), y0 = 680+step/2, sy = Math.min(step, (H-150-680)/rows);
    s.forEach((k,i) => dot(M+step*(i%c)+step/2, y0+sy*Math.floor(i/c), Math.min(r,sy*.42), k, 5));
    font(500,34); x.fillStyle = mut; x.fillText(new Date(a.ts).toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"}), M, H-70);
    x.textAlign = "right"; x.fillStyle = ink; x.fillText(site(), W-M, H-70); x.textAlign = "left";
  }
  async function share(){
    const a = shared; if (!a) return;
    const d = document.createElement("dialog"); d.className = "dlg share"; d.setAttribute("aria-label","Share this result");
    d.innerHTML = `<div class="share-in"><canvas role="img" aria-label="Result card"></canvas><div><h3>Share this result</h3>
      <p>The card shows your score, time and bubbles. It never shows the questions.</p>
      <button class="btn" data-a="share">Share</button><button class="btn ghost" data-a="save">Save image</button>
      <button class="btn ghost" data-a="copy">Copy as text</button><button class="btn ghost" data-a="x">Close</button></div></div>`;
    document.body.append(d); d.showModal(); d.onclose = () => d.remove();
    const cv = d.querySelector("canvas"); await card(a, cv);
    const blob = await new Promise(r => cv.toBlob(r, "image/png")), file = new File([blob], `og-prep-${a.section}-${new Date(a.ts).toISOString().slice(0,10)}.png`, {type:"image/png"});
    if (!(navigator.canShare && navigator.canShare({files:[file]}))){ d.querySelector("[data-a=share]").remove(); d.querySelector("[data-a=save]").classList.remove("ghost"); }
    d.onclick = async e => { const k = e.target.dataset.a; if (e.target===d || k==="x") return d.close();
      if (k==="share") navigator.share({files:[file], text:shareText(a)}).catch(() => {});
      if (k==="save"){ const l = document.createElement("a"); l.href = URL.createObjectURL(blob); l.download = file.name; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 1e3); }
      if (k==="copy") navigator.clipboard.writeText(shareText(a)).then(() => { d.close(); toast("Copied"); }, () => { d.close(); toast("Your browser blocked copying"); }); };
  }

  /* ── moving between views ── */
  const TAB = {home:"bb-home", errors:"bb-errors", history:"bb-history", analytics:"bb-analytics", ask:"bb-ask", setup:"bb-start", deadlines:"bb-deadlines"};
  function enter(v, from){
    document.querySelectorAll("#bottombar .bb-btn").forEach(b => { const on = b.id === TAB[v]; b.classList.toggle("on", on);
      on ? b.setAttribute("aria-current","page") : b.removeAttribute("aria-current"); });
    if (v !== from) $("content").scrollTop = 0;
    if (window.an3TipEl || document.querySelector(".an3-tip")) an3Tip().style.opacity = 0;
    if (still()) return;
    const exam = x => x==="exam"||x==="review";
    if (exam(v) !== exam(from)){                         // in and out of the exam: the screen closes like a filled bubble
      $("iris")?.remove(); const i = document.createElement("div"); i.id = "iris";
      i.style.cssText = `--x:${click.x}px;--y:${click.y}px;--c:${css("--blue")}`; document.body.append(i); setTimeout(() => i.remove(), 800); }
    if (exam(v) || v === from || !window.gsap) return;
    const r = $("v-"+v), h = r.querySelector("h1,h2.vtitle");
    if (h && h.textContent.trim() && window.SplitText){ const s = new SplitText(h, {type:"words,chars"});   // Archivo's width axis opens letter by letter
      gsap.from(s.chars, {fontStretch:"62%", duration:.8, stagger:.018, ease:"expo.out", onComplete:() => s.revert()}); }
    gsap.from(r.querySelectorAll(".card,.fgrp,.ticket,.res-act"), {y:34, duration:.7, stagger:.05, ease:"power3.out", clearProps:"transform"});
  }

  /* ── visitor counts for the site owner: see ui/site.js. Off without an id, on localhost and file://, and for anyone whose browser asks not to be tracked ── */
  const own = window.GP_SITE || {}, optedOut = navigator.globalPrivacyControl || navigator.doNotTrack === "1",
    counting = !!own.id && location.protocol.startsWith("http") && !!site() && !optedOut;
  if (counting){ const s = document.createElement("script"); s.defer = true; s.src = own.src; s.dataset.websiteId = own.id; s.dataset.doNotTrack = s.dataset.excludeSearch = "true"; document.head.append(s); }
  const track = (name, data) => { try{ if (counting && window.umami) window.umami.track(name, data); }catch(e){} };
  const keep = k => { try{ localStorage.setItem(k,"1"); }catch(e){} };

  /* ── "where did you find this?": asked once, before the tour, and only when the answer has somewhere to go ── */
  function cleanLink(v){                  // "" = nothing typed, null = not a link. Drops everything after ? because share links can identify the person who shared them
    v = v.trim(); if (!v) return "";
    try{ const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : "https://"+v), id = u.searchParams.get("v");
      if (!/^https?:$/.test(u.protocol) || !/\.[a-z]/i.test(u.hostname)) return null;
      return (u.origin + u.pathname + (id && /(^|\.)youtube\.com$/.test(u.hostname) ? "?v="+encodeURIComponent(id) : "")).slice(0,300); }catch(e){ return null; }
  }
  const preview = location.hash==="#welcome";
  const welcome = () => new Promise(done => {
    const d = document.createElement("dialog"); d.className = "dlg"; d.setAttribute("aria-labelledby","found-h");
    d.innerHTML = `<form method="dialog"><h3 id="found-h">Welcome. Where did you find this?</h3>
      <p>It takes a few seconds, and you can skip it.</p>
      <label>I found it through<select required><option value="">Choose one</option>${["A friend","X","Reddit","Instagram","YouTube","WhatsApp or Telegram","Google search","Somewhere else"].map(o => `<option>${o}</option>`).join("")}</select></label>
      <label><span>Link to the post or page, if you have it</span><input type="text" inputmode="url" autocomplete="off" placeholder="Paste the link"></label>
      <p class="mini">Your answer goes to the person who runs this site. This site uses no cookies. It counts visits without your name, and you can turn that off in the Guide.</p>
      <div class="dlg-act"><button type="button" class="btn ghost">Skip</button><button class="btn" value="ok">Send</button></div></form>`;
    const from = d.querySelector("select"), link = d.querySelector("input");
    link.oninput = () => link.setCustomValidity(cleanLink(link.value) === null ? "This does not look like a link. Check it and try again." : "");
    d.querySelector("[type=button]").onclick = () => d.close();
    d.onclose = () => { d.remove(); keep("gp-asked");
      if (d.returnValue==="ok"){ const l = cleanLink(link.value); track("found", l ? {from:from.value, link:l} : {from:from.value}); }
      done(); };
    document.body.append(d); d.showModal(); from.focus();
  });

  /* ── first-visit tour: one modal dialog that lights up each part of the page in turn ── */
  const TOUR = [
    ["#home-cards", "Pick a section", "Quant, Verbal and DI each have their own questions. Press Practise to choose how many you want and how long you have."],
    [".sec-mock", "Try a full mock", "All three sections in a row, with the real timing and rules. Save it for when you have practised each section."],
    ["#bb-errors", "Your mistakes wait here", "Every wrong answer is saved. Look at all of them, or only Quant, Verbal or DI, then quiz yourself on exactly those."],
    ["#bb-analytics", "See what to fix", "This shows your accuracy, your pace and your weakest topics."],
    ["#bb-ask", "Get suggestions from AI", "Use your own API key here, or download your progress and give the file to any AI."],
    ["#bb-deadlines", "Plan your applications", "Deadlines for MBA, management and finance programs. Add schools to your list to follow them."],
    ["#bb-guide", "Come back any time", "The guide explains every page. You can replay this tour from there."]];
  function tour(){
    if (view !== "home") show("home");
    if (window.gsap) gsap.getTweensOf("#v-home .card").forEach(t => t.progress(1));   // the cards must be in place before we point at them
    const d = document.createElement("dialog"); d.className = "tour"; d.setAttribute("aria-labelledby","tour-h"); let i = 0;
    d.innerHTML = `<div class="spot"></div><div class="tour-card"><span class="mini"></span><h3 id="tour-h"></h3><p></p>
      <div class="dlg-act"><button class="btn ghost" data-t="skip">Skip</button><button class="btn ghost" data-t="back">Back</button><button class="btn" data-t="next"></button></div></div>`;
    const q = s => d.querySelector(s), card = q(".tour-card"), spot = q(".spot");
    const place = () => { const t = document.querySelector(TOUR[i][0]); t.scrollIntoView({block:"center"});
      const r = t.getBoundingClientRect(), pad = 8, h = card.offsetHeight, w = card.offsetWidth;
      const top = Math.max(6, r.top-pad), bottom = Math.min(innerHeight-6, r.bottom+pad);
      spot.style.cssText = `left:${r.left-pad}px;top:${top}px;width:${r.width+pad*2}px;height:${bottom-top}px`;
      const y = bottom+14+h < innerHeight ? bottom+14 : top-14-h > 0 ? top-14-h : innerHeight-h-16;   // below, above, or over a target that fills the screen
      card.style.left = Math.max(12, Math.min(innerWidth-w-12, r.left))+"px"; card.style.top = y+"px"; };
    const step = () => { q(".mini").textContent = `${i+1} of ${TOUR.length}`; q("h3").textContent = TOUR[i][1]; q("p").textContent = TOUR[i][2];
      q("[data-t=back]").classList.toggle("hidden", !i); q("[data-t=skip]").classList.toggle("hidden", i===TOUR.length-1);
      q("[data-t=next]").textContent = i===TOUR.length-1 ? "Start practising" : "Next"; place(); q("[data-t=next]").focus(); };
    d.onclick = e => { const k = e.target.dataset.t; if (!k) return;
      if (k==="skip") return d.close(); i += k==="back" ? -1 : 1;
      if (i === TOUR.length) d.close("done"); else step(); };
    d.onclose = () => { removeEventListener("resize", place); d.remove(); $("content").scrollTop = 0;
      keep("gp-tour"); track(d.returnValue==="done" ? "tour-done" : "tour-skipped"); };
    document.body.append(d); d.showModal(); addEventListener("resize", place); step();
  }

  function boot(){
    label(); $("guide-track").classList.toggle("hidden", !counting);
    $("no-count").checked = !!get("umami.disabled");      // Umami's own off switch: its script checks this before every send
    $("no-count").onchange = e => { try{ e.target.checked ? localStorage.setItem("umami.disabled","1") : localStorage.removeItem("umami.disabled"); }catch(err){} };
    $("theme").onclick = () => setTheme(root.dataset.theme==="black" ? "light" : "black");
    $("res-share").onclick = share;
    const menu = document.querySelector(".menu");
    document.addEventListener("click", e => { if (!menu.contains(e.target) || e.target.closest(".menu>div button")) menu.open = false; });
    /* rows that open something must open from the keyboard too */
    new MutationObserver(() => document.querySelectorAll("tr.click:not([tabindex])").forEach(r => r.tabIndex = 0)).observe($("content"), {childList:true, subtree:true});
    document.querySelectorAll("tr.click").forEach(r => r.tabIndex = 0);
    $("content").addEventListener("keydown", e => { if (e.key==="Enter" && e.target.matches("tr.click")) e.target.click(); });
    const _show = show; window.show = v => { const from = view; _show(v); enter(v, from); };
    if (view==="home") hero();
    if (!window.THREE) $("wall").style.display = "none";
    enter(view, null);
    if (document.querySelector("dialog[open]")) return;
    if (preview) welcome().then(tour);
    else if (!store.attempts.length && !get("gp-tour")) (!get("gp-asked") && counting ? welcome() : Promise.resolve()).then(tour);
  }
  return {strip, meter, dlg, tell, toast, track, tour, closeDialogs, hero, results, submitted:() => fresh = true, boot, shareText};
})();
