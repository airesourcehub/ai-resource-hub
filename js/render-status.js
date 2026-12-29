// AI Resource Hub — render status in the menu bar's System Status button (a floating pill on pages
// without the menu bar). Shows whenever the
// signed-in user has a render in progress on the desktop GPU, with a live ETA.
// Click it to open the Render Status page (GPU + cancel). Reconnects to a
// running job on load, so leaving the tool page never loses the status.

(function () {
  var RENDER_ENDPOINT = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };  // your GPU (see js/gpu.js)
  var POLL_MS = 5000;
  var IDLE_RESCAN_MS = 15000;

  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  var TOOLS = {
    ai_transition:  { archive: "render-archive.html", label: "AI Transition" },
    music_sync:     { archive: "render-archive.html", label: "Music Sync Transition" },
    motion_transfer:{ archive: "motion-archive.html", label: "Motion Transfer" },
    audio:          { archive: "audio-studio.html", label: "Audio" },
    lipsync:        { archive: "lip-sync-archive.html", label: "Lip Sync" }
  };
  var STATUS_PAGE = "gpu-status.html";

  var user = null;
  var pollTimer = null, rescanTimer = null, tickTimer = null;
  var activeJobId = null, activeType = null, pollFails = 0, etaLeft = null;
  var el = {};

  init();

  async function init() {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
    var s = await client.auth.getSession();
    user = s.data.session ? s.data.session.user : null;
    client.auth.onAuthStateChange(function (_e, session) {
      user = session ? session.user : null;
      if (!user) { stopAll(); hide(); } else scan();
    });
    if (user) scan();
    tickTimer = setInterval(tickEta, 1000);
  }

  async function freshToken() {
    var r = await client.auth.getSession();
    var sess = r.data.session;
    if (sess && sess.expires_at) {
      var now = Math.floor(Date.now() / 1000);
      if (sess.expires_at - now < 120) {
        try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) sess = rr.data.session; } catch (e) {}
      }
    }
    return sess ? sess.access_token : null;
  }

  async function scan() {
    if (!user || activeJobId) return;
    try {
      var res = await client.from("render_jobs")
        .select("id, render_type, status, progress")
        .eq("user_id", user.id)
        .in("status", ["queued", "processing"])
        .order("created_at", { ascending: false })
        .limit(1);
      if (!res.error && res.data && res.data.length) {
        var job = res.data[0];
        activeJobId = job.id;
        activeType = job.render_type || "ai_transition";
        pollFails = 0; etaLeft = null;
        render("running", Math.max(2, job.progress || 2), "Rendering…", null);
        clearTimeout(rescanTimer);
        pollService();
        return;
      }
    } catch (e) {}
    clearTimeout(rescanTimer);
    rescanTimer = setTimeout(scan, IDLE_RESCAN_MS);
  }

  function pollService() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async function () {
      if (!activeJobId) return;
      try {
        var token = await freshToken();
        var r = await fetch(RENDER_ENDPOINT() + "/jobs/" + activeJobId, { headers: { "Authorization": "Bearer " + token } });
        if (r.status === 404) { hide(); finishTracking(); return; } // job gone (service restarted)
        if (!r.ok) throw new Error("HTTP " + r.status);
        pollFails = 0;
        var j = await r.json();
        if (j.status === "done") { etaLeft = null; render("done", 100, "Render complete", null); finishTracking(); return; }
        if (j.status === "cancelled") { etaLeft = null; render("error", 100, "Render cancelled", null); finishTracking(); return; }
        if (j.status === "error") { etaLeft = null; render("error", 100, "Render failed", null); finishTracking(); return; }
        etaLeft = (j.eta_seconds != null && j.eta_seconds >= 0) ? j.eta_seconds : null;
        render("running", Math.max(2, Math.min(99, j.progress || 0)), null, etaLeft);
        pollService();
      } catch (e) {
        pollFails++;
        if (pollFails === 5) render("running", null, "Still rendering…", null);
        pollService();
      }
    }, POLL_MS);
  }

  function finishTracking() {
    clearTimeout(pollTimer);
    activeJobId = null; etaLeft = null;
    clearTimeout(rescanTimer);
    rescanTimer = setTimeout(scan, IDLE_RESCAN_MS);
  }

  function stopAll() { clearTimeout(pollTimer); clearTimeout(rescanTimer); activeJobId = null; }

  // ---- Where the status shows: inside the menu bar's System Status button (and a small chip on phones),
  //      or, on a page without the menu bar, the old floating pill.
  var cur = { state: "idle", pct: null, text: "", eta: null }, idleTimer = null;
  function toolOf() {
    var t = TOOLS[activeType];
    if (t) return t;
    var nice = String(activeType || "render").replace(/_/g, " ");
    return { archive: STATUS_PAGE, label: nice.charAt(0).toUpperCase() + nice.slice(1) };
  }
  function build() {
    if (el.mode) return;
    var link = document.querySelector(".site-header .nav-plain-link");
    if (link) {
      el.mode = "nav"; el.link = link;
      if (!link.querySelector(".nav-st-txt")) {
        Array.prototype.slice.call(link.childNodes).forEach(function (n) { if (n.nodeType === 3 && n.textContent.trim()) n.remove(); });
        link.insertAdjacentHTML("beforeend", '<span class="nav-st-txt">System Status</span><span class="nav-st-bar" aria-hidden="true"><i></i></span>');
      }
      document.addEventListener("airh-nav-status", function () { if (cur.state !== "idle") paint(); else syncMiniIdle(); });
      // phones and small tablets: the menu folds away, so a compact chip sits in the bar itself
      var nav = link.closest(".nav"), tog = nav && nav.querySelector(".nav-toggle");
      if (nav && !nav.querySelector(".nav-st-mini")) {
        var m = document.createElement("a");
        m.className = "nav-st-mini"; m.href = STATUS_PAGE; m.setAttribute("aria-label", "System status");
        m.innerHTML = '<span class="nav-status-dot" aria-hidden="true"></span><b class="nav-st-mtxt"></b><span class="nav-st-bar" aria-hidden="true"><i></i></span>';
        if (tog) nav.insertBefore(m, tog); else nav.appendChild(m);
      }
      el.mini = nav && nav.querySelector(".nav-st-mini");
      el.mtxt = el.mini && el.mini.querySelector(".nav-st-mtxt"); el.mbar = el.mini && el.mini.querySelector(".nav-st-bar i");
      [link, el.mini].forEach(function (a) { if (a) a.addEventListener("click", onClick); });
      paint();
      return;
    }
    el.mode = "pill";
    var pill = document.createElement("div");
    pill.className = "render-pill";
    pill.setAttribute("role", "status");
    pill.innerHTML =
      '<button type="button" class="render-pill-main" aria-label="Open render status">' +
        '<span class="render-pill-dot"></span>' +
        '<span class="render-pill-body">' +
          '<span class="render-pill-text">Rendering…</span>' +
          '<span class="render-pill-track"><span class="render-pill-fill"></span></span>' +
        '</span>' +
      '</button>' +
      '<button type="button" class="render-pill-close" aria-label="Dismiss">&times;</button>';
    document.body.appendChild(pill);
    el.pill = pill;
    el.text = pill.querySelector(".render-pill-text");
    el.fill = pill.querySelector(".render-pill-fill");
    el.track = pill.querySelector(".render-pill-track");
    pill.querySelector(".render-pill-main").addEventListener("click", onClick);
    pill.querySelector(".render-pill-close").addEventListener("click", hide);
  }

  function render(state, pct, text, eta) {
    cur = { state: state, pct: pct, text: text, eta: eta };
    clearTimeout(idleTimer);
    if (state === "done" || state === "error") idleTimer = setTimeout(hide, state === "done" ? 20000 : 30000);
    build(); paint();
  }

  function words() {
    var t = toolOf(), s = cur.state, pct = cur.pct;
    var etaStr = (s === "running" && etaLeft != null && etaLeft > 0) ? "~" + fmtDur(etaLeft) + " left" : "";
    if (s === "running") return { short: pct != null ? Math.round(pct) + "%" : "…", main: pct != null ? "Rendering " + Math.round(pct) + "%" : (cur.text || "Rendering…"),
                                  full: (pct != null ? "Rendering " + Math.round(pct) + "%" : (cur.text || "Rendering…")) + (etaStr ? " \u00b7 " + etaStr : "") + " \u2014 " + t.label };
    if (s === "done") return { short: "Done", main: "Done \u2713", full: "Render complete \u2014 " + t.label + ". Click to see it." };
    if (s === "error") return { short: "Stopped", main: cur.text === "Render cancelled" ? "Cancelled" : "Failed", full: (cur.text || "Render failed") + " \u2014 " + t.label };
    var idle = (el.link && el.link.getAttribute("data-idle-label")) || "System Status";
    return { short: "", main: idle, full: idle === "System Status" ? "System status: the GPU, what it\u2019s rendering and the queue" : idle };
  }

  function idleHref() { return (el.link && el.link.getAttribute("data-idle-href")) || STATUS_PAGE; }
  function syncMiniIdle() {   // copy the GPU light and link from the menu button to the phone chip
    if (!el.mini || !el.link) return;
    var src = el.link.querySelector(".nav-status-dot"), dst = el.mini.querySelector(".nav-status-dot");
    if (src && dst) dst.className = src.className;
    el.mini.href = idleHref(); el.mini.title = words().full;
  }
  function paint() {
    var w = words(), s = cur.state;
    if (el.mode === "nav") {
      el.txt = el.link.querySelector(".nav-st-txt"); el.bar = el.link.querySelector(".nav-st-bar i");
      [el.link, el.mini].forEach(function (a) {
        if (!a) return;
        a.classList.remove("is-running", "is-done", "is-error");
        if (s !== "idle") a.classList.add("is-" + s);
        a.title = w.full;
        a.href = s === "done" ? toolOf().archive : s === "idle" ? idleHref() : STATUS_PAGE;
      });
      syncMiniIdle(); if (el.mini) el.mini.href = s === "done" ? toolOf().archive : s === "idle" ? idleHref() : STATUS_PAGE;
      if (el.txt) el.txt.textContent = w.main;
      if (el.mtxt) el.mtxt.textContent = w.short;
      var pctW = s === "running" ? (cur.pct == null ? 100 : Math.max(2, Math.min(100, cur.pct))) : s === "idle" ? 0 : 100;
      [el.bar, el.mbar].forEach(function (b) { if (b) { b.style.width = pctW + "%"; b.parentNode.classList.toggle("is-unknown", s === "running" && cur.pct == null); } });
      el.link.setAttribute("aria-label", w.full);
      return;
    }
    if (s === "idle") { if (el.pill) el.pill.style.display = "none"; return; }
    var t = toolOf();
    el.pill.classList.remove("is-running", "is-done", "is-error");
    el.pill.classList.add("is-" + s);
    el.text.textContent = (s === "done" ? "\u2713 " : s === "error" ? "\u2715 " : "") + w.full.replace(". Click to see it.", "");
    if (cur.pct == null) { el.track.style.display = "none"; }
    else { el.track.style.display = ""; el.fill.style.width = Math.max(2, Math.min(100, cur.pct)) + "%"; }
    el.pill.style.display = "";
    el.pill.dataset.state = s;
  }

  function tickEta() {
    if (cur.state !== "running" || etaLeft == null || etaLeft <= 0) return;
    etaLeft = Math.max(0, etaLeft - 1);
    if (el.mode) paint();
  }

  function onClick(e) {
    var dest = (cur.state === "done") ? toolOf().archive : STATUS_PAGE;
    var here = (location.pathname.split("/").pop() || "index.html").toLowerCase().replace(/\.html$/, "");
    if (cur.state === "done" || cur.state === "error") { clearTimeout(idleTimer); setTimeout(hide, 0); }
    if (el.mode === "nav") { if (here === dest.toLowerCase().replace(/\.html$/, "")) { e && e.preventDefault(); hide(); } return; }
    if (here === dest.toLowerCase().replace(/\.html$/, "")) { hide(); return; }
    location.href = dest;
  }

  function hide() { cur = { state: "idle", pct: null, text: "", eta: null }; if (el.mode) paint(); }

  function fmtDur(s) {
    s = Math.max(0, Math.round(s));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h) return h + "h " + m + "m";
    if (m) return m + "m";
    return sec + "s";
  }
})();
