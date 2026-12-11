// AI Resource Hub — Periscope.
// Watch everything a render does behind the scenes, frame by frame: the pictures that go into each step,
// the model's live "dreaming" previews step by step, what each step produced, the prompts and models a step
// was given, and what the vision checks answered. Every frame is labelled with the phase it belongs to, and
// "Copy reference" gives a line like "Periscope 91aa0e50 #37 — Front attempt 2 – checks" to point at it.

(function () {
  var RENDER = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var root = document.getElementById("periscope");
  if (!root) return;

  var KIND = {
    input: { name: "Input", cls: "ps-k-input", tip: "A picture that went into this step" },
    preview: { name: "Dreaming", cls: "ps-k-preview", tip: "The model's live preview while it builds the picture, step by step" },
    output: { name: "Result", cls: "ps-k-output", tip: "What this step produced" },
    image: { name: "Picture", cls: "ps-k-image", tip: "A picture the pipeline made itself (fixes, cut-outs, layout)" },
    note: { name: "Note", cls: "ps-k-note", tip: "What a step was told, or what a check answered" }
  };

  var st = { open: false, jobs: [], job: null, frames: [], last: -1, sel: null, follow: true, filter: "all",
             playing: null, blobs: {}, timer: null, listTimer: null, token: null, tokenAt: 0 };

  var $ = function (id) { return document.getElementById(id); };
  var toggle = $("psToggle"), body = $("psBody"), jobsEl = $("psJobs"), strip = $("psStrip"), view = $("psView");

  toggle.addEventListener("click", function () { setOpen(!st.open); });
  $("psFollow").addEventListener("change", function (e) { st.follow = e.target.checked; if (st.follow) selectLast(); });
  $("psPlay").addEventListener("click", play);
  $("psPrev").addEventListener("click", function () { step(-1); });
  $("psNext").addEventListener("click", function () { step(1); });
  $("psCopy").addEventListener("click", copyRef);
  Array.prototype.forEach.call(document.querySelectorAll(".ps-filter"), function (b) {
    b.addEventListener("click", function () {
      st.filter = b.getAttribute("data-f");
      Array.prototype.forEach.call(document.querySelectorAll(".ps-filter"), function (x) { x.classList.toggle("active", x === b); });
      paintStrip(true);
    });
  });
  document.addEventListener("keydown", function (e) {
    if (!st.open || /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) return;
    if (e.key === "ArrowLeft") { step(-1); e.preventDefault(); }
    if (e.key === "ArrowRight") { step(1); e.preventDefault(); }
  });
  // "Watch in Periscope" from the Running now card
  var watch = $("psWatch");
  if (watch) watch.addEventListener("click", function () {
    setOpen(true);
    var live = st.jobs.filter(function (j) { return j.status === "processing"; })[0];
    if (live) pick(live.id);
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  window.AIRH_PERISCOPE = { open: function (jobId) { setOpen(true); if (jobId) pick(jobId); } };

  try { if (localStorage.getItem("airh-periscope") === "1") setOpen(true); } catch (e) {}

  function setOpen(on) {
    st.open = on;
    body.style.display = on ? "" : "none";
    toggle.textContent = on ? "Close Periscope" : "Open Periscope";
    toggle.setAttribute("aria-expanded", on ? "true" : "false");
    try { localStorage.setItem("airh-periscope", on ? "1" : "0"); } catch (e) {}
    clearTimeout(st.listTimer); clearTimeout(st.timer);
    if (on) loadJobs(); else stopPlay();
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

  // ---------------------------------------------------------------- job list
  async function loadJobs() {
    clearTimeout(st.listTimer);
    if (!st.open) return;
    try {
      var d = await (await api("/periscope/jobs")).json();
      st.jobs = d.jobs || [];
      paintJobs();
      if (!st.job && st.jobs.length) pick(st.jobs[0].id);
      if (!st.jobs.length && !st.job) {
        view.innerHTML = '<p class="model-note">Nothing to watch yet. Start a render (a character sheet, an image, a video) and it shows up here live.</p>';
      }
    } catch (e) {
      jobsEl.innerHTML = '<p class="model-note">Periscope couldn’t reach the render server (' + esc(e.message) + ').</p>';
    }
    st.listTimer = setTimeout(loadJobs, 6000);
  }

  function paintJobs() {
    jobsEl.innerHTML = "";
    st.jobs.forEach(function (j) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ps-job" + (st.job === j.id ? " active" : "") + (j.status === "processing" ? " live" : "");
      var when = j.status === "processing" ? "Live now" : j.status === "queued" ? "Waiting" : (j.status === "done" ? "Done" : (j.status || ""));
      b.innerHTML = '<span class="ps-job-top"><span class="ps-dot"></span>' + esc(j.label) + '</span>' +
        '<span class="ps-job-sub">' + esc(when) + ' · ' + j.frames + ' frames' + (j.gpu ? ' · ' + esc(j.gpu) : '') + '</span>' +
        '<span class="ps-job-id">' + esc(j.id.slice(0, 8)) + (j.owner && j.owner !== "You" ? ' · ' + esc(j.owner) : '') + '</span>';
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
    strip.innerHTML = ""; view.innerHTML = '<p class="model-note">Loading frames…</p>';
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
      $("psStatus").textContent = (live ? "Live • " : "") + (d.stage || d.status || "");
      var fresh = d.frames || [];
      if (fresh.length) {
        st.frames = st.frames.concat(fresh);
        st.last = fresh[fresh.length - 1].i;
        paintStrip(false, fresh);
        if (st.follow || st.sel === null) selectLast();
      } else if (!st.frames.length) {
        view.innerHTML = '<p class="model-note">No frames yet' + (live ? ' — they appear as soon as the GPU starts on this job.' : '.') + '</p>';
      }
    } catch (e) {
      $("psStatus").textContent = "Can’t load frames (" + e.message + ")";
    }
    st.timer = setTimeout(loadFrames, live ? 1500 : 8000);
  }

  function visible(f) {
    if (st.filter === "all") return true;
    if (st.filter === "pictures") return f.kind !== "note";
    return f.kind === st.filter;
  }

  function paintStrip(rebuild, fresh) {
    if (rebuild) { strip.innerHTML = ""; fresh = st.frames; }
    var lastPhase = strip.getAttribute("data-phase") || "";
    if (rebuild) lastPhase = "";
    (fresh || []).forEach(function (f) {
      if (!visible(f)) return;
      var ph = f.stage || "";
      if (ph !== lastPhase) {
        var h = document.createElement("div");
        h.className = "ps-phase"; h.textContent = ph || "Start"; h.title = "Phase: " + (ph || "start");
        strip.appendChild(h); lastPhase = ph;
      }
      var k = KIND[f.kind] || KIND.note;
      var c = document.createElement("button");
      c.type = "button"; c.className = "ps-thumb " + k.cls + (st.sel === f.i ? " active" : "");
      c.setAttribute("data-i", f.i);
      c.title = "#" + f.i + " · " + k.name + " · " + f.label;
      c.innerHTML = (f.file ? '<span class="ps-img" data-file="' + f.file + '"></span>' : '<span class="ps-txt">' + esc((f.text || f.label).slice(0, 60)) + '</span>') +
        '<span class="ps-cap"><b>#' + f.i + '</b> ' + esc(shortLabel(f)) + '</span>';
      c.addEventListener("click", function () { st.follow = false; $("psFollow").checked = false; select(f.i); });
      strip.appendChild(c);
      if (f.file) lazy(c.querySelector(".ps-img"));
    });
    strip.setAttribute("data-phase", lastPhase);
    $("psCount").textContent = st.frames.length + " frames";
  }

  function shortLabel(f) {
    if (f.kind === "preview" && f.step) return "step " + f.step + "/" + f.total;
    return f.label.replace(/^(Result|Input picture|Vision check|Step sent to GPU \d?) - ?/, "").slice(0, 38) || (KIND[f.kind] || {}).name;
  }

  var io = ("IntersectionObserver" in window) ? new IntersectionObserver(function (ents) {
    ents.forEach(function (en) { if (en.isIntersecting) { io.unobserve(en.target); fill(en.target); } });
  }, { root: null, rootMargin: "200px" }) : null;
  function lazy(el) { if (io) io.observe(el); else fill(el); }
  async function fill(el) {
    var url = await blobUrl(el.getAttribute("data-file"));
    if (url) el.style.backgroundImage = "url(" + url + ")";
  }
  async function blobUrl(file) {
    var key = st.job + "/" + file;
    if (st.blobs[key]) return st.blobs[key];
    try {
      var r = await api("/periscope/" + st.job + "/f/" + file);
      var u = URL.createObjectURL(await r.blob());
      st.blobs[key] = u;
      return u;
    } catch (e) { return null; }
  }

  function list() { return st.frames.filter(visible); }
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
    Array.prototype.forEach.call(strip.querySelectorAll(".ps-thumb.active"), function (x) { x.classList.remove("active"); });
    var t = strip.querySelector('.ps-thumb[data-i="' + i + '"]');
    if (t) { t.classList.add("active"); if (!auto || st.follow) t.scrollIntoView({ block: "nearest", inline: "center", behavior: auto ? "auto" : "smooth" }); }
    var k = KIND[f.kind] || KIND.note;
    var when = new Date(f.t * 1000).toLocaleTimeString();
    var html = '<div class="ps-meta"><span class="ps-badge ' + k.cls + '" title="' + esc(k.tip) + '">' + k.name + '</span>' +
      '<span class="ps-num">#' + f.i + '</span><span class="ps-label">' + esc(f.label) + '</span></div>' +
      '<div class="ps-sub">Phase: <b>' + esc(f.stage || "—") + '</b> · ' + when + (f.gpu ? ' · ' + esc(f.gpu) : '') +
      (f.kind === "preview" && f.total ? ' · step ' + f.step + ' of ' + f.total : '') + (f.w ? ' · ' + f.w + '×' + f.h + ' preview size' : '') + '</div>';
    html += '<div class="ps-stage">';
    if (f.file) html += '<img class="ps-big" alt="' + esc(f.label) + '" id="psBig">';
    if (f.text) html += '<pre class="ps-text">' + esc(f.text) + '</pre>';
    html += '</div>';
    view.innerHTML = html;
    if (f.file) { var u = await blobUrl(f.file); var im = $("psBig"); if (im && u && st.sel === i) im.src = u; }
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
    }, 420);
  }
  function stopPlay() { if (st.playing) clearInterval(st.playing); st.playing = null; var p = $("psPlay"); if (p) p.textContent = "▶ Play"; }

  function copyRef() {
    var f = st.frames.find(function (x) { return x.i === st.sel; });
    if (!f) return;
    var txt = "Periscope " + st.job.slice(0, 8) + " #" + f.i + " — " + f.label + " (phase: " + (f.stage || "") + ")";
    var done = function () { var b = $("psCopy"); b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy reference"; }, 1400); };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done, function () { prompt("Copy this:", txt); });
    else prompt("Copy this:", txt);
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
})();
