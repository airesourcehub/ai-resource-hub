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
  var st = { buf: null, rawBuf: null, an: null, peaks: null, bounds: [], labels: [], sel: null, drag: null, listen: "dry", playStart: null };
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
    var fd = new FormData(); fd.append("audio", f); fd.append("mode", mode()); fd.append("strength", strength()); fd.append("title", ($("vspTitle").value || "").trim());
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
      return '<button type="button" class="vsp-track' + (cur && cur.id === t.id ? " is-on" : "") + '" data-id="' + t.id + '"' + (t.status !== "done" ? " disabled" : "") + '>' +
        '<span class="vsp-track-name">' + esc(t.title || "Track") + '</span>' +
        '<span class="vsp-track-meta"><span class="vsp-chip m-' + esc(t.status === "done" ? t.mode : t.status) + '">' + badge + '</span>' +
        (t.duration ? VT.fmt(t.duration, 0) : "") + (n ? " · " + n + " pieces" : "") + '</span></button>';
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
    $("vspListen").hidden = t.mode !== "dry"; setListenUI();
    $("vspLen").value = [10, 15, 20, 30].indexOf(t.split_len) >= 0 ? String(t.split_len) : (t.split_len ? "custom" : "20");
    $("vspLenCustom").hidden = $("vspLen").value !== "custom"; if ($("vspLen").value === "custom") $("vspLenCustom").value = t.split_len;
    history.replaceState(null, "", "vocal-splitter.html?track=" + id);
    $("vspLoading").hidden = false; $("vspLoading").textContent = "Loading the waveform…";
    try {
      st.buf = await VT.decode(VT.abs(t.preview_url));
      st.an = VT.envelope(st.buf, 0.02);
      st.peaks = VT.peaks(st.buf, 1400);
      var segs = t.splits || [];
      if (segs.length) { st.bounds = VT.boundsFrom(segs); st.labels = segs.map(function (s) { return s.label || ""; }); }
      else { st.bounds = VT.autoSplit(st.an, st.buf.duration, curLen(), true); st.labels = []; save(); }
      $("vspLoading").hidden = true;
      redraw(); renderSegs();
    } catch (e) { $("vspLoading").textContent = "Couldn’t load the audio from your GPU (" + (e.message || e) + "). Is the render PC on?"; }
  }
  function dur() { return st.buf ? st.buf.duration : (cur && cur.duration) || 1; }
  function curLen() { var v = $("vspLen").value; return Math.max(2, Math.min(120, v === "custom" ? (+$("vspLenCustom").value || 20) : +v)); }
  function segs() { return VT.segmentsFrom(st.bounds, dur(), st.labels); }

  // ------------------------------------------------------------- stage interactions
  function wireStage() {
    $("vspTracks").addEventListener("click", function (e) { var b = e.target.closest(".vsp-track"); if (b && !b.disabled) openTrack(b.getAttribute("data-id")); });
    $("vspName").addEventListener("input", function () { if (cur) { cur.title = this.value; save(true); } });
    $("vspLen").addEventListener("change", function () { $("vspLenCustom").hidden = this.value !== "custom"; });
    $("vspAuto").addEventListener("click", function () {
      if (!st.an) return;
      if (st.bounds.length && !confirm("Replace your current splits with an automatic split every " + curLen() + " s?")) return;
      st.bounds = VT.autoSplit(st.an, dur(), curLen(), $("vspSnap").checked); st.labels = []; st.sel = null; redraw(); renderSegs(); save();
    });
    $("vspAdd").addEventListener("click", function () { var p = player.position(); addSplit(p != null ? p : (st.playStart != null ? st.playStart : dur() / 2)); });
    $("vspClear").addEventListener("click", function () { if (st.bounds.length && confirm("Remove every split? The whole track becomes one piece.")) { st.bounds = []; st.labels = []; st.sel = null; redraw(); renderSegs(); save(); } });
    $("vspPlay").addEventListener("click", function () {
      if (player.playing) { st.playStart = player.position(); player.stop(); return; }
      playFrom(st.playStart || 0, null);
    });
    Array.prototype.forEach.call(document.querySelectorAll("#vspListen [data-src]"), function (b) {
      b.addEventListener("click", async function () {
        st.listen = b.getAttribute("data-src"); setListenUI();
        if (player.playing) { var p = player.position(); player.stop(true); playFrom(p, null); }
      });
    });
    var cv = $("vspWave");
    var px2t = function (e) { var r = cv.getBoundingClientRect(); return Math.max(0, Math.min(dur(), (e.clientX - r.left) / r.width * dur())); };
    var near = function (e) {
      var r = cv.getBoundingClientRect(), x = e.clientX - r.left, best = -1, bd = 9;
      st.bounds.forEach(function (b, k) { var d = Math.abs(b / dur() * r.width - x); if (d < bd) { bd = d; best = k; } });
      return best;
    };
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
    });
    $("vspSegs").addEventListener("click", onSegClick);
    $("vspSegs").addEventListener("input", function (e) {
      var inp = e.target.closest(".vsp-label"); if (!inp) return;
      st.labels[+inp.getAttribute("data-i")] = inp.value; save(true);
    });
    $("vspZip").addEventListener("click", exportAll);
    $("vspDelete").addEventListener("click", async function () {
      if (!cur || !confirm("Delete “" + (cur.title || "this track") + "” and its splits from your account? Lip syncs you already made stay.")) return;
      player.stop(true);
      var r = await client.from("vocal_tracks").delete().eq("id", cur.id);
      if (r.error) { alert("Couldn’t delete: " + r.error.message); return; }
      cur = null; st.peaks = null; $("vspTrack").hidden = true; $("vspEmpty").hidden = false;
      history.replaceState(null, "", "vocal-splitter.html"); loadTracks();
    });
    $("vspFullWav").addEventListener("click", async function () {
      var w = await wavOrNull(); if (!w) return;
      VT.saveBlob(VT.sliceWav(w, 0, dur()), VT.safeName(cur.title) + (cur.mode === "dry" ? " (dry)" : "") + ".wav");
    });
    player.onend = function () { setPlayUI(); };
    (function tick() {
      if (st.buf && player.playing) { redraw(); $("vspTime").textContent = VT.fmt(player.position()) + " / " + VT.fmt(dur()); }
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
  async function playFrom(a, b) { var buf = await listenBuf(); if (!buf) return; player.play(buf, a, b); setPlayUI(); }
  function setPlayUI() { $("vspPlay").textContent = player.playing ? "❚❚ Pause" : "▶ Play"; if (!player.playing) redraw(); }
  function segIndexAt(t) { var s = segs(); for (var i = 0; i < s.length; i++) if (t >= s[i].start && t < s[i].end) return i; return s.length - 1; }
  function addSplit(t) {
    t = Math.round(t * 100) / 100;
    if (t < 0.5 || t > dur() - 0.5 || st.bounds.some(function (b) { return Math.abs(b - t) < 0.5; })) return;
    var i = segIndexAt(t); st.bounds.push(t); st.bounds.sort(function (a, b) { return a - b; });
    st.labels.splice(i + 1, 0, ""); redraw(); renderSegs(); save();
  }
  function redraw() {
    if (!st.peaks) return;
    VT.draw($("vspWave"), st.peaks, { dur: dur(), bounds: st.bounds, sel: st.sel, drag: st.drag,
      playhead: player.playing ? player.position() : st.playStart });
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
        '</span></div>';
    }).join("");
  }
  async function onSegClick(e) {
    var row = e.target.closest(".vsp-seg"); if (!row) return;
    var i = +row.getAttribute("data-i"), s = segs()[i], act = (e.target.closest("[data-act]") || {}).getAttribute ? e.target.closest("[data-act]").getAttribute("data-act") : null;
    if (e.target.closest(".vsp-label")) { st.sel = i; redraw(); renderSegs(true); return; }
    st.sel = i;
    if (act === "play") { if (player.playing) { player.stop(); } else { st.playStart = s.start; playFrom(s.start, s.end); } }
    else if (act === "wav") { var w = await wavOrNull(); if (w) VT.saveBlob(VT.sliceWav(w, s.start, s.end), pieceName(i, s) + ".wav"); }
    else if (act === "lip") {
      save(); location.href = "lip-sync.html?track=" + encodeURIComponent(cur.id) + "&seg=" + i + "&s=" + s.start + "&e=" + s.end;
      return;
    } else { st.playStart = s.start; }
    redraw(); renderSegs(true);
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
