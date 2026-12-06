// AI Resource Hub — AI Influencer: Voice tab.
// Any character whose name (or @handle) matches one of your saved voices gets a "Voice" button beside
// "Turn to motion". The Voice tab writes a script in that voice (Chatterbox clone on the 3090) and, for a
// talking video, lip-syncs the character's picture to it (LTX 2): narration, commercials, intros.
(function () {
  var V = window.AIRH_VOICES;
  if (!V || !window.supabase || typeof SUPABASE_URL === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("paneVoice")) return;
  var RENDER = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var st = { user: null, admin: false, cfg: V.cfg(), voices: [], ch: null, voice: null, out: "video", hd: true, emoTouched: false, job: null, timer: null, fails: 0, busy: false };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function absUrl(u) { if (!u) return u; return /^(https?:|blob:|data:)/i.test(u) ? u : RENDER() + (u.charAt(0) === "/" ? "" : "/") + u; }
  function hint(t, err) { var h = $("vHint"); h.textContent = t || ""; h.classList.toggle("is-err", !!err); }
  function fmt(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
  async function token() {
    var r = await client.auth.getSession(); var s = r.data.session;
    if (s && s.expires_at && s.expires_at - Date.now() / 1000 < 120) { try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) s = rr.data.session; } catch (e) {} }
    return s ? s.access_token : null;
  }
  function allowed() { return st.cfg.enabled !== false || st.admin; }

  // ------------------------------------------------------------ boot
  (async function init() {
    var s = await client.auth.getSession();
    st.user = s.data.session ? s.data.session.user : null;
    st.cfg = await V.freshCfg();
    await refresh();
    client.auth.onAuthStateChange(function (_e, sess) { var u = sess ? sess.user : null; if ((u && u.id) !== (st.user && st.user.id)) { st.user = u; refresh(); } });
    var q = new URLSearchParams(location.search);
    if (q.get("tab") === "voice") showPane();
  })();
  async function refresh() {
    st.admin = await V.isAdmin(client, st.user);
    st.voices = st.user ? await V.list(client, st.user).catch(function () { return []; }) : [];
    $("segVoice").hidden = !allowed();
    paintVoices(); decorate(); paintChar();
  }

  // ------------------------------------------------------------ Voice buttons on character tiles
  function tileInfo(t) {
    var img = t.querySelector("img"), meta = t.querySelector(".inf-tile-meta");
    if (!img || !meta || t.classList.contains("is-pending")) return null;
    var name = (meta.querySelector("strong") || {}).textContent || "";
    var sub = (meta.querySelector("span") || {}).textContent || "";
    var hm = sub.match(/@([A-Za-z0-9_]+)/);
    return { name: name.trim(), handle: hm ? hm[1] : "", url: img.currentSrc || img.src };
  }
  var decT = null;
  function decorate() {
    clearTimeout(decT);
    decT = setTimeout(function () {
      Array.prototype.forEach.call(document.querySelectorAll(".inf-tile"), function (t) {
        var old = t.querySelector(".inf-tovoice");
        var info = allowed() ? tileInfo(t) : null;
        var v = info ? V.match(st.voices, info.name, info.handle) : null;
        if (!v) { if (old) old.remove(); return; }
        if (old && old.getAttribute("data-vid") === v.id) return;
        if (old) old.remove();
        var b = document.createElement("button");
        b.type = "button"; b.className = "inf-tomotion inf-tovoice"; b.setAttribute("data-act", "voice"); b.setAttribute("data-vid", v.id);
        b.title = "Make " + info.name + " talk in their saved voice";
        b.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>Voice';
        t.classList.add("has-voice");
        t.appendChild(b);
      });
      paintPicks();
    }, 60);
  }
  new MutationObserver(function (muts) {
    for (var i = 0; i < muts.length; i++) { var n = muts[i].target; if (n && n.closest && n.closest("#paneVoice")) continue; decorate(); return; }
  }).observe(document.body, { childList: true, subtree: true });
  // Capture phase so influencer.js's tile click (open viewer) doesn't also fire.
  document.addEventListener("click", function (e) {
    var b = e.target.closest(".inf-tovoice"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var info = tileInfo(b.closest(".inf-tile")); if (!info) return;
    pick(info, st.voices.filter(function (v) { return v.id === b.getAttribute("data-vid"); })[0]);
  }, true);
  // Viewer: "Give them a voice" when the open character has one.
  document.addEventListener("click", function (e) {
    if (!e.target.closest("#vViewerBtn")) return;
    var name = ($("viewerName") || {}).textContent || "", img = $("viewerImg");
    var v = V.match(st.voices, name, "");
    if (v && img) { var x = $("viewerClose"); if (x) x.click(); pick({ name: name, handle: "", url: img.src }, v); }
  });
  var vw = $("viewer");
  if (vw) new MutationObserver(function () {
    var btn = $("vViewerBtn"); if (!btn) return;
    var v = !vw.hidden && allowed() ? V.match(st.voices, ($("viewerName") || {}).textContent, "") : null;
    btn.hidden = !v; if (v) btn.textContent = "Talk in " + v.name + "'s voice";
  }).observe(vw, { attributes: true, attributeFilter: ["hidden"] });

  // ------------------------------------------------------------ pane
  function showPane() {
    if (!allowed()) return;
    if (window.AIRH_INF_SETPANE) window.AIRH_INF_SETPANE("voice");
    $("paneVoice").scrollTop = 0;
  }
  function pick(info, v) {
    st.ch = info; if (v) st.voice = v; else st.voice = V.match(st.voices, info.name, info.handle) || st.voice;
    paintChar(); paintVoices(); showPane();
    if (window.matchMedia("(max-width: 720px)").matches) $("paneVoice").scrollIntoView({ behavior: "smooth" });
    hint(st.voice ? "Write what " + info.name + " should say, then Generate." : "Pick a voice for " + info.name + ".");
    $("vScript").focus();
  }
  function paintChar() {
    var c = st.ch, slot = $("vChar");
    if (!c) {
      slot.classList.remove("has-char");
      $("vCharImg").hidden = true; $("vCharName").textContent = "No character yet";
      $("vCharSub").textContent = st.out === "video" ? "Click Voice on any character that has a saved voice, or pick one below." : "Optional for voice only.";
      return;
    }
    slot.classList.add("has-char");
    $("vCharImg").hidden = false; $("vCharImg").src = absUrl(c.url); $("vCharImg").alt = c.name;
    $("vCharName").textContent = c.name; $("vCharSub").textContent = c.handle ? "@" + c.handle : "Character picture";
  }
  // Quick picks: every character on the page that has a saved voice.
  function paintPicks() {
    var box = $("vPicks"), seen = {}, out = [];
    Array.prototype.forEach.call(document.querySelectorAll(".inf-tile.has-voice"), function (t) {
      var i = tileInfo(t); if (!i || seen[i.name.toLowerCase()]) return; seen[i.name.toLowerCase()] = 1; out.push(i);
    });
    box._picks = out;
    box.innerHTML = out.length ? out.slice(0, 12).map(function (p, k) { return '<button type="button" class="v-pick' + (st.ch && st.ch.name === p.name ? " is-on" : "") + '" data-k="' + k + '"><img alt="" src="' + esc(absUrl(p.url)) + '" /><span>' + esc(p.name) + "</span></button>"; }).join("")
      : '<small class="inf-note">' + (st.voices.length ? "No character on this page matches your voices yet. Name a character the same as a voice (e.g. " + esc(st.voices[0].name) + ") and it shows up here." : "") + "</small>";
  }
  $("vPicks").addEventListener("click", function (e) { var b = e.target.closest("[data-k]"); if (!b) return; var p = this._picks[+b.getAttribute("data-k")]; if (p) pick(p); });
  $("vCharClear").addEventListener("click", function () { st.ch = null; paintChar(); paintPicks(); });

  function paintVoices() {
    var sel = $("vVoice");
    if (!st.user) { sel.innerHTML = '<option value="">Log in to use your voices</option>'; sel.disabled = true; $("vNoVoices").hidden = true; return; }
    sel.disabled = !st.voices.length;
    $("vNoVoices").hidden = !!st.voices.length;
    sel.innerHTML = st.voices.length ? st.voices.map(function (v) { return '<option value="' + esc(v.id) + '"' + (st.voice && st.voice.id === v.id ? " selected" : "") + ">" + esc(v.name) + "</option>"; }).join("") : '<option value="">No saved voices yet</option>';
    if (!st.voice && st.voices.length) st.voice = st.voices[0];
    if (st.voice && !st.voices.some(function (v) { return v.id === st.voice.id; })) st.voice = st.voices[0] || null;
    var pv = $("vPreview");
    pv.hidden = !(st.voice && (st.voice.preview_url || st.voice.sample_url));
    if (!pv.hidden) pv.src = st.voice.preview_url || st.voice.sample_url;
  }
  $("vVoice").addEventListener("change", function () { var id = this.value; st.voice = st.voices.filter(function (v) { return v.id === id; })[0] || null; paintVoices(); });

  $("vOutSeg").addEventListener("click", function (e) {
    var b = e.target.closest("[data-out]"); if (!b) return; st.out = b.getAttribute("data-out");
    Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle("is-on", x === b); });
    $("vSceneWrap").hidden = st.out !== "video";
    $("vGo").firstChild.textContent = st.out === "video" ? "Make talking video " : "Generate voice ";
    paintChar(); count();
  });
  $("vHdSeg").addEventListener("click", function (e) {
    var b = e.target.closest("[data-hd]"); if (!b) return; st.hd = b.getAttribute("data-hd") === "1";
    Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle("is-on", x === b); });
  });
  $("vEmo").addEventListener("input", function () { st.emoTouched = true; $("vEmoOut").textContent = (+this.value).toFixed(2); });
  $("vEmoOut").textContent = "voice default";
  $("vStarters").addEventListener("click", function (e) {
    var b = e.target.closest("[data-s]"); if (!b) return;
    var n = st.ch ? st.ch.name : (st.voice ? st.voice.name : "I");
    var S = {
      ad: "Hey, it's " + n + ". [Product] changed the way I [do something], and it can do the same for you. Try it today at [website].",
      narr: "It started on a quiet morning in Miami. Nobody knew that by sunset, everything would change.",
      intro: "What's up everybody, " + n + " here. Welcome back. Today I've got something special for you, so stay till the end."
    };
    $("vScript").value = S[b.getAttribute("data-s")] || ""; count(); $("vScript").focus();
  });
  function count() {
    var t = $("vScript").value.trim(), words = t ? t.split(/\s+/).length : 0, secs = Math.round(words / 2.5);
    $("vCount").textContent = words ? words + " words · about " + fmt(secs) + (st.out === "video" && secs > 60 ? " — long for one talking clip; split it into parts under a minute" : "") : "";
  }
  $("vScript").addEventListener("input", count);

  // ------------------------------------------------------------ generate: voice (+ lip sync)
  $("vGo").addEventListener("click", go);
  async function go() {
    if (st.busy) return;
    if (!st.user) { hint("Log in to use your saved voices.", true); return; }
    if (!st.voice) { hint("Pick a saved voice first.", true); return; }
    var script = $("vScript").value.trim();
    if (!script) { hint("Write what they should say.", true); $("vScript").focus(); return; }
    if (st.out === "video" && !st.ch) { hint("Pick the character who will talk (click Voice on their picture).", true); return; }
    var tok = await token(); if (!tok) { hint("Your session expired. Please log in again.", true); return; }
    st.busy = true; $("vGo").disabled = true; $("vCancel").hidden = false; $("vResult").hidden = true;
    try {
      hint("Recording " + st.voice.name + "… each sentence is checked and retaken if needed."); prog(2, "Preparing the voice…");
      var fd = new FormData();
      fd.append("voice", st.voice.id); fd.append("script", script); fd.append("mode", "script");
      fd.append("hd", st.hd ? "1" : "0"); fd.append("title", (st.ch ? st.ch.name : st.voice.name) + " · " + script.slice(0, 40));
      if (st.emoTouched) fd.append("emotion", $("vEmo").value);
      var a = await submit("/voice-over-jobs", fd, tok);
      var aj = await wait(a, function (j) { prog(st.out === "video" ? Math.min(25, (j.progress || 0) / 4) : j.progress, (j.stage || "Recording…")); });
      var audioUrl = absUrl(aj.result_url);
      var wavUrl = aj.wav_url ? absUrl(aj.wav_url) : (aj.meta && aj.meta.wav ? absUrl(aj.meta.wav) : null);
      if (st.out === "audio") { show({ audio: audioUrl, wav: wavUrl }); hint("Done. It's also saved in Audio Studio → Your audio.", false); return; }

      hint("Making " + st.ch.name + " talk… lip sync takes a few minutes.");
      prog(28, "Uploading the picture and voice…");
      var img = await (await fetch(absUrl(st.ch.url))).blob();
      var aud = await (await fetch(audioUrl)).blob();
      var lf = new FormData();
      lf.append("image", new File([img], V.norm(st.ch.name) + ".png", { type: img.type || "image/png" }));
      lf.append("audio", new File([aud], V.norm(st.voice.name) + ".mp3", { type: aud.type || "audio/mpeg" }));
      lf.append("prompt", ($("vScene").value || "").trim() || "The person talks naturally to the camera, expressive face, subtle head movement");
      var l = await submit("/lipsync-jobs", lf, await token());
      var lj = await wait(l, function (j) { prog(30 + (j.progress || 0) * 0.69, (j.stage || "Lip syncing…") + (j.eta_seconds > 0 ? " · ~" + fmt(j.eta_seconds) + " left" : "")); });
      show({ video: absUrl(lj.result_url), audio: audioUrl, wav: wavUrl });
      hint("Done. The video is in History → Videos and Lip syncs; the voice is in Audio Studio.");
    } catch (e) {
      hint(e.message || "Something went wrong.", true);
    } finally { st.busy = false; st.job = null; $("vGo").disabled = false; $("vCancel").hidden = true; $("vProg").hidden = true; }
  }
  async function submit(path, fd, tok) {
    var r;
    try { r = await fetch(RENDER() + path, { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd }); }
    catch (e) { throw new Error("Couldn't reach the render PC. It may be offline."); }
    var d = await r.json().catch(function () { return {}; });
    if (r.status === 423 || r.status === 403) throw new Error("The GPU is reserved for another user right now.");
    if (r.status === 409) throw new Error("The GPU is busy with another job. Try again shortly.");
    if (!r.ok) throw new Error(d.detail || ("The render PC said HTTP " + r.status));
    st.job = d.job_id || d.id; return st.job;
  }
  function wait(id, onTick) {
    st.fails = 0;
    return new Promise(function (ok, bad) {
      (function tick() {
        st.timer = setTimeout(async function () {
          if (st.job !== id) return bad(new Error("Cancelled."));
          try {
            var r = await fetch(RENDER() + "/jobs/" + id, { headers: { Authorization: "Bearer " + (await token()) } });
            if (r.status === 404) return bad(new Error("The render PC restarted and this job was lost. Please try again."));
            var j = await r.json(); st.fails = 0;
            if (j.status === "done") return ok(j);
            if (j.status === "error") return bad(new Error("It failed: " + (j.error || "unknown error")));
            if (j.status === "cancelled") return bad(new Error("Cancelled."));
            onTick(j); tick();
          } catch (e) { if (++st.fails > 6) return bad(new Error("Lost connection. It may still finish; check History.")); tick(); }
        }, 2500);
      })();
    });
  }
  $("vCancel").addEventListener("click", async function () {
    var id = st.job; if (!id) return; this.disabled = true;
    try { await fetch(RENDER() + "/jobs/" + id + "/cancel", { method: "POST", headers: { Authorization: "Bearer " + (await token()) } }); } catch (e) {}
    clearTimeout(st.timer); st.job = null; this.disabled = false;
  });
  function prog(p, l) { $("vProg").hidden = false; $("vProgFill").style.width = Math.max(2, Math.min(99, p || 0)) + "%"; $("vProgLabel").textContent = l || ""; }
  function show(r) {
    var box = $("vResult"); box.hidden = false;
    var name = V.norm((st.ch && st.ch.name) || (st.voice && st.voice.name) || "voice");
    box.innerHTML = (r.video ? '<video controls playsinline src="' + esc(r.video) + '"></video><a class="btn btn-primary btn-sm" href="' + esc(r.video) + '" download="' + name + '-talking.mp4">Download video</a>' : "") +
      (r.audio ? '<audio controls src="' + esc(r.audio) + '"></audio><a class="btn btn-secondary btn-sm" href="' + esc(r.audio) + '" download="' + name + '-voice.mp3">Download voice MP3</a>' : "") +
      (r.wav ? '<a class="btn btn-secondary btn-sm" href="' + esc(r.wav) + '" download="' + name + '-voice.wav">Download mastered WAV</a>' : "");
  }
})();
