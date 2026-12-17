// AI Resource Hub — Music styles: train your own ACE-Step 1.5 LoRA from your songs (Train LoRA page).
(function () {
  var RENDER = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("msPanel")) return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var st = { user: null, styles: [], cur: null, ready: true, poll: null, edit: null };
  var KEYS = ["", "C major", "C# major", "Db major", "D major", "Eb major", "E major", "F major", "F# major", "G major", "Ab major", "A major", "Bb major", "B major",
              "C minor", "C# minor", "D minor", "D# minor", "Eb minor", "E minor", "F minor", "F# minor", "G minor", "G# minor", "Ab minor", "A minor", "Bb minor", "B minor"];

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(s) { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
  function say(t, k) { var e = $("msStatus"); e.textContent = t || ""; e.className = "form-status" + (k ? " " + k : ""); }
  async function token() {
    var r = await client.auth.getSession(); var s = r.data.session;
    if (s && s.expires_at && s.expires_at - Date.now() / 1000 < 120) { try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) s = rr.data.session; } catch (e) {} }
    return s ? s.access_token : null;
  }
  async function api(method, path, fd) {
    var r = await fetch(RENDER() + path, { method: method, headers: { Authorization: "Bearer " + await token() }, body: fd || undefined });
    var d = {}; try { d = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
    return d;
  }
  function form(o) { var fd = new FormData(); Object.keys(o).forEach(function (k) { if (o[k] != null) fd.append(k, o[k]); }); return fd; }

  (async function () {
    var s = await client.auth.getSession(); st.user = s.data.session ? s.data.session.user : null;
    $("msPanel").hidden = !st.user;
    if (st.user) load();
  })();

  async function load(keep) {
    try {
      var d = await api("GET", "/music-styles");
      st.styles = d.styles || []; st.ready = d.ready !== false;
      if (!keep || !st.styles.some(function (x) { return st.cur && x.id === st.cur.id; })) st.cur = st.styles[0] || null;
      else st.cur = st.styles.filter(function (x) { return x.id === st.cur.id; })[0];
      paint();
      var tr = st.cur && st.cur.training;
      if (tr && tr.job_id) follow(tr.job_id);
    } catch (e) { $("msList").innerHTML = '<p class="as-empty">Couldn\u2019t reach the GPU: ' + esc(e.message) + "</p>"; }
  }

  function paint() {
    $("msNotReady").hidden = st.ready;
    $("msList").innerHTML = st.styles.length ? st.styles.map(function (s) {
      var done = s.versions.filter(function (v) { return v.status === "done"; });
      return '<button type="button" class="ms-chip' + (st.cur && st.cur.id === s.id ? " is-on" : "") + '" data-sid="' + s.id + '"><b>' + esc(s.name) + "</b><small>" +
        s.songs.length + " song" + (s.songs.length === 1 ? "" : "s") + " · " + (done.length ? "v" + done[done.length - 1].v : "not trained yet") + (s.training ? " · training" : "") + "</small></button>";
    }).join("") : '<p class="as-empty">No music styles yet. Name your first one below.</p>';
    var c = st.cur; $("msStyle").hidden = !c;
    if (!c) return;
    $("msStyleName").textContent = c.name;
    $("msTag").textContent = c.tag || "";
    var total = c.songs.reduce(function (a, s) { return a + (s.seconds || 0); }, 0);
    $("msSongCount").textContent = c.songs.length + " song" + (c.songs.length === 1 ? "" : "s") + (total ? " · " + fmt(total) + " of music" : "") +
      (c.songs.length < 8 ? " · 8 or more works best" : "");
    $("msSongs").innerHTML = c.songs.length ? c.songs.map(function (s) {
      var lyr = s.instrumental ? "Instrumental" : (s.lyrics ? s.lyrics.split("\n").filter(Boolean).length + " lyric lines" : "No lyrics yet");
      return '<div class="ms-song" data-song="' + s.id + '"><span class="ms-song-t"><b>' + esc(s.title) + "</b><small>" + (s.seconds ? fmt(s.seconds) + " · " : "") +
        '<span class="' + (s.lyrics || s.instrumental ? "" : "ms-warn") + '">' + lyr + "</span>" + (s.bpm ? " · " + s.bpm + " BPM" : "") + (s.keyscale ? " · " + esc(s.keyscale) : "") +
        (s.trained ? ' · <span class="ms-ok">in the latest version</span>' : ' · <span class="ms-fresh">not trained yet</span>') + "</small></span>" +
        '<button type="button" class="btn btn-secondary btn-small" data-act="edit">Lyrics &amp; details</button>' +
        '<button type="button" class="ms-x" data-act="del" title="Remove this song" aria-label="Remove ' + esc(s.title) + '">\u2715</button></div>';
    }).join("") : '<p class="as-empty">Add your songs: finished mixes of your own music, with vocals if you want the style to sing like you.</p>';
    var done = c.versions.filter(function (v) { return v.status === "done"; });
    $("msMode").innerHTML = '<option value="fresh">Train a new version on all ' + c.songs.length + " songs</option>" +
      (done.length ? '<option value="continue">Continue from v' + done[done.length - 1].v + " (quicker, for a few new songs)</option>" : "");
    var tr = c.training;
    $("msTrain").disabled = !!tr || c.songs.length < 2 || !st.ready;
    $("msTrain").textContent = tr ? "Training\u2026" : "Train v" + ((c.versions.length ? Math.max.apply(null, c.versions.map(function (v) { return v.v; })) : 0) + 1);
    $("msCancel").hidden = !tr;
    $("msTrainEst").textContent = estimate(c);
    $("msVersions").innerHTML = c.versions.length ? c.versions.slice().reverse().map(function (v) {
      return '<div class="ms-ver"><b>v' + v.v + "</b><span>" + v.songs + " songs · " + v.epochs + " epochs · " + new Date(v.created * 1000).toLocaleDateString() +
        (v.mode === "continue" ? " · continued" : "") + "</span>" +
        (v.status === "done" ? '<a class="btn btn-primary btn-small" href="audio-studio.html?style=' + encodeURIComponent(c.id + ":" + v.v) + '">Make a song with v' + v.v + " \u2192</a>"
          : '<span class="ms-err">' + esc(v.error || "Failed") + "</span>") + "</div>";
    }).join("") : '<p class="as-empty">No versions yet. Train one when your songs are in.</p>';
  }
  function estimate(c) {
    var mins = c.songs.reduce(function (a, s) { return a + (s.seconds || 180); }, 0) / 60;
    var ep = +$("msEpochs").value || 100, cont = $("msMode").value === "continue";
    var hours = (mins / 30) * (ep / 100) * 1.2 + 0.15;      // rough: ~30 min of music x 100 epochs ≈ 1.2 h on the 3090
    if (cont) hours = hours * 0.6;
    return "About " + (hours < 1 ? Math.max(10, Math.round(hours * 60 / 5) * 5) + " minutes" : (Math.round(hours * 2) / 2) + " hours") +
      " on the GPU. Site renders wait while it trains, so overnight is best.";
  }

  // ---------- styles
  $("msList").addEventListener("click", function (e) { var b = e.target.closest("[data-sid]"); if (!b) return; st.cur = st.styles.filter(function (x) { return x.id === b.getAttribute("data-sid"); })[0]; paint(); });
  $("msCreate").addEventListener("click", async function () {
    var n = $("msNewName").value.trim(); if (!n) { $("msNewName").focus(); return; }
    try { var s = await api("POST", "/music-styles", form({ name: n })); $("msNewName").value = ""; st.cur = s; await load(true); st.cur = st.styles.filter(function (x) { return x.id === s.id; })[0]; paint(); say("Style created. Now add your songs.", "success"); }
    catch (e) { say(e.message, "error"); }
  });
  $("msRename").addEventListener("click", async function () {
    var n = window.prompt("New name for this style:", st.cur.name); if (!n || !n.trim()) return;
    try { await api("PATCH", "/music-styles/" + st.cur.id, form({ name: n.trim() })); load(true); } catch (e) { say(e.message, "error"); }
  });
  $("msDelete").addEventListener("click", async function () {
    var ok = window.VT && VT.confirm ? await VT.confirm({ title: "Delete \u201c" + st.cur.name + "\u201d?", text: "Its songs on the GPU and every trained version are deleted. Songs you already made with it stay.", ok: "Delete style" })
      : window.confirm("Delete this style and all its versions?");
    if (!ok) return;
    try { await api("DELETE", "/music-styles/" + st.cur.id); st.cur = null; load(); } catch (e) { say(e.message, "error"); }
  });

  // ---------- songs
  $("msAdd").addEventListener("click", function () { $("msFiles").click(); });
  $("msFiles").addEventListener("change", async function () {
    var files = Array.prototype.slice.call(this.files); this.value = "";
    for (var i = 0; i < files.length; i++) {
      say("Uploading " + (i + 1) + " of " + files.length + ": " + files[i].name + "\u2026");
      try { await api("POST", "/music-styles/" + st.cur.id + "/songs", form({ file: files[i], title: files[i].name.replace(/\.[^.]+$/, "") })); }
      catch (e) { say(files[i].name + ": " + e.message, "error"); return; }
    }
    await load(true);
    say(files.length + " song" + (files.length === 1 ? "" : "s") + " added. Open \u201cLyrics & details\u201d on each one and paste the lyrics.", "success");
  });
  $("msSongs").addEventListener("click", async function (e) {
    var row = e.target.closest("[data-song]"), b = e.target.closest("[data-act]"); if (!row || !b) return;
    var id = row.getAttribute("data-song"), s = st.cur.songs.filter(function (x) { return x.id === id; })[0];
    if (b.getAttribute("data-act") === "del") {
      if (!window.confirm("Remove \u201c" + s.title + "\u201d from this style? Versions already trained keep what they learned.")) return;
      try { await api("DELETE", "/music-styles/" + st.cur.id + "/songs/" + id); load(true); } catch (er) { say(er.message, "error"); }
    } else openEdit(s);
  });

  $("msEdKey").innerHTML = KEYS.map(function (k) { return '<option value="' + k + '">' + (k || "\u2014 not set \u2014") + "</option>"; }).join("");
  function openEdit(s) {
    st.edit = s;
    $("msEdTitle").value = s.title || ""; $("msEdLyrics").value = s.lyrics || ""; $("msEdCaption").value = s.caption || "";
    $("msEdBpm").value = s.bpm || ""; $("msEdKey").value = s.keyscale || ""; $("msEdTime").value = s.timesig || "4";
    $("msEdInst").checked = !!s.instrumental;
    $("msEdAudio").src = RENDER() + "/music-styles/" + st.cur.id + "/songs/" + s.id + "/audio";
    token().then(function (t) { $("msEdAudio").src = RENDER() + "/music-styles/" + st.cur.id + "/songs/" + s.id + "/audio?t=" + encodeURIComponent(t); });
    $("msEdit").showModal();
  }
  $("msEdCancel").addEventListener("click", function () { $("msEdAudio").pause(); $("msEdit").close(); });
  $("msEdSave").addEventListener("click", async function () {
    var s = st.edit;
    try {
      await api("PATCH", "/music-styles/" + st.cur.id + "/songs/" + s.id, form({
        title: $("msEdTitle").value, lyrics: $("msEdLyrics").value, caption: $("msEdCaption").value, bpm: $("msEdBpm").value,
        keyscale: $("msEdKey").value, timesig: $("msEdTime").value, instrumental: $("msEdInst").checked ? "1" : "0" }));
      $("msEdAudio").pause(); $("msEdit").close(); load(true); say("Saved.", "success");
    } catch (e) { say(e.message, "error"); }
  });

  // ---------- training
  ["msEpochs", "msMode"].forEach(function (id) { $(id).addEventListener("change", function () { if (st.cur) $("msTrainEst").textContent = estimate(st.cur); }); });
  $("msTrain").addEventListener("click", async function () {
    var c = st.cur, missing = c.songs.filter(function (s) { return !s.lyrics && !s.instrumental; }).length;
    if (missing && !window.confirm(missing + " song" + (missing === 1 ? " has" : "s have") + " no lyrics. Lyrics help the style sing clearly. Train anyway? (Songs without lyrics are learned as instrumentals.)")) return;
    try {
      var d = await api("POST", "/music-styles/" + c.id + "/train", form({ epochs: $("msEpochs").value, mode: $("msMode").value }));
      say("Training v" + d.version + " is queued on the GPU.", "success"); await load(true); follow(d.job_id);
    } catch (e) { say(e.message, "error"); }
  });
  $("msCancel").addEventListener("click", async function () {
    var tr = st.cur && st.cur.training; if (!tr) return;
    if (!window.confirm("Stop this training? Nothing is saved from it.")) return;
    try { await api("POST", "/jobs/" + tr.job_id + "/cancel"); say("Stopping\u2026"); } catch (e) { say(e.message, "error"); }
  });
  function follow(jobId) {
    clearTimeout(st.poll);
    (async function tick() {
      try {
        var j = await api("GET", "/jobs/" + jobId);
        $("msProg").hidden = false; $("msProgBar").style.width = (j.progress || 0) + "%";
        $("msProgText").textContent = (j.stage || j.status) + (j.eta_seconds ? " · about " + Math.max(1, Math.round(j.eta_seconds / 60)) + " min left" : "");
        if (j.status === "done" || j.status === "error" || j.status === "cancelled") {
          $("msProg").hidden = true;
          say(j.status === "done" ? "Your new version is ready. Try it in the Audio Studio." : (j.error || "Training stopped."), j.status === "done" ? "success" : "error");
          load(true); return;
        }
      } catch (e) { if (/404/.test(e.message) || /No such job/.test(e.message)) { $("msProg").hidden = true; load(true); return; } }
      st.poll = setTimeout(tick, 5000);
    })();
  }
})();
