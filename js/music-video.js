// AI Resource Hub — Music Video Creator.
// A saved vocal track (Vocal Splitter) -> scenes (one per piece) -> who sings each word, who's in each scene,
// where it happens (a place found on OpenStreetMap + a free Wikimedia photo, or your own photo), a master look and a
// prompt per scene -> the render service makes each scene's first frame, lip syncs it (duets included) and cuts the
// final video over the full song.
(function () {
  if (!window.supabase || typeof SUPABASE_URL === "undefined" || !window.VT) return;
  var VT = window.VT, $ = function (id) { return document.getElementById(id); };
  var gate = $("mvGate"), form = $("mvForm"); if (!gate || !form) return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var user = null, tracks = [], chars = [], mvs = [], mv = null, track = null;
  var buf = null, an = null, peaks = null, hp = null, saveT = null, lyrT = null, pollT = null, rowPollT = null;
  // ---- playback: the dry or wet vocal + the instrumental, each with its own level (the lip sync always uses the dry vocal)
  var bufWet = null, bufInst = null, instOpen = false;
  var mixSet = { vox: "dry", voxMute: false, instMute: false, voxVol: 1, instVol: 0.85 };
  try { Object.assign(mixSet, JSON.parse(localStorage.getItem("airh-mv-mix") || "{}")); } catch (e) {}
  function Mixer() {
    var nodes = [], t0 = 0, from = 0, to = 0, endT = null, self = this;
    this.playing = false; this.onend = null;
    this.play = function (_b, a, b) {
      self.stop(true); if (!buf) return;
      var c = VT.ctx(); if (c.state === "suspended") c.resume();
      from = Math.max(0, a || 0); to = b != null ? Math.min(buf.duration, b) : buf.duration;
      var len = Math.max(0.01, to - from), when = c.currentTime + 0.03;
      var vb = mixSet.vox === "wet" && bufWet ? bufWet : buf;
      function lane(bf, offset, vol, mute) {
        if (!bf || mute) return;
        var g = c.createGain(); g.gain.value = vol; g.connect(c.destination);
        var n = c.createBufferSource(); n.buffer = bf; n.connect(g);
        var pos = from + offset, delay = 0, dur = len;
        if (pos < 0) { delay = -pos; dur -= delay; pos = 0; }
        if (dur <= 0 || pos >= bf.duration) return;
        n.start(when + delay, pos, dur); nodes.push(n);
      }
      lane(vb, 0, mixSet.voxVol, mixSet.voxMute);
      lane(bufInst, (track && track.inst_offset) || 0, mixSet.instVol, mixSet.instMute);
      t0 = when; self.playing = true;
      endT = setTimeout(function () { if (self.playing) { self.stop(true); if (self.onend) self.onend(); } }, (len + 0.05) * 1000);
    };
    this.stop = function (quiet) {
      clearTimeout(endT); nodes.forEach(function (n) { try { n.stop(); } catch (e) {} }); nodes = [];
      var was = self.playing; self.playing = false; if (!quiet && was && self.onend) self.onend();
    };
    this.position = function () { return self.playing ? Math.min(to, from + Math.max(0, VT.ctx().currentTime - t0)) : null; };
  }
  var player = new Mixer();
  var SP = ["", "A", "B", "AB"], SPN = { A: "Artist A", B: "Artist B", AB: "Both" };
  var SHOTS = { performance: "Performance (lip sync)", closeup: "Close-up (lip sync)", wide: "Wide shot (lip sync)", broll: "B-roll (no lip sync)" };
  var SPEEDS = [["superslow", "Super slow"], ["slow", "Slow"], ["medium", "Medium"], ["fast", "Fast"]];
  function opts(list, val) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (String(val) === String(o[0]) ? " selected" : "") + ">" + o[1] + "</option>"; }).join(""); }
  var LEGACY_CAM = { push: { trick: "push" }, pull: { trick: "pull" }, handheld: { trick: "handheld" }, pan: { glide: "right", glide_speed: "slow" } };
  function camHtml(s) {
    var c = s.cam || LEGACY_CAM[s.camera] || {}, on = function (k) { return c[k] && c[k] !== "none"; };
    var post = on("glide") || on("zoom") || on("rotate") || (on("trick") && !/^orbit/.test(c.trick));
    return '<div class="mv-cam"><span class="vs-label">Camera move</span><div class="mv-cam-grid">' +
      '<label>Glide <span><select data-cam="glide">' + opts([["none", "None"], ["down", "Top → bottom"], ["up", "Bottom → top"], ["right", "Left → right"], ["left", "Right → left"]], c.glide || "none") + "</select>" +
      (on("glide") ? '<select data-cam="glide_speed">' + opts(SPEEDS, c.glide_speed || "slow") + "</select>" : "") + "</span></label>" +
      '<label>Zoom <span><select data-cam="zoom">' + opts([["none", "None"], ["in", "Zoom in"], ["out", "Zoom out"]], c.zoom || "none") + "</select>" +
      (on("zoom") ? '<select data-cam="zoom_speed">' + opts(SPEEDS, c.zoom_speed || "slow") + "</select>" : "") + "</span></label>" +
      '<label>Rotate <span><select data-cam="rotate">' + opts([["none", "None"], ["left", "Left"], ["right", "Right"]], c.rotate || "none") + "</select>" +
      (on("rotate") ? '<select data-cam="degrees">' + opts([[15, "15°"], [45, "45°"], [90, "90°"], [180, "180°"], [360, "360°"]], c.degrees || 45) + "</select>" +
        '<select data-cam="rotate_speed">' + opts(SPEEDS, c.rotate_speed || "slow") + "</select>" : "") + "</span></label>" +
      '<label>Effect <span><select data-cam="trick">' + opts([["none", "None"], ["push", "Push-in"], ["pull", "Pull-out"], ["crane", "Crane-up reveal"], ["whip", "Whip pan"], ["crash", "Crash zoom"], ["handheld", "Handheld"], ["dolly", "Dolly zoom (vertigo)"], ["orbit_left", "Orbit left (AI)"], ["orbit_right", "Orbit right (AI)"]], c.trick || "none") + "</select></span></label>" +
      '</div><small class="mv-cam-note">' + (post ? "Done exactly on the finished clip, so the move is smooth and at the speed you pick." : /^orbit/.test(c.trick || "") ? "An orbit needs new angles, so the video model makes it — results vary." : "No move: the camera stays still (the video model is told to hold it).") +
      (on("glide") && on("zoom") ? " Moves combine." : "") + "</small></div>";
  }
  var VIEWS = [["", "Auto (fits the shot)"], ["eye", "Eye level, right in front (5 ft)"], ["low", "Low angle, from the ground looking up"], ["high", "High angle, a little above looking down (10 ft)"],
    ["drone", "Drone, music-video height (30 ft)"], ["drone_high", "High drone, far and wide (200 ft)"], ["custom", "Custom height…"]];
  function viewFt(v) { return v.pos === "custom" ? Math.max(1, Math.min(400, +v.ft || 30)) : { eye: 5, low: 1, high: 10, drone: 30, drone_high: 200 }[v.pos] || 0; }
  function viewHtml(s) {
    var v = s.view || {}, ft = viewFt(v), lip = (s.shot || "performance") !== "broll", note;
    if (!v.pos) note = "The camera height follows the shot type.";
    else if (v.pos === "low") note = "Camera near the ground looking up: makes people look tall and powerful.";
    else if (ft <= 7) note = "Straight on, at the person's eye level.";
    else if (ft <= 15) note = "Slightly above, looking down a little, like a crane or jib.";
    else if (ft <= 60) note = "Drone view looking down at about 45°: people and the place around them both show." + (lip ? " Faces get small, so the lip sync is harder to see." : "");
    else note = "High aerial view: people become small figures in a wide view of the place (good with Orbit for a drone circle)." + (lip ? " Lip sync won't be visible from up here; B-roll fits better." : "");
    if (ft > 150) note += " Above about 150 ft people are tiny; 400 ft is the legal drone limit in the US, so that's the most you can type.";
    return '<div class="mv-campos"><label>Camera position <select data-view="pos">' + opts(VIEWS, v.pos || "") + "</select></label>" +
      (v.pos === "custom" ? '<label>Height <input type="number" data-view="ft" min="1" max="400" step="1" value="' + ft + '" style="width:80px" /> ft <small>(' + Math.round(ft * 0.3048) + " m)</small></label>" : "") +
      '<small class="mv-cam-note">' + note + "</small></div>";
  }
  var CAMS = { auto: "Auto", locked: "Locked (no move)", push: "Slow push-in", pull: "Slow pull-out", pan: "Slow pan", handheld: "Handheld" };
  var ENGINES = { auto: "Auto", infinitetalk: "InfiniteTalk", s2v: "Wan 2.2 S2V", ltx: "LTX-2.5" };
  var qs = new URLSearchParams(location.search);

  window.addEventListener("storage", function (e) { if (e.key === CLIP_KEY) updatePasteButtons(); });
  init();
  async function init() {
    var s = await client.auth.getSession(); user = s.data.session ? s.data.session.user : null;
    if (!user) { gate.innerHTML = 'Log in to make music videos. <a href="auth.html">Log in</a>'; gate.style.display = ""; gate.classList.add("show"); return; }
    gate.style.display = "none"; form.style.display = "";
    wire();
    await Promise.all([loadChars(), loadTracks(), loadMVs(), loadStyles()]);
    var id = qs.get("id"), tid = qs.get("track");
    if (id) openMV(id);
    else if (tid) {
      var ex = mvs.filter(function (m) { return m.track_id === tid; })[0];
      if (ex) openMV(ex.id, +qs.get("scene"));
      else {
        showNew(true); $("mvNewTrack").value = tid; var t = trackById(tid);
        if (t) $("mvNewTitle").value = t.title.replace(/\s*\((dry|acapella)\)\s*$/i, "") + (qs.get("kind") === "narration" ? " (narration)" : "");
        if (qs.get("kind") === "narration") status("Narration video: every scene starts as B-roll (pictures over the voice, no lip sync). You can switch any scene to a lip-sync shot later.", "success");
      }
    }
  }
  async function token() {
    var r = await client.auth.getSession(), sess = r.data.session;
    if (sess && sess.expires_at && sess.expires_at - Date.now() / 1000 < 120) { try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) sess = rr.data.session; } catch (e) {} }
    return sess ? sess.access_token : null;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function trackById(id) { return tracks.filter(function (t) { return t.id === id; })[0]; }
  function status(m, k) { var el = $("mvStatus"); el.textContent = m || ""; el.className = "form-status" + (k ? " " + k : ""); }

  // ------------------------------------------------------------- data
  async function loadChars() {
    try {
      var r = await fetch(VT.base() + "/my-characters", { headers: { Authorization: "Bearer " + await token() } });
      chars = ((await r.json()).characters || []).filter(function (c) { return c.handle; });
    } catch (e) { chars = []; }
  }
  // ------------------------------------------------------------- dance styles (table dance_styles: built-in rows have user_id null)
  var styles = [], STYLE_KEYS = ["name", "tagline", "footwork", "torso", "arms", "head", "rhythm", "sequence", "avoid", "ref_video_url"];
  async function loadStyles() {
    var r = await client.from("dance_styles").select("*").order("sort").order("name");
    styles = r.data || [];
  }
  function styleById(id) { return styles.find(function (x) { return x.id === id; }) || null; }
  function snapStyle(st) { var o = {}; STYLE_KEYS.forEach(function (k) { if (st[k]) o[k] = st[k]; }); return o; }
  var FACING = { "": "Facing: auto", camera: "Facing the camera", three_quarter: "Three-quarter turn", back: "Back turned, looking over shoulder" };
  function newCid() { return "c" + Math.random().toString(36).slice(2, 9); }
  function castName2(m) { var c = (chars || []).find(function (x) { return x.handle === m.handle; }); return m.handle === "__orig" ? (m.desc || "Original person").slice(0, 24) : (c ? "@" + c.handle : "someone"); }
  function styleOptions(sel) {
    var mine = styles.filter(function (x) { return x.user_id; }), built = styles.filter(function (x) { return !x.user_id; });
    function o(x) { return '<option value="' + x.id + '"' + (sel === x.id ? " selected" : "") + ">" + esc(x.name) + "</option>"; }
    return '<option value="">Style: default moves</option>' + '<optgroup label="Styles">' + built.map(o).join("") + "</optgroup>" +
      (mine.length ? '<optgroup label="My styles">' + mine.map(o).join("") + "</optgroup>" : "") + '<option value="__manage">＋ Add / edit styles…</option>';
  }
  function danceRow(s, m, j) {
    var lead = m.sync ? (s.cast || []).find(function (x) { return x.cid === m.sync; }) : null;
    var others = (s.cast || []).filter(function (x, k) { return k !== j && x.role !== "artist" && x.cid && x.sync !== m.cid; });
    var syncSel = m.role === "artist" ? "" : '<select data-cf="sync" title="Dance in unison with another dancer: they lead, this one copies them">' +
      '<option value="">Own moves</option>' + others.map(function (x) { return '<option value="' + x.cid + '"' + (m.sync === x.cid ? " selected" : "") + ">In unison with " + esc(castName2(x)) + " (they lead)</option>"; }).join("") + "</select>";
    var followers = (s.cast || []).filter(function (x) { return x.sync === m.cid; });
    return '<div class="mv-dance">' +
      (lead ? '<span class="mv-dance-note">Copies ' + esc(castName2(lead)) + "’s style and moves</span>"
        : '<select data-cf="style" title="Dance style">' + styleOptions(m.style || "") + "</select>" +
          '<select data-cf="facing" title="Which way they face">' + Object.keys(FACING).map(function (k) { return '<option value="' + k + '"' + ((m.facing || "") === k ? " selected" : "") + ">" + FACING[k] + "</option>"; }).join("") + "</select>") +
      syncSel + (followers.length ? '<span class="mv-dance-note">Leads ' + followers.map(function (x) { return esc(castName2(x)); }).join(", ") + " in unison</span>" : "") + "</div>";
  }
  function refreshDanceSnapshots() {
    (mv && mv.scenes || []).forEach(function (s) {
      (s.cast || []).forEach(function (m) {
        if (!m.cid) m.cid = newCid();
        if (m.style) { var st = styleById(m.style); if (st) m.dance = snapStyle(st); }
        else delete m.dance;
      });
    });
  }
  function openStyles(editId) {
    var dlg = $("mvStyleDlg");
    function list() {
      return styles.map(function (x) {
        return '<div class="mv-sty-item"><b>' + esc(x.name) + '</b> <small>' + esc(x.tagline || "") + "</small>" +
          (x.user_id ? '<button type="button" class="btn btn-secondary btn-small" data-sty-edit="' + x.id + '">Edit</button><button type="button" class="btn btn-secondary btn-small" data-sty-del="' + x.id + '">Delete</button>'
            : '<button type="button" class="btn btn-secondary btn-small" data-sty-dup="' + x.id + '">Copy &amp; edit</button>') + "</div>";
      }).join("");
    }
    function form(st) {
      var F = [["name", "Name", "e.g. Pantsula footwork"], ["tagline", "Feel (3–4 words)", "e.g. Sharp • quick • township"], ["footwork", "Footwork", "steps, weight shifts, hops, kicks"],
        ["torso", "Hips & torso", "isolations, rolls, sway, bounce"], ["arms", "Arms & hands", "gesture pathways, wrist action, hand shapes"], ["head", "Head & face", "eye-line, head moves, expression"],
        ["rhythm", "Rhythm & energy", "e.g. slow and fluid / bouncy and upbeat"], ["sequence", "Short phrase (6–8 counts)", "start → transition → accent → finish"], ["avoid", "Avoid", "only likely mistakes, e.g. no deep squat"],
        ["ref_video_url", "Reference clip link (optional)", "a video of this style, for exact moves later"]];
      return '<input type="hidden" id="mvStyId" value="' + esc(st.id || "") + '" />' + F.map(function (f) {
        var big = ["footwork", "torso", "arms", "sequence"].indexOf(f[0]) >= 0;
        return '<label class="mv-sty-f">' + f[1] + (big ? '<textarea rows="2" data-sty="' + f[0] + '" placeholder="' + esc(f[2]) + '">' + esc(st[f[0]] || "") + "</textarea>"
          : '<input type="text" data-sty="' + f[0] + '" placeholder="' + esc(f[2]) + '" value="' + esc(st[f[0]] || "") + '" />') + "</label>";
      }).join("") + '<div class="output-actions"><button type="button" class="btn btn-primary btn-small" id="mvStySave">Save style</button><button type="button" class="btn btn-secondary btn-small" id="mvStyBack">Back to the list</button></div>';
    }
    function show(st) { $("mvStyBody").innerHTML = st ? form(st) : '<div class="output-actions"><button type="button" class="btn btn-primary btn-small" id="mvStyNew">＋ New style</button></div>' + list(); }
    show(editId ? (styleById(editId) || {}) : null);
    dlg.onclick = async function (e) {
      var t = e.target;
      if (t.id === "mvStyClose" || t === dlg) { dlg.close(); return; }
      if (t.id === "mvStyNew") show({});
      else if (t.id === "mvStyBack") show(null);
      else if (t.getAttribute("data-sty-edit")) show(styleById(t.getAttribute("data-sty-edit")));
      else if (t.getAttribute("data-sty-dup")) { var b = Object.assign({}, styleById(t.getAttribute("data-sty-dup"))); delete b.id; b.name = b.name + " (my version)"; show(b); }
      else if (t.getAttribute("data-sty-del")) {
        if (!confirm("Delete this style? Scenes that use it keep their copy of it.")) return;
        await client.from("dance_styles").delete().eq("id", t.getAttribute("data-sty-del")); await loadStyles(); show(null);
      } else if (t.id === "mvStySave") {
        var row = {}; Array.prototype.forEach.call(dlg.querySelectorAll("[data-sty]"), function (el) { row[el.getAttribute("data-sty")] = el.value.trim(); });
        if (!row.name) { alert("Give the style a name."); return; }
        var id = $("mvStyId").value, u = (await client.auth.getUser()).data.user;
        row.updated_at = new Date().toISOString();
        var r = id ? await client.from("dance_styles").update(row).eq("id", id) : await client.from("dance_styles").insert(Object.assign({ user_id: u.id, sort: 500 }, row));
        if (r.error) { alert("Couldn’t save: " + r.error.message); return; }
        await loadStyles(); refreshDanceSnapshots(); save(); show(null); renderScenes();
      }
    };
    if (!dlg.open) dlg.showModal();
  }

  var refT = 0;
  async function refreshTrackNames() {
    if (Date.now() - refT < 3000) return; refT = Date.now();
    var sel = $("mvNewTrack").value; await loadTracks(); if (sel) $("mvNewTrack").value = sel;
    if (track) { var t = trackById(track.id); if (t && t.title !== track.title) { track.title = t.title; $("mvTrackLink").textContent = "Track: " + t.title + " →"; } }
    renderList();
  }
  async function loadTracks() { try { tracks = await VT.list(client, true); } catch (e) { tracks = []; } fillTrackSelect(); }
  async function loadMVs() {
    var r = await client.from("music_videos").select("id,title,track_id,status,final_url,updated_at").order("updated_at", { ascending: false });
    mvs = r.data || []; renderList();
  }
  function fillTrackSelect() {
    $("mvNewTrack").innerHTML = tracks.length ? tracks.map(function (t) {
      return '<option value="' + t.id + '">' + esc(t.title) + " · " + VT.fmt(t.duration, 0) + ((t.splits || []).length ? " · " + t.splits.length + " pieces" : "") + "</option>";
    }).join("") : '<option value="">No tracks yet — make one in Vocal Splitter</option>';
  }
  function renderList() {
    var el = $("mvList");
    el.innerHTML = mvs.length ? mvs.map(function (m) {
      var t = trackById(m.track_id);
      return '<div class="vt-li"><button type="button" class="vt-li-x" data-delmv="' + m.id + '" title="Delete this music video" aria-label="Delete ' + esc(m.title) + '">✕</button>' +
        '<button type="button" class="mv-ren mv-li-ren" data-renmv="' + m.id + '" title="Rename" aria-label="Rename ' + esc(m.title) + '">' + PEN + '</button>' +
        '<button type="button" class="vsp-track' + (mv && mv.id === m.id ? " is-on" : "") + '" data-id="' + m.id + '"><span class="vsp-track-name">' + esc(m.title) + '</span>' +
        '<span class="vsp-track-meta"><span class="vsp-chip m-' + (m.status === "done" ? "dry" : m.status === "rendering" ? "processing" : m.status === "error" ? "error" : "raw") + '">' +
        ({ draft: "Draft", rendering: "Rendering…", done: "Done", error: "Error" }[m.status] || m.status) + '</span>' + (t ? esc(t.title) : "") + '</span></button></div>';
    }).join("") : '<p class="frame-res">No music videos yet.</p>';
  }

  // ------------------------------------------------------------- rename (pencil in the list and next to the title)
  var PEN = "<svg width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 20h9\"/><path d=\"M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z\"/></svg>";
  function setTitle(id, v) {
    var m = mvs.filter(function (x) { return x.id === id; })[0]; if (m) m.title = v;
    if (mv && mv.id === id) { mv.title = v; $("mvTitle").value = v; $("mvHeadTitle").textContent = v; save(); }
    else client.from("music_videos").update({ title: v }).eq("id", id).then(function (r) { if (r.error) alert("Couldn\u2019t rename it: " + r.error.message); });
    renderList();
  }
  function startRename(id, el) {
    if (!el) return;
    var li = el.closest(".vt-li"), host = li || el;          // in the list the name sits in a button, so float the box over it
    if (host.querySelector(".mv-ren-in")) return;
    var old = el.textContent, inp = document.createElement("input"), done = false;
    inp.type = "text"; inp.value = old; inp.maxLength = 120; inp.className = "mv-ren-in" + (li ? " mv-ren-float" : "");
    if (li) host.appendChild(inp); else { el.textContent = ""; el.appendChild(inp); }
    inp.focus(); inp.select();
    function finish(ok) {
      if (done) return; done = true;
      var v = inp.value.trim();
      if (li) inp.remove(); else el.textContent = old;
      if (!ok || !v || v === old) return;
      el.textContent = v; setTitle(id, v);
    }
    inp.addEventListener("click", function (e) { e.stopPropagation(); });
    inp.addEventListener("keydown", function (e) { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
    inp.addEventListener("blur", function () { finish(true); });
  }

  // delete a music video project (asks first); the vocal track it was made from stays
  async function deleteMV(id) {
    var m = mvs.filter(function (x) { return x.id === id; })[0] || (mv && mv.id === id ? mv : null); if (!m) return;
    var ok = await VT.confirm({ title: "Delete “" + (m.title || "this music video") + "”?",
      text: "The project, its scenes and its takes list are deleted. The vocal track stays in Vocal Splitter, and scene clips you rendered stay in My lip syncs.", ok: "Delete music video" });
    if (!ok) return;
    if (mv && mv.id === id) { try { player.stop(true); } catch (e) {} }
    var r = await client.from("music_videos").delete().eq("id", id);
    if (r.error) { status("Couldn’t delete it: " + r.error.message, "error"); return; }
    if (mv && mv.id === id) { mv = null; $("mvView").hidden = true; $("mvSettings").hidden = true; $("mvEmpty").hidden = false; history.replaceState(null, "", "music-video.html"); }
    status("Deleted “" + (m.title || "music video") + "”.", "success"); loadMVs();
  }

  // ------------------------------------------------------------- new / open
  function showNew(on) { $("mvNewBox").hidden = !on; }
  async function createMV() {
    var tid = $("mvNewTrack").value, t = trackById(tid);
    if (!t) { status("Pick a vocal track first (make one in Vocal Splitter).", "error"); return; }
    var fmt = (document.querySelector('input[name="mvNewFormat"]:checked') || {}).value || "portrait";
    var row = { user_id: user.id, track_id: tid, title: ($("mvNewTitle").value || t.title).trim().slice(0, 120), format: fmt,
                engine: "infinitetalk", scenes: scenesFromTrack(t).map(function (s) { if (qs.get("kind") === "narration") s.shot = "broll"; return s; }), artists: [{ key: "A", handle: "", name: "", desc: "" }] };
    var r = await client.from("music_videos").insert(row).select().single();
    if (r.error) { status("Couldn’t create it: " + r.error.message, "error"); return; }
    showNew(false); await loadMVs(); openMV(r.data.id, +qs.get("scene"));
  }
  // ------------------------------------------------------------- auto-split into scenes of at most N seconds
  function splitLen() { var v = +((mv && mv.output || {}).split_len); return v >= 3 && v <= 60 ? v : 10; }
  function sceneTouched(s) { return !!(s.prompt || s.frame_url || s.label || (s.cast && s.cast.length) || (s.location && s.location.mode && s.location.mode !== "none")); }
  function autoSplitFresh() {   // a project nobody has worked on yet gets split to the scene length on its own
    if (!mv || !buf || !mv.scenes.length || Object.keys(mv.renders || {}).length || mv.scenes.some(sceneTouched)) return;
    var L = splitLen(); if (!mv.scenes.some(function (s) { return s.end - s.start > L + 0.3; })) return;
    autoSplit(L, true);
  }
  function autoSplit(L, quiet) {
    if (!buf) { status("The audio is still loading.", ""); return; }
    if (!an) an = VT.envelope(buf, 0.02);
    var bounds = VT.smartSplit(an, buf.duration, L, track && track.lyrics ? track.lyrics.words : null);
    var segs = VT.segmentsFrom(bounds, buf.duration), old = mv.scenes;
    tlPush();
    mv.scenes = segs.map(function (n) {
      var o = old.filter(function (x) { return Math.abs(x.start - n.start) < 0.05; })[0];
      return o ? Object.assign({}, o, { start: n.start, end: n.end }) : { id: newId(), start: n.start, end: n.end, label: "", prompt: "", shot: "performance", engine: "auto", who: null, location: { mode: "none" } };
    });
    mv.renders = {}; mv._rendersDirty = true; mv._sel = 0;
    save(); renderScenes(); loadAllPhotos(); drawWave(); renderStrip();
    var lg = mv.scenes.reduce(function (m, s) { return Math.max(m, s.end - s.start); }, 0);
    status("Split into " + mv.scenes.length + " scenes of up to " + L + " s (longest " + lg.toFixed(1) + " s), cut at line ends and pauses.", "success");
  }
  function scenesFromTrack(t) {
    var segs = (t.splits && t.splits.length) ? t.splits : VT.segmentsFrom([], t.duration);
    return segs.map(function (s) { return { id: newId(), start: +s.start, end: +s.end, label: s.label || "", prompt: "", shot: "performance", engine: "auto", who: null, location: { mode: "none" } }; });
  }
  async function openMV(id, sceneIdx) {
    var r = await client.from("music_videos").select("*").eq("id", id).maybeSingle();
    if (r.error || !r.data) { status("Music video not found.", "error"); return; }
    mv = r.data; mv.renders = mv.renders || {}; mv.artists = mv.artists && mv.artists.length ? mv.artists : [{ key: "A" }];
    track = mv.track_id ? (trackById(mv.track_id) || await VT.get(client, mv.track_id)) : null;
    if (!mv.scenes || !mv.scenes.length) { mv.scenes = track ? scenesFromTrack(track) : []; save(); }
    var gaveIds = false; mv.scenes.forEach(function (sc) { if (!sc.id) { sc.id = newId(); gaveIds = true; } });
    if (gaveIds) save();
    histReset();
    history.replaceState(null, "", "music-video.html?id=" + id);
    renderList(); fillSettings();
    $("mvEmpty").hidden = true; $("mvView").hidden = false; $("mvSettings").hidden = false;
    $("mvHeadTitle").textContent = mv.title;
    var root = document.querySelector(".mvc"); if (root) root.setAttribute("data-format", mv.format || "portrait");
    $("mvTrackLink").href = track ? "vocal-splitter.html?track=" + track.id : "vocal-splitter.html";
    $("mvTrackLink").textContent = track ? "Track: " + track.title + " →" : "Track missing";
    $("mvSplitLen").value = String(splitLen());
    renderFinal(); renderScenes();
    buf = null; peaks = null; hp = null;
    if (track) {
      try { buf = await VT.decode(VT.abs(track.preview_url)); an = null; peaks = VT.peaks(buf, 1400); hp = VT.hiPeaks(buf, 0.004); autoSplitFresh(); drawWave(); renderStrip(); loadExtras(); }
      catch (e) { $("mvWaveMsg").textContent = "Couldn’t load the audio from your GPU. Is the render PC on?"; }
    }
    if (sceneIdx >= 0 && !isNaN(sceneIdx)) { var c = document.querySelector('.mv-scene[data-i="' + sceneIdx + '"]'); if (c) { c.classList.add("is-flash"); c.scrollIntoView({ block: "center", behavior: "smooth" }); } }
    if (mv.status === "rendering" && mv.job_id) pollJob(mv.job_id);
  }

  // ------------------------------------------------------------- left panel settings
  function charOptions(sel, allowNone, ph) {
    var o = allowNone ? '<option value="">— none —</option>' : '<option value=""' + (sel ? "" : " selected") + '>' + (ph || "— pick the artist —") + '</option>';
    o += chars.map(function (c) { return '<option value="' + esc(c.handle) + '"' + (sel === c.handle ? " selected" : "") + ">@" + esc(c.handle) + (c.name && c.name !== c.handle ? " · " + esc(c.name) : "") + "</option>"; }).join("");
    o += '<option value="__orig"' + (sel === "__orig" ? " selected" : "") + ">An original person (describe them)</option>";
    return o;
  }
  function artist(key) { return (mv.artists || []).filter(function (a) { return a.key === key; })[0] || null; }
  function setArtist(key, patch) {
    var a = artist(key); if (!a) { a = { key: key }; mv.artists.push(a); }
    Object.assign(a, patch); mv.artists = mv.artists.filter(function (x) { return x.key === "A" || x.handle; });
  }
  function fillSettings() {
    $("mvTitle").value = mv.title || "";
    Array.prototype.forEach.call(document.querySelectorAll('input[name="mvFormat"]'), function (r) { r.checked = r.value === mv.format; });
    $("mvEngine").value = mv.engine || "infinitetalk";
    $("mvMaster").value = mv.master_prompt || "";
    var o = mv.output || {};
    $("mvRes").value = o.res || "720p"; $("mvResCustom").value = o.custom || ""; $("mvResCustom").hidden = (o.res || "720p") !== "custom";
    $("mvExpRes").value = o.export_res || ""; $("mvExpAudio").value = o.export_audio || "auto"; $("mvExpUp").checked = o.export_upscale !== false;
    ["A", "B"].forEach(function (k) {
      var a = artist(k) || {};
      $("mvArt" + k).innerHTML = charOptions(a.handle || "", k === "B");
      $("mvArtDesc" + k).value = a.desc || ""; $("mvArtDesc" + k).hidden = a.handle !== "__orig";
      thumb(k);
      $("mvArt" + k).disabled = castMode(); $("mvArtDesc" + k).disabled = castMode();
    });
    $("mvArtists").classList.toggle("is-off", castMode());
    $("mvCastNote").hidden = !castMode();
    renderSong();
  }
  function charThumb(handle) {
    var c = handle && chars.filter(function (x) { return x.handle === handle; })[0];
    return c && c.thumb ? (/^https?:/.test(c.thumb) ? c.thumb : VT.base() + (c.thumb.charAt(0) === "/" ? "" : "/") + c.thumb) : "";
  }
  function thumb(k) {
    var a = artist(k), el = $("mvArtThumb" + k), t = charThumb(a && a.handle);
    el.style.backgroundImage = t ? "url('" + t + "')" : ""; el.classList.toggle("is-empty", !t);
  }

  // ------------------------------------------------------------- cast: the main artists for the whole video, or a cast per scene
  var UNDO_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
  var REDO_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>';
  var ROLES = { artist: "Artist (sings)", dancer: "Dancer", backup: "Backup dancer", extra: "Extra" };
  function castMode() { return mv && mv.cast_mode === "scene"; }
  function mainCast(s) {
    return who(s).map(function (k) { var a = artist(k); return a && a.handle ? { handle: a.handle, desc: a.desc || "", role: "artist", sings: k } : null; }).filter(Boolean);
  }
  function sceneCast(s) { return castMode() ? (s.cast || []) : mainCast(s); }
  function singers(s) {
    var o = {}; sceneCast(s).forEach(function (m) { if (m.role === "artist" && m.handle) o[m.sings || "A"] = 1; });
    return o;
  }
  function hasBIn(s) { return castMode() ? !!singers(s).B : !!(artist("B") && artist("B").handle); }
  function castName(m) { return m.handle === "__orig" ? (m.desc || "an original person") : m.handle ? "@" + m.handle : "(nobody picked)"; }
  function startSceneCast() {
    mv.scenes.forEach(function (s) { s.cast = mainCast(s).map(function (m) { return Object.assign({}, m); }); });
    mv.cast_mode = "scene"; save(); fillSettings();
  }
  function castHtml(i, s) {
    if (!castMode()) {
      var w = who(s), hasB = hasBIn(s);
      return '<div class="mv-cast"><span class="vs-label">Cast</span><div class="mv-row">' +
        '<span class="mv-who"><label><input type="checkbox" data-who="A"' + (w.indexOf("A") >= 0 ? " checked" : "") + " /> A " + esc(artist("A") && artist("A").handle ? castName(artist("A")) : "") + "</label>" +
        '<label><input type="checkbox" data-who="B"' + (w.indexOf("B") >= 0 ? " checked" : "") + (hasB ? "" : " disabled") + " /> B " + esc(hasB ? castName(artist("B")) : "") + "</label></span>" +
        '<button type="button" class="btn btn-secondary btn-small" data-act="cast-start">+ Cast this scene (artists, dancers, extras)</button></div></div>';
    }
    (s.cast || []).forEach(function (m) { if (!m.cid) m.cid = newCid(); });
    var rows = (s.cast || []).map(function (m, j) {
      var t = charThumb(m.handle);
      return '<div class="mv-cast-row" data-ci="' + j + '"><span class="mv-art-thumb' + (t ? "" : " is-empty") + '"' + (t ? ' style="background-image:url(\'' + esc(t) + '\')"' : "") + "></span>" +
        '<select data-cf="handle">' + charOptions(m.handle || "", false, "— pick someone —") + "</select>" +
        '<select data-cf="role">' + Object.keys(ROLES).map(function (r) { return '<option value="' + r + '"' + (m.role === r ? " selected" : "") + ">" + ROLES[r] + "</option>"; }).join("") + "</select>" +
        (m.role === "artist" ? '<select data-cf="sings" title="Which lyric marks this person sings">' + ["A", "B"].map(function (k) { return '<option value="' + k + '"' + ((m.sings || "A") === k ? " selected" : "") + ">Sings " + k + "</option>"; }).join("") + "</select>" : "") +
        '<button type="button" class="mv-cast-del" data-act="cast-del" aria-label="Remove">✕</button>' +
        (m.handle === "__orig" ? '<input type="text" data-cf="desc" maxlength="300" placeholder="Describe them: look, hair, outfit" value="' + esc(m.desc || "") + '" />' : "") +
        danceRow(s, m, j) + "</div>";
    }).join("");
    return '<div class="mv-cast"><span class="vs-label">Cast <small>(' + (s.cast || []).length + ")</small></span>" + (rows || '<p class="frame-res" style="margin:0;">Nobody in this scene yet.</p>') +
      '<div class="mv-cast-act"><button type="button" class="btn btn-secondary btn-small" data-act="cast-add">+ Add person</button>' +
      (i > 0 ? '<button type="button" class="btn btn-secondary btn-small" data-act="cast-copy">Same cast as scene ' + i + "</button>" : "") +
      '<button type="button" class="btn btn-secondary btn-small" data-act="styles">Dance styles…</button>' + "</div></div>";
  }

  // ------------------------------------------------------------- scene frames: the strip over the waveform + each scene's preview
  function frameOf(i) {
    var s = mv.scenes[i], R = mv.renders[String(i)] || {};
    var fu = s.frame_url && /^\/files\//.test(s.frame_url) ? VT.abs(s.frame_url) : s.frame_url;
    if (s.frame_url && R.frame_src !== s.frame_url) return fu;
    return R.still_url ? VT.abs(R.still_url) : (fu || "");
  }
  // ------------------------------------------------------------- live progress (percentage + time remaining) and takes
  var ENG_LABEL = { infinitetalk: "InfiniteTalk (Wan 2.1 14B)", s2v: "Wan 2.2 S2V 14B", ltx: "LTX-2.5", ltx23: "LTX-2.3", wan22: "Wan 2.2 I2V (b-roll)" };
  function fmtLeft(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 5) return "almost done";
    var m = Math.floor(sec / 60), x = sec % 60;
    return (m ? m + ":" + (x < 10 ? "0" : "") + x : x + " s") + " left";
  }
  function fmtDur(sec) { sec = Math.round(sec || 0); var m = Math.floor(sec / 60), x = sec % 60; return m ? m + " min " + (x ? x + " s" : "") : x + " s"; }
  function liveNow(i) {
    var L = mv && mv._live; if (!L || !L.d) return null;
    var d = L.d, dt = (Date.now() - L.got) / 1000;
    if (d.scene === i) {
      var rem = Math.max(1, d.remaining - dt);
      var pct = Math.min(99, Math.floor(d.pct + (100 - d.pct) * Math.min(1, dt / Math.max(rem + dt, 1))));
      return { kind: "now", pct: pct, rem: rem, phase: d.phase };
    }
    if ((d.queue || []).indexOf(i) >= 0) return { kind: "queued" };
    return null;
  }
  function liveChip(i) {
    var L = liveNow(i);
    if (!L) return "";
    if (L.kind === "queued") return '<span class="vsp-chip m-processing mv-live" data-live="' + i + '">Queued</span>';
    return '<span class="vsp-chip m-processing mv-live" data-live="' + i + '"><b>' + L.pct + "%</b> · " + fmtLeft(L.rem) + "</span>";
  }
  function liveTile(i) {
    var L = liveNow(i);
    if (!L) return "";
    if (L.kind === "queued") return '<span class="mv-tile-live is-q" data-live-tile="' + i + '">Queued</span>';
    return '<span class="mv-tile-live" data-live-tile="' + i + '"><b>' + L.pct + "%</b><small>" + fmtLeft(L.rem) + "</small></span>";
  }
  function updateLive() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-live]"), function (el) {
      var L = liveNow(+el.getAttribute("data-live"));
      if (L && L.kind === "now") el.innerHTML = "<b>" + L.pct + "%</b> · " + fmtLeft(L.rem);
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-live-tile]"), function (el) {
      var L = liveNow(+el.getAttribute("data-live-tile"));
      if (L && L.kind === "now") el.innerHTML = "<b>" + L.pct + "%</b><small>" + fmtLeft(L.rem) + "</small>";
    });
  }
  setInterval(function () { if (mv && mv._live) updateLive(); }, 1000);
  function takesOf(R) {
    if (R.takes && R.takes.length) return R.takes;
    if (!R.video_url) return [];
    return [{ id: "t0", n: 1, video_url: R.video_url, engine: R.engine, label: ENG_LABEL[R.engine] || R.engine || "Unknown model", out_w: mv.format === "landscape" ? 1280 : 720, out_h: mv.format === "landscape" ? 720 : 1280, out_fps: 25, seconds: R.seconds }];
  }
  function currentTake(R) {
    var ts = takesOf(R); if (!ts.length) return null;
    return ts.filter(function (t) { return t.video_url === R.video_url; })[0] || ts[ts.length - 1];
  }
  function takeHtml(i, R) {
    var ts = takesOf(R), t = currentTake(R); if (!t) return "";
    var made = t.made_w ? t.made_w + "×" + t.made_h + " @ " + (+t.made_fps).toFixed(t.made_fps % 1 ? 2 : 0) + " fps" : "";
    var out = t.out_w ? t.out_w + "×" + t.out_h + " @ " + t.out_fps + " fps" : "";
    var html = '<div class="mv-take"><div class="mv-take-head"><b>Take ' + (t.n || 1) + "</b> · " + esc(t.label || ENG_LABEL[t.engine] || t.engine || "") + (t.duet ? " · duet" : "") + "</div>" +
      '<div class="mv-take-meta">' + (made ? "<span>Made " + made + "</span>" : "") + (out ? "<span>" + (made ? "→ " : "") + out + " in the final cut</span>" : "") +
      (t.seconds ? "<span>" + (+t.seconds).toFixed(1) + " s</span>" : "") + (t.render_secs ? "<span>rendered in " + fmtDur(t.render_secs) + "</span>" : "") +
      (t.still_model ? "<span>first frame: " + esc(t.still_model) + "</span>" : "") +
      (t.upscaled ? "<span>upscaled: " + esc(t.upscaled) + "</span>" : "") + (t.camera ? "<span>camera: " + esc(t.camera) + "</span>" : "") + "</div>";
    if (ts.length > 1) {
      html += '<label class="mv-take-pick">Use take <select class="mv-take-sel">' + ts.slice().reverse().map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x === t ? " selected" : "") + ">Take " + (x.n || 1) + " — " + esc(x.label || ENG_LABEL[x.engine] || x.engine || "") + (x.render_secs ? " (" + fmtDur(x.render_secs) + ")" : "") + "</option>";
      }).join("") + "</select></label>";
    }
    return html + "</div>";
  }
  function placeholder(i, big) {
    var s = mv.scenes[i];
    return '<div class="mv-ph' + (big ? " is-big" : "") + '" style="--ph:' + ((i * 47) % 360) + '"><b>' + (i + 1) + "</b>" +
      (big ? "<span>" + esc(s.label || "Scene " + (i + 1)) + "</span><small>No frame yet: make one, or use your own image</small>" : (s.label ? "<span>" + esc(s.label) + "</span>" : "")) + "</div>";
  }
  function renderStrip() {
    var el = $("mvStrip"); if (!el || !mv) return;
    var dur = buf ? buf.duration : (track && track.duration) || (mv.scenes.length ? mv.scenes[mv.scenes.length - 1].end : 1);
    el.innerHTML = mv.scenes.map(function (s, i) {
      var f = frameOf(i), R = mv.renders[String(i)] || {};
      return '<button type="button" class="mv-tile' + (mv._sel === i ? " is-on" : "") + (R.status === "working" ? " is-busy" : "") + '" data-i="' + i + '" style="left:' + (s.start / dur * 100) + "%;width:" + ((s.end - s.start) / dur * 100) + '%" title="Scene ' + (i + 1) + (s.label ? ": " + esc(s.label) : "") + '">' +
        (f ? '<img alt="" loading="lazy" src="' + esc(f) + '" /><b class="mv-tile-n">' + (i + 1) + "</b>" : placeholder(i)) +
        (R.video_url ? '<span class="mv-tile-v">▶</span>' : "") + liveTile(i) + "</button>";
    }).join("") + mv.scenes.slice(0, -1).map(function (s, k) {
      return '<span class="mv-handle' + (cutDrag && cutDrag.k === k ? " is-drag" : "") + '" data-k="' + k + '" style="left:' + (s.end / dur * 100) + '%" title="Drag to move this cut · double-click to remove it"></span>';
    }).join("");
  }

  // ------------------------------------------------------------- editing the cuts between scenes
  var MIN_SCENE = 0.5, cutDrag = null, justDragged = false;
  function totalDur() { return buf ? buf.duration : (track && track.duration) || mv.scenes[mv.scenes.length - 1].end; }
  function timeAt(el, clientX) { var r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * totalDur(); }
  function cutNear(el, clientX, px) {
    var r = el.getBoundingClientRect(), best = -1, bd = px || 7;
    mv.scenes.slice(0, -1).forEach(function (s, k) { var x = r.left + s.end / totalDur() * r.width, dd = Math.abs(x - clientX); if (dd < bd) { bd = dd; best = k; } });
    return best;
  }
  // ------------------------------------------------------------- tempo: BPM, beat grid, snapping
  function curBpm() { return 0; }   // BPM feature removed (Dec 16): video models only follow words, not tempo
  function beatTimes() {
    var bpm = curBpm(); if (!bpm || !buf) return [];
    var dur = buf.duration, P = 60 / bpm, out = [];
    var tb = track && track.beats && track.beats.length && !(+((mv.output || {}).bpm)) ? track.beats.filter(function (x) { return x >= 0 && x <= dur; }) : null;
    if (tb && tb.length > 4) {                  // tracked beats, with the grid carried on before the first / after the last one
      for (var t = tb[0] - P; t >= 0; t -= P) out.unshift(t);
      out = out.concat(tb);
      for (var u = tb[tb.length - 1] + P; u <= dur; u += P) out.push(u);
      return out;
    }
    var b0 = +((mv.output || {}).beat0 != null ? mv.output.beat0 : (track && track.beat0) || 0) % P;
    for (var k = b0; k <= dur; k += P) out.push(k);
    return out;
  }
  function snapMode() { try { return localStorage.getItem("airh-mv-snap") === "off" ? "off" : "words"; } catch (e) { return "words"; } }
  function snapT(t, free) {          // land a cut between two words (or on a beat / bar), not inside one
    if (free) return t;
    var mode = snapMode();
    if (mode === "off") return t;
    if (mode === "beats" || mode === "bars") {
      var bt = beatTimes(), first = (track && track.beats && track.beats[0]) || bt[0] || 0, P = 60 / (curBpm() || 120);
      if (mode === "bars") bt = bt.filter(function (x) { return Math.round((x - first) / P) % 4 === 0; });
      var best = t, bd = 1e9; bt.forEach(function (x) { if (Math.abs(x - t) < bd) { bd = Math.abs(x - t); best = x; } });
      return bd < 2.5 ? best : t;
    }
    if (!track || !track.lyrics || !track.lyrics.words) return t;
    var ws = track.lyrics.words, best = t, bd = 0.3;
    for (var k = 0; k < ws.length; k++) {
      if (t > ws[k].s && t < ws[k].e) { var g = t - ws[k].s < ws[k].e - t ? ws[k].s : ws[k].e; if (Math.abs(g - t) < bd) { bd = Math.abs(g - t); best = g; } }
    }
    return best;
  }
  function editable() {
    if (mv.status === "rendering") { status("Wait for the render to finish before changing the scenes.", "error"); return false; }
    return true;
  }


  // ------------------------------------------------------------- picture tiles: every scene setting shows as a picture you click, like the Baddies page.
  // The real <select>s stay in the page (hidden) and keep doing the work; a tile click sets the select and fires its change event.
  // Line icons in the site's own style (24-grid, 2px round strokes, like the nav and tool icons); characters keep their photos.
  function fig(o) {   // a little dancing figure: o = {h:[x,y], t:"torso", a:"arms", l:"legs"}
    var h = o.h || [12, 4.5];
    return '<circle cx="' + h[0] + '" cy="' + h[1] + '" r="2"/><path d="' + (o.t || "M12 7v7") + '"/><path d="' + o.a + '"/><path d="' + o.l + '"/>';
  }
  var IC = {
    wand: '<path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M3 21l9-9M12.2 6.2 11 5"/>',
    perf: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M6.5 21c.5-3.2 2.8-5.5 5.5-5.5s5 2.3 5.5 5.5"/>',
    close: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="11" r="5"/><path d="M9.5 11h.01M14.5 11h.01M10.5 13.5c.9.6 2.1.6 3 0"/>',
    wide: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="8.5" r="1.5"/><path d="M12 10v4l-1.5 3.5M12 14l1.5 3.5M10.3 11.5h3.4M5 18h14"/>',
    film: '<rect x="2" y="3" width="20" height="18" rx="2"/><path d="M7 3v18M17 3v18M2 9h5M2 15h5M17 9h5M17 15h5"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
    two: '<circle cx="8" cy="7" r="3"/><circle cx="16.5" cy="7" r="3"/><path d="M2.5 20c0-3.3 2.5-6 5.5-6s5.5 2.7 5.5 6M11.5 14.6c1.3-.4 2.5-.6 5-.6 3 0 5 2.7 5 6"/>',
    crowd: '<circle cx="12" cy="7" r="2.5"/><circle cx="5" cy="9" r="2"/><circle cx="19" cy="9" r="2"/><path d="M7.5 20c0-3 2-5 4.5-5s4.5 2 4.5 5M1.5 19c0-2.4 1.5-4 3.5-4 1 0 1.8.3 2.4.9M22.5 19c0-2.4-1.5-4-3.5-4-1 0-1.8.3-2.4.9"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M5 21c0-3.9 3.1-7 7-7s7 3.1 7 7"/>',
    faceFront: '<circle cx="12" cy="9" r="5.5"/><path d="M10 8.5h.01M14 8.5h.01M10.5 11.5c.9.5 2.1.5 3 0M5.5 21.5c.8-3 3.4-5 6.5-5s5.7 2 6.5 5"/>',
    face34: '<circle cx="12" cy="9" r="5.5"/><path d="M12.5 8.5h.01M15.8 8.5h.01M17.5 10.5l-1.2 1M5.5 21.5c.8-3 3.4-5 6.5-5s5.7 2 6.5 5"/>',
    faceBack: '<circle cx="12" cy="9" r="5.5"/><path d="M7 7.5c1.5-2 3-3 5-3s3.5 1 5 3M7.5 10c1-.6 2-.9 3-.9M5.5 21.5c.8-3 3.4-5 6.5-5s5.7 2 6.5 5"/><path d="M16.5 9.2h.01"/>',
    sunrise: '<path d="M12 2v6M4.9 10.9l1.4 1.4M2 18h2M20 18h2M17.7 12.3l1.4-1.4M22 22H2M8 6l4-4 4 4M16 18a4 4 0 0 0-8 0"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
    sunset: '<path d="M12 10V2M4.9 10.9l1.4 1.4M2 18h2M20 18h2M17.7 12.3l1.4-1.4M22 22H2M16 6l-4 4-4-4M16 18a4 4 0 0 0-8 0"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    wave: '<path d="M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2"/>',
    spark: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.2zM19 3v4M17 5h4M5 17v4M3 19h4"/>',
    ruler: '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4M3 12h4M17 12h4"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    right: '<path d="M4 12h15M13 6l6 6-6 6"/>', left: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
    up: '<path d="M12 20V5M6 11l6-6 6 6"/>', down: '<path d="M12 4v15M6 13l6 6 6-6"/>',
    zin: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>', zout: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M8 11h6"/>',
    rotl: '<path d="M3 12a9 9 0 1 0 9-9 9.8 9.8 0 0 0-6.7 2.7L3 8M3 3v5h5"/>', rotr: '<path d="M21 12a9 9 0 1 1-9-9 9.8 9.8 0 0 1 6.7 2.7L21 8M21 3v5h-5"/>',
    push: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>', pull: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    crane: '<path d="M18 9l-6-6-6 6M12 3v14M5 21h14"/>', whip: '<path d="M3 12h13M3 7h7M3 17h7M15 6l6 6-6 6"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>', shake: '<path d="M2 8l2 2-2 2 2 2-2 2M22 8l-2 2 2 2-2 2 2 2"/><rect x="7" y="5" width="10" height="14" rx="2"/>',
    dolly: '<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="10" height="10" rx="1"/><rect x="10" y="10" width="4" height="4"/>',
    orbr: '<circle cx="12" cy="12" r="1.5"/><path d="M20 15.5c-1.6 1.5-4.6 2.5-8 2.5-5 0-9-2.7-9-6s4-6 9-6c3.4 0 6.4 1.2 8 3M20 4v5h-5"/>',
    orbl: '<circle cx="12" cy="12" r="1.5"/><path d="M4 15.5c1.6 1.5 4.6 2.5 8 2.5 5 0 9-2.7 9-6s-4-6-9-6C8.6 6 5.6 7.2 4 9M4 4v5h5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'
  };
  // the camera views: a small camera, its line of sight, and the person it films
  function view(cam, line, tiny) {
    var who = tiny ? '<circle cx="18" cy="17.6" r=".9"/><path d="M18 18.5v1.5M3 21h18"/>' : '<circle cx="18" cy="9" r="1.6"/><path d="M18 10.6v5.4l-1.6 4M18 16l1.6 4M16.4 12.5h3.2M3 21h18"/>';
    return who + cam + '<path d="' + line + '" stroke-dasharray="1.6 2.4"/>';
  }
  IC.vEye = view('<rect x="2" y="8.5" width="5" height="4" rx="1"/><path d="M7 10.5l1.5-1v2z"/>', "M9 10.5h6");
  IC.vLow = view('<rect x="2" y="16.5" width="5" height="3.5" rx="1"/><path d="M7 18.2l1.4-1.1v2.2z"/>', "M9 17l6.5-6");
  IC.vHigh = view('<rect x="2" y="2" width="5" height="3.5" rx="1"/><path d="M7 3.7l1.4-1.1v2.2z"/>', "M9 5l6.5 4");
  IC.vDrone = view('<path d="M2.5 3.5h5M5 3.5v2"/><circle cx="2.5" cy="3.5" r="1"/><circle cx="7.5" cy="3.5" r="1"/><rect x="3.8" y="5" width="2.4" height="1.6" rx=".5"/>', "M6.5 7.5l9 2");
  IC.vDroneHigh = view('<path d="M8.5 2.5h5M11 2.5v1.6"/><circle cx="8.5" cy="2.5" r=".8"/><circle cx="13.5" cy="2.5" r=".8"/><rect x="10" y="4" width="2" height="1.3" rx=".4"/>', "M11 6.5l6.6 10.2", true);
  var DANCE = {
    "video-vixen": { t: "M12 7c-1.2 2.4 1.2 4.6 0 7", a: "M12 9l-3-1.5 1-3.5M12 9.5l3 3", l: "M12 14l-2.2 7M12 14l2.6 7" },
    afrobeats: { a: "M12 9l-4-2M12 9l4 1-1 3", l: "M12 14l-3 3 1 4M12 14l3 3-1 4" },
    amapiano: { a: "M12 9l-3 3M12 9l5-1", l: "M12 14l-3 3.5v3.5M12 14l3 3.5v3.5" },
    "pouncing-cat": { h: [12, 8], t: "M12 10.5v4", a: "M12 11.5l4.5 2M12 11.5l3.5 3.5", l: "M12 14.5l-4 2.5 1 4M12 14.5l3.5 2.5-1 4" },
    "gwara-gwara": { a: "M12 9l-3-5M12 9l4 2", l: "M12 14l-2 7M12 14l5.5-1.5" },
    legwork: { a: "M12 9l-4 2M12 9l3 3", l: "M12 14l-1 7M12 14l6.5 2" },
    "shaku-shaku": { a: "M9 10l5.5 4M15 10l-5.5 4", l: "M12 14l-3 3v4M12 14l3 3v4" },
    "belly-dance": { a: "M12 9c-3-1-4-3-3-5.5M12 9c3-1 4-3 3-5.5", l: "M12 14l-1.2 7M12 14l1.2 7M10 13.5h4" },
    bollywood: { a: "M12 9l-4-4.5M12 9l5 .5-1 2", l: "M12 14l-2 7M12 14l3.5 6" },
    bhangra: { a: "M12 9l-4.5-5M12 9l4.5-5", l: "M12 14l-1 7M12 14l3.5 1.5-.5 3.5" }
  };
  function svg(inner) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>"; }
  function danceIcon(slug) { return svg(fig(DANCE[slug] || DANCE.afrobeats)); }
  var SHOT_IC = { performance: "perf", closeup: "close", wide: "wide", broll: "film" }, ROLE_IC = { artist: "mic", dancer: "dancer", backup: "two", extra: "crowd" };
  var VIEW_IC = { "": "wand", eye: "vEye", low: "vLow", high: "vHigh", drone: "vDrone", drone_high: "vDroneHigh", custom: "ruler" }, FACE_IC = { "": "wand", camera: "faceFront", three_quarter: "face34", back: "faceBack" };
  var TOD_IC = { "": "clock", morning: "sunrise", noon: "sun", evening: "sunset", night: "moon" }, ENG_IC = { auto: "wand", infinitetalk: "mic", s2v: "wave", ltx: "spark" };
  var CAM_IC = { none: "ban", right: "right", left: "left", up: "up", down: "down", "in": "zin", out: "zout", push: "push", pull: "pull", crane: "crane", whip: "whip", crash: "zap", handheld: "shake", dolly: "dolly", orbit_left: "orbl", orbit_right: "orbr" };
  function ic(name) { return name === "dancer" ? danceIcon("afrobeats") : IC[name] ? svg(IC[name]) : ""; }
  var SHOT_T = { performance: ["Performance", "waist up, lip sync"], closeup: ["Close-up", "face, lip sync"], wide: ["Wide", "full body, lip sync"], broll: ["B-roll", "no lip sync"] };
  var ENG_T = { auto: ["Auto", "picks for you"], infinitetalk: ["InfiniteTalk", "tightest lips, duets"], s2v: ["Wan 2.2 S2V", "body moves to the music"], ltx: ["LTX-2.5", "sharpest, 1080p"] };
  var VIEW_T = { "": ["Auto", "fits the shot"], eye: ["Eye level", "5 ft"], low: ["Low angle", "looking up"], high: ["High angle", "10 ft"], drone: ["Drone", "30 ft"], drone_high: ["High drone", "200 ft"], custom: ["Custom", "type a height"] };
  var FACE_T = { "": ["Auto", ""], camera: ["To camera", ""], three_quarter: ["Three-quarter", ""], back: ["Back turned", "over the shoulder"] };
  var ROLE_T = { artist: ["Artist", "sings"], dancer: ["Dancer", ""], backup: ["Backup", "vibes behind"], extra: ["Extra", "background"] };
  var CAM_T = {
    glide: { none: "No glide", down: "Top → bottom", up: "Bottom → top", right: "Left → right", left: "Right → left" },
    zoom: { none: "No zoom", "in": "Zoom in", out: "Zoom out" },
    rotate: { none: "No rotate", left: "Rotate left", right: "Rotate right" },
    trick: { none: "No effect", push: "Push-in", pull: "Pull-out", crane: "Crane up", whip: "Whip pan", crash: "Crash zoom", handheld: "Handheld", dolly: "Dolly zoom", orbit_left: "Orbit left", orbit_right: "Orbit right" }
  };
  function sceneOfEl(el) { var c = el.closest(".mv-scene"); return c ? +c.getAttribute("data-i") : -1; }
  // what one option looks like as a tile: {img | icon | big | anim}, label, sub
  function tileOf(sel, v, text) {
    var f = sel.getAttribute("data-f"), cf = sel.getAttribute("data-cf"), vw = sel.getAttribute("data-view"), cm = sel.getAttribute("data-cam");
    if (f === "shot") return { icon: ic(SHOT_IC[v]), label: (SHOT_T[v] || [text])[0], sub: (SHOT_T[v] || [])[1] };
    if (f === "engine") return { icon: ic(ENG_IC[v] || "spark"), label: (ENG_T[v] || [text])[0], sub: (ENG_T[v] || [])[1] };
    if (f === "res") return { big: v ? v.toUpperCase().replace("P", "p") : "★", label: v ? (v === "custom" ? "Custom" : v === "4k" ? "4K" : v) : "Video setting", sub: v === "1080p" || v === "4k" ? "SeedVR2" : "" };
    if (vw === "pos") return { icon: ic(VIEW_IC[v] || "wand"), label: (VIEW_T[v] || [text])[0], sub: (VIEW_T[v] || [])[1] };
    if (cf === "role") return { icon: ic(ROLE_IC[v] || "user"), label: (ROLE_T[v] || [text])[0], sub: (ROLE_T[v] || [])[1] };
    if (cf === "facing") return { icon: ic(FACE_IC[v] || "wand"), label: (FACE_T[v] || [text])[0], sub: (FACE_T[v] || [])[1] };
    if (cf === "sings") return { big: v, label: "Sings " + v };
    if (cf === "style") {
      if (!v) return { icon: danceIcon("video-vixen"), label: "Default moves", sub: "video vibe" };
      if (v === "__manage") return { icon: ic("plus"), label: "Add / edit", sub: "your styles" };
      var st = styleById(v) || {};
      return { icon: danceIcon(st.slug || ""), label: st.name || text, sub: st.user_id ? "yours" : "" };
    }
    if (cf === "handle") {
      if (!v) return { big: "?", label: "Pick someone" };
      if (v === "__orig") return { icon: ic("user"), label: "Original person", sub: "describe them" };
      return { img: charThumb(v), big: charThumb(v) ? "" : v.slice(0, 2).toUpperCase(), label: "@" + v };
    }
    if (cf === "sync") {
      if (!v) return { icon: ic("user"), label: "Own moves" };
      var i = sceneOfEl(sel), lead = i >= 0 ? (mv.scenes[i].cast || []).find(function (x) { return x.cid === v; }) : null;
      return { img: lead ? charThumb(lead.handle) : "", icon: lead && charThumb(lead.handle) ? "" : ic("link"), label: "In unison", sub: "with " + (lead ? castName2(lead) : "lead") };
    }
    if (cm && CAM_T[cm]) {
      return { icon: ic(CAM_IC[v] || "ban"), cls: "mv-ic-" + cm + "-" + v, label: CAM_T[cm][v] || text };
    }
    if (cm) return { big: text.replace(/^Super slow$/, "Super slow"), label: text, small: true };
    return { big: text.slice(0, 3), label: text };
  }
  function tileHtml(t, on) {
    var pic = t.icon ? '<span class="mv-tl-pic mv-tl-ic' + (t.cls ? " " + t.cls : "") + '">' + t.icon + "</span>"
      : t.img ? '<span class="mv-tl-pic"><img src="' + esc(t.img) + '" alt="" loading="lazy" data-fb="' + esc((t.label || "?").replace(/^@/, "").slice(0, 2).toUpperCase()) + '" onerror="var p=this.parentNode;p.className=\'mv-tl-pic mv-tl-big\';p.textContent=this.getAttribute(\'data-fb\')" /></span>'
      : '<span class="mv-tl-pic mv-tl-big' + (t.small ? " is-small" : "") + '">' + esc(t.big || "") + "</span>";
    return pic + '<b>' + esc(t.label || "") + "</b>" + (t.sub ? "<small>" + esc(t.sub) + "</small>" : "");
  }
  // a short caption over tiles that have no label of their own, and a clear instruction at the top of each picker
  var CAP = { handle: "Who", role: "Role", sings: "Sings", style: "Dance style", facing: "Facing", sync: "Moves",
    glide: "Direction", glide_speed: "Speed", zoom: "Type", zoom_speed: "Speed", rotate: "Direction", degrees: "Angle", rotate_speed: "Speed", trick: "Type" };
  var ASK = { shot: "Select a shot", engine: "Select an engine", res: "Select a resolution", pos: "Select a camera position",
    handle: "Select a cast member", role: "Select their role", sings: "Select which lyrics they sing", style: "Select a dance style",
    facing: "Select which way they face", sync: "Select how they move",
    glide: "Select a glide direction", glide_speed: "Select the glide speed", zoom: "Select a zoom", zoom_speed: "Select the zoom speed",
    rotate: "Select a rotation", degrees: "Select how far it turns", rotate_speed: "Select the rotation speed", trick: "Select an effect" };
  function selKey(sel) { return sel.getAttribute("data-f") || sel.getAttribute("data-cf") || sel.getAttribute("data-view") || sel.getAttribute("data-cam"); }
  function pickify(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(".mv-scene select[data-f], .mv-scene select[data-cf], .mv-scene select[data-view], .mv-scene select[data-cam]"), function (sel) {
      if (sel._pk) return;
      var b = document.createElement("button"); b.type = "button"; b.className = "mv-tl mv-pk";
      var o = sel.options[sel.selectedIndex] || sel.options[0];
      b.innerHTML = tileHtml(tileOf(sel, sel.value, o ? o.textContent : ""), true);
      b.title = (sel.getAttribute("title") || "") + (sel.getAttribute("title") ? " — " : "") + "click to choose";
      sel.classList.add("mv-pk-src");
      var k = selKey(sel), lab = sel.closest("label"), cap = "";
      if (!lab) cap = CAP[k] || "";
      else if (sel.hasAttribute("data-cam") && lab.querySelectorAll("select").length > 1) cap = CAP[k] || "";
      if (cap) {
        var w = document.createElement("span"); w.className = "mv-tlw";
        w.innerHTML = '<small class="mv-tlcap">' + esc(cap) + "</small>";
        sel.parentNode.insertBefore(w, sel); w.appendChild(b);
      } else sel.parentNode.insertBefore(b, sel);
      sel._pk = b;
      b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); openPicker(sel, b); });
    });
  }
  var pop = null;
  function closePicker() { if (pop) { pop.remove(); pop = null; } }
  function openPicker(sel, btn) {
    closePicker();
    var head = ASK[selKey(sel)] || "Select an option";
    pop = document.createElement("div"); pop.className = "mv-pop";
    var groups = [], cur = { name: "", opts: [] };
    Array.prototype.forEach.call(sel.children, function (ch) {
      if (ch.tagName === "OPTGROUP") { if (cur.opts.length) groups.push(cur); cur = { name: ch.label, opts: Array.prototype.slice.call(ch.children) }; groups.push(cur); cur = { name: "", opts: [] }; }
      else cur.opts.push(ch);
    });
    if (cur.opts.length) groups.push(cur);
    pop.innerHTML = '<div class="mv-pop-head"><b>' + esc(head) + '</b><button type="button" class="mv-pop-x" aria-label="Close">✕</button></div>' + groups.map(function (g) {
      return (g.name ? '<div class="mv-pop-g">' + esc(g.name) + "</div>" : "") + '<div class="mv-pop-grid">' + g.opts.map(function (o) {
        return '<button type="button" class="mv-tl' + (o.value === sel.value ? " is-on" : "") + '" data-v="' + esc(o.value) + '">' + tileHtml(tileOf(sel, o.value, o.textContent)) + "</button>";
      }).join("") + "</div>";
    }).join("");
    document.body.appendChild(pop);
    var r = btn.getBoundingClientRect(), pw = Math.min(560, innerWidth - 20);
    pop.style.width = pw + "px";
    pop.style.left = Math.max(10, Math.min(r.left + scrollX, scrollX + innerWidth - pw - 10)) + "px";
    pop.style.top = (r.bottom + scrollY + 6) + "px";
    pop.addEventListener("click", function (e) {
      e.stopPropagation();
      if (e.target.closest(".mv-pop-x")) { closePicker(); return; }
      var t = e.target.closest("[data-v]"); if (!t) return;
      var v = t.getAttribute("data-v"); closePicker();
      if (v === sel.value && v !== "__manage") return;
      sel.value = v; sel.dispatchEvent(new Event("change", { bubbles: true }));
      if (document.body.contains(sel)) { var o = sel.options[sel.selectedIndex]; btn.innerHTML = tileHtml(tileOf(sel, sel.value, o ? o.textContent : ""), true); }
    });
  }
  document.addEventListener("click", function (e) { if (pop && !pop.contains(e.target)) closePicker(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closePicker(); });

  // ------------------------------------------------------------- copy / paste scene settings + saved scene presets
  var CLIP_KEY = "airh-mv-scene-clip", presets = [], KEEP = ["id", "start", "end", "label", "frame_url"];
  function getClip() { try { return JSON.parse(localStorage.getItem(CLIP_KEY) || "null"); } catch (e) { return null; } }
  function sceneSettings(i) {
    refreshDanceSnapshots();
    var s = mv.scenes[i], c = {}, R = (mv.renders || {})[String(i)] || {};
    Object.keys(s).forEach(function (k) { if (KEEP.indexOf(k) < 0 && k.charAt(0) !== "_") c[k] = s[k]; });
    var sid = s.location && s.location.set_id, set = sid ? (mv.sets || []).filter(function (x) { return x.id === sid; })[0] : null;
    return { settings: JSON.parse(JSON.stringify(c)), frame: s.frame_url || R.still_url || "", set_info: set || null,
             from: { mv: mv.id, title: mv.title, scene: i + 1, label: s.label || "" } };
  }
  function applySettings(i, p) {
    var s = mv.scenes[i];
    Object.keys(s).forEach(function (k) { if (["id", "start", "end", "label"].indexOf(k) < 0 && k.charAt(0) !== "_") delete s[k]; });
    Object.assign(s, JSON.parse(JSON.stringify(p.settings || {})));
    if (p.frame) s.frame_url = p.frame;                    // same first frame = the identical scene
    var si = p.set_info;
    if (si && !(mv.sets || []).some(function (x) { return x.id === si.id; })) { mv.sets = (mv.sets || []).concat([si]); mv._setsDirty = true; }
    save(); after(i); renderStrip(); drawWave();
  }
  function castLine(m) {
    var n = m.handle && m.handle !== "__orig" ? "@" + m.handle : (m.desc || "someone");
    var r = m.role === "artist" ? "artist" + (m.sings ? " (sings " + m.sings + ")" : "") : m.role || "extra";
    var d = m.dance && m.dance.name ? ", " + m.dance.name : "";
    var f = m.facing && FACING[m.facing] ? ", " + FACING[m.facing].toLowerCase() : "";
    var lead = m.sync ? ", in unison with " + ((findCid(m) || {}).handle ? "@" + findCid(m).handle : "the lead") : "";
    return n + " – " + r + d + f + lead;
  }
  var _castCtx = [];
  function findCid(m) { return _castCtx.filter(function (x) { return x.cid === m.sync; })[0]; }
  function placeText(loc) {
    loc = loc || {};
    if (loc.mode === "set") return (loc.photo_credit || "a generated scene").replace(/^Generated scene:\s*/i, "");
    if (loc.mode === "photo") return loc.photo_credit || "your photo";
    if (loc.mode === "same") return "same place as the scene before";
    return loc.query || loc.name || loc.place || "";
  }
  function camText(c) {
    c = c || {}; var out = [];
    if (c.glide && c.glide !== "none") out.push("glide " + c.glide + (c.glide_speed ? " (" + c.glide_speed + ")" : ""));
    if (c.zoom && c.zoom !== "none") out.push("zoom " + c.zoom + (c.zoom_speed ? " (" + c.zoom_speed + ")" : ""));
    if (c.rotate && c.rotate !== "none") out.push("rotate " + c.rotate + " " + (c.degrees || 45) + "°");
    if (c.trick && c.trick !== "none") out.push(c.trick.replace("_", " "));
    return out.join(", ");
  }
  function presetDesc(p) {
    var s = p.settings || {}, bits = [];
    _castCtx = s.cast || [];
    var place = placeText(s.location); if (place) bits.push("Location: " + place + (s.tod ? " (" + s.tod + ")" : ""));
    else if (s.tod) bits.push("Time of day: " + s.tod);
    if ((s.cast || []).length) bits.push("Cast: " + s.cast.map(castLine).join("; "));
    bits.push("Shot: " + (SHOTS[s.shot] || s.shot || "performance") + " · engine: " + (ENGINES[s.engine] || s.engine || "auto") + (s.res ? " · " + s.res : ""));
    if (s.view && s.view.pos) bits.push("Camera position: " + (s.view.pos === "custom" ? viewFt(s.view) + " ft up" : (VIEWS.filter(function (x) { return x[0] === s.view.pos; })[0] || ["", s.view.pos])[1]));
    var cm = camText(s.cam); if (cm) bits.push("Camera move: " + cm);
    if ((s.prompt || "").trim()) bits.push("Prompt: " + s.prompt.trim().slice(0, 160));
    return bits.join(". ") + ".";
  }
  async function loadPresets() {
    var r = await client.from("mv_scene_presets").select("*").order("created_at", { ascending: false });
    presets = r.data || []; return presets;
  }
  async function savePreset(i) {
    var p = sceneSettings(i), s = mv.scenes[i];
    var base = (mv.title || "Music video") + " – Scene " + (i + 1) + (s.label ? " (" + s.label + ")" : "");
    await loadPresets();
    var name = base, k = 2; while (presets.some(function (x) { return x.name === name; })) name = base + " #" + (k++);
    var row = { name: name, description: presetDesc(p), settings: p.settings, frame_url: p.frame || null, set_info: p.set_info, source: p.from };
    var r = await client.from("mv_scene_presets").insert(row).select().single();
    if (r.error) { status("Couldn’t save the preset: " + r.error.message, "error"); return; }
    presets.unshift(r.data); status("Saved preset “" + name + "”.", "success");
  }
  function openPresets(i) {
    var dlg = $("mvPresetDlg");
    function draw() {
      $("mvPresetBody").innerHTML = presets.length ? presets.map(function (p) {
        var th = p.frame_url ? (/^\/files\//.test(p.frame_url) ? VT.abs(p.frame_url) : p.frame_url) : "";
        return '<div class="mv-pre-item" data-id="' + p.id + '">' + (th ? '<img alt="" loading="lazy" src="' + esc(th) + '" />' : '<span class="mv-pre-noimg"></span>') +
          '<div class="mv-pre-txt"><b>' + esc(p.name) + "</b><small>" + esc(p.description || "") + "</small></div>" +
          '<div class="mv-pre-btns"><button type="button" class="btn btn-primary btn-small" data-pre="use">Use in scene ' + (i + 1) + '</button>' +
          '<button type="button" class="btn btn-secondary btn-small" data-pre="rename">Rename</button><button type="button" class="btn btn-secondary btn-small" data-pre="del">Delete</button></div></div>';
      }).join("") : '<p class="frame-res">No presets yet. Press “Save preset” on a scene to keep its settings here for any music video.</p>';
    }
    $("mvPresetHead").textContent = "Scene presets"; draw(); dlg.showModal();
    loadPresets().then(draw);
    dlg.onclick = async function (e) {
      var t = e.target;
      if (t.id === "mvPreClose" || t === dlg) { dlg.close(); return; }
      var a = t.getAttribute("data-pre"); if (!a) return;
      var id = t.closest(".mv-pre-item").getAttribute("data-id"), p = presets.filter(function (x) { return x.id === id; })[0]; if (!p) return;
      if (a === "use") { applySettings(i, p); dlg.close(); status("Scene " + (i + 1) + " now uses the preset “" + p.name + "” (undo in the scene brings back what it had).", "success"); }
      else if (a === "rename") {
        var n = prompt("Preset name", p.name); if (!n || !n.trim()) return;
        var r = await client.from("mv_scene_presets").update({ name: n.trim() }).eq("id", id); if (!r.error) { p.name = n.trim(); draw(); }
      } else if (a === "del") {
        if (!confirm("Delete the preset “" + p.name + "”? Scenes that used it keep their settings.")) return;
        var d = await client.from("mv_scene_presets").delete().eq("id", id); if (!d.error) { presets = presets.filter(function (x) { return x.id !== id; }); draw(); }
      }
    };
  }
  function updatePasteButtons() {
    var c = getClip();
    Array.prototype.forEach.call(document.querySelectorAll('[data-act="pasteset"]'), function (b) {
      b.disabled = !c; b.title = c ? "Paste the settings copied from " + (c.from && c.from.title !== (mv && mv.title) ? "“" + c.from.title + "” " : "") + "scene " + (c.from ? c.from.scene : "") : "Copy a scene’s settings first";
    });
  }

  // ------------------------------------------------------------- undo / redo: one history for the timeline (cuts), one per scene (its contents)
  function newId() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  var H = {}, TL = { undo: [], redo: [] }, ghosts = {}, histT = null, HMAX = 100;
  function histReset() { H = {}; TL = { undo: [], redo: [] }; ghosts = {}; histCommit(); updateTlButtons(); }
  function sceneMarks(sc) {
    var o = {}; if (!track || !track.lyrics || !track.lyrics.words) return o;
    track.lyrics.words.forEach(function (w, k) { var m = (w.s + w.e) / 2; if (m >= sc.start && m < sc.end) o[k] = w.sp || ""; });
    return o;
  }
  function sceneState(sc) {           // everything that belongs to the scene itself; its times belong to the timeline
    var c = {};
    Object.keys(sc).forEach(function (k) { if (k !== "id" && k !== "start" && k !== "end" && k.charAt(0) !== "_") c[k] = sc[k]; });
    c.__marks = sceneMarks(sc);
    return JSON.stringify(c);
  }
  function histCommit() {
    clearTimeout(histT); if (!mv) return;
    mv.scenes.forEach(function (sc) {
      var h = H[sc.id] || (H[sc.id] = { undo: [], redo: [], last: null }), cur = sceneState(sc);
      if (h.last === null) { h.last = cur; return; }
      if (cur !== h.last) { h.undo.push(h.last); if (h.undo.length > HMAX) h.undo.shift(); h.redo = []; h.last = cur; }
    });
    updateSceneButtons();
  }
  function histSoon() { clearTimeout(histT); histT = setTimeout(histCommit, 700); }
  function applySceneState(sc, json) {
    var c = JSON.parse(json), marks = c.__marks || {}; delete c.__marks;
    Object.keys(sc).forEach(function (k) { if (k !== "id" && k !== "start" && k !== "end" && k.charAt(0) !== "_") delete sc[k]; });
    Object.assign(sc, c);
    var ws = track && track.lyrics && track.lyrics.words, touched = false;
    if (ws) Object.keys(marks).forEach(function (k) { var w = ws[+k]; if (!w) return; var v = marks[k]; if ((w.sp || "") !== v) { touched = true; if (v) w.sp = v; else delete w.sp; } });
    return touched;
  }
  function sceneUndo(i, redo) {
    histCommit();
    var sc = mv.scenes[i], h = H[sc.id]; if (!h) return;
    var from = redo ? h.redo : h.undo, to = redo ? h.undo : h.redo;
    if (!from.length) return;
    to.push(h.last); var st = from.pop(); h.last = st;
    var marksChanged = applySceneState(sc, st);
    if (marksChanged) saveLyricsNow();
    save(); after(i); drawWave();
    status((redo ? "Redid" : "Undid") + " a change in scene " + (i + 1) + ".", "");
  }
  function updateSceneButtons() {
    Array.prototype.forEach.call(document.querySelectorAll(".mv-scene"), function (card) {
      var sc = mv.scenes[+card.getAttribute("data-i")], h = sc && H[sc.id];
      var u = card.querySelector('[data-act="undo"]'), r = card.querySelector('[data-act="redo"]');
      if (u) u.disabled = !(h && h.undo.length); if (r) r.disabled = !(h && h.redo.length);
    });
  }
  // timeline: which scenes exist and where they start and end (contents follow the scene by its id)
  function tlSnap() {
    var byId = {};
    mv.scenes.forEach(function (sc, k) { if (mv.renders[String(k)]) byId[sc.id] = JSON.parse(JSON.stringify(mv.renders[String(k)])); });
    return { list: mv.scenes.map(function (sc) { return { id: sc.id, start: sc.start, end: sc.end }; }), renders: byId };
  }
  function tlRemember() { mv.scenes.forEach(function (sc) { ghosts[sc.id] = JSON.parse(JSON.stringify(sc)); }); }
  function tlPush(snap) { histCommit(); TL.undo.push(snap || tlSnap()); if (TL.undo.length > HMAX) TL.undo.shift(); TL.redo = []; tlRemember(); updateTlButtons(); }
  function tlApply(snap) {
    tlRemember();
    var cur = {}, curR = {};
    mv.scenes.forEach(function (sc, k) { cur[sc.id] = sc; curR[sc.id] = mv.renders[String(k)]; });
    var renders = {};
    mv.scenes = snap.list.map(function (e, k) {
      var sc = cur[e.id] || JSON.parse(JSON.stringify(ghosts[e.id] || { id: e.id, prompt: "", shot: "performance", engine: "auto", location: { mode: "none" } }));
      var same = cur[e.id] && Math.abs(sc.start - e.start) < 0.001 && Math.abs(sc.end - e.end) < 0.001;
      sc.start = e.start; sc.end = e.end;
      var R = same ? curR[e.id] : snap.renders[e.id];
      if (R) renders[String(k)] = R;
      return sc;
    });
    mv.renders = renders; mv._rendersDirty = true;
    edited();
  }
  function tlUndo(redo) {
    if (!editable()) return;
    var from = redo ? TL.redo : TL.undo, to = redo ? TL.undo : TL.redo;
    if (!from.length) return;
    to.push(tlSnap()); tlApply(from.pop()); updateTlButtons();
    status((redo ? "Redid" : "Undid") + " a timeline change.", "");
  }
  function updateTlButtons() { var u = $("mvTlUndo"), r = $("mvTlRedo"); if (u) u.disabled = !TL.undo.length; if (r) r.disabled = !TL.redo.length; }
  function dropVideo(k) { var R = mv.renders[String(k)]; if (R && R.video_url) { delete R.video_url; R.status = R.still_url ? "still" : ""; mv._rendersDirty = true; } }
  function shiftRenders(from, by) {       // re-key renders after scenes are added or removed
    var out = {};
    Object.keys(mv.renders).forEach(function (key) { var n = +key; out[String(n >= from ? n + by : n)] = mv.renders[key]; });
    mv.renders = out; mv._rendersDirty = true;
  }
  function splitAt(t) {
    var i = mv.scenes.findIndex(function (s) { return t > s.start && t < s.end; }); if (i < 0) return;
    var s = mv.scenes[i];
    if (t - s.start < MIN_SCENE || s.end - t < MIN_SCENE) { status("Too close to another cut.", "error"); return; }
    tlPush();
    var n = JSON.parse(JSON.stringify(s)); n.id = newId(); n.start = +t.toFixed(3); n.label = ""; delete n.frame_url;
    s.end = +t.toFixed(3);
    shiftRenders(i + 1, 1);
    if (mv.renders[String(i)]) { var st = mv.renders[String(i)].still_url; dropVideo(i); if (st) mv.renders[String(i + 1)] = { still_url: st, status: "still" }; }
    mv.scenes.splice(i + 1, 0, n); mv._sel = i + 1;
    status("Added scene " + (i + 2) + " at " + VT.fmt(t) + ".", "success");
    edited();
  }
  function mergeCut(k) {
    var a = mv.scenes[k], b = mv.scenes[k + 1]; if (!b) return;
    var hasStuff = (b.prompt || "").trim() || (b.cast || []).length && JSON.stringify(b.cast) !== JSON.stringify(a.cast) || b.frame_url || (b.location && b.location.mode !== "none" && JSON.stringify(b.location) !== JSON.stringify(a.location));
    if (hasStuff && !confirm("Remove the cut between scene " + (k + 1) + " and scene " + (k + 2) + "? Scene " + (k + 2) + "\u2019s prompt, cast and location are dropped; scene " + (k + 1) + "\u2019s are kept.")) return;
    tlPush();
    a.end = b.end; mv.scenes.splice(k + 1, 1);
    delete mv.renders[String(k + 1)]; shiftRenders(k + 2, -1); dropVideo(k);
    mv._sel = k; status("Merged into scene " + (k + 1) + ".", "success");
    edited();
  }
  function edited() { mv._rendersDirty = true; histRebase(); save(); renderScenes(); loadAllPhotos(); drawWave(); }
  function histRebase() {            // a timeline change moves words between scenes: that's not a change inside a scene
    mv.scenes.forEach(function (sc) { var h = H[sc.id] || (H[sc.id] = { undo: [], redo: [], last: null }); h.last = sceneState(sc); });
  }
  function startCutDrag(k, el, e) {
    if (!editable()) return;
    cutDrag = { k: k, el: el, t0: mv.scenes[k].end, moved: false, snap: tlSnap() };
    try { el.setPointerCapture(e.pointerId); } catch (x) {}
    e.preventDefault();
  }
  function moveCutDrag(e) {
    if (!cutDrag) return;
    var k = cutDrag.k, a = mv.scenes[k], b = mv.scenes[k + 1];
    var t = snapT(timeAt(cutDrag.el, e.clientX), e.shiftKey);
    t = Math.max(a.start + MIN_SCENE, Math.min(b.end - MIN_SCENE, t));
    if (Math.abs(t - a.end) > 0.001) { cutDrag.moved = true; a.end = b.start = +t.toFixed(3); drawWave(); renderStrip(); status("Cut " + (k + 1) + " → " + VT.fmt(t), ""); }
  }
  function endCutDrag() {
    if (!cutDrag) return;
    var d = cutDrag; cutDrag = null;
    if (d.moved) { tlPush(d.snap); justDragged = true; setTimeout(function () { justDragged = false; }, 50); dropVideo(d.k); dropVideo(d.k + 1); edited(); }
  }
  function renderSong() {
    var el = $("mvSongInfo");
    if (track && track.song_url) el.innerHTML = "Full song added" + (track.song_offset != null ? " · lined up " + (track.song_offset >= 0 ? "+" : "") + (+track.song_offset).toFixed(2) + " s" : "") + ' · <a href="' + esc(VT.abs(track.song_url)) + '" target="_blank" rel="noopener">play</a>';
    else el.textContent = "No full song yet — the final video will use the acapella.";
  }

  // ------------------------------------------------------------- vocal / instrumental lanes
  async function loadExtras() {
    bufWet = null; bufInst = null;
    var canWet = !!(track && track.raw_url && track.raw_url !== track.preview_url);
    Array.prototype.forEach.call(document.querySelectorAll("[data-vox]"), function (b) {
      b.classList.toggle("is-on", b.getAttribute("data-vox") === (canWet ? mixSet.vox : "dry"));
      if (b.getAttribute("data-vox") === "wet") { b.disabled = !canWet; b.title = canWet ? "The original vocal with its reverb and echo (listening only)" : "This track has no separate wet vocal"; }
    });
    laneUI();
    if (canWet) { try { bufWet = await VT.decode(VT.abs(track.raw_url)); } catch (e) {} }
    if (track && track.instrumental_url) {
      $("mvInstInfo").textContent = "Loading…";
      try { bufInst = await VT.decode(VT.abs(track.instrumental_url)); } catch (e) { bufInst = null; }
    }
    laneUI(); drawInst();
  }
  function laneUI() {
    $("mvVoxMute").classList.toggle("is-on", mixSet.voxMute); $("mvInstMute").classList.toggle("is-on", mixSet.instMute);
    $("mvVoxVol").value = mixSet.voxVol; $("mvInstVol").value = mixSet.instVol;
    var has = !!(track && track.instrumental_url), off = +(track && track.inst_offset || 0);
    $("mvInstInfo").textContent = has ? (bufInst ? VT.fmt(bufInst.duration, 0) + " · line-up " + (off >= 0 ? "+" : "") + off.toFixed(2) + " s" : "Loading…") : "None yet — add one to hear the full song";
    $("mvInstNudge").value = off.toFixed(2);
    $("mvInstNudge").disabled = !has; $("mvInstMute").disabled = !has; $("mvInstVol").disabled = !has;
    $("mvInstBar").classList.toggle("is-open", instOpen && has); $("mvInstBar").hidden = !has;
    $("mvInstToggle").textContent = instOpen ? "▾" : "▸"; $("mvInstToggle").disabled = !has;
    try { localStorage.setItem("airh-mv-mix", JSON.stringify(mixSet)); } catch (e) {}
  }
  function drawInst() {
    var cv = $("mvInstWave"); if (!cv || !buf) return;
    var W = cv.clientWidth || 600, H = instOpen ? 48 : 8, dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + "px";
    var g = cv.getContext("2d"); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
    if (!bufInst) return;
    var css = getComputedStyle(document.documentElement), col = css.getPropertyValue("--color-text-muted").trim() || "#888";
    var off = (track && track.inst_offset) || 0, dur = buf.duration, data = bufInst.getChannelData(0), sr = bufInst.sampleRate;
    g.fillStyle = col; g.globalAlpha = instOpen ? 0.8 : 0.45;
    for (var x = 0; x < W; x++) {
      var a = Math.floor(((x / W) * dur + off) * sr), b = Math.floor((((x + 1) / W) * dur + off) * sr), m = 0;
      if (b <= 0 || a >= data.length) continue;
      a = Math.max(0, a); b = Math.min(data.length, b);
      for (var k = a; k < b; k += 32) { var v = Math.abs(data[k]); if (v > m) m = v; }
      if (!instOpen) { if (m > 0.01) g.fillRect(x, 0, 1, H); continue; }
      var h = Math.max(1, Math.min(1, m * 1.4) * H); g.fillRect(x, (H - h) / 2, 1, h);
    }
  }
  async function uploadInst(file) {
    if (!file || !track) return;
    var fd = new FormData(); fd.append("instrumental", file);
    $("mvInstInfo").textContent = "Uploading and lining it up…";
    try {
      var r = await fetch(VT.base() + "/vocal-tracks/" + track.id + "/instrumental", { method: "POST", headers: { Authorization: "Bearer " + await token() }, body: fd });
      var d = await r.json(); if (!r.ok) throw new Error(d.detail || "HTTP " + r.status);
      track.instrumental_url = d.instrumental_url; track.inst_offset = d.offset;
      if (d.tempo) { track.bpm = d.tempo.bpm; track.beat0 = d.tempo.beat0; track.beats = d.tempo.beats; track.bpm_source = d.tempo.source; bpmUI(); }
      status("Instrumental added (" + d.how + "). Press Play to hear the full song.", "success");
      instOpen = true; loadExtras();
    } catch (e) { $("mvInstInfo").textContent = "Couldn\u2019t add it: " + e.message; }
  }


  // ------------------------------------------------------------- program monitor: the rendered scenes playing in time with the song
  var cursor = 0, lastPlayed = 0, monA = null, monB = null, monCur = null;
  function monPos() { return player.playing ? player.position() : cursor; }
  function sceneAt(t) {
    if (!mv || !mv.scenes) return -1;
    for (var i = 0; i < mv.scenes.length; i++) if (t >= mv.scenes[i].start && t < mv.scenes[i].end) return i;
    return -1;
  }
  function monSet(v, url) { v.setAttribute("data-u", url); v.src = url; v.preload = "auto"; }
  function monitor() {
    var box = $("mvMon"); if (!box || !mv) return;
    if (!monA) { monA = $("mvMonA"); monB = $("mvMonB"); }
    box.classList.toggle("is-port", mv.format !== "landscape");
    var t = monPos(), i = sceneAt(t), s = mv.scenes[i], R = i >= 0 ? ((mv.renders || {})[String(i)] || {}) : {};
    var url = R.video_url ? VT.abs(R.video_url) : "", img = $("mvMonStill"), msg = "";
    if (url) {
      var v = monA.getAttribute("data-u") === url ? monA : monB.getAttribute("data-u") === url ? monB : null;
      if (!v) { v = monCur === monA ? monB : monA; monSet(v, url); }
      var other = v === monA ? monB : monA, want = Math.max(0, t - s.start);
      if (v.readyState >= 1) {
        var end = (v.duration || want + 1) - 0.04;
        if (Math.abs(v.currentTime - Math.min(want, end)) > (player.playing ? 0.2 : 0.04)) { try { v.currentTime = Math.min(want, end); } catch (e) {} }
        if (player.playing && v.paused && want < end) v.play().catch(function () {});
        if ((!player.playing || want >= end) && !v.paused) v.pause();
      }
      if (v.hidden) v.hidden = false;
      if (!other.hidden) { other.hidden = true; }
      if (!other.paused) other.pause();
      img.hidden = true; monCur = v;
      var nR = player.playing && (mv.renders || {})[String(i + 1)], nu = nR && nR.video_url ? VT.abs(nR.video_url) : "";
      if (nu && other.getAttribute("data-u") !== nu) monSet(other, nu);          // load the next scene ahead, so the cut is clean
      var tk = currentTake(R); msg = "Scene " + (i + 1) + (tk ? " · take " + (tk.n || 1) + (tk.label ? " · " + tk.label : "") : "");
    } else {
      [monA, monB].forEach(function (x) { if (!x.paused) x.pause(); x.hidden = true; });
      var f = i >= 0 ? frameOf(i) : "";
      img.hidden = !f; if (f && img.getAttribute("src") !== f) img.setAttribute("src", f);
      msg = i < 0 ? "No scene here" : "Scene " + (i + 1) + (f ? " · first frame only, not rendered yet" : " · not rendered yet");
    }
    $("mvMonEmpty").hidden = !!url || (i >= 0 && !!frameOf(i));
    var lab = $("mvMonLabel"); if (lab.textContent !== msg) lab.textContent = msg;
    var tm = VT.fmt(t) + (buf ? " / " + VT.fmt(buf.duration) : ""); if ($("mvMonTime").textContent !== tm) $("mvMonTime").textContent = tm;
  }
  function playLabel() { $("mvPlay").textContent = player.playing ? "⏸ Pause" : "▶ Play"; }
  function playFrom(t) { if (!buf) return; cursor = Math.max(0, Math.min(t, buf.duration)); if (player.playing) player.play(buf, cursor, null); drawWave(); playLabel(); }
  function togglePlay() {
    if (!buf) return;
    if (player.playing) { cursor = player.position(); player.stop(true); }
    else { if (cursor >= buf.duration - 0.05) cursor = 0; player.play(buf, cursor, null); }
    drawWave(); playLabel();
  }

  // ------------------------------------------------------------- waveform
  function drawWave() {
    if (!peaks || !buf) return;
    VT.draw($("mvWave"), peaks, { dur: buf.duration, bounds: VT.boundsFrom(mv.scenes), sel: mv._sel, hp: hp,
      words: track && track.lyrics ? track.lyrics.words : null, view: { start: 0, span: buf.duration },
      playhead: player.playing ? player.position() : (cursor > 0 ? cursor : null) });
    drawBeats();
  }
  function drawBeats() {
    var cv = $("mvWave"), bt = beatTimes(); if (!cv || !bt.length || !buf) return;
    var g = cv.getContext("2d"), W = cv.width, H = cv.height, first = (track && track.beats && track.beats[0]) || bt[0], P = 60 / curBpm();
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    bt.forEach(function (t) {
      var bar = Math.round((t - first) / P) % 4 === 0, x = Math.round(t / buf.duration * W) + 0.5;
      g.strokeStyle = bar ? "rgba(255,160,60,.55)" : "rgba(255,160,60,.18)"; g.lineWidth = bar ? 1.5 : 1;
      g.beginPath(); g.moveTo(x, bar ? 0 : H * 0.78); g.lineTo(x, H); g.stroke();
    });
    g.restore();
  }
  function bpmUI() { return;
    var o = (mv && mv.output) || {}, el = $("mvBpm"); if (!el) return;
    if (document.activeElement !== el) el.value = o.bpm ? o.bpm : (track && track.bpm ? track.bpm : "");
    var src = o.bpm ? "set by you" + (track && track.bpm ? " · detected " + track.bpm : "")
      : track && track.bpm ? "from the " + (track.bpm_source || "music") + (track.beats ? " · " + track.beats.length + " beats" : "")
      : "add the instrumental, or type / tap it";
    $("mvBpmNote").title = o.bpm || (track && track.bpm) ? "Orange lines on the waveform are the beats; the bright ones mark every 4th beat (a bar)." : "The beat can't be found from vocals alone: add the instrumental or the full song.";
    $("mvBpmNote").textContent = src;
    $("mvSnap").value = snapMode();
  }
  async function detectBpm(quiet) { return;
    if (!track) return;
    $("mvBpmNote").textContent = "finding the beat…";
    try {
      var r = await fetch(VT.base() + "/vocal-tracks/" + track.id + "/bpm", { method: "POST", headers: { Authorization: "Bearer " + await token() } });
      var d = await r.json(); if (!r.ok) throw new Error(d.detail || "HTTP " + r.status);
      track.bpm = d.bpm; track.beat0 = d.beat0; track.beats = d.beats; track.bpm_source = d.source;
      if (!track.instrumental_url && d.source === "instrumental") { track.instrumental_url = "/files/" + track.id + "/instrumental.mp3"; track.inst_offset = 0; loadExtras(); }
      mv.output = Object.assign({}, mv.output); delete mv.output.bpm; save();
      if (!quiet) status("Tempo: " + d.bpm + " BPM (from the " + d.source + ").", "success");
    } catch (e) { if (!quiet) status("Couldn’t find the beat: " + e.message, "error"); }
    bpmUI(); drawWave();
  }
  var taps = [];

  // ------------------------------------------------------------- scenes
  function sceneWords(s) {
    if (!track || !track.lyrics || !track.lyrics.words) return [];
    var out = [];
    track.lyrics.words.forEach(function (w, k) { var m = (w.s + w.e) / 2; if (m >= s.start && m < s.end) out.push({ w: w, k: k }); });
    return out;
  }
  function autoWho(s) {
    var ws = sceneWords(s), a = false, b = false;
    ws.forEach(function (x) { var sp = x.w.sp || "A"; if (sp.indexOf("A") >= 0) a = true; if (sp.indexOf("B") >= 0) b = true; });
    if (!ws.length) a = true;
    return (a ? ["A"] : []).concat(b ? ["B"] : []);
  }
  function who(s) { return s.who && s.who.length ? s.who : autoWho(s); }
  function renderScenes() {
    var el = $("mvScenes");
    if (!track) { el.innerHTML = '<p class="frame-res">This music video’s track was deleted.</p>'; return; }
    var noLyr = !(track.lyrics && track.lyrics.words && track.lyrics.words.length);
    $("mvLyrBanner").hidden = !noLyr;
    el.innerHTML = mv.scenes.map(function (s, i) {
      var R = mv.renders[String(i)] || {}, ws = sceneWords(s), len = s.end - s.start, loc = s.location || { mode: "none" }, hasB = hasBIn(s), f = frameOf(i);
      var chips = ws.length ? ws.map(function (x) {
        return '<button type="button" class="mv-w sp-' + (x.w.sp || "none") + '" data-k="' + x.k + '" title="Click: who sings this word">' + esc(x.w.w) + "</button>";
      }).join("") : '<span class="frame-res" style="margin:0;">' + (noLyr ? "No lyrics yet." : "No words in this scene.") + "</span>";
      var stat = liveChip(i) || (R.status && R.status !== "working" && R.status !== "queued" || R.status && !(mv._live) ? '<span class="vsp-chip m-' + ({ done: "dry", working: "processing", queued: "processing", error: "error" }[R.status] || "raw") + '">' + esc({ done: "Rendered", working: "Rendering…", queued: "Queued", error: "Failed", still: "First frame ready" }[R.status] || R.status) + "</span>" : "");
      var prev = R.video_url ? '<video src="' + esc(VT.abs(R.video_url)) + '"' + (f ? ' poster="' + esc(f) + '"' : "") + ' controls playsinline preload="metadata"></video>'
               : f ? '<img alt="First frame" src="' + esc(f) + '" />' : placeholder(i, true);
      return '<div class="mv-scene" data-i="' + i + '">' +
        '<div class="mv-scene-head"><span class="mv-n">Scene ' + (i + 1) + '</span>' +
          '<input class="mv-label" data-f="label" maxlength="60" placeholder="Name (e.g. Hook)" value="' + esc(s.label || "") + '" />' +
          '<span class="mv-time">' + VT.fmt(s.start) + " – " + VT.fmt(s.end) + " <small>(" + len.toFixed(1) + " s)</small></span>" +
          '<button type="button" class="btn btn-secondary btn-small" data-act="play">▶</button>' + stat +
          '<span class="mv-hist" title="Undo / redo changes in this scene only"><button type="button" data-act="undo" aria-label="Undo in scene ' + (i + 1) + '"' + (H[s.id] && H[s.id].undo.length ? "" : " disabled") + '>' + UNDO_SVG + '</button>' +
          '<button type="button" data-act="redo" aria-label="Redo in scene ' + (i + 1) + '"' + (H[s.id] && H[s.id].redo.length ? "" : " disabled") + '>' + REDO_SVG + "</button></span>" +
          '<span class="mv-sc-tools"><button type="button" class="btn btn-secondary btn-small" data-act="copyset" title="Copy everything set in this scene (cast, styles, place, time of day, shot, engine, resolution, camera, prompt, first frame)">Copy settings</button>' +
          '<button type="button" class="btn btn-secondary btn-small" data-act="pasteset"' + (getClip() ? "" : " disabled") + '>Paste settings</button>' +
          '<button type="button" class="btn btn-secondary btn-small" data-act="savepreset" title="Save this scene to your presets, for any music video">Save preset</button>' +
          '<button type="button" class="btn btn-secondary btn-small" data-act="presets" title="Use a saved preset in this scene">Presets…</button></span></div>' +
        '<div class="mv-scene-body"><div class="mv-col">' +
          '<div class="mv-words">' + chips + "</div>" +
          (ws.length ? '<div class="mv-sp-tools"><span>Who sings:</span>' + ["A", "B", "AB"].map(function (k) {
            return '<button type="button" class="mv-sp-all sp-' + k + '" data-sp="' + k + '"' + ((k !== "A" && !hasB) ? " disabled title=\"Nobody sings B in this scene\"" : "") + ">All " + (k === "AB" ? "both" : k) + "</button>";
          }).join("") + '<button type="button" class="mv-sp-all" data-sp="">Clear</button></div>' : "") +
          castHtml(i, s) +
          '<div class="mv-row"><label>Shot <select data-f="shot">' + Object.keys(SHOTS).map(function (k) { return '<option value="' + k + '"' + (s.shot === k ? " selected" : "") + ">" + SHOTS[k] + "</option>"; }).join("") + "</select></label>" +
            '<label>Engine <select data-f="engine">' + Object.keys(ENGINES).map(function (k) { return '<option value="' + k + '"' + ((s.engine || "auto") === k ? " selected" : "") + ">" + ENGINES[k] + "</option>"; }).join("") + "</select></label>" +
            '<label title="Size this scene is made at">Resolution <select data-f="res">' + opts([["", "Video setting"], ["480p", "480p"], ["720p", "720p"], ["1080p", "1080p (SeedVR2)"], ["4k", "4K (SeedVR2)"], ["custom", "Custom"]], s.res || "") + "</select></label>" +
            (s.res === "custom" ? '<label>Size <input type="text" data-f="res_custom" maxlength="11" placeholder="2560x1440" value="' + esc(s.res_custom || "") + '" style="width:110px" /></label>' : "") + "</div>" +
            viewHtml(s) + camHtml(s) +
          '<label class="mv-prompt-l">Scene prompt <textarea data-f="prompt" rows="2" placeholder="What happens in this scene: action, camera, wardrobe…">' + esc(s.prompt || "") + "</textarea></label>" +
          locHtml(i, loc) +
        "</div>" +
        '<div class="mv-col mv-col-prev"><div class="mv-prev">' + prev + "</div>" +
          (R.video_url ? takeHtml(i, R) : "") +
          (R.error ? '<p class="form-status error" style="margin:4px 0 0;">' + esc(R.error) + "</p>" : "") +
          '<div class="mv-prev-act"><button type="button" class="btn btn-secondary btn-small" data-act="still"' + (s.frame_url ? ' title="Uses your image"' : "") + ">" + (s.frame_url ? "Use my image" : R.still_url ? "New first frame" : "Make first frame") + "</button>" +
          '<button type="button" class="btn btn-primary btn-small" data-act="video">' + (R.video_url ? "Render again" : "Render scene") + "</button></div>" +
          '<div class="mv-prev-act">' + (s.frame_url ? '<button type="button" class="btn btn-secondary btn-small" data-act="noframe">Remove my image</button>'
            : '<label class="btn btn-secondary btn-small mv-frame-btn">Use my own image<input type="file" accept="image/*" class="mv-frame-file" hidden /></label>') + "</div></div>" +
        "</div></div>";
    }).join("");
    pickify(el); renderStrip(); updateButtons();
  }
  var TODS = { morning: "Morning", noon: "Noon", evening: "Evening", night: "Night" };
  var genJobs = {};                 // scene index -> set job running
  function setsHtml(i, loc) {
    var sets = mv.sets || [];
    if (!sets.length) return "";
    return '<div class="mv-sets"><span class="mv-sets-l">Your scenes</span>' + sets.map(function (st) {
      return '<button type="button" class="mv-set' + (loc.mode === "set" && loc.set_id === st.id ? " is-on" : "") + '" data-set="' + esc(st.id) + '" title="' + esc(st.prompt + (st.tod ? " · " + TODS[st.tod] : "")) + '">' +
        '<img alt="" loading="lazy" src="' + esc(VT.abs(st.url)) + '" /><span>' + esc(st.prompt) + "</span></button>";
    }).join("") + "</div>";
  }
  function remaining() {
    return mv.scenes.map(function (s, i) { return i; }).filter(function (i) { return !(mv.renders[String(i)] || {}).video_url; });
  }
  function updateButtons() {
    if (!mv) return;
    var left = remaining().length, done = mv.scenes.length - left, busy = mv.status === "rendering";
    $("mvRenderAll").hidden = done > 0;                 // the one-click way, until you start working scene by scene
    $("mvRenderRest").hidden = done === 0 || left === 0; $("mvExport").hidden = done === 0;
    $("mvRenderRest").textContent = "Render the " + left + " scene" + (left === 1 ? "" : "s") + " not made yet";
    $("mvRenderRest").disabled = busy; $("mvExport").disabled = busy; $("mvRenderAll").disabled = busy;
    $("mvExport").textContent = left ? "Export video (" + left + " unrendered scene" + (left === 1 ? " shows its" : "s show their") + " first frame)" : "Export video";
  }
  function locHtml(i, loc) {
    var m = loc.mode || "none", sc = mv.scenes[i], job = genJobs[i];
    var tabs = '<div class="mv-loc-tabs">' + [["none", "No location"], ["place", "Find a place"], ["photo", "My photo"]].map(function (t) {
      return '<button type="button" data-loc="' + t[0] + '" class="' + (m === t[0] ? "is-on" : "") + '">' + t[1] + "</button>";
    }).join("") + (i > 0 ? '<button type="button" data-loc="prev">Same as scene ' + i + "</button>" : "") +
      '<span class="mv-gen"><button type="button" class="btn btn-primary btn-small" data-act="genset"' + (job ? " disabled" : "") + ">" + (job ? "Generating…" : "Generate scene") + "</button>" +
      '<input type="text" class="mv-gen-q" maxlength="400" placeholder="e.g. Lagos, Africa at night with the candle torches lit" value="' + esc(sc._genq || "") + '" /></span></div>' +
      '<div class="mv-tod"><span>Time of day</span>' + [["", "Any"]].concat(Object.keys(TODS).map(function (k) { return [k, TODS[k]]; })).map(function (t) {
        return '<button type="button" data-tod="' + t[0] + '" class="mv-tl' + ((sc.tod || "") === t[0] ? " is-on" : "") + '">' + tileHtml({ icon: ic(TOD_IC[t[0]] || "clock"), label: t[1] }) + "</button>";
      }).join("") + "</div>" + setsHtml(i, loc);
    var body = "";
    if (m === "place") {
      body = '<div class="mv-loc-search"><input type="text" class="mv-loc-q" placeholder="e.g. Ocean Drive, Miami Beach" value="' + esc(loc.query || "") + '" /><button type="button" class="btn btn-secondary btn-small" data-act="find">Find</button></div>' +
        '<div class="mv-loc-res"></div>' +
        (loc.lat != null ? '<div class="mv-loc-pick"><iframe class="mv-map" loading="lazy" title="Map" src="https://www.openstreetmap.org/export/embed.html?bbox=' +
          (loc.lon - 0.006) + "%2C" + (loc.lat - 0.004) + "%2C" + (+loc.lon + 0.006) + "%2C" + (+loc.lat + 0.004) + "&layer=mapnik&marker=" + loc.lat + "%2C" + loc.lon + '"></iframe>' +
          '<div class="mv-loc-name">' + esc(loc.name || "") + "</div>" +
          '<div class="mv-photos" data-i="' + i + '"><span class="frame-res" style="margin:0;">Loading free photos of this place…</span></div></div>' : "");
    } else if (m === "photo") {
      body = '<label class="vs-drop mv-loc-drop" data-kind="image"><input type="file" accept="image/*" class="mv-loc-file" /><span class="vs-drop-ui"><span class="vs-drop-txt"><strong>Upload a photo of the location</strong><small>Click or drop</small></span></span></label>';
    }
    if (loc.photo_url) body += '<div class="mv-loc-chosen"><img alt="" src="' + esc(VT.abs(loc.photo_url)) + '" /><span>' + esc(loc.photo_credit || (m === "photo" ? "Your photo" : "Reference photo")) + '</span><button type="button" class="btn btn-secondary btn-small" data-act="nophoto">' + (m === "set" ? "Remove" : "Remove photo") + "</button></div>";
    if (m === "place" && loc.name && !loc.photo_url) body += '<p class="frame-res" style="margin:4px 0 0;">No photo picked: the place is described in words only. Pick a photo above for a closer match.</p>';
    return '<div class="mv-loc"><span class="vs-label">Location</span>' + tabs + body + "</div>";
  }
  function after(i) { var y = window.scrollY; renderScenes(); loadAllPhotos(); window.scrollTo(0, y); }

  // ------------------------------------------------------------- locations: OpenStreetMap search + free Wikimedia photos
  async function findPlace(i, q) {
    var res = document.querySelector('.mv-scene[data-i="' + i + '"] .mv-loc-res'); if (!res) return;
    res.innerHTML = '<span class="frame-res" style="margin:0;">Searching…</span>';
    try {
      var r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=0&q=" + encodeURIComponent(q), { headers: { "Accept-Language": "en" } });
      var list = await r.json();
      res.innerHTML = list.length ? list.map(function (p, k) {
        return '<button type="button" class="mv-place" data-k="' + k + '" data-lat="' + p.lat + '" data-lon="' + p.lon + '" data-name="' + esc(p.display_name) + '">' + esc(p.display_name) + "</button>";
      }).join("") : '<span class="frame-res" style="margin:0;">Nothing found. Try a different spelling, or add the city.</span>';
    } catch (e) { res.innerHTML = '<span class="frame-res" style="margin:0;">Couldn’t search right now.</span>'; }
  }
  var photoCache = {};
  async function loadPhotos(i) {
    var s = mv.scenes[i], loc = s && s.location; if (!loc || loc.mode !== "place" || loc.lat == null) return;
    var box = document.querySelector('.mv-photos[data-i="' + i + '"]'); if (!box) return;
    var key = loc.lat + "," + loc.lon + "|" + (loc.query || "");
    try {
      var list = photoCache[key];
      if (!list) {
        var base = "https://commons.wikimedia.org/w/api.php?format=json&origin=*&action=query&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=640";
        var geo = base + "&generator=geosearch&ggsnamespace=6&ggsradius=800&ggslimit=24&ggscoord=" + loc.lat + "%7C" + loc.lon;
        var txt = base + "&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=" + encodeURIComponent((loc.query || loc.name || "").split(",").slice(0, 2).join(" ") + " filetype:bitmap");
        var parts = await Promise.all([geo, txt].map(function (u) { return fetch(u).then(function (r) { return r.json(); }).catch(function () { return {}; }); }));
        var seen = {}; list = [];
        parts.forEach(function (d) {
          Object.values((d.query && d.query.pages) || {}).forEach(function (p) {
            var ii = p.imageinfo && p.imageinfo[0]; if (!ii || seen[p.title]) return;
            if (!/\.(jpe?g|png|webp)$/i.test(p.title)) return;
            seen[p.title] = 1;
            var md = ii.extmetadata || {}, by = md.Artist ? md.Artist.value.replace(/<[^>]+>/g, "").trim() : "", lic = md.LicenseShortName ? md.LicenseShortName.value : "";
            list.push({ thumb: ii.thumburl || ii.url, url: ii.url, page: ii.descriptionurl, credit: (by ? by + ", " : "") + (lic || "Wikimedia Commons") });
          });
        });
        photoCache[key] = list;
      }
      box.innerHTML = list.length ? list.slice(0, 18).map(function (p, k) {
        return '<button type="button" class="mv-photo' + (loc.photo_url === p.url ? " is-on" : "") + '" data-k="' + k + '" title="' + esc(p.credit) + '"><img loading="lazy" alt="" src="' + esc(p.thumb) + '" /></button>';
      }).join("") + '<p class="frame-res mv-photo-note">Free photos from Wikimedia Commons (credit is saved with the scene). Pick one to match, or leave it and the place is described in words.</p>'
        : '<span class="frame-res" style="margin:0;">No free photos found here. Use “My photo”, or leave it: the place is described in words.</span>';
      box._list = list;
    } catch (e) { box.innerHTML = '<span class="frame-res" style="margin:0;">Couldn’t load photos.</span>'; }
  }
  async function uploadImage(file) {
    var CLOUD = typeof CLOUDINARY_CLOUD_NAME !== "undefined" ? CLOUDINARY_CLOUD_NAME : "xif5o0uw";
    var PRESET = typeof CLOUDINARY_UPLOAD_PRESET !== "undefined" ? CLOUDINARY_UPLOAD_PRESET : "ai_resource_hub_gallery";
    var fd = new FormData(); fd.append("file", file); fd.append("upload_preset", PRESET);
    var r = await fetch("https://api.cloudinary.com/v1_1/" + CLOUD + "/image/upload", { method: "POST", body: fd });
    var d = await r.json(); if (!d.secure_url) throw new Error((d.error && d.error.message) || "upload failed");
    return d.secure_url;
  }
  async function uploadLocPhoto(i, file) {
    if (!file || !/^image\//.test(file.type)) return;
    status("Uploading your location photo…");
    try {
      var url = await uploadImage(file);
      mv.scenes[i].location = { mode: "photo", photo_url: url, photo_credit: "Your photo" }; save(); after(i); status("Photo added.", "success");
    } catch (e) { status("Couldn’t upload the photo: " + e.message, "error"); }
  }
  async function uploadFrame(i, file) {
    if (!file || !/^image\//.test(file.type)) return;
    status("Uploading your image for scene " + (i + 1) + "…");
    try { mv.scenes[i].frame_url = await uploadImage(file); save(); after(i); status("Scene " + (i + 1) + " will start from your image.", "success"); }
    catch (e) { status("Couldn’t upload the image: " + e.message, "error"); }
  }

  // ------------------------------------------------------------- copy for Claude / ChatGPT, paste reply
  function aiRequest() {
    var A = artist("A") || {}, B = artist("B") || {};
    var nm = function (a) { return a.handle === "__orig" ? (a.desc || "an original artist") : a.handle ? "@" + a.handle : "the artist"; };
    var lines = mv.scenes.map(function (s, i) {
      var ws = sceneWords(s), lyr = ws.map(function (x) { return x.w.w; }).join(" ");
      var sp = {}; ws.forEach(function (x) { sp[x.w.sp || "A"] = 1; });
      var loc = s.location || {}; var place = loc.name || loc.query || (loc.mode === "photo" ? "(my own location photo)" : loc.mode === "set" ? (loc.photo_credit || "").replace(/^Generated scene: /, "") : "");
      return "Scene " + (i + 1) + " (" + VT.fmt(s.start, 0) + "–" + VT.fmt(s.end, 0) + ", " + (s.end - s.start).toFixed(0) + " s)" +
        (s.label ? " [" + s.label + "]" : "") + " — in it: " + (sceneCast(s).map(function (m) {
          return m.role === "artist" ? "Artist " + (m.sings || "A") : ROLES[m.role] + " (" + castName(m) + ")"; }).join(", ") || "nobody yet") +
        (Object.keys(sp).length > 1 ? " (" + Object.keys(sp).map(function (k) { return SPN[k]; }).join(", ") + " sing)" : "") +
        (place ? " — location: " + place : "") + (s.tod ? " — time of day: " + TODS[s.tod].toLowerCase() : "") + "\n   Lyrics: " + (lyr || "(no vocals)");
    }).join("\n");
    return "I'm making a music video for my song \"" + mv.title + "\" (" + (mv.format === "landscape" ? "16:9 wide" : "9:16 vertical") + ").\n" +
      (castMode() ? "Each scene has its own cast (artists sing; dancers, backup dancers and extras don't).\n" : "Artist A: " + nm(A) + (B.handle ? "\nArtist B: " + nm(B) : "") + "\n") +
      (mv.master_prompt ? "My idea for the overall look so far: " + mv.master_prompt + "\n" : "") +
      "\nHere are the scenes in order, with the lyrics sung in each:\n" + lines + "\n\n" +
      "Please write:\n1) MASTER — one paragraph for the overall look that every scene shares: style, era, color grade, lighting, camera feel, wardrobe. No artist names.\n" +
      "2) One SCENE line per scene (1–2 sentences): what we see and what the artists, dancers and extras do, the shot and camera move, matching the lyrics and the location, consistent with the master look. Refer to the artists as \"Artist A\" and \"Artist B\".\n\n" +
      "Reply ONLY in this exact format, nothing else:\nMASTER: ...\nSCENE 1: ...\nSCENE 2: ...\n(one SCENE line for every scene, " + mv.scenes.length + " in total)";
  }
  function applyReply(text) {
    var m = text.match(/MASTER\s*[:\-–]\s*([\s\S]*?)(?=\n\s*\**\s*SCENE\s*\d+|$)/i), n = 0;
    if (m) mv.master_prompt = m[1].replace(/\*+/g, "").trim();
    var re = /SCENE\s*(\d+)\s*[:\-–]\s*([\s\S]*?)(?=\n\s*\**\s*SCENE\s*\d+\s*[:\-–]|$)/gi, x;
    while ((x = re.exec(text))) { var k = +x[1] - 1; if (mv.scenes[k]) { mv.scenes[k].prompt = x[2].replace(/\*+/g, "").trim(); n++; } }
    if (!m && !n) { status("Couldn’t find MASTER: or SCENE lines in that reply.", "error"); return; }
    $("mvMaster").value = mv.master_prompt || ""; save(); renderScenes(); loadAllPhotos();
    status("Filled in " + (m ? "the master look and " : "") + n + " scene prompt" + (n === 1 ? "" : "s") + ".", "success");
  }
  function loadAllPhotos() { mv.scenes.forEach(function (_, i) { loadPhotos(i); }); }

  // ------------------------------------------------------------- full song upload (lined up with the acapella on the server)
  async function uploadSong(file) {
    if (!file || !track) return;
    var fd = new FormData(); fd.append("song", file);
    $("mvSongInfo").textContent = "Uploading the full song and lining it up with the vocals…";
    try {
      var r = await fetch(VT.base() + "/vocal-tracks/" + track.id + "/song", { method: "POST", headers: { Authorization: "Bearer " + await token() }, body: fd });
      if (!r.ok) { var t = ""; try { t = (await r.json()).detail; } catch (e) {} throw new Error(t || "HTTP " + r.status); }
      var d = await r.json(); track.song_url = d.song_url; track.song_offset = d.offset; renderSong();
      if (d.tempo) { track.bpm = d.tempo.bpm; track.beat0 = d.tempo.beat0; track.beats = d.tempo.beats; track.bpm_source = d.tempo.source; bpmUI(); drawWave(); }
    } catch (e) { $("mvSongInfo").textContent = "Couldn’t add the song: " + e.message; }
  }

  // ------------------------------------------------------------- render (the render service does the work and writes renders back)
  async function render(scenes, step, final) {
    if (!mv) return;
    var A = artist("A");
    if (!castMode() && (!A || !A.handle)) { status("Pick Artist A first (a character, or an original person), or cast each scene.", "error"); return; }
    if (castMode() && mv.scenes.some(function (s) { return (s.cast || []).some(function (m) { return !m.handle; }); })) { status("Someone in a scene's cast isn’t picked yet.", "error"); return; }
    await saveNow();
    var fd = new FormData(); fd.append("scenes", scenes); fd.append("step", step); fd.append("final", final ? "1" : "0");
    var o = mv.output || {};
    fd.append("res", o.export_res || o.res || "720p"); fd.append("custom", o.custom || ""); fd.append("audio", o.export_audio || "auto");
    fd.append("upscale", o.export_upscale === false ? "0" : "1");
    status("Sending to your GPU…");
    try {
      var r = await fetch(VT.base() + "/music-videos/" + mv.id + "/render", { method: "POST", headers: { Authorization: "Bearer " + await token() }, body: fd });
      if (!r.ok) { var t = ""; try { t = (await r.json()).detail; } catch (e) {} throw new Error(t || "HTTP " + r.status); }
      var d = await r.json(); mv.status = "rendering"; mv.job_id = d.job_id; renderList(); pollJob(d.job_id);
    } catch (e) { status("Couldn’t start: " + e.message, "error"); }
  }
  function pollJob(id) {
    clearTimeout(pollT);
    pollT = setTimeout(async function () {
      try {
        var r = await fetch(VT.base() + "/jobs/" + id, { headers: { Authorization: "Bearer " + await token() } });
        if (r.status === 404) { status("The render service restarted; finished scenes are kept.", "error"); await refreshRow(); return; }
        var j = await r.json();
        var hadLive = !!mv._live;
        mv._live = j.meta && j.meta.live ? { d: j.meta.live, got: Date.now() } : (j.status === "queued" ? null : mv._live);
        if (j.status === "done" || j.status === "error" || j.status === "cancelled") mv._live = null;
        if (mv._live && (!hadLive || !document.querySelector('[data-live="' + mv._live.d.scene + '"]'))) { renderScenes(); loadAllPhotos(); }
        updateLive();
        var p = Math.max(2, Math.min(99, j.progress || 0)); $("mvProg").style.display = ""; $("mvProgFill").style.width = p + "%"; $("mvProgLabel").textContent = (j.stage || "Working…") + (j.queue_position ? " · " + j.queue_position + " in line" : "") + (j.eta_seconds && j.status === "processing" ? " · " + fmtLeft(j.eta_seconds) + " for everything" : "");
        await refreshRow();
        if (j.status === "done" || j.status === "error" || j.status === "cancelled") {
          renderScenes(); loadAllPhotos();
          $("mvProg").style.display = "none"; status(j.status === "done" ? "Done." : "Stopped: " + (j.error || j.status), j.status === "done" ? "success" : "error"); loadMVs(); return;
        }
        pollJob(id);
      } catch (e) { pollJob(id); }
    }, 3500);
  }
  async function genSet(i, text) {
    text = (text || "").trim();
    if (!text) { status("Describe the scene to generate, e.g. \u201cLagos, Africa at night with the candle torches lit\u201d.", "error"); return; }
    var sc = mv.scenes[i]; sc._genq = text;
    var fd = new FormData(); fd.append("prompt", text); fd.append("tod", sc.tod || "");
    genJobs[i] = "starting"; after(i);
    try {
      var r = await fetch(VT.base() + "/music-videos/" + mv.id + "/sets", { method: "POST", headers: { Authorization: "Bearer " + await token() }, body: fd });
      var d = await r.json(); if (!r.ok) throw new Error(d.detail || "HTTP " + r.status);
      genJobs[i] = d.job_id; status("Generating the scene on your GPU…", "");
      (function wait() { setTimeout(async function () {
        try {
          var j = await (await fetch(VT.base() + "/jobs/" + d.job_id, { headers: { Authorization: "Bearer " + await token() } })).json();
          if (j.status === "done" || j.status === "error" || j.status === "cancelled") {
            delete genJobs[i];
            var rr = await client.from("music_videos").select("sets").eq("id", mv.id).maybeSingle();
            if (rr.data) mv.sets = rr.data.sets || [];
            var made = (mv.sets || []).filter(function (x) { return x.job === d.job_id; })[0];
            if (made) { var s2 = mv.scenes[i]; if (s2 && s2.id === sc.id) { s2.location = { mode: "set", set_id: made.id, photo_url: made.url, photo_credit: "Generated scene: " + made.prompt }; save(); } status("Scene generated. It\u2019s under \u201cYour scenes\u201d in every scene.", "success"); }
            else status("Couldn\u2019t generate the scene: " + (j.error || j.status), "error");
            renderScenes(); loadAllPhotos(); return;
          }
          status("Generating the scene… " + (j.stage || ""), ""); wait();
        } catch (x) { wait(); }
      }, 2500); })();
    } catch (e) { delete genJobs[i]; after(i); status("Couldn\u2019t start: " + e.message, "error"); }
  }
  async function refreshRow() {
    var r = await client.from("music_videos").select("renders,status,final_url,progress,error").eq("id", mv.id).maybeSingle();
    if (r.data) { var ch = JSON.stringify(r.data.renders) !== JSON.stringify(mv.renders) || r.data.final_url !== mv.final_url; Object.assign(mv, r.data); mv.renders = mv.renders || {}; if (ch) { renderScenes(); loadAllPhotos(); renderFinal(); } }
  }
  function renderFinal() {
    var w = $("mvFinalWrap");
    var ex = (mv.progress && mv.progress.export) || null;
    $("mvFinalInfo").textContent = ex && ex.w ? ex.w + "×" + ex.h + (ex.audio ? " · sound: " + ex.audio : "") + (ex.upscaled ? " · " + ex.upscaled + " scene" + (ex.upscaled === 1 ? "" : "s") + " upscaled" : "") : "";
    if (mv.final_url) { w.hidden = false; var u = VT.abs(mv.final_url) + "?v=" + Date.parse(mv.updated_at || "") ; if ($("mvFinalVideo").getAttribute("data-u") !== u) { $("mvFinalVideo").src = u; $("mvFinalVideo").setAttribute("data-u", u); } $("mvFinalDl").href = u; }
    else w.hidden = true;
  }

  // ------------------------------------------------------------- saving
  function save(soon) { if (!mv) return; histSoon(); $("mvSaved").textContent = "Saving…"; clearTimeout(saveT); saveT = setTimeout(saveNow, soon ? 900 : 300); }
  async function saveNow() {
    clearTimeout(saveT); if (!mv) return;
    refreshDanceSnapshots();
    var body = { title: mv.title, format: mv.format, engine: mv.engine, master_prompt: mv.master_prompt || "",
      artists: mv.artists, cast_mode: mv.cast_mode || "main", output: mv.output || {}, scenes: mv.scenes.map(function (s) { var c = Object.assign({}, s); delete c._open; return c; }), updated_at: new Date().toISOString() };
    if (mv._rendersDirty) { body.renders = mv.renders; mv._rendersDirty = false; }
    if (mv._setsDirty) { body.sets = mv.sets; mv._setsDirty = false; }
    var r = await client.from("music_videos").update(body).eq("id", mv.id);
    $("mvSaved").textContent = r.error ? "Couldn’t save: " + r.error.message : "Saved";
  }
  function saveLyricsNow() { clearTimeout(lyrT); if (track && track.lyrics) client.from("vocal_tracks").update({ lyrics: track.lyrics }).eq("id", track.id); }
  function saveLyrics() {
    histSoon();
    clearTimeout(lyrT);
    lyrT = setTimeout(async function () { if (track && track.lyrics) await client.from("vocal_tracks").update({ lyrics: track.lyrics }).eq("id", track.id); }, 600);
  }

  // ------------------------------------------------------------- events
  function wire() {
    $("mvNewBtn").addEventListener("click", function () { showNew($("mvNewBox").hidden); });
    $("mvCreate").addEventListener("click", createMV);
    $("mvList").addEventListener("click", function (e) {
      var x = e.target.closest("[data-delmv]"); if (x) { deleteMV(x.getAttribute("data-delmv")); return; }
      var rn = e.target.closest("[data-renmv]");
      if (rn) { var li = rn.closest(".vt-li"); startRename(rn.getAttribute("data-renmv"), li && li.querySelector(".vsp-track-name")); return; }
      if (e.target.closest(".mv-ren-in")) return;
      var b = e.target.closest(".vsp-track"); if (b) openMV(b.getAttribute("data-id"));
    });
    $("mvTitle").addEventListener("input", function () { mv.title = this.value; $("mvHeadTitle").textContent = this.value; var m = mvs.filter(function (x) { return x.id === mv.id; })[0]; if (m) m.title = this.value; save(true); });
    $("mvTitle").addEventListener("change", renderList);
    $("mvHeadRen").addEventListener("click", function () { if (mv) startRename(mv.id, $("mvHeadTitle")); });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="mvFormat"]'), function (r) { r.addEventListener("change", function () { mv.format = this.value; var root = document.querySelector(".mvc"); if (root) root.setAttribute("data-format", mv.format); save(); }); });
    $("mvEngine").addEventListener("change", function () { mv.engine = this.value; save(); });
    $("mvMaster").addEventListener("input", function () { mv.master_prompt = this.value; save(true); });
    ["A", "B"].forEach(function (k) {
      $("mvArt" + k).addEventListener("change", function () {
        var c = chars.filter(function (x) { return x.handle === this.value; }.bind(this))[0];
        setArtist(k, { handle: this.value, name: c ? c.name : (this.value === "__orig" ? "Original" : "") });
        $("mvArtDesc" + k).hidden = this.value !== "__orig"; thumb(k); save(); renderScenes(); loadAllPhotos();
      });
      $("mvArtDesc" + k).addEventListener("input", function () { setArtist(k, { desc: this.value }); save(true); });
    });
    $("mvSongFile").addEventListener("change", function () { uploadSong(this.files[0]); });
    $("mvCopyAI").addEventListener("click", async function () {
      var t = aiRequest();
      try { await navigator.clipboard.writeText(t); status("Copied. Paste it into Claude or ChatGPT, then paste the reply below.", "success"); }
      catch (e) { $("mvPasteBox").hidden = false; $("mvPasteText").value = t; status("Copy the request from the box below.", ""); }
      $("mvPasteBox").hidden = false;
    });
    $("mvPasteApply").addEventListener("click", function () { applyReply($("mvPasteText").value || ""); });
    $("mvRenderAll").addEventListener("click", function () { render("all", "all", true); });
    $("mvFirstFrames").addEventListener("click", function () { render("all", "still", false); });

    $("mvResplit").addEventListener("click", function () {
      if (!track || !confirm("Rebuild the scenes from the track’s current pieces? Scene prompts and locations are kept for pieces that start at the same time.")) return;
      tlPush();
      var old = mv.scenes; mv.scenes = scenesFromTrack(track).map(function (n) { var o = old.filter(function (x) { return Math.abs(x.start - n.start) < 0.05; })[0]; return o ? Object.assign({}, o, { start: n.start, end: n.end }) : n; });
      mv.renders = {}; mv._rendersDirty = true; save(); renderScenes(); loadAllPhotos(); drawWave();
    });
    $("mvSplitLen").addEventListener("change", function () { if (!mv) return; mv.output = Object.assign({}, mv.output, { split_len: +this.value }); save(); });
    $("mvAutoSplit").addEventListener("click", function () {
      if (!mv) return;
      var busy = Object.keys(mv.renders || {}).length || mv.scenes.some(sceneTouched);
      if (busy && !confirm("Split the whole song again into scenes of up to " + splitLen() + " s? Settings stay on scenes that still start at the same time; rendered clips have to be made again. You can undo this.")) return;
      autoSplit(splitLen());
    });
    $("mvDelete").addEventListener("click", function () { if (mv) deleteMV(mv.id); });
    // Jump buttons (bottom right, above Help): top · previous scene · next scene · bottom
    (function () {
      var I = { top: "M7 11l5-5 5 5M7 18l5-5 5 5", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6", bottom: "M7 6l5 5 5-5M7 13l5 5 5-5" };
      var T = { top: "All the way to the top", up: "Previous scene", down: "Next scene", bottom: "All the way to the bottom" };
      var box = document.createElement("div"); box.className = "mv-jump";
      box.innerHTML = ["top", "up", "down", "bottom"].map(function (k) {
        return '<button type="button" data-j="' + k + '" title="' + T[k] + '" aria-label="' + T[k] + '"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + I[k] + '"/></svg></button>';
      }).join("");
      document.body.appendChild(box);
      function head() { var h = document.querySelector(".site-header"); return (h ? h.getBoundingClientRect().height : 70) + 12; }
      function cards() { return Array.prototype.slice.call(document.querySelectorAll(".mv-scene")); }
      function go(y) { window.scrollTo({ top: Math.max(0, y), behavior: "smooth" }); }
      function toCard(c) { go(c.getBoundingClientRect().top + window.scrollY - head()); }
      box.addEventListener("click", function (e) {
        var b = e.target.closest("[data-j]"); if (!b) return;
        var k = b.getAttribute("data-j"), cs = cards(), off = head();
        if (k === "top") return go(0);
        if (k === "bottom") return go(document.documentElement.scrollHeight);
        // the scene at the top of the screen now: the last one whose top is at or above the header line
        var cur = -1; cs.forEach(function (c, i) { if (c.getBoundingClientRect().top <= off + 8) cur = i; });
        if (k === "down") { var n = cs[cur + 1]; if (n) toCard(n); else go(document.documentElement.scrollHeight); return; }
        if (cur < 0) return go(0);
        // part-way into a scene: back to its start (unless the page can't scroll there, e.g. the last scene at the bottom)
        var y0 = cs[cur].getBoundingClientRect().top + window.scrollY - off, maxY = document.documentElement.scrollHeight - window.innerHeight;
        if (y0 < window.scrollY - 8 && Math.min(y0, maxY) < window.scrollY - 8) toCard(cs[cur]);
        else if (cs[cur - 1]) toCard(cs[cur - 1]);
        else go(0);
      });
      function upd() {
        var y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
        box.classList.toggle("is-on", !$("mvView").hidden && max > 200);
        box.querySelector('[data-j="top"]').disabled = box.querySelector('[data-j="up"]').disabled = y < 4;
        box.querySelector('[data-j="bottom"]').disabled = box.querySelector('[data-j="down"]').disabled = y > max - 4;
      }
      window.addEventListener("scroll", upd, { passive: true }); window.addEventListener("resize", upd);
      setInterval(upd, 1500); upd();
    })();
    // a track renamed in Vocal Splitter (or Audio Studio) shows its new name when you come back to this tab
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") refreshTrackNames(); });
    window.addEventListener("focus", refreshTrackNames);
    $("mvTranscribe").addEventListener("click", async function () {
      if (!track) return; this.disabled = true; this.textContent = "Transcribing…";
      var fd = new FormData(); fd.append("text", "");
      try {
        var r = await fetch(VT.base() + "/vocal-tracks/" + track.id + "/lyrics", { method: "POST", headers: { Authorization: "Bearer " + await token() }, body: fd });
        var d = await r.json(); if (!r.ok) throw new Error(d.detail || r.status);
        (function wait() { setTimeout(async function () {
          var j = await (await fetch(VT.base() + "/jobs/" + d.job_id, { headers: { Authorization: "Bearer " + await token() } })).json();
          if (j.status === "done" || j.status === "error") { track = await VT.get(client, track.id); renderScenes(); loadAllPhotos(); drawWave(); $("mvTranscribe").disabled = false; $("mvTranscribe").textContent = "Transcribe vocals"; return; }
          $("mvTranscribe").textContent = (j.stage || "Working…"); wait();
        }, 2500); })();
      } catch (e) { this.disabled = false; this.textContent = "Transcribe vocals"; status("Couldn’t transcribe: " + e.message, "error"); }
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-vox]"), function (b) {
      b.addEventListener("click", function () {
        if (b.disabled) return; mixSet.vox = b.getAttribute("data-vox");
        Array.prototype.forEach.call(document.querySelectorAll("[data-vox]"), function (x) { x.classList.toggle("is-on", x === b); });
        laneUI(); relive();
      });
    });
    function relive() { if (player.playing) { var pos = player.position(); player.play(buf, pos, null); } }
    $("mvVoxMute").addEventListener("click", function () { mixSet.voxMute = !mixSet.voxMute; laneUI(); relive(); });
    $("mvInstMute").addEventListener("click", function () { mixSet.instMute = !mixSet.instMute; laneUI(); relive(); });
    $("mvVoxVol").addEventListener("change", function () { mixSet.voxVol = +this.value; laneUI(); relive(); });
    $("mvInstVol").addEventListener("change", function () { mixSet.instVol = +this.value; laneUI(); relive(); });
    $("mvInstToggle").addEventListener("click", function () { instOpen = !instOpen; laneUI(); drawInst(); });
    $("mvInstFile").addEventListener("change", function () { uploadInst(this.files[0]); this.value = ""; });
    $("mvInstNudge").addEventListener("change", async function () {
      if (!track) return; track.inst_offset = Math.round((+this.value || 0) * 100) / 100; laneUI(); drawInst(); relive();
      await client.from("vocal_tracks").update({ inst_offset: track.inst_offset }).eq("id", track.id);
    });
    window.addEventListener("resize", drawInst);
    $("mvSnap").addEventListener("change", function () { try { localStorage.setItem("airh-mv-snap", this.value); } catch (e) {} });
    $("mvSnap").value = snapMode();
    $("mvRes").addEventListener("change", function () { mv.output = Object.assign({}, mv.output, { res: this.value }); $("mvResCustom").hidden = this.value !== "custom"; save(); });
    $("mvResCustom").addEventListener("input", function () { mv.output = Object.assign({}, mv.output, { custom: this.value.trim() }); save(true); });
    $("mvExpRes").addEventListener("change", function () { mv.output = Object.assign({}, mv.output, { export_res: this.value }); save(); });
    $("mvExpAudio").addEventListener("change", function () { mv.output = Object.assign({}, mv.output, { export_audio: this.value }); save(); });
    $("mvExpUp").addEventListener("change", function () { mv.output = Object.assign({}, mv.output, { export_upscale: this.checked }); save(); });
    $("mvRenderRest").addEventListener("click", function () { var r = remaining(); if (r.length) render(r.join(","), "all", false); });
    $("mvExport").addEventListener("click", function () { render("none", "all", true); });
    $("mvTlUndo").addEventListener("click", function () { tlUndo(false); });
    $("mvTlRedo").addEventListener("click", function () { tlUndo(true); });
    $("mvPlay").addEventListener("click", togglePlay);
    $("mvToStart").addEventListener("click", function () { playFrom(0); });
    $("mvMonStage").addEventListener("click", togglePlay);
    player.onend = function () { cursor = lastPlayed; drawWave(); playLabel(); };
    (function tick() {
      if (player.playing) { lastPlayed = player.position(); drawWave(); $("mvTime").textContent = VT.fmt(lastPlayed); }
      monitor(); requestAnimationFrame(tick);
    })();
    var wave = $("mvWave");
    wave.addEventListener("pointerdown", function (e) { if (!buf) return; var k = cutNear(wave, e.clientX); if (k >= 0) startCutDrag(k, wave, e); });
    wave.addEventListener("pointermove", function (e) { if (cutDrag) return moveCutDrag(e); if (buf) wave.style.cursor = cutNear(wave, e.clientX) >= 0 ? "ew-resize" : "pointer"; });
    wave.addEventListener("pointerup", endCutDrag); wave.addEventListener("pointercancel", endCutDrag);
    wave.addEventListener("dblclick", function (e) {
      if (!buf || !editable()) return; var k = cutNear(wave, e.clientX);
      if (k >= 0) mergeCut(k); else splitAt(snapT(timeAt(wave, e.clientX), e.shiftKey));
    });
    var strip = $("mvStrip");
    strip.addEventListener("pointerdown", function (e) { var h = e.target.closest(".mv-handle"); if (h) startCutDrag(+h.getAttribute("data-k"), strip, e); });
    strip.addEventListener("pointermove", moveCutDrag);
    strip.addEventListener("pointerup", endCutDrag); strip.addEventListener("pointercancel", endCutDrag);
    strip.addEventListener("dblclick", function (e) {           // double-click a tile = go down to that scene; on the handle between tiles = remove the cut
      var k = cutNear(strip, e.clientX, 9);
      if (k >= 0) { if (editable()) mergeCut(k); return; }
      var t = e.target.closest(".mv-tile"); if (!t) return; goToScene(+t.getAttribute("data-i"));
    });
    // a single click jumps to the scene, but waits a moment so a double-click (add/remove a cut) doesn't scroll the page away
    var clickT = null;
    function later(fn) { clearTimeout(clickT); clickT = setTimeout(fn, 280); }
    wave.addEventListener("dblclick", function () { clearTimeout(clickT); }, true);
    strip.addEventListener("dblclick", function () { clearTimeout(clickT); }, true);
    [wave, strip].forEach(function (el) { el.addEventListener("mousedown", function (e) { e.preventDefault(); }); });
    $("mvWave").addEventListener("click", function (e) {
      if (!buf || justDragged || e.detail > 1) return; var r = this.getBoundingClientRect(), t = (e.clientX - r.left) / r.width * buf.duration;
      playFrom(t); selectAt(t);
    });
    window.addEventListener("resize", drawWave);
    // one click = move the playhead to that moment (and highlight its scene); double-click a tile = go down to the scene
    function selectAt(t) { var i = mv.scenes.findIndex(function (s) { return t >= s.start && t < s.end; }); if (i >= 0 && mv._sel !== i) { mv._sel = i; drawWave(); renderStrip(); } }
    function goToScene(i) {
      if (!mv.scenes[i]) return; mv._sel = i; drawWave(); renderStrip();
      var c = document.querySelector('.mv-scene[data-i="' + i + '"]');
      if (c) { c.scrollIntoView({ block: "center", behavior: "smooth" }); c.classList.remove("is-flash"); void c.offsetWidth; c.classList.add("is-flash"); }
    }
    $("mvStrip").addEventListener("click", function (e) {
      if (justDragged || e.detail > 1 || !buf || !e.target.closest(".mv-tile")) return;
      var t = timeAt(strip, e.clientX); playFrom(t); selectAt(t);
    });
    $("mvCastBack").addEventListener("click", function () {
      if (!confirm("Use the main artists (left) for every scene again? Each scene’s cast is kept, so you can switch back.")) return;
      mv.cast_mode = "main"; save(); fillSettings(); renderScenes(); loadAllPhotos();
    });
    var sc = $("mvScenes");
    sc.addEventListener("input", function (e) {
      if (e.target.classList.contains("mv-gen-q")) { mv.scenes[+e.target.closest(".mv-scene").getAttribute("data-i")]._genq = e.target.value; return; }
      var card = e.target.closest(".mv-scene"); if (!card) return; var i = +card.getAttribute("data-i"), f = e.target.getAttribute("data-f");
      if (f && e.target.tagName !== "SELECT") { mv.scenes[i][f] = e.target.value; save(true); }
    });
    sc.addEventListener("change", function (e) {
      var card = e.target.closest(".mv-scene"); if (!card) return; var i = +card.getAttribute("data-i"), s = mv.scenes[i];
      var f = e.target.getAttribute("data-f");
      if (f && e.target.tagName === "SELECT") { s[f] = e.target.value; save(); if (f === "res") after(i); }
      else if (e.target.hasAttribute("data-view")) {
        var vk = e.target.getAttribute("data-view"), vv = Object.assign({}, s.view || {});
        if (vk === "pos") { if (e.target.value) vv.pos = e.target.value; else vv = null; if (vv && vv.pos === "custom" && !vv.ft) vv.ft = 30; }
        else vv.ft = Math.max(1, Math.min(400, Math.round(+e.target.value || 30)));
        if (vv) s.view = vv; else delete s.view;
        save(); after(i);
      }
      else if (e.target.hasAttribute("data-cam")) {
        var ck = e.target.getAttribute("data-cam"); s.cam = Object.assign({}, s.cam || LEGACY_CAM[s.camera] || {});
        s.cam[ck] = ck === "degrees" ? +e.target.value : e.target.value; delete s.camera;
        save(); after(i);
      }
      else if (e.target.hasAttribute("data-who")) {
        var w = Array.prototype.filter.call(card.querySelectorAll("[data-who]"), function (x) { return x.checked; }).map(function (x) { return x.getAttribute("data-who"); });
        s.who = w.length ? w : null; save();
      } else if (e.target.classList.contains("mv-loc-file")) uploadLocPhoto(i, e.target.files[0]);
      else if (e.target.classList.contains("mv-frame-file")) uploadFrame(i, e.target.files[0]);
      else if (e.target.classList.contains("mv-take-sel")) {
        var RR = mv.renders[String(i)] || {};
        if (mv.status === "rendering") { status("Wait for the render to finish before switching takes.", "error"); after(i); return; }
        var tk = takesOf(RR).filter(function (x) { return x.id === e.target.value; })[0];
        if (tk) { RR.video_url = tk.video_url; RR.engine = tk.engine; RR.take = tk.id; if (tk.still_url) RR.still_url = tk.still_url; mv._rendersDirty = true; save(); after(i); status("Scene " + (i + 1) + " now uses take " + (tk.n || 1) + " (" + (tk.label || tk.engine) + ") in the final cut.", "success"); }
      }
      else if (e.target.hasAttribute("data-cf")) {
        var row = e.target.closest(".mv-cast-row"), m = s.cast[+row.getAttribute("data-ci")], cf = e.target.getAttribute("data-cf");
        if (cf === "style" && e.target.value === "__manage") { e.target.value = m.style || ""; openStyles(); return; }
        m[cf] = e.target.value;
        if (cf === "style") { var st = styleById(m.style); if (st) m.dance = snapStyle(st); else { delete m.style; delete m.dance; } }
        if (cf === "sync" && !m.sync) delete m.sync;
        if (cf === "role" && m.role === "artist") { delete m.sync; s.cast.forEach(function (x) { if (x.sync === m.cid) delete x.sync; }); }
        if (cf === "role" && m.role === "artist") m.sings = singers(s).A && !singers(s).B ? "B" : "A";
        if (cf === "role" && m.role !== "artist") delete m.sings;
        save(cf === "desc"); if (cf !== "desc") after(i);
      }
    });
    sc.addEventListener("input", function (e) {
      if (e.target.getAttribute("data-cf") !== "desc") return;
      var card = e.target.closest(".mv-scene"), s = mv.scenes[+card.getAttribute("data-i")];
      s.cast[+e.target.closest(".mv-cast-row").getAttribute("data-ci")].desc = e.target.value; save(true);
    });
    sc.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.classList.contains("mv-gen-q")) { e.preventDefault(); genSet(+e.target.closest(".mv-scene").getAttribute("data-i"), e.target.value); return; }
      if (e.key === "Enter" && e.target.classList.contains("mv-loc-q")) { e.preventDefault(); var i = +e.target.closest(".mv-scene").getAttribute("data-i"); mv.scenes[i].location = Object.assign({}, mv.scenes[i].location, { query: e.target.value }); findPlace(i, e.target.value); } });
    sc.addEventListener("click", function (e) {
      var card = e.target.closest(".mv-scene"); if (!card) return; var i = +card.getAttribute("data-i"), s = mv.scenes[i];
      var wbtn = e.target.closest(".mv-w");
      if (wbtn) {
        var k = +wbtn.getAttribute("data-k"), w = track.lyrics.words[k], hasB = hasBIn(s);
        var order = hasB ? SP : ["", "A"], nx = order[(order.indexOf(w.sp || "") + 1) % order.length];
        if (nx) w.sp = nx; else delete w.sp;
        wbtn.className = "mv-w sp-" + (w.sp || "none"); saveLyrics(); drawWave(); return;
      }
      var all = e.target.closest(".mv-sp-all");
      if (all && !all.disabled) { var v = all.getAttribute("data-sp"); sceneWords(s).forEach(function (x) { if (v) x.w.sp = v; else delete x.w.sp; }); saveLyrics(); after(i); drawWave(); return; }
      var td = e.target.closest("[data-tod]");
      if (td) { var tv = td.getAttribute("data-tod"); if (tv) s.tod = tv; else delete s.tod; save(); after(i); return; }
      var stb = e.target.closest("[data-set]");
      if (stb) {
        var st = (mv.sets || []).filter(function (x) { return x.id === stb.getAttribute("data-set"); })[0];
        if (st) { s.location = { mode: "set", set_id: st.id, photo_url: st.url, photo_credit: "Generated scene: " + st.prompt }; if (st.tod && !s.tod) s.tod = st.tod; save(); after(i); }
        return;
      }
      var lt = e.target.closest("[data-loc]");
      if (lt) {
        var m = lt.getAttribute("data-loc");
        if (m === "prev") s.location = JSON.parse(JSON.stringify(mv.scenes[i - 1].location || { mode: "none" }));
        else s.location = Object.assign({}, s.location, { mode: m });
        if (m === "none") s.location = { mode: "none" };
        save(); after(i); return;
      }
      var pl = e.target.closest(".mv-place");
      if (pl) { s.location = { mode: "place", query: (card.querySelector(".mv-loc-q") || {}).value || "", name: pl.getAttribute("data-name"), lat: +pl.getAttribute("data-lat"), lon: +pl.getAttribute("data-lon") }; save(); after(i); return; }
      var ph = e.target.closest(".mv-photo");
      if (ph) { var box = ph.closest(".mv-photos"), p = box._list[+ph.getAttribute("data-k")]; s.location = Object.assign({}, s.location, { photo_url: p.url, photo_thumb: p.thumb, photo_credit: p.credit, photo_page: p.page }); save(); after(i); return; }
      var act = e.target.closest("[data-act]"); act = act && act.getAttribute("data-act");
      if (act === "undo" || act === "redo") { sceneUndo(i, act === "redo"); return; }
      if (act === "copyset") { try { localStorage.setItem(CLIP_KEY, JSON.stringify(sceneSettings(i))); } catch (e2) {} updatePasteButtons(); status("Copied scene " + (i + 1) + "’s settings. Press “Paste settings” on any scene, in this or another music video.", "success"); return; }
      if (act === "pasteset") { var cl = getClip(); if (!cl) return; applySettings(i, cl); status("Pasted scene " + cl.from.scene + "’s settings into scene " + (i + 1) + ", with the same first frame (undo in the scene brings back what it had).", "success"); return; }
      if (act === "savepreset") { savePreset(i); return; }
      if (act === "presets") { openPresets(i); return; }
      if (act === "find") { var q = card.querySelector(".mv-loc-q").value.trim(); if (q) { s.location = Object.assign({}, s.location, { query: q }); findPlace(i, q); } }
      else if (act === "nophoto") { delete s.location.photo_url; delete s.location.photo_thumb; delete s.location.photo_credit; delete s.location.photo_page; if (s.location.mode === "photo") s.location = { mode: "none" }; save(); after(i); }
      else if (act === "play") { if (!buf) return; if (player.playing) player.stop(); else { mv._sel = i; cursor = s.start; player.play(buf, s.start, s.end); } playLabel(); }
      else if (act === "cast-start") { startSceneCast(); var c0 = mv.scenes[i]; c0.cast = c0.cast || []; c0.cast.push({ handle: "", role: c0.cast.length ? "dancer" : "artist", sings: c0.cast.length ? undefined : "A" }); save(); after(i); }
      else if (act === "cast-add") { s.cast = s.cast || []; s.cast.push(s.cast.some(function (m) { return m.role === "artist"; }) ? { handle: "", role: "dancer" } : { handle: "", role: "artist", sings: "A" }); save(); after(i); }
      else if (act === "cast-del") { var gone = s.cast.splice(+e.target.closest(".mv-cast-row").getAttribute("data-ci"), 1)[0]; s.cast.forEach(function (x) { if (gone && x.sync === gone.cid) delete x.sync; }); save(); after(i); }
      else if (act === "cast-copy") { s.cast = JSON.parse(JSON.stringify(mv.scenes[i - 1].cast || [])); save(); after(i); }
      else if (act === "styles") { openStyles(); }
      else if (act === "genset") genSet(i, (card.querySelector(".mv-gen-q") || {}).value || "");
      else if (act === "noframe") { delete s.frame_url; save(); after(i); }
      else if (act === "still") render(String(i), "still", false);
      else if (act === "video") render(String(i), "all", false);
    });
  }
})();
