// AI Resource Hub — Character Sheet: 1-4 photos of one character -> front / three-quarter / side / back on white.
(function () {
  var RENDER = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("csForm")) return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var st = { user: null, files: [], job: null, timer: null, fails: 0 };
  var VIEWS = ["Front", "Three-quarter", "Side", "Back"];

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function abs(u) { return !u ? u : /^https?:\/\//i.test(u) ? u : RENDER() + (u.charAt(0) === "/" ? "" : "/") + u; }
  function status(t, k) { $("csStatus").textContent = t || ""; $("csStatus").className = "form-status" + (k ? " " + k : ""); }
  async function token() {
    var r = await client.auth.getSession(); var s = r.data.session;
    if (s && s.expires_at && s.expires_at - Date.now() / 1000 < 120) { try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) s = rr.data.session; } catch (e) {} }
    return s ? s.access_token : null;
  }

  // ---- photos (keep order; first = main full-body reference)
  function addFiles(list) {
    Array.prototype.forEach.call(list || [], function (f) { if (f.type.indexOf("image/") === 0 && st.files.length < 4) st.files.push(f); });
    paintThumbs();
  }
  function paintThumbs() {
    var h = $("csThumbs");
    h.innerHTML = st.files.map(function (f, i) {
      return '<figure class="cs-thumb"><img alt="" src="' + URL.createObjectURL(f) + '" /><figcaption>' + (i === 0 ? "Main" : "Extra") + '</figcaption>' +
        '<button type="button" data-rm="' + i + '" aria-label="Remove photo ' + (i + 1) + '">&times;</button>' +
        (i > 0 ? '<button type="button" class="cs-main" data-main="' + i + '" title="Use as the main photo">Make main</button>' : "") + "</figure>";
    }).join("");
    $("csFiles").value = "";
  }
  $("csFiles").addEventListener("change", function () { addFiles(this.files); });
  $("csThumbs").addEventListener("click", function (e) {
    var rm = e.target.closest("[data-rm]"), mk = e.target.closest("[data-main]");
    if (rm) { st.files.splice(+rm.getAttribute("data-rm"), 1); paintThumbs(); }
    if (mk) { var i = +mk.getAttribute("data-main"); st.files.unshift(st.files.splice(i, 1)[0]); paintThumbs(); }
  });
  var drop = document.querySelector(".cs-drop");
  ["dragover", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); if (ev === "drop") addFiles(e.dataTransfer.files); }); });

  // ---- gate
  (async function () {
    var s = await client.auth.getSession(); st.user = s.data.session ? s.data.session.user : null; gate();
    client.auth.onAuthStateChange(function (_e, sess) { st.user = sess ? sess.user : null; gate(); });
  })();
  // ---- arriving from another page (Baddies "Create character sheet"): ?src=<image>[&split=3][&go=1]
  //      loads that picture as the photo (a turnaround is cut into its front / side / back views) and, with go=1, starts the sheet
  var incoming = (function () { try { var q = new URLSearchParams(location.search); return q.get("src") ? { src: q.get("src"), split: +q.get("split") || 1, go: q.get("go") === "1" } : null; } catch (e) { return null; } })();
  async function takeIncoming() {
    var inc = incoming; incoming = null; if (!inc) return;
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
    status("Loading the picture…");
    try {
      var r = await fetch(inc.src); if (!r.ok) throw new Error("HTTP " + r.status);
      var blob = await r.blob(), img = await createImageBitmap(blob), n = Math.max(1, Math.min(4, inc.split)), w = Math.floor(img.width / n), files = [];
      for (var i = 0; i < n; i++) {
        var cv = document.createElement("canvas"); cv.width = n > 1 ? w : img.width; cv.height = img.height;
        cv.getContext("2d").drawImage(img, n > 1 ? i * w : 0, 0, cv.width, img.height, 0, 0, cv.width, img.height);
        var b = await new Promise(function (ok) { cv.toBlob(ok, "image/png"); });
        files.push(new File([b], "baddie-" + (["front", "side", "back", "extra"][i] || i) + ".png", { type: "image/png" }));
      }
      st.files = files.slice(0, 4); paintThumbs();
      if (inc.go) { status("Starting your character sheet…"); $("csGo").click(); }
      else status("Picture added. Press Make character sheet.", "success");
    } catch (e) { status("Couldn\u2019t load that picture (" + e.message + "). Add it here yourself.", "error"); }
  }
  function gate() {
    if (st.user && incoming) setTimeout(takeIncoming, 0);
    if (!st.user) { $("csGate").innerHTML = 'Character sheets render on the hub’s GPU. <a href="auth.html">Log in</a> to make one.'; $("csGate").style.display = ""; $("csForm").style.display = "none"; return; }
    $("csGate").style.display = "none"; $("csForm").style.display = ""; loadList(); resumeJobs();
  }

  // ---- generate: every click queues another sheet; each one gets its own row with progress + Cancel
  $("csGo").addEventListener("click", async function () {
    if (!st.files.length) { status("Add at least one photo of your character.", "error"); return; }
    var tok = await token(); if (!tok) { status("Your session expired. Please log in again.", "error"); return; }
    var fd = new FormData();
    st.files.forEach(function (f) { fd.append("images", f); });
    fd.append("notes", ($("csNotes").value || "").trim()); fd.append("upscale", $("csUp").checked ? "1" : "0");
    fd.append("weight", $("csWeight").value); fd.append("muscle", $("csMuscle").value);
    fd.append("stick", $("csStick") && $("csStick").checked ? "1" : "0");
    if ($("csEditModel")) fd.append("edit_model", $("csEditModel").value);
    if ($("csStickMode")) fd.append("stick_mode", $("csStickMode").value);
    if ($("csHd")) fd.append("hd_finish", ($("csHd").checked && !($("csStick") && $("csStick").checked)) ? "1" : "0");
    var thumb = URL.createObjectURL(st.files[0]);
    $("csGo").disabled = true; status("Uploading your photos…");
    try {
      var r = await fetch(RENDER() + "/sheet-jobs", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd });
      var d = await r.json().catch(function () { return {}; });
      if (r.status === 423 || r.status === 403) throw new Error("The GPU is reserved for another user right now.");
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      addJob({ id: d.job_id, thumb: thumb, status: "queued", progress: 2, stage: "Queued", build: buildLabel() });
      st.files = []; paintThumbs(); $("csNotes").value = "";
      status("Added to the queue. Add photos of another character to queue more.", "success");
    } catch (e) { status(e.message.indexOf("HTTP") === 0 ? "Couldn’t reach the render PC. It may be offline." : e.message, "error"); }
    $("csGo").disabled = false;
  });

  // ---- body build sliders (weight -5..+5, muscle 0..5; 0 = as in the photo)
  var WEIGHT_TXT = { "-5": "Unrealistically skinny", "-4": "Extremely skinny", "-3": "Very thin", "-2": "Thin", "-1": "Slim", "0": "As in the photo",
    "1": "A little heavier", "2": "Overweight", "3": "Very overweight", "4": "Extremely heavy", "5": "Unrealistically heavy" };
  var MUSCLE_TXT = { "0": "As in the photo", "1": "Toned", "2": "Athletic", "3": "Bodybuilder", "4": "Massive bodybuilder", "5": "Unrealistically muscular" };
  function paintBuild() {
    $("csWeightTxt").textContent = WEIGHT_TXT[$("csWeight").value] || "";
    $("csMuscleTxt").textContent = MUSCLE_TXT[$("csMuscle").value] || "";
    var w = +$("csWeight").value;
    $("csWeight").style.setProperty("--fill", ((w + 5) * 10) + "%");
    $("csMuscle").style.setProperty("--fill", ($("csMuscle").value * 20) + "%");
    var stick = $("csStick") && $("csStick").checked;
    ["csWeight", "csMuscle"].forEach(function (id) { $(id).disabled = stick; $(id).closest(".cs-slider").classList.toggle("is-off", stick); });
  }
  ["csWeight", "csMuscle"].forEach(function (id) { $(id).addEventListener("input", paintBuild); });
  if ($("csStick")) $("csStick").addEventListener("change", paintBuild);
  $("csBuildReset").addEventListener("click", function () { $("csWeight").value = 0; $("csMuscle").value = 0; if ($("csStick")) $("csStick").checked = false; paintBuild(); });
  paintBuild();
  function buildLabel() {
    if ($("csStick") && $("csStick").checked) return "Stick figure";
    var w = $("csWeight").value, m = $("csMuscle").value, out = [];
    if (w !== "0") out.push(WEIGHT_TXT[w]); if (m !== "0") out.push(MUSCLE_TXT[m]);
    return out.join(" + ");
  }

  st.jobs = [];
  function queueBox() {
    var q = $("csQueue");
    if (!q) {
      q = document.createElement("div"); q.id = "csQueue"; q.className = "cs-queue";
      var anchor = $("csProgress"); anchor.parentNode.insertBefore(q, anchor);
    }
    return q;
  }
  function addJob(j) {
    if (st.jobs.some(function (x) { return x.id === j.id; })) return;
    j.fails = 0; st.jobs.push(j); paintQueue(); pollAll();
  }
  function paintQueue() {
    var q = queueBox(), live = st.jobs.filter(function (j) { return j.status === "queued" || j.status === "processing"; }).length;
    if (!st.jobs.length) { q.hidden = true; return; }
    q.hidden = false;
    q.innerHTML = '<div class="cs-queue-head"><strong>Your queue</strong><span>' + (live ? live + " in progress" : "All finished") + "</span>" +
      (st.jobs.some(function (j) { return j.status !== "queued" && j.status !== "processing"; }) ? '<button type="button" class="cs-q-clear" data-clear>Clear finished</button>' : "") + "</div>" +
      st.jobs.map(function (j) {
        var run = j.status === "queued" || j.status === "processing", pct = Math.max(2, Math.min(100, j.status === "done" ? 100 : (j.progress || 0)));
        var label = j.status === "done" ? "Ready" : j.status === "error" ? "Failed: " + (j.error || "unknown error") : j.status === "cancelled" ? "Cancelled" :
          (j.stage || "Working…") + (j.gpu && j.status === "processing" ? " · " + j.gpu : "");
        if (j.build) label = j.build + " · " + label;
        return '<div class="cs-q-row cs-q-' + esc(j.status) + '" data-id="' + esc(j.id) + '">' +
          '<span class="cs-q-thumb">' + (j.thumb ? '<img alt="" src="' + esc(j.thumb) + '" />' : "") + "</span>" +
          '<div class="cs-q-main"><div class="cs-q-label">' + esc(label) + '</div><div class="cs-q-bar"><span style="width:' + pct + '%"></span></div></div>' +
          (run ? '<button type="button" class="btn btn-danger cs-q-btn" data-cancel>Cancel</button>' :
            j.status === "done" ? '<button type="button" class="btn btn-secondary cs-q-btn" data-open>Open</button>' : "") +
          "</div>";
      }).join("");
  }
  queueBox().addEventListener("click", async function (e) {
    if (e.target.closest("[data-clear]")) { st.jobs = st.jobs.filter(function (j) { return j.status === "queued" || j.status === "processing"; }); paintQueue(); return; }
    var row = e.target.closest(".cs-q-row"); if (!row) return;
    var j = st.jobs.filter(function (x) { return x.id === row.getAttribute("data-id"); })[0]; if (!j) return;
    if (e.target.closest("[data-open]")) { st.shown = j.id; show(j.urls || []); window.scrollTo({ top: $("csResult").offsetTop - 80, behavior: "smooth" }); return; }
    if (e.target.closest("[data-cancel]")) {
      if (!window.confirm("Cancel this character sheet?")) return;
      e.target.disabled = true; j.stage = "Cancelling…"; paintQueue();
      try { await fetch(RENDER() + "/jobs/" + j.id + "/cancel", { method: "POST", headers: { Authorization: "Bearer " + (await token()) } }); } catch (x) {}
      pollAll(true);
    }
  });
  function pollAll(now) {
    clearTimeout(st.timer);
    st.timer = setTimeout(async function () {
      var active = st.jobs.filter(function (j) { return j.status === "queued" || j.status === "processing"; });
      if (!active.length) return;
      var tok = await token(), finished = false;
      await Promise.all(active.map(async function (j) {
        try {
          var r = await fetch(RENDER() + "/jobs/" + j.id, { headers: { Authorization: "Bearer " + tok } });
          if (r.status === 404) { j.status = "error"; j.error = "the render PC restarted and this sheet was lost"; return; }
          var x = await r.json(); j.fails = 0;
          j.status = x.status; j.progress = x.progress; j.stage = x.stage; j.gpu = x.gpu; j.error = x.error;
          if (x.status === "done") { j.urls = x.urls || [x.result_url]; finished = true; if (!st.shown || $("csResult").hidden) { st.shown = j.id; show(j.urls); } }
        } catch (e) { if (++j.fails > 10) { j.status = "error"; j.error = "lost connection (it may still finish and show below)"; } }
      }));
      paintQueue();
      if (finished) { loadList(1); loadAll().then(railPos); if (chs) setTimeout(function () { chs.refresh(); }, 8000); status("A character sheet is ready.", "success"); }
      pollAll();
    }, now ? 400 : 3000);
  }
  // pick up sheets still running from an earlier visit
  async function resumeJobs() {
    if (!st.user) return;
    var r = await client.from("image_jobs").select("id, status, created_at").eq("user_id", st.user.id).eq("model", "character_sheet")
      .in("status", ["queued", "processing"]).order("created_at", { ascending: true }).limit(20);
    (r.data || []).forEach(function (x) { addJob({ id: x.id, status: x.status, progress: 2, stage: "Reconnecting…" }); });
  }
  function show(urls) {
    var u = urls.map(abs);
    $("csSheet").src = u[0]; $("csDl").href = u[0];
    $("csViews").innerHTML = u.slice(1).map(function (x, i) { return '<a class="cs-view" href="' + esc(x) + '" download title="Download ' + VIEWS[i] + ' view"><img alt="" src="' + esc(x) + '" /><span>' + VIEWS[i] + "</span></a>"; }).join("");
    $("csResult").hidden = false;
    $("csTrain").href = "train-lora.html" + (st.shown ? "?sheet=" + encodeURIComponent(st.shown) : "");
    if (idx(st.shown) < 0) loadAll().then(railPos); else railPos();
  }

  // ---- history
  // "Sort by character": thumbnails of the characters in your sheets; pick one to see only theirs
  var chs = window.CharSort ? window.CharSort.attach({
    client: client, render: RENDER, table: "image_jobs", before: $("csList"), key: "sheets",
    scope: function (q) { return q.eq("model", "character_sheet").eq("status", "done"); },
    alsoHide: function () { return [$("csPager")]; },
    onChange: function () { st.all = null; loadList(1); }
  }) : null;
  function chq(q) { return chs ? chs.apply(q) : q; }
  // pages of 24 sheets each (page 1 = newest), with a numbered pager under the list
  var PER_PAGE = 24;
  st.page = 1;
  async function loadList(page) {
    if (!st.user) return;
    if (page) st.page = page;
    var from = (st.page - 1) * PER_PAGE;
    var r = await chq(client.from("image_jobs").select("id, urls, prompt, created_at, updated_at, model, meta, characters, width, height", { count: "exact" }).eq("user_id", st.user.id).eq("model", "character_sheet").eq("status", "done")).order("created_at", { ascending: false }).range(from, from + PER_PAGE - 1);
    var total = r.count || 0, pages = Math.max(1, Math.ceil(total / PER_PAGE));
    if (st.page > pages && total) return loadList(pages);   // e.g. the last sheet on the last page was deleted
    var rows = r.data || [];
    st.rows = {}; rows.forEach(function (x) { st.rows[x.id] = x; });
    renderPager(pages, total);
    $("csList").innerHTML = rows.length ? rows.map(function (x) {
      return '<div class="cs-item' + (st.sel && st.sel[x.id] ? ' is-sel' : '') + '" data-id="' + esc(x.id) + '"><span class="cs-check" aria-hidden="true"></span><button type="button" class="cs-open" data-u="' + esc(JSON.stringify(x.urls || [])) + '" data-id="' + esc(x.id) + '" aria-label="Open this sheet"><img alt="" loading="lazy" src="' + esc(abs((x.urls || [])[0])) + '" /></button>' +
        '<button type="button" class="cs-info" data-id="' + esc(x.id) + '" title="Details" aria-label="Details about this sheet">i</button>' +
        '<div class="cs-item-bar"><span class="cs-item-meta"><span>' + new Date(x.created_at).toLocaleString() + '</span><span class="cs-model" title="Made with ' + esc(modelName(x)) + '">' + esc(modelName(x)) + '</span></span><a class="cs-item-train" href="train-lora.html?sheet=' + encodeURIComponent(x.id) + '" title="Train this character">Train</a><button type="button" class="cs-trash" data-id="' + esc(x.id) + '" title="Delete this sheet" aria-label="Delete this sheet"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg></button></div></div>';
    }).join("") : '<p class="as-empty">Your sheets will show up here.</p>';
  }
  // ---- which model made it (on each card) + the full details panel ("i")
  var MODEL_NAMES = { character_sheet: "Qwen Image Edit 2509", zimage: "Z-Image Turbo", flux2: "FLUX.2", flux2_edit: "FLUX.2 Edit",
    klein9b: "FLUX.2 Klein 9B", klein9b_edit: "FLUX.2 Klein 9B Edit", qwen2512: "Qwen Image 2512", qwen_edit2509: "Qwen Image Edit 2509",
    qwen_edit2511: "Qwen Image Edit 2511", seedvr2: "SeedVR2 4K upscale", firered: "FireRed Edit", flux3: "FLUX.3", krea2: "Krea 2", hidream: "HiDream" };
  function modelName(x) { return (x.meta && x.meta.model) || MODEL_NAMES[x.model] || x.model || "Unknown model"; }
  function charName(h) { var c = document.querySelector('.chs-card[data-h="' + h + '"] .chs-name'); return c ? c.textContent : h; }
  function dur(sec) { sec = Math.round(sec); return sec < 90 ? sec + " s" : Math.floor(sec / 60) + " min " + (sec % 60) + " s"; }
  function showInfo(id) {
    var x = (st.rows || {})[id]; if (!x) return;
    var m = x.meta || {}, rows = [];
    function row(k, v) { if (v !== undefined && v !== null && v !== "") rows.push('<tr><th>' + esc(k) + '</th><td>' + v + '</td></tr>'); }
    row("Made", esc(new Date(x.created_at).toLocaleString()));
    var secs = m.seconds || (x.updated_at ? (new Date(x.updated_at) - new Date(x.created_at)) / 1000 : 0);
    if (secs > 0) row("Took", esc(dur(secs)));
    row("Model", '<b>' + esc(modelName(x)) + '</b>');
    if (m.models && m.models.length) row("Models used", m.models.map(esc).join("<br>"));
    row("Type", esc(m.type || ""));
    if (m.weight || m.muscle) row("Body build", "weight " + esc(m.weight || 0) + ", muscle " + esc(m.muscle || 0));
    if (m.upscale_4k !== undefined) row("4K upscale", m.upscale_4k ? "Yes" : "No");
    if (m.hd_finish !== undefined) row("HD finish", m.hd_finish ? "Yes" : "No");
    if (m.photos) row("Reference photos", esc(m.photos));
    row("Characters", (x.characters || []).length ? (x.characters || []).map(function (h) { return esc(charName(h)); }).join(", ") : "None recognised");
    row("Notes", esc(x.prompt || ""));
    row("Outfit (as read)", esc(m.outfit || ""));
    if (m.front_face_score) row("Front face score", esc(m.front_face_score));
    if (x.width && x.height) row("Size", esc(x.width + " × " + x.height + " px"));
    row("Views", esc(Math.max(0, (x.urls || []).length - 1)) + " + full sheet");
    row("Job ID", '<code>' + esc(x.id) + '</code>');
    var ov = $("csInfo");
    if (!ov) {
      ov = document.createElement("div"); ov.id = "csInfo"; ov.className = "cs-info-ov";
      ov.addEventListener("click", function (e) { if (e.target === ov || e.target.closest(".cs-info-x")) ov.hidden = true; });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && ov) ov.hidden = true; });
      document.body.appendChild(ov);
    }
    ov.innerHTML = '<div class="cs-info-box" role="dialog" aria-label="Sheet details"><button type="button" class="cs-info-x" aria-label="Close">&times;</button>' +
      '<img alt="" src="' + esc(abs((x.urls || [])[0])) + '" /><h3>Sheet details</h3><table>' + rows.join("") + '</table></div>';
    ov.hidden = false;
  }
  // stick style picker only shows when Stick figure is ticked
  (function () {
    var c = $("csStick"), row = $("csStickModeRow"), hd = $("csHdRow"); if (!c || !row) return;
    function sync() { row.hidden = !c.checked; if (hd) hd.hidden = c.checked; }   // HD finish is for regular sheets
    c.addEventListener("change", sync); sync();
  })();
  // Model labels on / off (remembered)
  (function () {
    var b = $("csModelToggle"); if (!b) return;
    var on = true; try { on = localStorage.getItem("cs-model-labels") !== "0"; } catch (e) {}
    function apply() { $("csList").classList.toggle("hide-models", !on); b.setAttribute("aria-pressed", String(on)); b.textContent = "Model labels: " + (on ? "On" : "Off"); b.classList.toggle("is-on", on); }
    b.addEventListener("click", function () { on = !on; try { localStorage.setItem("cs-model-labels", on ? "1" : "0"); } catch (e) {} apply(); });
    apply();
  })();
  function renderPager(pages, total) {
    var el = $("csPager");
    if (!el) { el = document.createElement("nav"); el.id = "csPager"; el.className = "cs-pager"; el.setAttribute("aria-label", "Character sheet pages"); $("csList").insertAdjacentElement("afterend", el); }
    if (pages <= 1) { el.innerHTML = ""; el.hidden = true; return; }
    el.hidden = false;
    var p = st.page, nums = [], i;
    for (i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - p) <= 2) nums.push(i);
    var html = '<button type="button" class="cs-pg" data-p="' + (p - 1) + '"' + (p <= 1 ? " disabled" : "") + '>&lsaquo; Prev</button>', last = 0;
    nums.forEach(function (n) {
      if (n - last > 1) html += '<span class="cs-pg-gap">&hellip;</span>';
      html += '<button type="button" class="cs-pg' + (n === p ? " is-on" : "") + '" data-p="' + n + '"' + (n === p ? ' aria-current="page"' : "") + '>' + n + '</button>';
      last = n;
    });
    html += '<button type="button" class="cs-pg" data-p="' + (p + 1) + '"' + (p >= pages ? " disabled" : "") + '>Next &rsaquo;</button>';
    html += '<span class="cs-pg-info">' + total + ' sheets &middot; page ' + p + ' of ' + pages + '</span>';
    el.innerHTML = html;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#csPager .cs-pg"); if (!b || b.disabled) return;
    loadList(parseInt(b.getAttribute("data-p"), 10) || 1).then(function () {
      var lib = document.querySelector(".cs-lib"); if (lib) lib.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  $("csList").addEventListener("click", async function (e) {
    if (st.selecting) {
      var it = e.target.closest(".cs-item"); if (!it) return;
      e.preventDefault();
      var id = it.getAttribute("data-id");
      if (st.sel[id]) delete st.sel[id]; else st.sel[id] = true;
      it.classList.toggle("is-sel", !!st.sel[id]); selCount(); return;
    }
    var t = e.target.closest(".cs-trash");
    if (t) { await trash(t.getAttribute("data-id")); return; }
    var inf = e.target.closest(".cs-info");
    if (inf) { showInfo(inf.getAttribute("data-id")); return; }
    var b = e.target.closest(".cs-open"); if (!b) return;
    try { st.shown = b.getAttribute("data-id"); show(JSON.parse(b.getAttribute("data-u"))); window.scrollTo({ top: 0, behavior: "smooth" }); } catch (x) {}
  });
  async function removeSheet(id) {
    try { await fetch(RENDER() + "/jobs/" + id + "?table=image_jobs", { method: "DELETE", headers: { Authorization: "Bearer " + (await token()) } }); } catch (e) {}
    try { await client.from("image_jobs").delete().eq("id", id); } catch (e) {}
  }
  async function trash(id, keepBrowsing) {
    if (!id || !window.confirm("Delete this character sheet and its four views? This can't be undone.")) return;
    var nb = keepBrowsing ? neighbour(id) : null;
    await removeSheet(id);
    st.all = (st.all || []).filter(function (x) { return x.id !== id; });
    if (st.shown === id) {
      if (nb) { st.shown = nb.id; show(nb.urls || []); } else { $("csResult").hidden = true; st.shown = null; }
    }
    status("Sheet deleted.", "success"); loadList();
  }
  $("csTrash").addEventListener("click", function () { trash(st.shown, true); });

  // ---- browse sheets from the big view: next / previous arrows + trash on the right rail
  async function loadAll() {
    if (!st.user) return [];
    var r = await chq(client.from("image_jobs").select("id, urls, created_at").eq("user_id", st.user.id).eq("model", "character_sheet").eq("status", "done")).order("created_at", { ascending: false }).limit(2000);
    st.all = r.data || []; return st.all;
  }
  function idx(id) { var a = st.all || []; for (var i = 0; i < a.length; i++) if (a[i].id === id) return i; return -1; }
  function neighbour(id) { var a = st.all || [], i = idx(id); if (i < 0) return null; return a[i + 1] || a[i - 1] || null; }
  function railPos() {
    var a = st.all || [], i = idx(st.shown);
    $("csPos").textContent = i >= 0 ? (i + 1) + " / " + a.length : "";
    $("csPrev").disabled = i <= 0; $("csNext").disabled = i < 0 || i >= a.length - 1;
  }
  async function step(d) {
    if (!st.all || idx(st.shown) < 0) await loadAll();
    var a = st.all || [], i = idx(st.shown), n = a[i + d];
    if (!n) return;
    st.shown = n.id; show(n.urls || []);
  }
  $("csNext").addEventListener("click", function () { step(1); });
  $("csPrev").addEventListener("click", function () { step(-1); });
  $("csRailTrash").addEventListener("click", function () { trash(st.shown, true); });

  // ---- "Reuse photo": load the photo(s) this sheet was made from (and its settings) back into the form
  var EDIT_IDS = { "Qwen Image Edit 2509": "qwen2509", "Qwen Image Edit 2511": "qwen2511", "FLUX.2 Klein 9B": "flux2", "FLUX 3 Klein": "flux3" };
  async function reusePhoto(id) {
    if (!id) return;
    var b = $("csRailReuse"); if (b) b.disabled = true;
    try {
      var tok = await token();
      var r = await fetch(RENDER() + "/sheet-jobs/" + id + "/photos", { headers: { Authorization: "Bearer " + tok } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      var d = await r.json();
      if (!(d.photos || []).length) { status("The photo for this sheet wasn't kept, so it can't be reused.", "error"); return; }
      var files = [];
      for (var i = 0; i < d.photos.length && i < 4; i++) {
        var pr = await fetch(RENDER() + "/sheet-jobs/" + id + "/photo/" + d.photos[i], { headers: { Authorization: "Bearer " + tok } });
        if (!pr.ok) continue;
        var blob = await pr.blob();
        files.push(new File([blob], "reuse_" + (i + 1) + ".png", { type: "image/png" }));
      }
      if (!files.length) { status("Couldn't load the photo for this sheet.", "error"); return; }
      st.files = files; paintThumbs();
      // the settings it was made with
      var x = (st.rows || {})[id];
      if (!x) { var q = await client.from("image_jobs").select("prompt, meta").eq("id", id).single(); x = q.data || {}; }
      var m = x.meta || {}, type = m.type || "";
      if ($("csNotes")) $("csNotes").value = x.prompt || "";
      if ($("csStick")) $("csStick").checked = /stick/i.test(type);
      if ($("csStickMode")) $("csStickMode").value = /pasted|exact/i.test(type) ? "exact" : "natural";
      if (!/stick/i.test(type)) { $("csWeight").value = m.weight || 0; $("csMuscle").value = m.muscle || 0; }
      if ($("csUp") && m.upscale_4k !== undefined) $("csUp").checked = !!m.upscale_4k;
      if ($("csHd")) $("csHd").checked = !!m.hd_finish;
      if ($("csEditModel") && EDIT_IDS[m.model]) $("csEditModel").value = EDIT_IDS[m.model];
      if ($("csStick")) $("csStick").dispatchEvent(new Event("change"));
      paintBuild();
      var form = $("csForm"); if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
      status(d.original ? "Photo loaded with the same settings. Change anything you like, then press Make character sheet."
        : "This older sheet didn't keep the original photo, so its photo-real front view is loaded instead. Press Make character sheet when ready.", "success");
    } catch (e) {
      status("Couldn't load the photo: " + (e.message || e), "error");
    } finally { if (b) b.disabled = false; }
  }
  if ($("csRailReuse")) $("csRailReuse").addEventListener("click", function () { reusePhoto(st.shown); });
  document.addEventListener("keydown", function (e) {
    if ($("csResult").hidden || /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ""))) return;
    if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
  });

  // ---- select several sheets and delete them together
  st.sel = {}; st.selecting = false;
  function selCount() {
    var n = Object.keys(st.sel).length;
    $("csSelCount").textContent = n + " selected"; $("csSelDel").disabled = !n;
    $("csSelDel").textContent = n ? "Delete " + n + " selected" : "Delete selected";
  }
  function setSelecting(on) {
    st.selecting = on; if (!on) st.sel = {};
    $("csSelBar").hidden = !on; $("csList").classList.toggle("is-selecting", on);
    $("csSelToggle").textContent = on ? "Cancel" : "Select";
    document.querySelectorAll("#csList .cs-item").forEach(function (el) { el.classList.toggle("is-sel", !!st.sel[el.getAttribute("data-id")]); });
    selCount();
  }
  $("csSelToggle").addEventListener("click", function () { setSelecting(!st.selecting); });
  $("csSelDone").addEventListener("click", function () { setSelecting(false); });
  $("csSelNone").addEventListener("click", function () { st.sel = {}; setSelecting(true); });
  $("csSelPage").addEventListener("click", function () {
    document.querySelectorAll("#csList .cs-item").forEach(function (el) { st.sel[el.getAttribute("data-id")] = true; el.classList.add("is-sel"); });
    selCount();
  });
  $("csSelDel").addEventListener("click", async function () {
    var ids = Object.keys(st.sel); if (!ids.length) return;
    if (!window.confirm("Delete " + ids.length + " character sheet" + (ids.length > 1 ? "s" : "") + "? This can't be undone.")) return;
    $("csSelDel").disabled = true;
    var done = 0;
    for (var i = 0; i < ids.length; i += 4) {
      await Promise.all(ids.slice(i, i + 4).map(function (id) { return removeSheet(id).then(function () { done++; status("Deleting… " + done + " / " + ids.length); }); }));
    }
    if (st.shown && st.sel[st.shown]) { $("csResult").hidden = true; st.shown = null; }
    st.all = (st.all || []).filter(function (x) { return !st.sel[x.id]; });
    setSelecting(false);
    status(done + " sheet" + (done > 1 ? "s" : "") + " deleted.", "success"); loadList();
  });
  // ---- hover a sheet in the library: a close-up of the front-facing face, to spot flaws before picking it
  (function () {
    if (!window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    var list = $("csList"); if (!list) return;
    var peek = document.createElement("div");
    peek.className = "cs-peek"; peek.setAttribute("aria-hidden", "true");
    peek.innerHTML = '<img alt="" /><span class="cs-peek-label">Face close-up · front view</span><span class="cs-peek-wait">Loading close-up…</span>';
    document.body.appendChild(peek);
    var img = peek.querySelector("img"), cur = null, tmr = null;
    function place(card) {
      var r = card.getBoundingClientRect(), w = Math.min(340, Math.max(240, r.width * 0.75)), gap = 14;
      var x = r.right + gap; if (x + w > window.innerWidth - 8) x = r.left - gap - w;
      if (x < 8) x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + (r.width - w) / 2));
      var y = r.top + (r.height - w) / 2; y = Math.max(8, Math.min(window.innerHeight - w - 8, y));
      peek.style.width = w + "px"; peek.style.left = x + "px"; peek.style.top = y + "px";
    }
    function show(card) {
      var id = card.getAttribute("data-id"); if (!id) return;
      cur = card; place(card);
      peek.classList.remove("is-err");
      if (img.getAttribute("data-id") !== id) { peek.classList.add("is-wait"); img.setAttribute("data-id", id); img.src = abs("/files/" + id + "/face.jpg"); }
      peek.classList.add("is-on");
    }
    function hide() { cur = null; clearTimeout(tmr); peek.classList.remove("is-on"); }
    img.addEventListener("load", function () { peek.classList.remove("is-wait"); });
    img.addEventListener("error", function () { peek.classList.remove("is-wait"); peek.classList.add("is-err"); });
    list.addEventListener("mouseover", function (e) {
      var card = e.target.closest && e.target.closest(".cs-open");
      if (!card || card === cur) return;
      clearTimeout(tmr); tmr = setTimeout(function () { show(card); }, 180);
    });
    list.addEventListener("mouseout", function (e) {
      var card = e.target.closest && e.target.closest(".cs-open");
      if (card && !card.contains(e.relatedTarget)) hide();
    });
    window.addEventListener("scroll", hide, { passive: true });
  })();
})();
