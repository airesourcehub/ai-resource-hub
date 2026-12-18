// AI Resource Hub — Vocal Splitter.
// Load an acapella -> made dry (reverb/echo removed on the GPU) or kept raw -> saved as a track.
// Auto split every N seconds (cuts snap to pauses), drag/add/remove splits, export WAVs, send any piece to Lip Sync.
(function () {
  if (!window.supabase || typeof SUPABASE_URL === "undefined" || !window.VT) return;
  var VT = window.VT, $ = function (id) { return document.getElementById(id); };
  var gate = $("vspGate"), form = $("vspForm");
  if (!gate || !form) return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var user = null, tracks = [], cur = null, pollT = null, saveT = null;
  var st = { buf: null, rawBuf: null, an: null, peaks: null, hp: null, bounds: [], labels: [], sel: null, drag: null, listen: "dry", playStart: null,
             view: { start: 0, span: 1 }, gain: 1 };
  var ZMAX = 64;
  var player = new VT.Player();

  init();
  async function init() {
    var s = await client.auth.getSession(); user = s.data.session ? s.data.session.user : null;
    client.auth.onAuthStateChange(function (_e, ss) { var u = ss ? ss.user : null; if ((u && u.id) !== (user && user.id)) { user = u; refreshGate(); } });
    refreshGate();
    wireUpload(); wireStage();
  }
  async function token() {
    var r = await client.auth.getSession(), sess = r.data.session;
    if (sess && sess.expires_at && sess.expires_at - Date.now() / 1000 < 120) { try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) sess = rr.data.session; } catch (e) {} }
    return sess ? sess.access_token : null;
  }
  async function refreshGate() {
    if (!user) { gate.innerHTML = 'Log in to split your vocals. <a href="auth.html">Log in</a>'; gate.style.display = ""; gate.classList.add("show"); form.style.display = "none"; return; }
    gate.style.display = "none"; form.style.display = "";
    await loadTracks();
    var want = new URLSearchParams(location.search).get("track");
    if (want && !cur) openTrack(want);
  }

  // ------------------------------------------------------------- upload + process
  function mode() { var r = document.querySelector('input[name="vspMode"]:checked'); return r ? r.value : "dry"; }
  function strength() { var r = document.querySelector('input[name="vspStrength"]:checked'); return r ? r.value : "standard"; }
  function wireUpload() {
    Array.prototype.forEach.call(document.querySelectorAll('input[name="vspMode"]'), function (r) {
      r.addEventListener("change", function () { $("vspStrengthField").hidden = mode() !== "dry"; });
    });
    $("vspFile").addEventListener("change", function () {
      var f = this.files[0]; if (f && !$("vspTitle").value) $("vspTitle").value = f.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ");
    });
    $("vspGo").addEventListener("click", onProcess);
  }
  function status(m, k) { var el = $("vspStatus"); el.textContent = m || ""; el.className = "form-status" + (k ? " " + k : ""); }
  function prog(p, label) { var w = $("vspProg"); if (p == null) { w.style.display = "none"; return; } w.style.display = ""; $("vspProgFill").style.width = p + "%"; $("vspProgLabel").textContent = label || ""; }
  async function onProcess() {
    var f = $("vspFile").files[0];
    if (!f) { status("Add an acapella first.", "error"); return; }
    if (!/^(audio|video)\//.test(f.type) && !/\.(wav|mp3|m4a|aac|flac|ogg|aif|aiff)$/i.test(f.name)) { status("That file isn't audio.", "error"); return; }
    if (f.size > 240 * 1024 * 1024) { status("Keep it under 240 MB.", "error"); return; }
    var tok = await token(); if (!tok) { status("Your session expired — log in again.", "error"); return; }
    var fd = new FormData(); fd.append("audio", f); fd.append("mode", mode()); fd.append("strength", strength()); fd.append("title", ($("vspTitle").value || "").trim()); if ($("vspSeparate") && $("vspSeparate").checked) fd.append("separate", "1");
    $("vspGo").disabled = true; status("Uploading…"); prog(3, "Uploading…");
    try {
      var r = await fetch(VT.base() + "/vocal-jobs", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd });
      if (r.status === 423 || r.status === 403) throw new Error("The GPU is reserved for another user right now.");
      if (!r.ok) { var t = ""; try { t = (await r.json()).detail; } catch (e) {} throw new Error(t || "HTTP " + r.status); }
      var d = await r.json();
      status(mode() === "dry" ? "Making it dry — removing the reverb and echo on the GPU…" : "Saving your track…");
      await loadTracks();
      pollJob(d.job_id);
    } catch (e) { status(e.message || "Couldn't reach the render service.", "error"); prog(null); $("vspGo").disabled = false; }
  }
  function pollJob(id) {
    clearTimeout(pollT);
    pollT = setTimeout(async function () {
      try {
        var r = await fetch(VT.base() + "/jobs/" + id, { headers: { Authorization: "Bearer " + await token() } });
        if (r.status === 404) { prog(null); $("vspGo").disabled = false; status("The render service restarted — check My tracks.", "error"); loadTracks(); return; }
        var j = await r.json();
        if (j.status === "done") { prog(null); $("vspGo").disabled = false; status("Track ready.", "success"); $("vspFile").value = ""; $("vspTitle").value = ""; clearDrop(); await loadTracks(); openTrack(id); return; }
        if (j.status === "error" || j.status === "cancelled") { prog(null); $("vspGo").disabled = false; status("Processing failed: " + (j.error || j.status), "error"); loadTracks(); return; }
        prog(Math.max(4, Math.min(98, j.progress || 0)), (j.stage || "Working…") + (j.elapsed_seconds ? " · " + j.elapsed_seconds + " s" : ""));
        pollJob(id);
      } catch (e) { pollJob(id); }
    }, 2500);
  }
  function clearDrop() { var f = document.querySelector('.vs-drop[data-kind="audio"] .vs-drop-file'); if (f) f.textContent = ""; }

  // ------------------------------------------------------------- track list
  async function loadTracks() {
    try { tracks = await VT.list(client); } catch (e) { $("vspTracks").innerHTML = '<p class="frame-res">Couldn’t load your tracks.</p>'; return; }
    var el = $("vspTracks");
    if (!tracks.length) { el.innerHTML = '<p class="frame-res">No tracks yet. Your processed acapellas show up here.</p>'; return; }
    el.innerHTML = tracks.map(function (t) {
      var badge = t.status === "done" ? (t.mode === "dry" ? "Dry" : "Raw") : t.status === "error" ? "Failed" : "Working…";
      var n = (t.splits || []).length;
      return '<div class="vt-li"><button type="button" class="vt-li-x" data-delt="' + t.id + '" title="Delete this track" aria-label="Delete ' + esc(t.title || "track") + '">✕</button>' +
        '<button type="button" class="vsp-track' + (cur && cur.id === t.id ? " is-on" : "") + '" data-id="' + t.id + '"' + (t.status !== "done" ? " disabled" : "") + '>' +
        '<span class="vsp-track-name">' + esc(t.title || "Track") + '</span>' +
        '<span class="vsp-track-meta"><span class="vsp-chip m-' + esc(t.status === "done" ? t.mode : t.status) + '">' + badge + '</span>' +
        (t.duration ? VT.fmt(t.duration, 0) : "") + (n ? " · " + n + " pieces" : "") + '</span></button></div>';
    }).join("");
    if (tracks.some(function (t) { return t.status === "queued" || t.status === "processing"; })) { clearTimeout(loadTracks._t); loadTracks._t = setTimeout(loadTracks, 6000); }
  }

  // ------------------------------------------------------------- open a track
  async function openTrack(id) {
    var t = tracks.filter(function (x) { return x.id === id; })[0];
    if (!t) { try { t = await VT.get(client, id); } catch (e) {} }
    if (!t || t.status !== "done") { status(t ? "That track is still processing." : "Track not found.", t ? "" : "error"); return; }
    player.stop(true);
    cur = t; st.buf = null; st.rawBuf = null; st.sel = null; st.listen = "dry";
    Array.prototype.forEach.call(document.querySelectorAll(".vsp-track"), function (b) { b.classList.toggle("is-on", b.getAttribute("data-id") === id); });
    $("vspEmpty").hidden = true; $("vspTrack").hidden = false;
    $("vspName").value = t.title || "";
    $("vspMeta").textContent = (t.mode === "dry" ? "Dry (reverb + echo removed)" : "Raw (as uploaded)") + " · " + VT.fmt(t.duration, 1);
    var wetBtn = document.querySelector('#vspListen [data-src="raw"]');
    if (wetBtn) { var canWet = t.mode === "dry" && !!t.raw_url; wetBtn.disabled = !canWet; wetBtn.title = canWet ? "The vocal as it was, with its reverb and echo" : "This track has no separate wet vocal"; }
    setListenUI();
    $("vspLen").value = [10, 15, 20, 30].indexOf(t.split_len) >= 0 ? String(t.split_len) : (t.split_len ? "custom" : "10");
    $("vspLenCustom").hidden = $("vspLen").value !== "custom"; if ($("vspLen").value === "custom") $("vspLenCustom").value = t.split_len;
    history.replaceState(null, "", "vocal-splitter.html?track=" + id);
    mvButton(id); loadBeat();
    $("vspLyrText").value = "";
    $("vspLoading").hidden = false; $("vspLoading").textContent = "Loading the waveform…";
    try {
      st.buf = await VT.decode(VT.abs(t.preview_url));
      st.an = VT.envelope(st.buf, 0.02);
      st.peaks = VT.peaks(st.buf, 1400);
      st.hp = VT.hiPeaks(st.buf, 0.004);
      st.view = { start: 0, span: st.buf.duration }; st.gain = 1; updateZoomUI();
      var segs = t.splits || [];
      if (segs.length) { st.bounds = VT.boundsFrom(segs); st.labels = segs.map(function (s) { return s.label || ""; }); }
      else { st.bounds = splitNow(true); st.labels = []; save(); }
      $("vspLoading").hidden = true;
      renderLyricsBox();
      redraw(); renderSegs();
    } catch (e) { $("vspLoading").textContent = "Couldn’t load the audio from your GPU (" + (e.message || e) + "). Is the render PC on?"; }
  }
  // with lyrics: cut between words at line / sentence / ad-lib ends; without: at the quietest pauses
  function splitNow(snap) {
    var ws = cur && cur.lyrics && cur.lyrics.words;
    return snap && ws && ws.length ? VT.smartSplit(st.an, dur(), curLen(), ws) : VT.autoSplit(st.an, dur(), curLen(), snap);
  }
  function dur() { return st.buf ? st.buf.duration : (cur && cur.duration) || 1; }
  function curLen() { var v = $("vspLen").value; return Math.max(2, Math.min(120, v === "custom" ? (+$("vspLenCustom").value || 10) : +v)); }
  function segs() { return VT.segmentsFrom(st.bounds, dur(), st.labels); }

  // ------------------------------------------------------------- stage interactions
  function wireStage() {
    $("vspTracks").addEventListener("click", async function (e) {
      var x = e.target.closest("[data-delt]");
      if (x) {
        var t = tracks.filter(function (y) { return y.id === x.getAttribute("data-delt"); })[0]; if (!t) return;
        try { if (!(await VT.deleteTrack(client, t))) return; } catch (err) { alert("Couldn’t delete: " + (err.message || err)); return; }
        if (cur && cur.id === t.id) { player.stop(true); cur = null; st.peaks = null; $("vspTrack").hidden = true; $("vspEmpty").hidden = false; history.replaceState(null, "", "vocal-splitter.html"); }
        loadTracks(); return;
      }
      var b = e.target.closest(".vsp-track"); if (b && !b.disabled) openTrack(b.getAttribute("data-id"));
    });
    $("vspName").addEventListener("input", function () { if (cur) { cur.title = this.value; save(true); } });
    $("vspLen").addEventListener("change", function () { $("vspLenCustom").hidden = this.value !== "custom"; });
    $("vspAuto").addEventListener("click", function () {
      if (!st.an) return;
      if (st.bounds.length && !confirm("Replace your current splits with an automatic split every " + curLen() + " s?")) return;
      st.bounds = splitNow($("vspSnap").checked); st.labels = []; st.sel = null; redraw(); renderSegs(); save();
    });
    $("vspAdd").addEventListener("click", function () { var p = player.position(); addSplit(p != null ? p : (st.playStart != null ? st.playStart : dur() / 2)); });
    $("vspClear").addEventListener("click", function () { if (st.bounds.length && confirm("Remove every split? The whole track becomes one piece.")) { st.bounds = []; st.labels = []; st.sel = null; redraw(); renderSegs(); save(); } });
    $("vspPlay").addEventListener("click", function () {
      if (player.playing) { st.playStart = player.position(); player.stop(); return; }
      playFrom(st.playStart || 0, null);
    });
    Array.prototype.forEach.call(document.querySelectorAll("#vspListen [data-src]"), function (b) {
      b.addEventListener("click", async function () {
        if (b.disabled) return; st.listen = b.getAttribute("data-src"); setListenUI();
        if (player.playing) { var p = player.position(); player.stop(true); playFrom(p, null); }
      });
    });
    var cv = $("vspWave");
    var px2t = function (e) { var r = cv.getBoundingClientRect(); return Math.max(0, Math.min(dur(), st.view.start + (e.clientX - r.left) / r.width * st.view.span)); };
    var near = function (e) {
      var r = cv.getBoundingClientRect(), x = e.clientX - r.left, best = -1, bd = 9;
      st.bounds.forEach(function (b, k) { var d = Math.abs((b - st.view.start) / st.view.span * r.width - x); if (d < bd) { bd = d; best = k; } });
      return best;
    };
    // ---- zoom: Ctrl/⌘ + wheel (or trackpad pinch) = horizontal, Alt + wheel = vertical, wheel = scroll when zoomed in
    cv.addEventListener("wheel", function (e) {
      if (!st.buf) return;
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomH(e.deltaY < 0 ? 1.25 : 0.8, px2t(e)); }
      else if (e.altKey) { e.preventDefault(); setGain(st.gain * (e.deltaY < 0 ? 1.2 : 1 / 1.2)); }
      else if (st.view.span < dur() - 0.001) {
        e.preventDefault(); var r = cv.getBoundingClientRect(), d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        setView(st.view.start + d / r.width * st.view.span, st.view.span);
      }
    }, { passive: false });
    $("vspTranscribe").addEventListener("click", function () {
      if (cur && cur.lyrics && !confirm("Replace the current lyrics with a fresh transcription?")) return;
      startLyrics("");
    });
    $("vspPasteToggle").addEventListener("click", function () { $("vspPasteBox").hidden = !$("vspPasteBox").hidden; });
    $("vspLyrAlign").addEventListener("click", function () {
      var t = $("vspLyrText").value.trim(); if (!t) { $("vspLyrInfo").textContent = "Paste the lyrics first, one lyric line per line."; return; }
      startLyrics(t); $("vspPasteBox").hidden = true;
    });
    $("vspZoomH").addEventListener("input", function () { var z = Math.pow(ZMAX, this.value / 100); var c = st.view.start + st.view.span / 2, sp = dur() / z; setView(c - sp / 2, sp); });
    $("vspZoomV").addEventListener("input", function () { setGain(+this.value); });
    $("vspZoomInH").addEventListener("click", function () { zoomH(1.6, focusT()); });
    $("vspZoomOutH").addEventListener("click", function () { zoomH(1 / 1.6, focusT()); });
    $("vspZoomInV").addEventListener("click", function () { setGain(st.gain * 1.4); });
    $("vspZoomOutV").addEventListener("click", function () { setGain(st.gain / 1.4); });
    $("vspZoomFit").addEventListener("click", function () { st.gain = 1; setView(0, dur()); });
    $("vspZoomSel").addEventListener("click", function () { var s = segs()[st.sel != null ? st.sel : 0]; if (s) { var pad = (s.end - s.start) * 0.06; setView(s.start - pad, s.end - s.start + pad * 2); } });
    $("vspScroll").addEventListener("input", function () { setView(+this.value, st.view.span); });
    cv.addEventListener("pointerdown", function (e) {
      if (!st.buf) return;
      var k = near(e);
      if (k >= 0) { st.drag = k; cv.setPointerCapture(e.pointerId); redraw(); return; }
      var t = px2t(e); st.sel = segIndexAt(t); st.playStart = t;
      if (player.playing) playFrom(t, null);
      redraw(); renderSegs(true);
    });
    cv.addEventListener("pointermove", function (e) {
      if (st.drag == null) { cv.style.cursor = near(e) >= 0 ? "ew-resize" : "pointer"; return; }
      var t = px2t(e), lo = (st.bounds[st.drag - 1] || 0) + 0.5, hi = (st.drag + 1 < st.bounds.length ? st.bounds[st.drag + 1] : dur()) - 0.5;
      st.bounds[st.drag] = Math.round(Math.max(lo, Math.min(hi, t)) * 100) / 100; redraw();
    });
    var end = function () { if (st.drag != null) { st.drag = null; redraw(); renderSegs(); save(); } };
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
    cv.addEventListener("dblclick", function (e) {
      var k = near(e);
      if (k >= 0) { st.bounds.splice(k, 1); st.labels.splice(k + 1, 1); }
      else addSplit(px2t(e));
      redraw(); renderSegs(); save();
    });
    window.addEventListener("resize", redraw);
    document.addEventListener("keydown", function (e) {
      if (!cur || /input|textarea|select/i.test((e.target.tagName || ""))) return;
      if (e.code === "Space") { e.preventDefault(); $("vspPlay").click(); }
      else if (e.key === "s" || e.key === "S") { e.preventDefault(); $("vspAdd").click(); }
      else if (e.key === "=" || e.key === "+") { e.preventDefault(); zoomH(1.6, focusT()); }
      else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomH(1 / 1.6, focusT()); }
      else if (e.key === "0") { e.preventDefault(); $("vspZoomFit").click(); }
    });
    $("vspSegs").addEventListener("click", onSegClick);
    $("vspSegs").addEventListener("input", function (e) {
      var inp = e.target.closest(".vsp-label"); if (!inp) return;
      st.labels[+inp.getAttribute("data-i")] = inp.value; save(true);
    });
    $("vspZip").addEventListener("click", exportAll);
    $("vspDelete").addEventListener("click", async function () {
      if (!cur) return;
      try { if (!(await VT.deleteTrack(client, cur))) return; } catch (e) { alert("Couldn’t delete: " + (e.message || e)); return; }
      player.stop(true);
      cur = null; st.peaks = null; $("vspTrack").hidden = true; $("vspEmpty").hidden = false;
      history.replaceState(null, "", "vocal-splitter.html"); loadTracks();
    });
    $("vspFullWav").addEventListener("click", async function () {
      var w = await wavOrNull(); if (!w) return;
      VT.saveBlob(VT.sliceWav(w, 0, dur()), VT.safeName(cur.title) + (cur.mode === "dry" ? " (dry)" : "") + ".wav");
    });
    player.onend = function () { setPlayUI(); };
    (function tick() {
      if (st.buf && player.playing) {
        var pp = player.position();
        if (st.view.span < dur() - 0.001 && (pp > st.view.start + st.view.span * 0.92 || pp < st.view.start)) setView(pp - st.view.span * 0.08, st.view.span);
        redraw(); $("vspTime").textContent = VT.fmt(pp) + " / " + VT.fmt(dur());
      }
      requestAnimationFrame(tick);
    })();
  }
  function setListenUI() {
    Array.prototype.forEach.call(document.querySelectorAll("#vspListen [data-src]"), function (b) { b.classList.toggle("is-on", b.getAttribute("data-src") === st.listen); });
  }
  async function listenBuf() {
    if (st.listen === "raw" && cur.raw_url) {
      if (!st.rawBuf) { try { st.rawBuf = await VT.decode(VT.abs(cur.raw_url)); } catch (e) { st.listen = "dry"; setListenUI(); return st.buf; } }
      return st.rawBuf;
    }
    return st.buf;
  }
  async function playFrom(a, b) { var buf = await listenBuf(); if (!buf) return; player.play(buf, a, b, beatOpts()); setPlayUI(); }

  // ------------------------------------------------------------- instrumental under the vocal (same file the music video uses)
  var beat = { buf: null, on: true, vol: 0.8, loading: false, open: true }, vox = { mute: false, vol: 1 };
  try { var bs0 = JSON.parse(localStorage.getItem("airh-vsp-beat") || "{}"); if (bs0.vol != null) beat.vol = +bs0.vol; if (bs0.on === false) beat.on = false; if (bs0.open === false) beat.open = false;
    if (bs0.voxVol != null) vox.vol = +bs0.voxVol; if (bs0.voxMute) vox.mute = true; } catch (e) {}
  player.setVoxGain(vox.mute ? 0 : vox.vol);
  function beatOpts() { return beat.on && beat.buf ? { buf: beat.buf, off: +(cur && cur.inst_offset || 0), gain: beat.vol } : null; }
  function beatUI() {
    var has = !!(cur && cur.instrumental_url), off = +(cur && cur.inst_offset || 0);
    $("vspBeatOn").classList.toggle("is-on", !beat.on && has); $("vspBeatOn").disabled = !has;
    $("vspBeatVol").disabled = !has; $("vspBeatVol").value = beat.vol;
    $("vspBeatAdd").textContent = has ? "Replace instrumental" : "Upload instrumental";
    $("vspBeatInfo").textContent = !has ? "None yet — add one to hear the full song" : beat.loading ? "Loading…" : beat.buf ? VT.fmt(beat.buf.duration, 0) + " · line-up " + (off >= 0 ? "+" : "") + off.toFixed(2) + " s" : "Couldn\u2019t load it";
    $("vspInstNudge").value = off.toFixed(2); $("vspInstNudge").disabled = !has;
    $("vspInstToggle").textContent = beat.open ? "\u25BE" : "\u25B8"; $("vspInstToggle").disabled = !has;
    $("vspVoxMute").classList.toggle("is-on", vox.mute); $("vspVoxVol").value = vox.vol;
    try { localStorage.setItem("airh-vsp-beat", JSON.stringify({ on: beat.on, vol: beat.vol, open: beat.open, voxVol: vox.vol, voxMute: vox.mute })); } catch (e) {}
    drawInst();
  }
  async function loadBeat() {
    beat.buf = null; beat.loading = !!(cur && cur.instrumental_url); beatUI();
    if (!beat.loading) return;
    var id = cur.id;
    try { var b = await VT.decode(VT.abs(cur.instrumental_url)); if (cur && cur.id === id) beat.buf = b; } catch (e) {}
    if (cur && cur.id === id) { beat.loading = false; beatUI(); }
  }
  // draw the beat as its own lane, lined up with the vocal view (zoom, scroll, splits, playhead)
  function drawInst() {
    var lane = $("vspInstLane"), cv = $("vspInstWave"); if (!lane || !cv) return;
    var has = !!(cur && cur.instrumental_url);
    lane.hidden = !has; lane.classList.toggle("is-off", !beat.on); lane.classList.toggle("is-open", beat.open);
    if (!has || !st.view) return;
    var W = cv.clientWidth || 600, H = beat.open ? 48 : 8, dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    var css = getComputedStyle(document.documentElement);
    var col = css.getPropertyValue("--color-text-muted").trim() || "#888", acc = css.getPropertyValue("--color-primary").trim() || "#22c55e";
    if (!beat.buf) return;
    var off = +(cur.inst_offset || 0), v0 = st.view.start, sp = st.view.span;
    var data = beat.buf.getChannelData(0), sr = beat.buf.sampleRate, d1 = beat.buf.numberOfChannels > 1 ? beat.buf.getChannelData(1) : null;
    g.fillStyle = col; g.globalAlpha = 0.85;
    for (var x = 0; x < W; x++) {
      var a = Math.floor((v0 + x / W * sp + off) * sr), b = Math.floor((v0 + (x + 1) / W * sp + off) * sr), m = 0;
      if (b <= 0 || a >= data.length) continue;
      a = Math.max(0, a); b = Math.min(data.length, b);
      var step = Math.max(1, Math.floor((b - a) / 200));
      for (var k = a; k < b; k += step) { var q = Math.abs(data[k]); if (d1) q = Math.max(q, Math.abs(d1[k])); if (q > m) m = q; }
      if (!beat.open) { if (m > 0.01) g.fillRect(x, 0, 1, H); continue; }
      var h = Math.max(1, Math.min(1, m * 1.4) * (H - 2)); g.fillRect(x, (H - h) / 2, 1, h);
    }
    g.globalAlpha = 0.9; g.fillStyle = acc;
    (st.bounds || []).forEach(function (t) { if (t < v0 || t > v0 + sp) return; g.fillRect(Math.round((t - v0) / sp * W), 0, 1.5, H); });
    var ph = player.playing ? player.position() : st.playStart;
    if (ph != null && ph >= v0 && ph <= v0 + sp) { g.globalAlpha = 1; g.fillStyle = "#fff"; g.fillRect(Math.round((ph - v0) / sp * W), 0, 1.5, H); }
    g.globalAlpha = 1;
  }
  (function () {
    var cv = $("vspInstWave"); if (!cv) return;
    cv.addEventListener("click", function (e) {   // click the beat lane to move the playhead too
      if (!st.view) return; var r = cv.getBoundingClientRect();
      var t = Math.max(0, Math.min(dur(), st.view.start + (e.clientX - r.left) / r.width * st.view.span));
      st.playStart = t; if (player.playing) { player.stop(true); playFrom(t, null); } else redraw();
    });
    window.addEventListener("resize", function () { drawInst(); });
  })();
  function restartIfPlaying() { if (player.playing) { var p = player.position(); player.stop(true); playFrom(p, null); } }
  async function uploadBeat(file) {
    if (!file || !cur) return;
    var fd = new FormData(); fd.append("instrumental", file);
    $("vspBeatInfo").textContent = "Uploading and lining it up…";
    try {
      var r = await fetch(VT.base() + "/vocal-tracks/" + cur.id + "/instrumental", { method: "POST", headers: { Authorization: "Bearer " + await token() }, body: fd });
      var d = await r.json(); if (!r.ok) throw new Error(d.detail || "HTTP " + r.status);
      cur.instrumental_url = d.instrumental_url; cur.inst_offset = d.offset; beat.on = true;
      await loadBeat(); restartIfPlaying();
      $("vspBeatInfo").textContent = "Added (" + d.how + ")";
    } catch (e) { $("vspBeatInfo").textContent = "Couldn\u2019t add it: " + e.message; }
  }
  $("vspBeatOn").addEventListener("click", function () { beat.on = !beat.on; beatUI(); restartIfPlaying(); });
  $("vspBeatVol").addEventListener("input", function () { beat.vol = +this.value; player.setBeatGain(beat.vol); beatUI(); });
  $("vspInstToggle").addEventListener("click", function () { beat.open = !beat.open; beatUI(); });
  $("vspVoxMute").addEventListener("click", function () { vox.mute = !vox.mute; player.setVoxGain(vox.mute ? 0 : vox.vol); beatUI(); });
  $("vspVoxVol").addEventListener("input", function () { vox.vol = +this.value; if (vox.mute) { vox.mute = false; } player.setVoxGain(vox.vol); beatUI(); });
  $("vspInstNudge").addEventListener("change", async function () {
    if (!cur || !cur.instrumental_url) return;
    cur.inst_offset = Math.round((+this.value || 0) * 100) / 100; beatUI(); restartIfPlaying();
    try { await client.from("vocal_tracks").update({ inst_offset: cur.inst_offset }).eq("id", cur.id); } catch (e) {}
  });
  $("vspBeatAdd").addEventListener("click", function () { $("vspBeatFile").click(); });
  $("vspBeatFile").addEventListener("change", function () { var f = this.files[0]; this.value = ""; uploadBeat(f); });

  // "Make a music video" opens the project already made from this track, if there is one
  async function mvButton(id) {
    var a = $("vspMakeMV"); if (!a) return;
    a.href = "music-video.html?track=" + encodeURIComponent(id); a.textContent = "Make a music video \u2192";
    try {
      var r = await client.from("music_videos").select("id,title").eq("track_id", id).order("updated_at", { ascending: false }).limit(1);
      var m = r.data && r.data[0];
      if (m && cur && cur.id === id) { a.href = "music-video.html?id=" + encodeURIComponent(m.id); a.textContent = "Open music video \u2192"; a.title = "Opens \u201c" + (m.title || "your music video") + "\u201d"; }
    } catch (e) {}
  }
  function setPlayUI() { $("vspPlay").textContent = player.playing ? "❚❚ Pause" : "▶ Play"; if (!player.playing) redraw(); }
  function focusT() { var p = player.position(); if (p != null) return p; if (st.playStart != null && st.playStart >= st.view.start && st.playStart <= st.view.start + st.view.span) return st.playStart; return st.view.start + st.view.span / 2; }
  function zoomH(f, at) {
    var d = dur(), sp = Math.min(d, Math.max(d / ZMAX, st.view.span / f));
    if (at == null) at = st.view.start + st.view.span / 2;
    var rel = (at - st.view.start) / st.view.span; setView(at - rel * sp, sp);
  }
  function setView(start, span) {
    var d = dur(); span = Math.min(d, Math.max(d / ZMAX, span)); start = Math.max(0, Math.min(d - span, start));
    st.view = { start: start, span: span }; updateZoomUI(); redraw();
  }
  function setGain(g) { st.gain = Math.max(1, Math.min(12, g)); updateZoomUI(); redraw(); }
  function updateZoomUI() {
    var d = dur(), z = d / st.view.span, sc = $("vspScroll");
    $("vspZoomH").value = Math.round(Math.log(Math.max(1, z)) / Math.log(ZMAX) * 100);
    $("vspZoomHOut").textContent = (z < 10 ? z.toFixed(1) : Math.round(z)) + "×";
    $("vspZoomV").value = st.gain; $("vspZoomVOut").textContent = st.gain.toFixed(1) + "×";
    sc.hidden = z <= 1.001; sc.max = Math.max(0, d - st.view.span).toFixed(2); sc.value = st.view.start;
    $("vspViewInfo").textContent = z > 1.001 ? "Showing " + VT.fmt(st.view.start) + " – " + VT.fmt(st.view.start + st.view.span) : "";
  }
  function showPiece(s) {
    if (!s || st.view.span >= dur() - 0.001) return;
    if (s.start < st.view.start || s.end > st.view.start + st.view.span) setView(s.start - Math.min(1, st.view.span * 0.1), st.view.span);
  }
  function segIndexAt(t) { var s = segs(); for (var i = 0; i < s.length; i++) if (t >= s[i].start && t < s[i].end) return i; return s.length - 1; }
  function addSplit(t) {
    t = Math.round(t * 100) / 100;
    if (t < 0.5 || t > dur() - 0.5 || st.bounds.some(function (b) { return Math.abs(b - t) < 0.5; })) return;
    var i = segIndexAt(t); st.bounds.push(t); st.bounds.sort(function (a, b) { return a - b; });
    st.labels.splice(i + 1, 0, ""); redraw(); renderSegs(); save();
  }
  function redraw() {
    if (!st.peaks) return;
    VT.draw($("vspWave"), st.peaks, { dur: dur(), bounds: st.bounds, sel: st.sel, drag: st.drag, view: st.view, gain: st.gain, hp: st.hp,
      words: cur && cur.lyrics ? cur.lyrics.words : null,
      playhead: player.playing ? player.position() : st.playStart });
    drawInst();
    sungTo(player.playing ? player.position() : st.playStart);
    if (!player.playing) $("vspTime").textContent = VT.fmt(st.playStart || 0) + " / " + VT.fmt(dur());
  }
  function renderSegs(onlySel) {
    var list = segs(), body = $("vspSegs");
    if (onlySel && body.children.length === list.length) {
      Array.prototype.forEach.call(body.children, function (r, i) { r.classList.toggle("is-sel", i === st.sel); });
      return;
    }
    body.innerHTML = list.map(function (s, i) {
      var v = st.an ? VT.voiced(st.an, s.start, s.end) : 1, len = s.end - s.start;
      var warn = v < 0.12 ? '<span class="vsp-chip m-quiet" title="Almost no voice in this piece">Quiet</span>'
               : len > 60 ? '<span class="vsp-chip m-long" title="Lip sync takes up to 60 s (LTX 2: 30 s)">Over 60 s</span>'
               : len > 30 ? '<span class="vsp-chip m-mid" title="Too long for LTX 2 (30 s); fine for InfiniteTalk and Wan 2.2 S2V (60 s)">Over 30 s</span>' : "";
      return '<div class="vsp-seg' + (i === st.sel ? " is-sel" : "") + '" data-i="' + i + '">' +
        '<span class="vsp-seg-n">' + (i + 1) + '</span>' +
        '<input class="vsp-label" data-i="' + i + '" maxlength="60" placeholder="Name (e.g. Hook)" value="' + esc(s.label || "") + '" />' +
        '<span class="vsp-seg-time">' + VT.fmt(s.start) + ' – ' + VT.fmt(s.end) + ' <small>(' + len.toFixed(1) + ' s)</small> ' + warn + '</span>' +
        '<span class="vsp-seg-act">' +
          '<button type="button" class="btn btn-secondary btn-small" data-act="play">▶</button>' +
          '<button type="button" class="btn btn-secondary btn-small" data-act="wav">WAV</button>' +
          '<button type="button" class="btn btn-primary btn-small" data-act="lip">Lip sync →</button>' +
          '<button type="button" class="btn btn-secondary btn-small" data-act="mv" title="Use this piece as a scene in a music video">Music video →</button>' +
        '</span>' + lyrLine(s) + '</div>';
    }).join("");
    if (kw) kw.list = null; sungTo(player.playing ? player.position() : st.playStart);
  }
  async function onSegClick(e) {
    var row = e.target.closest(".vsp-seg"); if (!row) return;
    var i = +row.getAttribute("data-i"), s = segs()[i], act = (e.target.closest("[data-act]") || {}).getAttribute ? e.target.closest("[data-act]").getAttribute("data-act") : null;
    if (e.target.closest(".vsp-label")) { st.sel = i; showPiece(s); redraw(); renderSegs(true); return; }
    st.sel = i; showPiece(s);
    if (act === "play") { if (player.playing) { player.stop(); } else { st.playStart = s.start; playFrom(s.start, s.end); } }
    else if (act === "wav") { var w = await wavOrNull(); if (w) VT.saveBlob(VT.sliceWav(w, s.start, s.end), pieceName(i, s) + ".wav"); }
    else if (act === "mv") {
      save(); location.href = "music-video.html?track=" + encodeURIComponent(cur.id) + "&scene=" + i;
      return;
    }
    else if (act === "lip") {
      save(); location.href = "lip-sync.html?track=" + encodeURIComponent(cur.id) + "&seg=" + i + "&s=" + s.start + "&e=" + s.end;
      return;
    } else { st.playStart = s.start; }
    redraw(); renderSegs(true);
  }
  function lyrLine(s) {
    if (!cur || !cur.lyrics || !cur.lyrics.words) return "";
    var ws = VT.wordsIn(cur.lyrics, s.start, s.end);
    if (!ws.length) return '<span class="vsp-seg-lyr"><em>no words</em></span>';
    // one span per word, so each can light up as it's sung (see sungTo)
    var out = "", ln = null;
    ws.forEach(function (w) {
      out += ln != null && w.ln !== ln ? " / " : out ? " " : "";
      out += '<span class="vsp-w" data-s="' + w.s + '">' + esc(w.w) + '</span>'; ln = w.ln;
    });
    return '<span class="vsp-seg-lyr">' + out + '</span>';
  }
  // Karaoke: every word whose start is at or before the playhead is "sung" (green); later words stay white.
  // Rewinding moves the playhead back, so those words go white again.
  var kw;
  function sungTo(t) {
    var body = $("vspSegs"); if (!body) return;
    kw = kw || { list: null, n: 0 };
    if (!kw.list || !kw.list.length || !body.contains(kw.list[0])) {
      kw.list = Array.prototype.slice.call(body.querySelectorAll(".vsp-w"));
      kw.t = kw.list.map(function (e) { return +e.getAttribute("data-s"); }); kw.n = 0;
      kw.list.forEach(function (e) { e.classList.remove("is-sung"); });
    }
    if (t == null || !isFinite(t)) t = -1;
    var n = 0, lo = 0, hi = kw.t.length;               // n = how many words have started by t
    while (lo < hi) { var m = (lo + hi) >> 1; if (kw.t[m] <= t) lo = m + 1; else hi = m; }
    n = lo;
    if (n === kw.n) return;
    var a = Math.min(n, kw.n), b = Math.max(n, kw.n), on = n > kw.n;
    for (var i = a; i < b; i++) kw.list[i].classList.toggle("is-sung", on);
    if (on && player.playing && kw.list[n - 1]) {        // the word being sung right now
      var cw = body.querySelector(".vsp-w.is-now"); if (cw) cw.classList.remove("is-now");
      kw.list[n - 1].classList.add("is-now");
    }
    if (!on) { var c2 = body.querySelector(".vsp-w.is-now"); if (c2) c2.classList.remove("is-now"); }
    kw.n = n;
  }

  // ------------------------------------------------------------- lyrics: transcribe or paste + line up
  var lyrPoll = null;
  function renderLyricsBox() {
    var L = cur && cur.lyrics, info = $("vspLyrInfo"), busy = cur && cur.lyrics_status === "working";
    $("vspTranscribe").textContent = L && L.source === "transcribed" ? "Transcribe again" : "Transcribe vocals";
    $("vspTranscribe").disabled = !!busy; $("vspLyrAlign").disabled = !!busy;
    if (busy) { info.textContent = "Working on the lyrics on your GPU…"; pollLyrics(); return; }
    if (!L) { info.textContent = cur && cur.lyrics_status === "error" ? "The last lyrics run failed. Try again." : "No lyrics yet. Transcribe the vocals, or paste your lyrics and they’ll be lined up with the audio."; return; }
    info.innerHTML = "<strong>" + (L.words || []).length + " words</strong>, " + (L.lines || []).length + " lines · " +
      (L.source === "imported" ? "your lyrics, lined up with the audio (" + Math.round((L.matched || 0) * 100) + "% of words heard)" : "transcribed by Whisper") +
      " · zoom in to see each word on the waveform";
    if (!$("vspLyrText").value) $("vspLyrText").value = (L.lines || []).map(function (x) { return x.text; }).join("\n");
  }
  async function startLyrics(text) {
    if (!cur) return;
    var fd = new FormData(); fd.append("text", text || "");
    $("vspLyrInfo").textContent = text ? "Sending your lyrics…" : "Sending the vocals to be transcribed…";
    try {
      var r = await fetch(VT.base() + "/vocal-tracks/" + cur.id + "/lyrics", { method: "POST", headers: { Authorization: "Bearer " + await token() }, body: fd });
      if (!r.ok) { var t = ""; try { t = (await r.json()).detail; } catch (e) {} throw new Error(t || "HTTP " + r.status); }
      var d = await r.json(); cur.lyrics_status = "working"; renderLyricsBox(); pollLyricsJob(d.job_id);
    } catch (e) { $("vspLyrInfo").textContent = "Couldn’t start: " + (e.message || e); }
  }
  function pollLyricsJob(id) {
    clearTimeout(lyrPoll);
    lyrPoll = setTimeout(async function () {
      try {
        var r = await fetch(VT.base() + "/jobs/" + id, { headers: { Authorization: "Bearer " + await token() } });
        var j = r.ok ? await r.json() : { status: "error", error: "HTTP " + r.status };
        if (j.status === "done" || j.status === "error" || j.status === "cancelled") { await reloadLyrics(); if (j.status !== "done") $("vspLyrInfo").textContent = "Lyrics failed: " + (j.error || j.status); return; }
        $("vspLyrInfo").textContent = (j.stage || "Working…") + (j.elapsed_seconds ? " · " + j.elapsed_seconds + " s" : "");
        pollLyricsJob(id);
      } catch (e) { pollLyricsJob(id); }
    }, 2500);
  }
  function pollLyrics() { clearTimeout(lyrPoll); lyrPoll = setTimeout(reloadLyrics, 5000); }
  async function reloadLyrics() {
    if (!cur) return;
    try { var t = await VT.get(client, cur.id); if (t) { cur.lyrics = t.lyrics; cur.lyrics_status = t.lyrics_status; } } catch (e) {}
    renderLyricsBox(); renderSegs(); redraw();
  }

  function pieceName(i, s) {
    return VT.safeName(cur.title) + " - " + String(i + 1).padStart(2, "0") + (s.label ? " " + VT.safeName(s.label) : "") + " (" + VT.fmt(s.start, 0).replace(":", "m") + "s)";
  }
  async function wavOrNull() {
    var lab = $("vspLoading");
    try {
      lab.hidden = false; lab.textContent = "Getting the full-quality WAV…";
      var w = await VT.getWav(VT.abs(cur.wav_url), function (p) { lab.textContent = "Getting the full-quality WAV… " + Math.round(p * 100) + "%"; });
      lab.hidden = true; return w;
    } catch (e) { lab.hidden = false; lab.textContent = "Couldn’t download the WAV (" + (e.message || e) + ")."; return null; }
  }
  async function exportAll() {
    var w = await wavOrNull(); if (!w) return;
    if (!window.JSZip) {
      await new Promise(function (ok, bad) { var sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"; sc.onload = ok; sc.onerror = bad; document.head.appendChild(sc); })
        .catch(function () {});
    }
    var list = segs();
    if (!window.JSZip) { list.forEach(function (s, i) { setTimeout(function () { VT.saveBlob(VT.sliceWav(w, s.start, s.end), pieceName(i, s) + ".wav"); }, i * 400); }); return; }
    var z = new window.JSZip();
    list.forEach(function (s, i) { z.file(pieceName(i, s) + ".wav", VT.sliceWav(w, s.start, s.end)); });
    z.file("splits.txt", list.map(function (s, i) { return (i + 1) + "\t" + s.start.toFixed(2) + "\t" + s.end.toFixed(2) + "\t" + (s.label || ""); }).join("\n"));
    VT.saveBlob(await z.generateAsync({ type: "blob", compression: "STORE" }), VT.safeName(cur.title) + " - pieces.zip");
  }

  // ------------------------------------------------------------- autosave to the database
  function save(soon) {
    if (!cur) return;
    $("vspSaved").textContent = "Saving…";
    clearTimeout(saveT);
    saveT = setTimeout(async function () {
      var list = segs(), len = curLen();
      cur.splits = list; cur.split_len = len;
      var r = await client.from("vocal_tracks").update({ title: (cur.title || "Track").slice(0, 120), splits: list, split_len: Math.round(len), updated_at: new Date().toISOString() }).eq("id", cur.id);
      $("vspSaved").textContent = r.error ? "Couldn’t save: " + r.error.message : "Saved";
      var t = tracks.filter(function (x) { return x.id === cur.id; })[0]; if (t) { t.splits = list; t.title = cur.title; }
    }, soon ? 900 : 300);
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
})();
