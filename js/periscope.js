// AI Resource Hub - Periscope: a portal into a render.
// The frames a render produces (pictures it starts from, the image forming step by step, results, fixes and the
// notes it was given) drift out of a vortex and orbit the portal; the one you pick (or the newest, when following
// live) fills the lens. The phase is engraved around the rim, the sampler's progress fills a ring around the lens,
// notes rise as glyphs, a scrubber under the portal shows every frame as a coloured tick, and a plain timeline is
// one click away. "Copy reference" gives a line like "Periscope 91aa0e50 #37 - Front attempt 2 - checks".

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
  function maxOrbs() { return portal.clientWidth && portal.clientWidth < 640 ? 10 : 18; }   // fewer on phones so they don't pile up
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var st = { open: false, jobs: [], job: null, frames: [], last: -1, sel: null, follow: true, filter: "all",
             playing: null, blobs: {}, thumbs: {}, timer: null, listTimer: null, token: null, tokenAt: 0, live: false };

  var $ = function (id) { return document.getElementById(id); };
  var toggle = $("psToggle"), body = $("psBody"), jobsEl = $("psJobs"), strip = $("psStrip"), cap = $("psView");
  var stage = $("psStage"), portal = $("psPortal"), canvas = $("psCanvas"), lens = $("psLens");
  var lensImg = $("psLensImg"), lensAmb = $("psLensAmb"), lensText = $("psLensText");
  var well = lens.querySelector(".ps-lens-well"), rays = $("psRays"), arcTextEl = $("psArcText").parentNode;
  var glyphs = $("psGlyphs"), arcText = $("psArcText"), arcLow = $("psArcLowText"), orbitEl = $("psOrbit"), progBar = $("psProgBar");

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
  $("psFull").addEventListener("click", fullscreen);
  $("psTimelineBtn").addEventListener("click", function () {
    var tl = $("psTimeline"), on = tl.hidden;
    tl.hidden = !on; this.setAttribute("aria-expanded", on ? "true" : "false");
    if (on) paintStrip(true);
  });
  Array.prototype.forEach.call(document.querySelectorAll(".ps-filter"), function (b) {
    b.addEventListener("click", function () {
      st.filter = b.getAttribute("data-f");
      Array.prototype.forEach.call(document.querySelectorAll(".ps-filter"), function (x) { x.classList.toggle("active", x === b); });
      rebuildOrbs(); Scrub.paint(); if (!$("psTimeline").hidden) paintStrip(true);
      if (st.follow) selectLast();
    });
  });
  document.addEventListener("keydown", function (e) {
    if (!st.open || /INPUT|TEXTAREA|SELECT|BUTTON/.test((e.target || {}).tagName || "") && e.key === " ") return;
    if (!st.open || /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) return;
    var r = portal.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;   // only while the portal is on screen
    if (e.key === "ArrowLeft") { step(-1); e.preventDefault(); }
    else if (e.key === "ArrowRight") { step(1); e.preventDefault(); }
    else if (e.key === " " && e.target === document.body) { play(); e.preventDefault(); }
    else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) { fullscreen(); }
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
    if (on) { loadJobs(); Vortex.start(); Scrub.paint(); iris(); } else { stopPlay(); Vortex.stop(); }
  }

  // The portal opens like an iris (the first time and each time you switch renders).
  function iris() {
    if (REDUCED) return;
    portal.classList.remove("opening"); void portal.offsetWidth; portal.classList.add("opening");
    setTimeout(function () { portal.classList.remove("opening"); }, 1400);
  }

  function fullscreen() {
    var d = document;
    if (d.fullscreenElement || d.webkitFullscreenElement) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
    var fn = stage.requestFullscreen || stage.webkitRequestFullscreen;
    if (fn) fn.call(stage);
  }
  ["fullscreenchange", "webkitfullscreenchange"].forEach(function (ev) {
    document.addEventListener(ev, function () {
      var on = !!(document.fullscreenElement || document.webkitFullscreenElement);
      stage.classList.toggle("is-full", on);
      $("psFull").setAttribute("aria-label", on ? "Leave full screen" : "Full screen");
      setTimeout(function () { Vortex.resize(); Scrub.paint(); }, 60);
    });
  });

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
    var keep = {};
    Array.prototype.forEach.call(jobsEl.querySelectorAll(".ps-job"), function (b) { keep[b.getAttribute("data-id")] = b; });
    jobsEl.innerHTML = "";
    st.jobs.forEach(function (j) {
      var b = keep[j.id] || document.createElement("button");
      b.type = "button";
      b.setAttribute("data-id", j.id);
      b.className = "ps-job" + (st.job === j.id ? " active" : "") + (j.status === "processing" ? " live" : "");
      var when = j.status === "processing" ? "Working now" : j.status === "queued" ? "Waiting" : j.status === "done" ? "Finished" : (j.status || "");
      var old = b.querySelector(".ps-job-orb"), bg = old ? old.style.backgroundImage : "";
      b.innerHTML = '<span class="ps-job-orb"' + (bg ? ' style="background-image:' + bg.replace(/"/g, "'") + '"' : "") + '></span>' +
        '<span class="ps-job-txt"><span class="ps-job-top">' + esc(j.label) + '</span>' +
        '<span class="ps-job-sub"><span class="ps-dot"></span>' + esc(when) + ' · ' + j.frames + ' frames</span>' +
        '<span class="ps-job-sub ps-job-id">' + esc(j.id.slice(0, 8)) + (j.owner && j.owner !== "You" ? ' for ' + esc(j.owner) : '') + '</span></span>';
      b.title = (j.prompt || "") + (j.stage ? "\n" + j.stage : "");
      if (!keep[j.id]) b.addEventListener("click", function () { pick(j.id); });
      jobsEl.appendChild(b);
      jobThumb(j, b);
    });
  }
  // A round thumbnail for each render: its newest result (or the newest picture it has).
  async function jobThumb(j, b) {
    var t = st.thumbs[j.id];
    if (t && t.frames === j.frames) { if (t.url) b.querySelector(".ps-job-orb").style.backgroundImage = "url(" + t.url + ")"; return; }
    if (t && t.busy) return;
    st.thumbs[j.id] = { frames: j.frames, busy: true, url: t && t.url };
    try {
      var d = await (await api("/periscope/" + j.id + "?after=-1")).json();
      var fr = (d.frames || []).filter(function (f) { return f.file; });
      var pickF = fr.filter(function (f) { return f.kind === "output" || f.kind === "image"; }).pop() || fr.pop();
      var url = pickF ? await blobUrl(j.id, pickF.file) : null;
      st.thumbs[j.id] = { frames: j.frames, url: url || (t && t.url) };
      var el = jobsEl.querySelector('.ps-job[data-id="' + j.id + '"] .ps-job-orb');
      if (el && url) el.style.backgroundImage = "url(" + url + ")";
    } catch (e) { st.thumbs[j.id] = { frames: -1, url: t && t.url }; }
  }
  function pick(id) {
    if (st.job === id) return;
    stopPlay();
    st.job = id; st.frames = []; st.last = -1; st.sel = null; st.follow = true;
    $("psFollow").checked = true;
    strip.innerHTML = ""; clearOrbs(); cap.innerHTML = "";
    lens.className = "ps-lens"; lensImg.classList.remove("on"); lensAmb.classList.remove("on"); lensText.textContent = "";
    arcText.textContent = ""; arcLow.textContent = ""; setProgress(null);
    $("psLensEmpty").textContent = "Opening the portal…";
    paintJobs(); Scrub.paint();
    if (st.open) { Vortex.warp(); iris(); }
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
      $("psStatus").classList.toggle("is-live", live);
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
        if (first) rebuildOrbs();
        if (!first) {
          Vortex.surge(fresh[fresh.length - 1].kind);
          var landed = fresh.filter(function (f) { return f.kind === "output" || f.kind === "image"; }).pop();
          if (landed) setTimeout(function () { Vortex.burst(landed.kind, 1); }, 250);
        }
        if (st.follow || st.sel === null) selectLast();
        $("psCount").textContent = st.frames.length + " frames";
        Scrub.paint();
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
  var orbs = [];   // {f, el, born, x, y}
  function clearOrbs() { orbs.forEach(function (o) { o.el.remove(); }); orbs = []; }
  function rebuildOrbs() {
    clearOrbs();
    list().slice(-maxOrbs()).forEach(function (f) { addOrb(f, false); });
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
    if (f.file) blobUrl(st.job, f.file).then(function (u) { if (u) b.style.backgroundImage = "url(" + u + ")"; });
    orbs.push({ f: f, el: b, born: emerge && !REDUCED ? performance.now() : 0, front: false, x: 0, y: 0 });
    while (orbs.length > maxOrbs()) { var o = orbs.shift(); o.el.remove(); }
    markActive();
  }
  function markActive() { orbs.forEach(function (o) { o.el.classList.toggle("active", o.f.i === st.sel); }); }
  function orbitShape(W, H) { return { cx: W / 2, cy: H / 2, rx: Math.min(W * 0.43, H * 0.95), ry: H * 0.36 }; }
  function layoutOrbs(t, W, H, spin, ox, oy) {
    var n = orbs.length; if (!n) return null;
    var O = orbitShape(W, H), cx = O.cx + (ox || 0), cy = O.cy + (oy || 0), active = null;
    for (var i = 0; i < n; i++) {
      var o = orbs[i];
      var a = spin + (i / n) * Math.PI * 2;
      var x = cx + Math.cos(a) * O.rx, y = cy + Math.sin(a) * O.ry;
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
      o.x = x; o.y = y; o.depth = depth;
      var far = depth < 0.32 && !o.born;   // the back of the orbit goes soft, like a camera's depth of field
      if (far !== o.far) { o.el.classList.toggle("far", far); o.far = far; }
      if (o.f.i === st.sel && !o.born) active = o;
    }
    return active;
  }

  // ---------------------------------------------------------------- the vortex (canvas)
  var Vortex = (function () {
    var ctx = canvas.getContext("2d"), raf = null, parts = [], stars = [], waves = [], last = 0, spin = 0, surgeT = 0, W = 0, H = 0, dpr = 1;
    var col = [123, 92, 255], target = [123, 92, 255], neb = null, nebA = 0;
    var disk = [], warpT = -1e9, mx = -1, my = -1;
    var sparks = [], flashT = -1e9, flashC = [255, 255, 255], bolt = null, boltT = 0;
    // depth: the mouse (or, when it rests, a slow drift) shifts each layer by a different amount
    var par = { x: 0, y: 0, tx: 0, ty: 0, mouseT: -1e9 };
    portal.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch") return;
      var r = portal.getBoundingClientRect();
      par.tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      par.ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
      par.mouseT = performance.now();
      mx = e.clientX - r.left; my = e.clientY - r.top;
    });
    var RUNES = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
    var visibleNow = true;
    // The page can report "hidden" then "visible" in one batch (Periscope reopening on load), so read the newest entry.
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { visibleNow = es[es.length - 1].isIntersecting; }).observe(portal);
    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = portal.clientWidth; H = portal.clientHeight;
      if (!W || !H) return;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = W < 640 ? 170 : 320;
      parts = [];
      for (var i = 0; i < n; i++) parts.push(spawn(Math.random()));
      disk = [];
      var nd = W < 640 ? 140 : 260;
      for (var d = 0; d < nd; d++) disk.push({ a: Math.random() * Math.PI * 2, rr: 1.18 + Math.pow(Math.random(), 1.6) * 1.2, s: 0.5 + Math.random() * 1.5, sp: 0.8 + Math.random() * 0.5 });
      stars = [];
      var ns = Math.round(W * H / 5200);
      for (var j = 0; j < ns; j++) stars.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random() < 0.9 ? 0.6 + Math.random() * 0.6 : 1.3 + Math.random() * 0.8, ph: Math.random() * 6.3, sp: 0.6 + Math.random() * 1.8 });
      neb = nebula(Math.max(1, Math.round(W / 4)), Math.max(1, Math.round(H / 4)));
      ctx.fillStyle = "#050311"; ctx.fillRect(0, 0, W, H);
    }
    // Soft clouds drawn once at quarter size, then drifted and scaled up each frame.
    function nebula(w, h) {
      var c = document.createElement("canvas"); c.width = w; c.height = h;
      var g = c.getContext("2d");
      var blobs = [[0.18, 0.3, 0.42, [123, 92, 255]], [0.82, 0.68, 0.46, [52, 225, 255]], [0.7, 0.18, 0.3, [196, 92, 255]],
                   [0.25, 0.8, 0.34, [79, 140, 255]], [0.5, 0.5, 0.22, [255, 79, 216]]];
      g.globalCompositeOperation = "lighter";
      blobs.forEach(function (b) {
        var r = b[2] * Math.max(w, h), x = b[0] * w, y = b[1] * h;
        var gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, "rgba(" + b[3].join(",") + ",0.22)"); gr.addColorStop(0.5, "rgba(" + b[3].join(",") + ",0.07)"); gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      });
      return c;
    }
    function spawn(r) {
      return { a: Math.random() * Math.PI * 2, r: r == null ? 1 + Math.random() * 0.15 : r, v: 0.5 + Math.random() * 0.9,
               s: 0.6 + Math.random() * 1.8, tint: Math.random() };
    }
    function rgba(c, a) { return "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," + a.toFixed(3) + ")"; }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (!visibleNow || document.hidden || !W) { last = now; return; }
      var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      var surge = Math.min(1.6, Math.max(0, surgeT - now) / 1200), boost = 1 + surge * 2;
      for (var c = 0; c < 3; c++) col[c] += (target[c] - col[c]) * Math.min(1, dt * 2.5);
      var tt = now / 1000;
      if (!REDUCED) {
        if (now - par.mouseT > 2500) {   // resting: drift slowly (wider in full screen, like a screensaver)
          var amp = stage.classList.contains("is-full") ? 0.6 : 0.28;
          par.tx = Math.sin(tt * 0.11) * amp; par.ty = Math.cos(tt * 0.083) * amp * 0.8;
        }
        par.x += (par.tx - par.x) * Math.min(1, dt * 2.2); par.y += (par.ty - par.y) * Math.min(1, dt * 2.2);
        portal.style.setProperty("--px", par.x.toFixed(3)); portal.style.setProperty("--py", par.y.toFixed(3));
      }
      var lx = par.x * 12, ly = par.y * 9;   // the lens layer (CSS uses the same numbers)
      var cx = W / 2 + lx, cy = H / 2 + ly, R = Math.hypot(W, H) * 0.55, lensR = lens.clientWidth / 2;
      // trails: fade the last frame instead of clearing it
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(5,3,17," + (REDUCED ? 1 : 0.22) + ")"; ctx.fillRect(0, 0, W, H);
      // nebula: slow drift and breathing
      // (drawn every frame over the fading trails, so a small alpha settles at about 4x that brightness)
      if (neb) {
        var dx = REDUCED ? 0 : Math.sin(tt * 0.05) * W * 0.06, dy = REDUCED ? 0 : Math.cos(tt * 0.037) * H * 0.06;
        ctx.save(); ctx.globalAlpha = 0.06 + 0.015 * Math.sin(tt * 0.4); ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(neb, -W * 0.1 + dx - par.x * 22, -H * 0.1 + dy - par.y * 16, W * 1.2, H * 1.2); ctx.restore();
      }
      // stars: twinkle in place
      ctx.globalCompositeOperation = "lighter";
      for (var s = 0; s < stars.length; s++) {
        var S = stars[s], tw = REDUCED ? 0.6 : 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(tt * S.sp + S.ph));
        ctx.fillStyle = "rgba(225,220,255," + (tw * 0.16).toFixed(3) + ")";
        ctx.fillRect(S.x - par.x * 7 * S.r, S.y - par.y * 5 * S.r, S.r, S.r);
      }
      // a soft light that follows the cursor through the void
      if (mx >= 0 && now - par.mouseT < 2500 && !REDUCED) {
        var cg = ctx.createRadialGradient(mx, my, 0, mx, my, 170), ca = 0.05 * (1 - (now - par.mouseT) / 2500);
        cg.addColorStop(0, rgba(col, ca)); cg.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = cg; ctx.fillRect(mx - 170, my - 170, 340, 340);
      }
      // soft core glow
      ctx.globalCompositeOperation = "source-over";
      var g = ctx.createRadialGradient(cx, cy, lensR * 0.6, cx, cy, lensR * 2.6);
      g.addColorStop(0, rgba(col, 0.24 + surge * 0.2)); g.addColorStop(1, "rgba(5,3,17,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // particles spiral in; while a new frame lands they streak like warp lines
      ctx.globalCompositeOperation = "lighter";
      var inner = (lensR * 0.95) / R;
      ctx.lineCap = "round";
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i], pa = p.a, pr = p.r;
        if (!REDUCED) {
          p.a += dt * p.v * (0.35 + 1.4 * (1 - p.r)) * boost;
          p.r -= dt * 0.045 * p.v * (0.4 + p.r) * boost;
        }
        if (p.r < inner) { parts[i] = spawn(); continue; }
        var rr = p.r * R, x = cx + Math.cos(p.a) * rr, y = cy + Math.sin(p.a) * rr * 0.62;
        var near = 1 - p.r, al = Math.min(1, 0.15 + near * 1.1);
        var m = p.tint < 0.35 ? [52, 225, 255] : p.tint < 0.55 ? [255, 255, 255] : col;
        if (surge > 0.05) {
          var px = cx + Math.cos(pa) * pr * R, py = cy + Math.sin(pa) * pr * R * 0.62;
          ctx.strokeStyle = rgba(m, al * 0.75); ctx.lineWidth = p.s * (0.5 + near);
          ctx.beginPath(); ctx.moveTo(px - (x - px) * 3 * surge, py - (y - py) * 3 * surge); ctx.lineTo(x, y); ctx.stroke();
        } else {
          ctx.fillStyle = rgba(m, al * 0.8);
          ctx.beginPath(); ctx.arc(x, y, p.s * (0.6 + near), 0, Math.PI * 2); ctx.fill();
        }
      }
      // accretion disk: a tilted, swirling ring of light that passes behind the lens; the side turning toward
      // us is brighter and bluer (Doppler), and a thin ring of bent light hugs the lens rim
      var tilt = 0.27 + par.y * 0.05, warm = [255, 190, 110];
      var dc = [col[0] * 0.55 + warm[0] * 0.45, col[1] * 0.55 + warm[1] * 0.45, col[2] * 0.55 + warm[2] * 0.45];
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, tilt);
      var dg = ctx.createRadialGradient(0, 0, lensR * 1.05, 0, 0, lensR * 2.5);
      dg.addColorStop(0, rgba(dc, 0.16 + surge * 0.1)); dg.addColorStop(0.35, rgba(dc, 0.07)); dg.addColorStop(1, rgba(dc, 0));
      ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(0, 0, lensR * 2.5, 0, Math.PI * 2); ctx.arc(0, 0, lensR * 1.05, 0, Math.PI * 2, true); ctx.fill();
      ctx.restore();
      // fine streaked rings give the disk its body; each fades from bright (left) to dim (right)
      var lgD = ctx.createLinearGradient(cx - lensR * 2.4, cy, cx + lensR * 2.4, cy);
      lgD.addColorStop(0, rgba([255, 245, 230], 0.5)); lgD.addColorStop(0.3, rgba(dc, 0.38)); lgD.addColorStop(0.7, rgba(dc, 0.16)); lgD.addColorStop(1, rgba(dc, 0.05));
      ctx.strokeStyle = lgD;
      for (var rg = 0; rg < 14; rg++) {
        var rf = 1.16 + rg * 0.085 + 0.02 * Math.sin(tt * 0.7 + rg * 1.3);
        ctx.globalAlpha = Math.max(0, (1 - rg / 14) * 0.55 + surge * 0.15);
        ctx.lineWidth = rg % 3 === 0 ? 1.6 : 0.8;
        ctx.beginPath(); ctx.ellipse(cx, cy, rf * lensR, rf * lensR * tilt, 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (var dd = 0; dd < disk.length; dd++) {
        var q0 = disk[dd];
        if (!REDUCED) q0.a += dt * q0.sp * 1.1 / Math.pow(q0.rr, 1.5) * boost;
        var ca2 = Math.cos(q0.a), sa2 = Math.sin(q0.a);
        var dxp = cx + ca2 * q0.rr * lensR, dyp = cy + sa2 * q0.rr * lensR * tilt;
        var dop = 0.45 + 0.55 * Math.max(0, -ca2 * 0.9 + 0.1);         // left side (moving toward us) glows
        var hot = 1 - (q0.rr - 1.18) / 1.2;
        var pc = ca2 < 0 ? [dc[0] * 0.8 + 40, dc[1] * 0.9 + 30, Math.min(255, dc[2] + 70)] : dc;
        ctx.fillStyle = rgba(pc, Math.min(1, (0.18 + hot * 0.6) * dop));
        ctx.beginPath(); ctx.arc(dxp, dyp, q0.s * (0.6 + hot * 0.8), 0, Math.PI * 2); ctx.fill();
      }
      // the photon ring: light bent around the lens, brighter on the left
      var pr = lensR * 1.075, pg = ctx.createLinearGradient(cx - pr, cy, cx + pr, cy);
      pg.addColorStop(0, rgba([255, 240, 220], 0.55 + surge * 0.3)); pg.addColorStop(0.5, rgba(dc, 0.3)); pg.addColorStop(1, rgba(dc, 0.12));
      ctx.strokeStyle = pg; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(cx, cy, pr, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 7; ctx.strokeStyle = rgba(dc, 0.06); ctx.stroke();
      // shockwaves when the lens changes
      for (var w = waves.length - 1; w >= 0; w--) {
        var wv = waves[w], e = (now - wv.t) / 1100;
        if (e >= 1) { waves.splice(w, 1); continue; }
        var q = 1 - Math.pow(1 - e, 3), wr = lensR * (1.02 + q * 1.5);
        ctx.strokeStyle = rgba(wv.c, (1 - e) * 0.55); ctx.lineWidth = 2 + (1 - e) * 6;
        ctx.beginPath(); ctx.ellipse(cx, cy, wr, wr * (1 - q * 0.25), 0, 0, Math.PI * 2); ctx.stroke();
      }
      // a result landing: a flash of light and sparks flying out of the lens
      var fl = Math.max(0, 1 - (now - flashT) / 650);
      if (fl > 0) {
        var fg = ctx.createRadialGradient(cx, cy, lensR * 0.8, cx, cy, lensR * 2.4);
        fg.addColorStop(0, rgba(flashC, 0.5 * fl)); fg.addColorStop(0.45, rgba(flashC, 0.16 * fl)); fg.addColorStop(1, rgba(flashC, 0));
        ctx.fillStyle = fg; ctx.fillRect(0, 0, W, H);
      }
      // anamorphic flare: a thin horizontal streak through the lens (always faint, bright on a burst) and ghosts
      var fa = 0.07 + fl * 0.75 + surge * 0.05;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.018);
      var sg = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.62);
      sg.addColorStop(0, rgba([190, 225, 255], fa)); sg.addColorStop(0.25, rgba([90, 160, 255], fa * 0.45)); sg.addColorStop(1, "rgba(60,120,255,0)");
      ctx.fillStyle = sg; ctx.fillRect(-W, -W * 0.62, W * 2, W * 1.24); ctx.restore();
      if (fl > 0) {
        var gx = -par.x * 0.9 - 0.25, gy = -par.y * 0.9 - 0.15;
        [[0.55, 26, 0.16], [0.95, 44, 0.1], [1.35, 16, 0.2], [1.75, 64, 0.06]].forEach(function (gh) {
          var hx = cx + gx * gh[0] * lensR * 1.6, hy = cy + gy * gh[0] * lensR * 1.6;
          var hg = ctx.createRadialGradient(hx, hy, gh[1] * 0.6, hx, hy, gh[1]);
          hg.addColorStop(0, rgba(flashC, gh[2] * fl * 0.4)); hg.addColorStop(0.85, rgba(flashC, gh[2] * fl)); hg.addColorStop(1, rgba(flashC, 0));
          ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hx, hy, gh[1], 0, Math.PI * 2); ctx.fill();
        });
      }
      for (var k = sparks.length - 1; k >= 0; k--) {
        var sp = sparks[k]; sp.life -= dt;
        if (sp.life <= 0) { sparks.splice(k, 1); continue; }
        var ox0 = sp.x, oy0 = sp.y, drag = Math.pow(0.12, dt);
        sp.vx *= drag; sp.vy *= drag; sp.x += sp.vx * dt; sp.y += sp.vy * dt;
        var la = Math.min(1, sp.life / sp.max * 1.6);
        ctx.strokeStyle = rgba(sp.c, la); ctx.lineWidth = sp.w * la;
        ctx.beginPath(); ctx.moveTo(ox0 - sp.vx * 0.025, oy0 - sp.vy * 0.025); ctx.lineTo(sp.x, sp.y); ctx.stroke();
      }
      // rune rings
      spin += dt * (REDUCED ? 0 : 0.12) * boost;
      ctx.globalCompositeOperation = "source-over";
      ring(cx, cy, lensR * 1.5, -spin, 0.22, [26, 14]);
      runes(cx, cy, lensR * 1.78, spin * 0.6);
      // the path the frames orbit on
      var O = orbitShape(W, H);
      ctx.strokeStyle = rgba(col, 0.13); ctx.lineWidth = 1; ctx.setLineDash([]);
      ctx.beginPath(); ctx.ellipse(O.cx, O.cy, O.rx, O.ry, 0, 0, Math.PI * 2); ctx.stroke();
      var active = layoutOrbs(now, W, H, spin * 0.9, par.x * 20, par.y * 14);
      // a crackling bolt of light from the picked frame to the lens
      if (active) {
        var ang = Math.atan2(active.y - cy, active.x - cx), ex = cx + Math.cos(ang) * lensR * 1.03, ey = cy + Math.sin(ang) * lensR * 1.03;
        if (!bolt || now - boltT > (REDUCED ? 1e9 : 70)) { bolt = zap(active.x, active.y, ex, ey); boltT = now; }
        else { bolt.dx = active.x - bolt.x0; bolt.dy = active.y - bolt.y0; }
        ctx.globalCompositeOperation = "lighter";
        ctx.lineJoin = "round";
        drawBolt(bolt, active.x, active.y, ex, ey, 7, rgba(col, 0.16));
        drawBolt(bolt, active.x, active.y, ex, ey, 1.6, "rgba(235,240,255,0.85)");
        var eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, 18);
        eg.addColorStop(0, rgba(col, 0.6)); eg.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = eg; ctx.fillRect(ex - 18, ey - 18, 36, 36);
        ctx.globalCompositeOperation = "source-over";
      }
    }
    // A jagged path as offsets along the line (0..1) and across it, plus a small fork now and then.
    function zap(x0, y0, x1, y1) {
      var n = 11, pts = [], len = Math.hypot(x1 - x0, y1 - y0), amp = Math.min(22, len * 0.07);
      for (var i = 0; i <= n; i++) {
        var u = i / n, taper = Math.sin(u * Math.PI);
        pts.push([u, (i === 0 || i === n) ? 0 : (Math.random() * 2 - 1) * amp * taper]);
      }
      var fork = Math.random() < 0.35 ? { at: 3 + Math.floor(Math.random() * 5), a: (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6), l: 0.12 + Math.random() * 0.14 } : null;
      return { pts: pts, fork: fork, x0: x0, y0: y0 };
    }
    function drawBolt(b, x0, y0, x1, y1, w, style) {
      var dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      ctx.strokeStyle = style; ctx.lineWidth = w;
      ctx.beginPath();
      for (var i = 0; i < b.pts.length; i++) {
        var u = b.pts[i][0], o = b.pts[i][1], x = x0 + dx * u + nx * o, y = y0 + dy * u + ny * o;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      if (b.fork) {
        var p = b.pts[b.fork.at], fx = x0 + dx * p[0] + nx * p[1], fy = y0 + dy * p[0] + ny * p[1];
        var a = Math.atan2(dy, dx) + b.fork.a, fl = len * b.fork.l;
        ctx.moveTo(fx, fy); ctx.lineTo(fx + Math.cos(a) * fl * 0.5 + nx * 5, fy + Math.sin(a) * fl * 0.5 + ny * 5); ctx.lineTo(fx + Math.cos(a) * fl, fy + Math.sin(a) * fl);
      }
      ctx.stroke();
    }
    function ring(cx, cy, r, rot, a, dash) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      ctx.strokeStyle = rgba(col, a); ctx.lineWidth = 1.4; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      ctx.setLineDash([]);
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
      resize: function () { if (raf) size(); },
      surge: function (kind) { surgeT = performance.now() + 1200; var k = KIND[kind]; if (k) target = k.rgb.slice(); },
      tint: function (kind) { var k = KIND[kind]; if (k) target = k.rgb.slice(); },
      burst: function (kind, power) {
        if (REDUCED || !W) return;
        var k = KIND[kind], c = k ? k.rgb : col, n = Math.round(120 * (power || 1));
        var cx = W / 2 + par.x * 12, cy = H / 2 + par.y * 9, lr = lens.clientWidth / 2;
        flashT = performance.now(); flashC = c.map(function (v) { return v + (255 - v) * 0.35; });
        for (var i = 0; i < n; i++) {
          var a = Math.random() * Math.PI * 2, sp = (180 + Math.random() * 520) * (0.6 + 0.4 * (power || 1)), life = 0.5 + Math.random() * 0.9;
          var pick = Math.random(), cc = pick < 0.55 ? c : pick < 0.8 ? [255, 255, 255] : [243, 182, 75];
          sparks.push({ x: cx + Math.cos(a) * lr, y: cy + Math.sin(a) * lr, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life, max: life, c: cc, w: 1 + Math.random() * 1.8 });
        }
        if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
        rays.classList.remove("is-burst"); void rays.offsetWidth; rays.classList.add("is-burst");
      },
      warp: function () { if (REDUCED) return; surgeT = performance.now() + 1900; },
      wave: function (kind) { if (REDUCED) return; var k = KIND[kind]; waves.push({ t: performance.now(), c: k ? k.rgb : col.slice() }); if (waves.length > 4) waves.shift(); }
    };
  })();

  // ---------------------------------------------------------------- scrubber: every frame as a coloured tick
  var Scrub = (function () {
    var el = $("psScrub"), cv = $("psScrubCv"), head = $("psScrubHead"), tip = $("psScrubTip"), ctx = cv.getContext("2d"), dragging = false;
    function xs() { var l = list(), w = el.clientWidth - 16; return { l: l, w: w, step: l.length > 1 ? w / (l.length - 1) : 0 }; }
    function paint() {
      var dpr = Math.min(2, window.devicePixelRatio || 1), W = el.clientWidth, H = el.clientHeight;
      if (!W) return;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      var X = xs(), l = X.l, mid = H / 2;
      ctx.fillStyle = "rgba(160,150,230,0.14)"; ctx.fillRect(8, mid - 1, X.w, 2);
      var lastPh = null, tw = Math.max(1.5, Math.min(4, X.step * 0.6));
      for (var i = 0; i < l.length; i++) {
        var f = l[i], x = 8 + (l.length > 1 ? i * X.step : X.w / 2), k = KIND[f.kind] || KIND.note;
        if (f.stage !== lastPh && i > 0) { ctx.fillStyle = "rgba(220,212,255,0.28)"; ctx.fillRect(x - X.step / 2 - 0.5, 4, 1, H - 8); }
        lastPh = f.stage;
        var h = f.kind === "output" || f.kind === "image" ? H * 0.62 : f.kind === "note" ? H * 0.3 : H * 0.44;
        ctx.fillStyle = "rgba(" + k.rgb.join(",") + "," + (f.kind === "preview" ? 0.7 : 0.95) + ")";
        ctx.fillRect(x - tw / 2, mid - h / 2, tw, h);
      }
      place();
      el.setAttribute("aria-valuemax", String(Math.max(1, l.length)));
    }
    function place() {
      var X = xs(), idx = X.l.findIndex(function (f) { return f.i === st.sel; });
      if (idx < 0) { head.style.opacity = 0; return; }
      var f = X.l[idx], k = KIND[f.kind] || KIND.note;
      head.style.opacity = 1;
      head.style.left = (8 + (X.l.length > 1 ? idx * X.step : X.w / 2)) + "px";
      head.style.setProperty("--ps-c", "rgb(" + k.rgb.join(",") + ")");
      el.setAttribute("aria-valuenow", String(idx + 1));
      el.setAttribute("aria-valuetext", "#" + f.i + " " + f.label);
    }
    function at(clientX) {
      var X = xs(); if (!X.l.length) return null;
      var r = el.getBoundingClientRect(), x = clientX - r.left - 8;
      var idx = X.step ? Math.round(x / X.step) : 0;
      idx = Math.max(0, Math.min(X.l.length - 1, idx));
      return { f: X.l[idx], x: 8 + (X.l.length > 1 ? idx * X.step : X.w / 2) };
    }
    function showTip(h) {
      if (!h) { tip.style.opacity = 0; return; }
      tip.textContent = "#" + h.f.i + " " + (KIND[h.f.kind] || {}).name + ": " + shortLabel(h.f);
      tip.style.left = h.x + "px"; tip.style.opacity = 1;
    }
    function go(e) {
      var h = at(e.clientX); if (!h) return;
      showTip(h);
      if (h.f.i !== st.sel) { st.follow = false; $("psFollow").checked = false; stopPlay(); select(h.f.i); }
    }
    el.addEventListener("pointerdown", function (e) { dragging = true; el.setPointerCapture(e.pointerId); go(e); });
    el.addEventListener("pointermove", function (e) { if (dragging) go(e); else showTip(at(e.clientX)); });
    el.addEventListener("pointerup", function () { dragging = false; });
    el.addEventListener("pointercancel", function () { dragging = false; });
    el.addEventListener("pointerleave", function () { if (!dragging) showTip(null); });
    el.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") { step(-1); e.preventDefault(); e.stopPropagation(); }
      if (e.key === "ArrowRight" || e.key === "ArrowUp") { step(1); e.preventDefault(); e.stopPropagation(); }
      if (e.key === "Home" || e.key === "End") { var l = list(); if (l.length) { st.follow = false; $("psFollow").checked = false; select(l[e.key === "Home" ? 0 : l.length - 1].i); } e.preventDefault(); }
    });
    window.addEventListener("resize", function () { if (st.open) paint(); });
    return { paint: paint, place: place };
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
  function setProgress(f) {
    var p = null;
    if (f && f.kind === "preview" && f.total) p = Math.max(0.02, Math.min(1, f.step / f.total));
    else if (f && f.kind === "output") p = 1;
    lens.classList.toggle("has-prog", p !== null);
    progBar.style.strokeDashoffset = String(100 - (p || 0) * 100);
    arcLow.textContent = f && f.kind === "preview" && f.total ? "Step " + f.step + " of " + f.total : "";
  }
  function selectLast() { var l = list(); if (l.length) select(l[l.length - 1].i, true); }
  function step(dir) {
    var l = list(); if (!l.length) return;
    var idx = l.findIndex(function (f) { return f.i === st.sel; });
    var n = Math.max(0, Math.min(l.length - 1, (idx < 0 ? l.length - 1 : idx) + dir));
    st.follow = false; $("psFollow").checked = false;
    select(l[n].i);
  }
  async function select(i, auto) {
    var changed = st.sel !== i;
    st.sel = i;
    var f = st.frames.find(function (x) { return x.i === i; });
    if (!f) return;
    markActive(); Scrub.place();
    var k = KIND[f.kind] || KIND.note;
    Vortex.tint(f.kind);
    if (changed && !st.playing) Vortex.wave(f.kind);
    if (changed && !auto && (f.kind === "output" || f.kind === "image")) Vortex.burst(f.kind, 0.55);
    if (changed && st.playing && f.kind === "output") Vortex.burst(f.kind, 0.7);
    lens.style.setProperty("--ps-k", "rgb(" + k.rgb.join(",") + ")");
    rays.style.setProperty("--ps-k", "rgb(" + k.rgb.join(",") + ")");
    lens.className = "ps-lens has" + (f.kind === "note" && !f.file ? " note" : "") + (f.kind === "preview" ? " forming" : "");
    setProgress(f);
    if (arcText.textContent !== (f.stage || "")) {
      arcText.textContent = f.stage || "";
      arcTextEl.classList.remove("reveal"); arcTextEl.getBoundingClientRect(); arcTextEl.classList.add("reveal");
    }
    var when = new Date(f.t * 1000).toLocaleTimeString();
    cap.innerHTML = '<div class="ps-meta"><span class="ps-badge ps-k-' + f.kind + '" title="' + esc(k.tip) + '">' + k.name + '</span>' +
      '<span class="ps-num">#' + f.i + '</span><span class="ps-label">' + esc(f.label) + '</span></div>' +
      '<div class="ps-sub">Phase: ' + esc((f.stage || "start").replace(/[.…]+$/, "")) + ". " + when + (f.gpu ? ", " + esc(f.gpu) : "") +
      (f.kind === "preview" && f.total ? ". Step " + f.step + " of " + f.total : "") + "</div>" +
      (f.text && f.file ? '<pre class="ps-note-text">' + esc(f.text) + "</pre>" : "");
    lensText.textContent = f.text || "";
    if (f.file) {
      var u = await blobUrl(st.job, f.file);
      if (st.sel !== i || !u) return;
      if (lensImg.getAttribute("src") !== u) {
        lensImg.classList.remove("on"); lensAmb.classList.remove("on");
        lensImg.onload = function () { if (st.sel === i) { lensImg.classList.add("on"); lensAmb.classList.add("on"); if (!st.playing || f.kind !== "preview") ripple(); } };
        lensImg.src = u; lensAmb.src = u;
      } else { lensImg.classList.add("on"); lensAmb.classList.add("on"); }
    } else {
      lensImg.classList.remove("on"); lensAmb.classList.remove("on");
    }
    if (!$("psTimeline").hidden) {
      Array.prototype.forEach.call(strip.querySelectorAll(".ps-thumb.active"), function (x) { x.classList.remove("active"); });
      var t = strip.querySelector('.ps-thumb[data-i="' + i + '"]');
      if (t) { t.classList.add("active"); t.scrollIntoView({ block: "nearest", inline: "center" }); }
    }
  }

  // The picture ripples like water as it arrives (an SVG displacement filter that settles to nothing).
  var rippleRaf = null, rMap = $("psRippleMap"), rNoise = $("psRippleNoise");
  function ripple() {
    if (REDUCED || !rMap) return;
    cancelAnimationFrame(rippleRaf);
    var t0 = performance.now(), seed = Math.floor(Math.random() * 90);
    rNoise.setAttribute("seed", seed);
    well.style.filter = "url(#psRipple)";
    (function tick(now) {
      var e = Math.min(1, (now - t0) / 950), q = Math.pow(1 - e, 2.2);
      rMap.setAttribute("scale", (24 * q).toFixed(1));
      rNoise.setAttribute("baseFrequency", (0.005 + 0.004 * e).toFixed(4) + " " + (0.008 + 0.005 * e).toFixed(4));
      if (e < 1) rippleRaf = requestAnimationFrame(tick); else { well.style.filter = ""; rMap.setAttribute("scale", "0"); }
    })(t0);
  }

  function play() {
    if (st.playing) { stopPlay(); return; }
    var l = list(); if (!l.length) return;
    st.follow = false; $("psFollow").checked = false;
    var idx = l.findIndex(function (f) { return f.i === st.sel; });
    if (idx < 0 || idx >= l.length - 1) idx = 0;
    $("psPlay").textContent = "❚❚ Pause";
    $("psPlay").classList.add("is-on");
    st.playing = setInterval(function () {
      var L = list(); idx++;
      if (idx >= L.length) { stopPlay(); return; }
      select(L[idx].i, true);
    }, 480);
  }
  function stopPlay() {
    if (st.playing) clearInterval(st.playing);
    st.playing = null;
    var p = $("psPlay"); if (p) { p.textContent = "▶ Play"; p.classList.remove("is-on"); }
  }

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
      if (f.file) blobUrl(st.job, f.file).then(function (u) { if (u) c.querySelector(".ps-img").style.backgroundImage = "url(" + u + ")"; });
    });
    strip.setAttribute("data-phase", lastPhase);
  }

  function shortLabel(f) {
    if (f.kind === "preview" && f.step) return "step " + f.step + " of " + f.total;
    return f.label.replace(/^(Result|Input picture|Vision check|Step sent to GPU \d?) - ?/, "").slice(0, 40) || (KIND[f.kind] || {}).name;
  }
  async function blobUrl(job, file) {
    var key = job + "/" + file;
    if (st.blobs[key]) return st.blobs[key];
    try {
      var p = api("/periscope/" + job + "/f/" + file).then(function (r) { return r.blob(); }).then(function (b) { return URL.createObjectURL(b); });
      st.blobs[key] = p;
      var u = await p; st.blobs[key] = u; return u;
    } catch (e) { delete st.blobs[key]; return null; }
  }
  // reopen if it was open last time (after everything above exists)
  try { if (localStorage.getItem("airh-periscope") === "1") setTimeout(function () { setOpen(true); }, 0); } catch (e) {}

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
})();
