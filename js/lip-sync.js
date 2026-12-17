// AI Resource Hub — Lip Sync (image + audio -> talking video). Engines: LTX 2 (default) or InfiniteTalk (Wan 2.1, longer, most accurate lips).
// Same single render seat as the other video tools (one GPU, one user).

(function () {
  var RENDER_ENDPOINT = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };  // your GPU (see js/gpu.js)
  var MAX_IMG = 250 * 1024 * 1024;
  var MAX_AUDIO = 60 * 1024 * 1024;
  var POLL_MS = 4000;

  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var gate = document.getElementById("lipGate");
  var form = document.getElementById("lipForm");
  if (!gate || !form) return;

  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  var genBtn = document.getElementById("lipGenerateBtn");
  var cancelBtn = document.getElementById("lipCancelBtn");
  var deleteBtn = document.getElementById("lipDeleteBtn");
  var statusEl = document.getElementById("lipStatus");
  var progress = document.getElementById("lipProgress");
  var progressFill = document.getElementById("lipProgressFill");
  var progressLabel = document.getElementById("lipProgressLabel");
  var resultWrap = document.getElementById("lipResult");
  var resultVideo = document.getElementById("lipResultVideo");
  var dlMp4 = document.getElementById("lipDownloadMp4");
  var dlMov = document.getElementById("lipDownloadMov");

  var currentUser = null, pollTimer = null, pollFails = 0, lastJobId = null;
  var lipChar = ""; var lastEngine = "ltx";

  async function loadChars() {
    var wrap = document.getElementById("lipCharsWrap"), row = document.getElementById("lipChars");
    if (!wrap || !currentUser) return;
    try {
      var tok = await freshToken();
      var d = await (await fetch(RENDER_ENDPOINT() + "/my-characters", { headers: { "Authorization": "Bearer " + tok } })).json();
      var list = (d.characters || []).filter(function (c) { return (c.families || []).indexOf("ltx23") >= 0; });
      if (!list.length) { wrap.hidden = true; return; }
      row.innerHTML = list.map(function (c) {
        var t = c.thumb ? (/^https?:/.test(c.thumb) ? c.thumb : (c.thumb.charAt(0) === "/" ? RENDER_ENDPOINT() + c.thumb : c.thumb)) : "";
        return '<button type="button" class="lip-char" data-h="' + c.handle.replace(/"/g, "") + '">' + (t ? '<img alt="" src="' + t + '" />' : "") + "@" + c.handle + "</button>";
      }).join("");
      wrap.hidden = false;
      row.onclick = function (e) {
        var b = e.target.closest(".lip-char"); if (!b) return;
        var h = b.getAttribute("data-h"); lipChar = lipChar === h ? "" : h;
        Array.prototype.forEach.call(row.children, function (x) { x.classList.toggle("is-on", x.getAttribute("data-h") === lipChar); });
        document.getElementById("lipCharNote").hidden = !lipChar;
      };
    } catch (e) { wrap.hidden = true; }
  }

  init();

  async function init() {
    var s = await client.auth.getSession();
    currentUser = s.data.session ? s.data.session.user : null;
    await refreshGate();
    client.auth.onAuthStateChange(function (_e, session) { currentUser = session ? session.user : null; refreshGate(); });

    var engineForm = document.querySelectorAll('input[name="lipEngine"]');
    var savedEngine = null; try { savedEngine = localStorage.getItem("airh-lip-engine"); } catch (e) {}
    var qEngine = (new URLSearchParams(location.search).get("engine") || "").toLowerCase();
    var startEngine = ["ltx", "infinitetalk", "s2v"].indexOf(qEngine) >= 0 ? qEngine : savedEngine;
    Array.prototype.forEach.call(engineForm, function (r) {
      if (startEngine && r.value === startEngine) r.checked = true;
      r.addEventListener("change", function () { try { localStorage.setItem("airh-lip-engine", getEngine()); } catch (e) {} showEngine(); });
    });
    showEngine();
    if (genBtn) genBtn.addEventListener("click", onGenerate);
    if (cancelBtn) cancelBtn.addEventListener("click", cancelRender);
    if (deleteBtn) deleteBtn.addEventListener("click", deleteCurrent);
    var expandBtn = document.getElementById("lipExpandBtn");
    if (expandBtn) expandBtn.addEventListener("click", function () {
      if (resultVideo && resultVideo.src && typeof window.openRenderLightbox === "function") window.openRenderLightbox(resultVideo.src);
    });
  }

  function getEngine() { var r = document.querySelector('input[name="lipEngine"]:checked'); return r ? r.value : "ltx"; }
  function showEngine() {
    var e = getEngine();
    var n = document.getElementById("lipEngineName"); if (n) n.textContent = e === "infinitetalk" ? "InfiniteTalk" : e === "s2v" ? "Wan 2.2 S2V" : "LTX 2";
    var note = document.getElementById("lipEngineNote");
    if (note) { note.hidden = e === "ltx"; if (e !== "ltx") note.textContent = note.getAttribute(e === "s2v" ? "data-s2v" : "data-it") || note.textContent; }
  }

  async function freshToken() {
    var r = await client.auth.getSession();
    var sess = r.data.session;
    if (sess && sess.expires_at && sess.expires_at - Math.floor(Date.now() / 1000) < 120) {
      try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) sess = rr.data.session; } catch (e) {}
    }
    return sess ? sess.access_token : null;
  }

  async function refreshGate() {
    if (!currentUser) {
      showGate('This tool runs on limited hardware, so it’s available to one authorized user at a time. <a href="auth.html">Log in</a> to check your access.');
      return;
    }
    var res = await client.from("render_seat").select("holder_id").eq("id", true).single();
    var holder = (!res.error && res.data) ? res.data.holder_id : null;
    if (!holder || holder === currentUser.id) {
      gate.style.display = "none"; gate.classList.remove("show"); form.style.display = ""; loadChars();
    } else {
      showGate("The GPU is currently reserved by the admin for another user. You’ll be able to use it as soon as it’s free — no seat needed anymore, jobs just queue one at a time.");
    }
  }
  function showGate(html) { gate.innerHTML = html; gate.classList.add("show"); gate.style.display = ""; form.style.display = "none"; }
  function setStatus(m, k) { if (statusEl) { statusEl.textContent = m || ""; statusEl.className = "form-status" + (k ? " " + k : ""); } }

  // Deep link from Audio Studio: lip-sync.html?audio=<file on the render PC>&name=<title> fills in the audio
  (async function () {
    var q = new URLSearchParams(location.search), u = q.get("audio"); if (!u) return;
    try {
      var host = new URL(u, location.href).hostname;
      if (!/(^|\.)airesourcehub\.vip$/i.test(host) && host !== location.hostname) return;
      var b = await (await fetch(u)).blob(), wav = /\.wav(\?|$)/i.test(u);
      var nm = (q.get("name") || "audio").replace(/[^\w .-]+/g, "").slice(0, 60) + (wav ? ".wav" : ".mp3");
      var f = new File([b], nm, { type: b.type && b.type.indexOf("audio/") === 0 ? b.type : (wav ? "audio/wav" : "audio/mpeg") });
      var inp = document.getElementById("lipAudio"), dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files;
      inp.dispatchEvent(new Event("change", { bubbles: true }));
      var lab = inp.closest(".vs-drop"), fl = lab && lab.querySelector(".vs-drop-file"); if (fl) fl.textContent = nm;
      setStatus("Your audio “" + (q.get("name") || nm) + "” is loaded. Add a photo or pick a character, then generate.", "success");
    } catch (e) { setStatus("Couldn’t load that audio — upload it below.", "error"); }
  })();

  async function onGenerate() {
    var img = document.getElementById("lipImage").files[0];
    var useTrack = !!(window.LipTracks && window.LipTracks.active());
    var aud = useTrack ? null : document.getElementById("lipAudio").files[0];
    var prompt = (document.getElementById("lipPrompt").value || "").trim();

    if (!img && !lipChar) { setStatus("Add a photo of the face, or pick a trained character.", "error"); return; }
    if (img && img.type.indexOf("image/") !== 0) { setStatus("The photo must be an image.", "error"); return; }
    if (img && img.size > MAX_IMG) { setStatus("Photo must be under 250 MB.", "error"); return; }
    if (useTrack) {
      var pc = window.LipTracks.piece(), eng = getEngine(), maxS = eng === "ltx" ? 30 : 60;
      if (pc.len > maxS + 0.5) {
        setStatus("That piece is " + pc.len.toFixed(1) + " s. " + (eng === "ltx" ? "LTX 2" : eng === "s2v" ? "Wan 2.2 S2V" : "InfiniteTalk") + " takes up to " + maxS + " s — pick another engine or split it shorter in Vocal Splitter.", "error");
        return;
      }
      setStatus("Getting piece " + (pc.index + 1) + " from your track…");
      try { aud = await window.LipTracks.file(function (p) { setStatus("Getting piece " + (pc.index + 1) + " from your track… " + Math.round(p * 100) + "%"); }); }
      catch (e) { setStatus("Couldn’t get that piece from your GPU. Is the render PC on?", "error"); return; }
      if (!prompt) prompt = "";
    }
    if (!aud) { setStatus("Add an audio clip, or pick a piece of a saved track.", "error"); return; }
    if (aud.type.indexOf("audio/") !== 0) { setStatus("The audio must be an audio file (mp3, wav, m4a).", "error"); return; }
    if (aud.size > MAX_AUDIO) { setStatus("Audio must be under 60 MB.", "error"); return; }

    setStatus("Checking your session…");
    var token = await freshToken();
    if (!token) { setStatus("Your session expired — please log in again.", "error"); return; }

    genBtn.disabled = true;
    if (deleteBtn) deleteBtn.style.display = "none";
    if (cancelBtn) { cancelBtn.style.display = ""; cancelBtn.disabled = false; cancelBtn.textContent = "Cancel"; }
    resultWrap.style.display = "none";
    setStatus("Uploading your files…");
    showProgress(2, "Uploading…");

    var fd = new FormData();
    if (img) fd.append("image", img);
    if (lipChar) fd.append("character", lipChar);
    fd.append("audio", aud);
    fd.append("prompt", prompt);
    lastEngine = getEngine();
    fd.append("engine", lastEngine);

    var jobId;
    try {
      var r = await fetch(RENDER_ENDPOINT() + "/lipsync-jobs", { method: "POST", headers: { "Authorization": "Bearer " + token }, body: fd });
      if (r.status === 423 || r.status === 403) { setStatus("The GPU is reserved by the admin for another user right now.", "error"); reset(); return; }
      if (r.status === 409) { setStatus("The generator is busy with another job. Please try again shortly.", "error"); reset(); return; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      var data = await r.json();
      jobId = data.job_id || data.id;
      if (!jobId) throw new Error("no job id");
      lastJobId = jobId;
    } catch (e) {
      setStatus("Couldn’t reach the render service. The desktop may be offline or the tunnel isn’t running.", "error");
      reset(); return;
    }
    setStatus(getEngine() === "s2v" ? "Generating with Wan 2.2 S2V — about 1–2 minutes of GPU time per 5 seconds of audio. You can leave this page; it saves to “My lip syncs”." : getEngine() === "infinitetalk" ? "Generating with InfiniteTalk — about 1–2 minutes of GPU time per 3 seconds of audio. You can leave this page; it saves to “My lip syncs”." : "Generating your talking video — lip sync is heavy, so this can take a few minutes.");
    pollFails = 0;
    pollJob(jobId);
  }

  function pollJob(jobId) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async function () {
      try {
        var token = await freshToken();
        var r = await fetch(RENDER_ENDPOINT() + "/jobs/" + jobId, { headers: { "Authorization": "Bearer " + token } });
        if (r.status === 404) { setStatus("This render is no longer running (the service may have restarted).", "error"); reset(); return; }
        if (!r.ok) throw new Error("HTTP " + r.status);
        pollFails = 0;
        var j = await r.json();
        if (j.status === "done") { showProgress(100, "Done"); onDone(j); return; }
        if (j.status === "cancelled") { setStatus("Render cancelled.", "error"); reset(); return; }
        if (j.status === "error") { setStatus("Generation failed: " + (j.error || "unknown error"), "error"); reset(); return; }
        var lbl = j.stage || "Generating…";
        if (j.eta_seconds != null && j.eta_seconds > 0) lbl += " • ~" + fmtDur(j.eta_seconds) + " left";
        showProgress(Math.max(2, Math.min(99, j.progress || 0)), lbl);
        pollJob(jobId);
      } catch (e) {
        pollFails++;
        if (pollFails >= 5) { setStatus("Lost connection — but your render may still finish. Check “My lip syncs” in a few minutes.", "error"); reset(); return; }
        pollJob(jobId);
      }
    }, POLL_MS);
  }

  function onDone(j) {
    genBtn.disabled = false;
    if (cancelBtn) cancelBtn.style.display = "none";
    progress.style.display = "none";
    var made = { ltx: "LTX 2", infinitetalk: "InfiniteTalk", s2v: "Wan 2.2 S2V" }[j.engine || lastEngine] || "";
    setStatus("Lip sync ready" + (made ? " — made with " + made : "") + ".", "success");
    var cb = "v=" + Date.now();
    var mp4 = absUrl(j.result_url) + (absUrl(j.result_url).indexOf("?") >= 0 ? "&" : "?") + cb;
    var mov = j.result_mov_url ? absUrl(j.result_mov_url) + (absUrl(j.result_mov_url).indexOf("?") >= 0 ? "&" : "?") + cb : null;
    resultVideo.src = mp4;
    dlMp4.href = mp4;
    if (mov) { dlMov.href = mov; dlMov.style.display = ""; } else { dlMov.style.display = "none"; }
    resultWrap.style.display = "";
    try { resultVideo.load(); } catch (e) {}
    if (deleteBtn) { deleteBtn.style.display = ""; deleteBtn.disabled = false; deleteBtn.textContent = "Delete this render"; }
    if (typeof window.reloadRenderArchive === "function") setTimeout(window.reloadRenderArchive, 1500);
  }

  async function cancelRender() {
    if (!lastJobId) return;
    if (!window.confirm("Cancel this render? It will stop immediately and free the GPU.")) return;
    cancelBtn.disabled = true; cancelBtn.textContent = "Cancelling…";
    try {
      var token = await freshToken();
      await fetch(RENDER_ENDPOINT() + "/jobs/" + lastJobId + "/cancel", { method: "POST", headers: { "Authorization": "Bearer " + token } });
      setStatus("Cancelling the render…");
    } catch (e) {
      cancelBtn.disabled = false; cancelBtn.textContent = "Cancel";
      setStatus("Couldn’t reach the render service to cancel.", "error");
    }
  }

  async function deleteCurrent() {
    if (!lastJobId) return;
    if (!window.confirm("Delete this render permanently? This removes the video file and can't be undone.")) return;
    deleteBtn.disabled = true; deleteBtn.textContent = "Deleting…";
    var ok = false;
    try {
      var token = await freshToken();
      var r = await fetch(RENDER_ENDPOINT() + "/jobs/" + lastJobId, { method: "DELETE", headers: { "Authorization": "Bearer " + token } });
      ok = r.ok;
    } catch (e) { ok = false; }
    if (ok) {
      resultWrap.style.display = "none"; deleteBtn.style.display = "none"; lastJobId = null;
      setStatus("Render deleted.", "success");
      if (typeof window.reloadRenderArchive === "function") window.reloadRenderArchive();
    } else {
      deleteBtn.disabled = false; deleteBtn.textContent = "Delete this render";
      setStatus("Couldn’t delete right now — the render service may be offline.", "error");
    }
  }

  function absUrl(u) { if (!u) return u; return /^https?:\/\//i.test(u) ? u : RENDER_ENDPOINT() + (u.charAt(0) === "/" ? "" : "/") + u; }
  function showProgress(pct, label) { progress.style.display = ""; progressFill.style.width = pct + "%"; progressLabel.textContent = label || ""; }
  function reset() { genBtn.disabled = false; if (cancelBtn) cancelBtn.style.display = "none"; progress.style.display = "none"; clearTimeout(pollTimer); }
  function fmtDur(s) { s = Math.max(0, Math.round(s)); var m = Math.floor(s / 60), sec = s % 60; return m ? m + "m" : sec + "s"; }
})();
