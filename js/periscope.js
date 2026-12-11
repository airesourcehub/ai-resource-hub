// AI Resource Hub - Periscope: a portal into a render.
// The frames a render produces (pictures it starts from, the image forming step by step, results, fixes and the
// notes it was given) drift out of a vortex and orbit the portal; the one you pick (or the newest, when following
// live) fills the lens. The phase is engraved around the rim, notes rise as glyphs, and a plain timeline is one click away.
// "Copy reference" gives a line like "Periscope 91aa0e50 #37 - Front attempt 2 - checks" to point at a frame.

(function () {
  var RENDER = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var root = document.getElementById("periscope");
  if (!root) return;

  var KIND = {
    input: { name: "Input", tip: "A picture that went into this step", rgb: [154, 164, 199] },
    preview: { name: "Forming", tip: "The image taking shape, step by step", rgb: [79, 140, 255] },
    output: { name: "Result", tip: "What this step produced", rgb: [62, 224, 143] },
    image: { name: "Fix", tip: "A picture the pipeline made itself (fixes, cut-outs, layout)", rgb: [196, 92, 255] },
    note: { name: "Note", tip: "What a step was told, or what a check answered", rgb: [243, 182, 75] }
  };
  var MAX_ORBS = 18;
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var st = { open: false, jobs: [], job: null, frames: [], last: -1, sel: null, follow: true, filter: "all",
             playing: null, blobs: {}, timer: null, listTimer: null, token: null, tokenAt: 0, live: false };

  var $ = function (id) { return document.getElementById(id); };
  var toggle = $("psToggle"), body = $("psBody"), jobsEl = $("psJobs"), strip = $("psStrip"), cap = $("psView");
  var portal = $("psPortal"), canvas = $("psCanvas"), lens = $("psLens"), lensImg = $("psLensImg"), lensText = $("psLensText");
  var glyphs = $("psGlyphs"), arcText = $("psArcText"), orbitEl = $("psOrbit");

  // two orbit layers: behind the lens and in front of it
  var orbBack = orbitEl, orbFront = document.createElement("div");
  orbFront.className = "ps-orbit"; orbFront.style.zIndex = 5; orbFront.style.pointerEvents = "none";
  portal.appendChild(orbFront);

  toggle.addEventListener("click", function () { setOpen(!st.open); });
  $("psFollow").addEventListener("change", function (e) { st.follow = e.target.checked; if (st.follow) selectLast(); });
  $("psPlay").addEventListener("click", play);
  $("psPrev").addEventListener("click", function () { step(-1); });
  $("psNext").addEventListener("click", function () { step(1); });
  $("psCopy").addEventListener("click", copyRef);
  $("psTimelineBtn").addEventListener("click", function () {
    var tl = $("psTimeline"), on = tl.hidden;
    tl.hidden = !on; this.setAttribute("aria-expanded", on ? "true" : "false");
    if (on) paintStrip(true);
  });
  Array.prototype.forEach.call(document.querySelectorAll(".ps-filter"), function (b) {
    b.addEventListener("click", function () {
      st.filter = b.getAttribute("data-f");
      Array.prototype.forEach.call(document.querySelectorAll(".ps-filter"), function (x) { x.classList.toggle("active", x === b); });
      rebuildOrbs(); if (!$("psTimeline").hidden) paintStrip(true);
      if (st.follow) selectLast();
    });
  });
  document.addEventListener("keydown", function (e) {
    if (!st.open || /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) return;
    if (e.key === "ArrowLeft") { step(-1); e.preventDefault(); }
    if (e.key === "ArrowRight") { step(1); e.preventDefault(); }
  });
  var watch = $("psWatch");
  if (watch) watch.addEventListener("click", function () {
    setOpen(true);
    var live = st.jobs.filter(function (j) { return j.status === "processing"; })[0];
    if (live) pick(live.id);
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  window.AIRH_PERISCOPE = { open: function (jobId) { setOpen(true); if (jobId) pick(jobId); } };

  function setOpen(on) {
    st.open = on;
    body.style.display = on ? "" : "none";
    toggle.textContent = on ? "Close Periscope" : "Open Periscope";
    toggle.setAttribute("aria-expanded", on ? "true" : "false");
    try { localStorage.setItem("airh-periscope", on ? "1" : "0"); } catch (e) {}
    clearTimeout(st.listTimer); clearTimeout(st.timer);
    if (on) { loadJobs(); Vortex.start(); } else { stopPlay(); Vortex.stop(); }
  }

  async function token() {
    if (st.token && Date.now() - st.tokenAt < 60000) return st.token;
    var r = await client.auth.getSession();
    var s = r.data.session;
    if (s && s.expires_at && s.expires_at - Math.floor(Date.now() / 1000) < 120) {
      try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) s = rr.data.session; } catch (e) {}
    }
    st.token = s ? s.access_token : null; st.tokenAt = Date.now();
    return st.token;
  }
  async function api(path) {
    var t = await token();
    if (!t) throw new Error("Log in to use Periscope.");
    var r = await fetch(RENDER() + path, { headers: { Authorization: "Bearer " + t } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r;
  }

  // ---------------------------------------------------------------- renders to watch
  async function loadJobs() {
    clearTimeout(st.listTimer);
    if (!st.open) return;
    try {
      var d = await (await api("/periscope/jobs")).json();
      st.jobs = d.jobs || [];
      paintJobs();
      if (!st.job && st.jobs.length) pick(st.jobs[0].id);
      if (!st.jobs.length && !st.job) $("psLensEmpty").textContent = "Nothing to look at yet. Start a render and it appears here as it works.";
    } catch (e) {
      jobsEl.innerHTML = '<p class="model-note">Periscope can’t reach the render server (' + esc(e.message) + '). It retries on its own.</p>';
    }
    st.listTimer = setTimeout(loadJobs, 6000);
  }
  function paintJobs() {
    jobsEl.innerHTML = "";
    st.jobs.forEach(function (j) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ps-job" + (st.job === j.id ? " active" : "") + (j.status === "processing" ? " live" : "");
      var when = j.status === "processing" ? "Working now" : j.status === "queued" ? "Waiting" : j.status === "done" ? "Finished" : (j.status || "");
      b.innerHTML = '<span class="ps-job-top"><span class="ps-dot"></span>' + esc(j.label) + '</span>' +
        '<span class="ps-job-sub">' + esc(when) + ', ' + j.frames + ' frames</span>' +
        '<span class="ps-job-sub">' + esc(j.id.slice(0, 8)) + (j.owner && j.owner !== "You" ? ' for ' + esc(j.owner) : '') + '</span>';
      b.title = (j.prompt || "") + (j.stage ? "\n" + j.stage : "");
      b.addEventListener("click", function () { pick(j.id); });
      jobsEl.appendChild(b);
    });
  }
  function pick(id) {
    if (st.job === id) return;
    stopPlay();
    st.job = id; st.frames = []; st.last = -1; st.sel = null; st.follow = true;
    $("psFollow").checked = true;
    strip.innerHTML = ""; clearOrbs(); cap.innerHTML = "";
    lens.className = "ps-lens"; lensImg.classList.remove("on"); lensText.textContent = "";
    $("psLensEmpty").textContent = "Opening the portal…";
    paintJobs();
    loadFrames();
  }

  // ---------------------------------------------------------------- frames
  async function loadFrames() {
    clearTimeout(st.timer);
    if (!st.open || !st.job) return;
    var id = st.job, live = false;
    try {
      var d = await (await api("/periscope/" + id + "?after=" + st.last)).json();
      if (id !== st.job) return;
      live = d.status === "processing" || d.status === "queued";
      st.live = live;
      $("psStatus").textContent = (live ? "Working now: " : "") + (d.stage || d.status || "");
      var fresh = d.frames || [];
      if (fresh.length) {
        var first = !st.frames.length;
        st.frames = st.frames.concat(fresh);
        st.last = fresh[fresh.length - 1].i;
        if (!$("psTimeline").hidden) paintStrip(false, fresh);
        fresh.forEach(function (f) {
          if (!visible(f)) return;
          addOrb(f, !first);
          if (!first && f.kind === "note") glyph(f);
        });
        if (!first) Vortex.surge(fresh[fresh.length - 1].kind);
        if (st.follow || st.sel === null) selectLast();
        $("psCount").textContent = st.frames.length + " frames";
      } else if (!st.frames.length) {
        $("psLensEmpty").textContent = live ? "Waiting for the GPU to start on this render…" : "This render left no frames.";
      }
    } catch (e) {
      $("psStatus").textContent = "Can’t load frames (" + e.message + "). Retrying.";
    }
    st.timer = setTimeout(loadFrames, live ? 1300 : 8000);
  }
  function visible(f) { return st.filter === "all" || f.kind === st.filter; }
  function list() { return st.frames.filter(visible); }

  // ---------------------------------------------------------------- orbit
  var orbs = [];   // {f, el, born}
  function clearOrbs() { orbs.forEach(function (o) { o.el.remove(); }); orbs = []; }
  function rebuildOrbs() {
    clearOrbs();
    list().slice(-MAX_ORBS).forEach(function (f) { addOrb(f, false); });
  }
  function addOrb(f, emerge) {
    var k = KIND[f.kind] || KIND.note;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ps-orb ps-k-" + f.kind + (f.file ? "" : " is-note");
    b.style.pointerEvents = "auto";
    b.setAttribute("aria-label", "#" + f.i + " " + k.name + ": " + f.label);
    b.innerHTML = (f.file ? "" : "✦") + '<span class="ps-orb-tip">#' + f.i + " " + esc(shortLabel(f)) + "</span>";
    b.addEventListener("click", function () { st.follow = false; $("psFollow").checked = false; select(f.i); });
    orbBack.appendChild(b);
    if (f.file) blobUrl(f.file).then(function (u) { if (u) b.style.backgroundImage = "url(" + u + ")"; });
    orbs.push({ f: f, el: b, born: emerge && !REDUCED ? performance.now() : 0, front: false });
    while (orbs.length > MAX_ORBS) { var o = orbs.shift(); o.el.remove(); }
    markActive();
  }
  function markActive() { orbs.forEach(function (o) { o.el.classList.toggle("active", o.f.i === st.sel); }); }
  function layoutOrbs(t, W, H, spin) {
    var n = orbs.length; if (!n) return;
    var cx = W / 2, cy = H / 2, rx = Math.min(W * 0.43, H * 0.95), ry = H * 0.36;
    for (var i = 0; i < n; i++) {
      var o = orbs[i];
      var a = spin + (i / n) * Math.PI * 2;
      var x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
      var depth = (Math.sin(a) + 1) / 2;                      // 0 far (top) .. 1 near (bottom)
      var s = 0.62 + depth * 0.5, op = 0.38 + depth * 0.62;
      if (o.born) {   // spiral out of the portal's heart
        var e = Math.min(1, (t - o.born) / 1200), q = 1 - Math.pow(1 - e, 3);
        var sw = (1 - q) * Math.PI * 1.6;
        var px = cx + (x - cx) * q, py = cy + (y - cy) * q;
        x = cx + (px - cx) * Math.cos(sw) - (py - cy) * Math.sin(sw);
        y = cy + (px - cx) * Math.sin(sw) + (py - cy) * Math.cos(sw);
        s *= 0.2 + 0.8 * q; op *= q;
        if (e >= 1) o.born = 0;
      }
      var front = depth > 0.5 && !o.born;
      if (front !== o.front) { (front ? orbFront : orbBack).appendChild(o.el); o.front = front; }
      o.el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) scale(" + s.toFixed(3) + ")";
      o.el.style.opacity = op.toFixed(3);
      o.el.style.zIndex = Math.round(depth * 100);
    }
  }

  // ---------------------------------------------------------------- the vortex (canvas)
  var Vortex = (function () {
    var ctx = canvas.getContext("2d"), raf = null, parts = [], last = 0, spin = 0, surgeT = 0, W = 0, H = 0, dpr = 1;
    var col = [123, 92, 255], target = [123, 92, 255];
    var RUNES = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
    var visibleNow = true;
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { visibleNow = es[0].isIntersecting; }).observe(portal);
    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = portal.clientWidth; H = portal.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = W < 640 ? 170 : 320;
      parts = [];
      for (var i = 0; i < n; i++) parts.push(spawn(Math.random()));
      ctx.fillStyle = "#050311"; ctx.fillRect(0, 0, W, H);
    }
    function spawn(r) {
      return { a: Math.random() * Math.PI * 2, r: r == null ? 1 + Math.random() * 0.15 : r, v: 0.5 + Math.random() * 0.9,
               s: 0.6 + Math.random() * 1.8, tint: Math.random() };
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (!visibleNow || document.hidden) { last = now; return; }
      var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      var boost = 1 + Math.max(0, surgeT - now) / 600;
      for (var c = 0; c < 3; c++) col[c] += (target[c] - col[c]) * Math.min(1, dt * 2.5);
      var cx = W / 2, cy = H / 2, R = Math.hypot(W, H) * 0.55, lensR = lens.clientWidth / 2;
      // trails: fade the last frame instead of clearing it
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(5,3,17," + (REDUCED ? 1 : 0.2) + ")"; ctx.fillRect(0, 0, W, H);
      // soft core glow
      var g = ctx.createRadialGradient(cx, cy, lensR * 0.6, cx, cy, lensR * 2.6);
      g.addColorStop(0, "rgba(" + col.map(Math.round).join(",") + ",0.22)"); g.addColorStop(1, "rgba(5,3,17,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";
      var inner = (lensR * 0.95) / R;
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        if (!REDUCED) {
          p.a += dt * p.v * (0.35 + 1.4 * (1 - p.r)) * boost;
          p.r -= dt * 0.045 * p.v * (0.4 + p.r) * boost;
        }
        if (p.r < inner) { parts[i] = spawn(); continue; }
        var rr = p.r * R, x = cx + Math.cos(p.a) * rr, y = cy + Math.sin(p.a) * rr * 0.62;
        var near = 1 - p.r, al = Math.min(1, 0.15 + near * 1.1);
        var m = p.tint < 0.35 ? [52, 225, 255] : p.tint < 0.55 ? [255, 255, 255] : col;
        ctx.fillStyle = "rgba(" + Math.round(m[0]) + "," + Math.round(m[1]) + "," + Math.round(m[2]) + "," + (al * 0.8).toFixed(3) + ")";
        ctx.beginPath(); ctx.arc(x, y, p.s * (0.6 + near), 0, Math.PI * 2); ctx.fill();
      }
      // rune rings
      spin += dt * (REDUCED ? 0 : 0.12) * boost;
      ctx.globalCompositeOperation = "source-over";
      ring(cx, cy, lensR * 1.22, spin * 1.6, 0.35, [3, 9]);
      ring(cx, cy, lensR * 1.5, -spin, 0.22, [26, 14]);
      runes(cx, cy, lensR * 1.78, spin * 0.6);
      layoutOrbs(now, W, H, spin * 0.9);
    }
    function ring(cx, cy, r, rot, a, dash) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      ctx.strokeStyle = "rgba(" + col.map(Math.round).join(",") + "," + a + ")"; ctx.lineWidth = 1.4; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    function runes(cx, cy, r, rot) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      ctx.font = Math.max(12, r * 0.075) + "px Cinzel, serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      var n = 36;
      for (var i = 0; i < n; i++) {
        ctx.save(); ctx.rotate((i / n) * Math.PI * 2); ctx.translate(0, -r);
        ctx.fillStyle = "rgba(208,196,255," + (0.12 + 0.1 * Math.sin(i * 1.7 + rot * 3)).toFixed(3) + ")";
        ctx.fillText(RUNES[i % RUNES.length], 0, 0); ctx.restore();
      }
      ctx.restore();
    }
    window.addEventListener("resize", function () { if (raf) size(); });
    return {
      start: function () { if (raf) return; size(); last = 0; raf = requestAnimationFrame(frame); },
      stop: function () { if (raf) cancelAnimationFrame(raf); raf = null; },
      surge: function (kind) { surgeT = performance.now() + 1200; var k = KIND[kind]; if (k) target = k.rgb.slice(); },
      tint: function (kind) { var k = KIND[kind]; if (k) target = k.rgb.slice(); }
    };
  })();

  // ---------------------------------------------------------------- notes rise as glyphs
  function glyph(f) {
    if (REDUCED || glyphs.childElementCount > 6) return;
    var g = document.createElement("div");
    g.className = "ps-glyph";
    var left = Math.random() < 0.5;
    g.style.left = (left ? 4 + Math.random() * 18 : 64 + Math.random() * 18) + "%";
    g.style.top = (58 + Math.random() * 28) + "%";
    g.textContent = f.label.replace(/^(Step sent to GPU \d) - /, "→ ").slice(0, 60);
    glyphs.appendChild(g);
    setTimeout(function () { g.remove(); }, 7200);
  }

  // ---------------------------------------------------------------- the lens
  function selectLast() { var l = list(); if (l.length) select(l[l.length - 1].i, true); }
  function step(dir) {
    var l = list(); if (!l.length) return;
    var idx = l.findIndex(function (f) { return f.i === st.sel; });
    var n = Math.max(0, Math.min(l.length - 1, (idx < 0 ? l.length - 1 : idx) + dir));
    st.follow = false; $("psFollow").checked = false;
    select(l[n].i);
  }
  async function select(i, auto) {
    st.sel = i;
    var f = st.frames.find(function (x) { return x.i === i; });
    if (!f) return;
    markActive();
    var k = KIND[f.kind] || KIND.note;
    Vortex.tint(f.kind);
    lens.style.setProperty("--ps-k", "rgb(" + k.rgb.join(",") + ")");
    lens.className = "ps-lens has" + (f.kind === "note" && !f.file ? " note" : "") + (f.kind === "preview" ? " forming" : "");
    arcText.textContent = f.stage || "";
    var when = new Date(f.t * 1000).toLocaleTimeString();
    cap.innerHTML = '<div class="ps-meta"><span class="ps-badge ps-k-' + f.kind + '" title="' + esc(k.tip) + '">' + k.name + '</span>' +
      '<span class="ps-num">#' + f.i + '</span><span class="ps-label">' + esc(f.label) + '</span></div>' +
      '<div class="ps-sub">Phase: ' + esc(f.stage || "start") + ". " + when + (f.gpu ? ", " + esc(f.gpu) : "") +
      (f.kind === "preview" && f.total ? ". Step " + f.step + " of " + f.total : "") + "</div>" +
      (f.text && f.file ? '<pre class="ps-note-text">' + esc(f.text) + "</pre>" : "");
    lensText.textContent = f.text || "";
    if (f.file) {
      var u = await blobUrl(f.file);
      if (st.sel !== i || !u) return;
      if (lensImg.src !== u) {
        lensImg.classList.remove("on");
        lensImg.onload = function () { if (st.sel === i) lensImg.classList.add("on"); };
        lensImg.src = u;
      } else lensImg.classList.add("on");
    } else {
      lensImg.classList.remove("on");
    }
    if (!$("psTimeline").hidden) {
      Array.prototype.forEach.call(strip.querySelectorAll(".ps-thumb.active"), function (x) { x.classList.remove("active"); });
      var t = strip.querySelector('.ps-thumb[data-i="' + i + '"]');
      if (t) { t.classList.add("active"); t.scrollIntoView({ block: "nearest", inline: "center" }); }
    }
  }

  function play() {
    if (st.playing) { stopPlay(); return; }
    var l = list(); if (!l.length) return;
    st.follow = false; $("psFollow").checked = false;
    var idx = l.findIndex(function (f) { return f.i === st.sel; });
    if (idx < 0 || idx >= l.length - 1) idx = 0;
    $("psPlay").textContent = "❚❚ Pause";
    st.playing = setInterval(function () {
      var L = list(); idx++;
      if (idx >= L.length) { stopPlay(); return; }
      select(L[idx].i, true);
    }, 480);
  }
  function stopPlay() { if (st.playing) clearInterval(st.playing); st.playing = null; var p = $("psPlay"); if (p) p.textContent = "▶ Play"; }

  function copyRef() {
    var f = st.frames.find(function (x) { return x.i === st.sel; });
    if (!f) return;
    var txt = "Periscope " + st.job.slice(0, 8) + " #" + f.i + " - " + f.label + " (phase: " + (f.stage || "") + ")";
    var done = function () { var b = $("psCopy"); b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy reference"; }, 1400); };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done, function () { prompt("Copy this:", txt); });
    else prompt("Copy this:", txt);
  }

  // ---------------------------------------------------------------- timeline (the plain view)
  function paintStrip(rebuild, fresh) {
    if (rebuild) { strip.innerHTML = ""; fresh = st.frames; strip.removeAttribute("data-phase"); }
    var lastPhase = strip.getAttribute("data-phase") || "";
    (fresh || []).forEach(function (f) {
      if (!visible(f)) return;
      var ph = f.stage || "";
      if (ph !== lastPhase) {
        var h = document.createElement("div");
        h.className = "ps-phase"; h.textContent = ph || "Start"; h.title = ph || "Start";
        strip.appendChild(h); lastPhase = ph;
      }
      var k = KIND[f.kind] || KIND.note;
      var c = document.createElement("button");
      c.type = "button"; c.className = "ps-thumb ps-k-" + f.kind + (st.sel === f.i ? " active" : "");
      c.setAttribute("data-i", f.i);
      c.title = "#" + f.i + " " + k.name + ": " + f.label;
      c.innerHTML = (f.file ? '<span class="ps-img"></span>' : '<span class="ps-txt">' + esc((f.text || f.label).slice(0, 60)) + '</span>') +
        '<span class="ps-cap"><b>#' + f.i + '</b> ' + esc(shortLabel(f)) + '</span>';
      c.addEventListener("click", function () { st.follow = false; $("psFollow").checked = false; select(f.i); });
      strip.appendChild(c);
      if (f.file) blobUrl(f.file).then(function (u) { if (u) c.querySelector(".ps-img").style.backgroundImage = "url(" + u + ")"; });
    });
    strip.setAttribute("data-phase", lastPhase);
  }

  function shortLabel(f) {
    if (f.kind === "preview" && f.step) return "step " + f.step + " of " + f.total;
    return f.label.replace(/^(Result|Input picture|Vision check|Step sent to GPU \d?) - ?/, "").slice(0, 40) || (KIND[f.kind] || {}).name;
  }
  async function blobUrl(file) {
    var key = st.job + "/" + file;
    if (st.blobs[key]) return st.blobs[key];
    try {
      var p = api("/periscope/" + st.job + "/f/" + file).then(function (r) { return r.blob(); }).then(function (b) { return URL.createObjectURL(b); });
      st.blobs[key] = p;
      var u = await p; st.blobs[key] = u; return u;
    } catch (e) { delete st.blobs[key]; return null; }
  }
  // reopen if it was open last time (after everything above exists)
  try { if (localStorage.getItem("airh-periscope") === "1") setTimeout(function () { setOpen(true); }, 0); } catch (e) {}

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
})();
