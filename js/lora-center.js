// AI Resource Hub — LoRA Training Center: one character -> one dataset -> a LoRA per model family, reused site-wide.
(function () {
  var RENDER = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("lcForm")) return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var st = { user: null, sheet: null, files: [], timer: null, src: "sheet", admin: false, preset: null, hub: {}, bd: null, bdList: [] };
  var Q = new URLSearchParams(location.search);
  var FAM = {
    wan22: { label: "Video & scenes", model: "WAN 2.2", uses: ["@mentions in Scene mode", "Create Video"], hours: "3–5 h", state: "ready" },
    zimage: { label: "Images (Z-Image)", model: "Z-Image Turbo", uses: ["Image Studio (Z-Image Turbo)", "Baddies (Z-Image LoRA)"], hours: "1 h", state: "beta" },
    flux2: { label: "Images (FLUX)", model: "FLUX.2 Klein 9B", uses: ["Image Studio (Klein 9B + Klein Edit)", "Baddies (FLUX LoRA)"], hours: "1–2 h", state: "beta" },
    ltx23: { label: "Lip sync", model: "LTX-2.3", uses: ["Lip Sync", "Music videos"], hours: "3 h", state: "beta" }
  };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function abs(u) { return !u ? u : /^https?:\/\//i.test(u) ? u : RENDER() + (u.charAt(0) === "/" ? "" : "/") + u; }
  function status(t, k) { $("lcStatus").textContent = t || ""; $("lcStatus").className = "form-status" + (k ? " " + k : ""); }
  async function token() {
    var r = await client.auth.getSession(); var s = r.data.session;
    if (s && s.expires_at && s.expires_at - Date.now() / 1000 < 120) { try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) s = rr.data.session; } catch (e) {} }
    return s ? s.access_token : null;
  }

  // ---- family picker
  $("lcFams").innerHTML = Object.keys(FAM).map(function (k) {
    var f = FAM[k], off = f.state === "soon";
    return '<label class="lc-fam' + (off ? " is-off" : "") + '"><input type="checkbox" name="fam" value="' + k + '"' + (k === "wan22" ? " checked" : "") + (off ? " disabled" : "") + ' />' +
      '<span class="lc-fam-top"><b>' + f.label + '</b><em class="lc-tag lc-' + f.state + '">' + (f.state === "ready" ? "Ready" : f.state === "beta" ? "Beta" : "Coming soon") + "</em></span>" +
      '<span class="lc-fam-model">' + f.model + " · about " + f.hours + "</span>" +
      '<span class="lc-fam-uses">' + f.uses.map(esc).join(" · ") + "</span></label>";
  }).join("");

  // ---- "Train everything": one name + one @handle, every model trained from the same dataset
  (function () {
    var box = document.createElement("label"); box.className = "lc-all";
    box.innerHTML = '<input type="checkbox" id="lcAll" /> <b>Train everything</b> <span>All four models under one name and @handle, from one dataset (about 8–11 h in total, one after another)</span>';
    $("lcFams").parentNode.insertBefore(box, $("lcFams"));
    var all = $("lcAll");
    function boxes() { return Array.prototype.slice.call(document.querySelectorAll('input[name="fam"]:not([disabled])')); }
    function sync() { var b = boxes(); all.checked = b.length && b.every(function (x) { return x.checked; }); }
    all.addEventListener("change", function () { boxes().forEach(function (x) { x.checked = all.checked; }); });
    $("lcFams").addEventListener("change", sync);
    sync();
  })();

  // ---- source tabs
  function setSrc(v) {
    st.src = v;
    document.querySelectorAll("[data-src]").forEach(function (x) { var on = x.getAttribute("data-src") === v; x.classList.toggle("is-on", on); x.setAttribute("aria-selected", on ? "true" : "false"); });
    $("lcSheets").hidden = v !== "sheet"; $("lcPhotos").hidden = v !== "photos"; $("lcPresets").hidden = v !== "preset"; $("lcBaddies").hidden = v !== "baddie";
    if (v === "preset") paintPresets();
    if (v === "baddie" && st.user && !st.bdLoaded) loadBaddies();
  }
  document.querySelectorAll("[data-src]").forEach(function (b) { b.addEventListener("click", function () { setSrc(b.getAttribute("data-src")); }); });

  // ---- baddies: every picture of every baddie (a batch of 4 gives 4 choices)
  async function loadBaddies() {
    st.bdLoaded = true;
    var r = await client.from("baddies").select("id, name, view, job_id, created_at").eq("user_id", st.user.id).order("created_at", { ascending: false }).limit(60);
    var rows = (r.data || []).filter(function (x) { return x.job_id; }), jobs = {};
    if (rows.length) {
      var jr = await client.from("image_jobs").select("id, status, urls").in("id", rows.map(function (x) { return x.job_id; }));
      (jr.data || []).forEach(function (j) { jobs[j.id] = j; });
    }
    st.bdList = [];
    rows.forEach(function (x) { var j = jobs[x.job_id]; if (j && j.status === "done") (j.urls || []).forEach(function (u) { st.bdList.push({ url: u, view: x.view, name: x.name, when: x.created_at }); }); });
    paintBaddies();
  }
  function paintBaddies() {
    $("lcBaddieGrid").innerHTML = st.bdList.length ? st.bdList.map(function (b, i) {
      var on = st.bd && st.bd.url === b.url;
      return '<div class="lc-sheet' + (on ? " is-on" : "") + '" data-bi="' + i + '"><button type="button" class="lc-sheet-pick lc-bd-pick" aria-pressed="' + on + '"><img alt="" loading="lazy" src="' + esc(abs(b.url)) + '" /><span>' + esc(b.name || "Baddie") + " · " + new Date(b.when).toLocaleDateString() + "</span></button></div>";
    }).join("") : '<p class="as-empty">No baddies yet. <a href="baddies.html">Make one</a> first.</p>';
  }
  function pickBaddie(b) {
    st.bd = b; paintBaddies();
    if (!$("lcName").value.trim() || $("lcName").dataset.auto) {
      var n = b.name && b.name !== "Custom Baddie" ? b.name : "";
      $("lcName").value = n; $("lcName").dataset.auto = "1";
      if (!$("lcHandle").dataset.touched) $("lcHandle").value = n.replace(/[^A-Za-z0-9_]/g, "").slice(0, 24);
    }
  }
  $("lcBaddieGrid").addEventListener("click", function (e) { var c = e.target.closest("[data-bi]"); if (c) pickBaddie(st.bdList[+c.getAttribute("data-bi")]); });
  $("lcFiles").addEventListener("change", function () {
    Array.prototype.forEach.call(this.files || [], function (f) { if (f.type.indexOf("image/") === 0 && st.files.length < 12) st.files.push(f); });
    this.value = ""; paintFiles();
  });
  function paintFiles() {
    $("lcThumbs").innerHTML = st.files.map(function (f, i) {
      return '<figure class="cs-thumb"><img alt="" src="' + URL.createObjectURL(f) + '" /><figcaption>' + (i === 0 ? "Main" : "#" + (i + 1)) + '</figcaption><button type="button" data-rm="' + i + '" aria-label="Remove photo">&times;</button></figure>';
    }).join("");
    $("lcCount").textContent = st.files.length + " / 12 photos (3 minimum)";
  }
  $("lcThumbs").addEventListener("click", function (e) { var b = e.target.closest("[data-rm]"); if (b) { st.files.splice(+b.getAttribute("data-rm"), 1); paintFiles(); } });
  $("lcHandle").addEventListener("input", function () { this.value = this.value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 24); });
  $("lcName").addEventListener("input", function () { delete this.dataset.auto; });
  $("lcName").addEventListener("input", function () { if (!$("lcHandle").dataset.touched) $("lcHandle").value = this.value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 24); });
  $("lcHandle").addEventListener("keydown", function () { this.dataset.touched = "1"; });

  // ---- gate + data
  (async function () {
    var s = await client.auth.getSession(); st.user = s.data.session ? s.data.session.user : null; gate();
    client.auth.onAuthStateChange(function (_e, sess) { var was = st.user; st.user = sess ? sess.user : null; if (!was !== !st.user) gate(); });
  })();
  function gate() {
    $("lcGate").hidden = !!st.user; $("lcForm").hidden = !st.user; $("lcMineWrap").hidden = !st.user;
    if (st.user) { loadSheets(); loadMine(); checkAdmin(); fromLink(); }
  }
  // ---- admin: train the hub's own influencers (stock cards) straight into the shared @mention list
  async function checkAdmin() {
    try { var r = await client.from("profiles").select("is_admin").eq("id", st.user.id).single(); st.admin = !!(r.data && r.data.is_admin); } catch (e) { st.admin = false; }
    $("lcTabPreset").hidden = !st.admin || !window.AIRH_INF_PRESETS;
    if (!st.admin) return;
    try { var d = await (await fetch(RENDER() + "/characters")).json(); (d.characters || []).forEach(function (c) { if (c.preset) st.hub[c.preset] = c; }); } catch (e) {}
    if (st.src === "preset") paintPresets();
  }
  function paintPresets() {
    var q = ($("lcPresetFind").value || "").trim().toLowerCase();
    var list = (window.AIRH_INF_PRESETS || []).filter(function (p) { return !q || p.name.toLowerCase().indexOf(q) >= 0; });
    $("lcPresetGrid").innerHTML = list.length ? list.map(function (p) {
      var h = st.hub[p.id], on = st.preset === p.id;
      return '<button type="button" class="lc-preset' + (on ? " is-on" : "") + '" data-pid="' + esc(p.id) + '" aria-pressed="' + on + '">' +
        '<img alt="" loading="lazy" src="img/influencer/pv/' + esc(p.id) + '-close.jpg" />' +
        '<span class="lc-pname">' + esc(p.name) + "</span>" +
        (h ? '<span class="lc-pbadge" title="Already trained: ' + esc((h.families || []).join(", ")) + '">@' + esc(h.handle) + "</span>" : "") + "</button>";
    }).join("") : '<p class="as-empty">No influencer matches that.</p>';
  }
  $("lcPresetFind").addEventListener("input", paintPresets);
  window.addEventListener("airh-presets-changed", function () {   // the admin hid or deleted one: drop it from the grid
    if ((window.AIRH_INF_PRESETS || []).every(function (p) { return p.id !== st.preset; })) st.preset = null;
    if (st.src === "preset") paintPresets();
  });
  $("lcPresetGrid").addEventListener("click", function (e) {
    var b = e.target.closest(".lc-preset"); if (!b) return;
    st.preset = b.getAttribute("data-pid");
    var p = (window.AIRH_INF_PRESETS || []).filter(function (x) { return x.id === st.preset; })[0] || {}, h = st.hub[st.preset];
    $("lcName").value = p.name || ""; $("lcHandle").value = h ? h.handle : (p.name || "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 24); delete $("lcHandle").dataset.touched;
    paintPresets();
    status(h ? "Already trained (" + (h.families || []).join(", ") + "). Training again replaces those LoRAs and keeps the rest." : "", "");
  });
  async function loadSheets() {
    var r = await client.from("image_jobs").select("id, urls, created_at").eq("user_id", st.user.id).eq("model", "character_sheet").eq("status", "done").order("created_at", { ascending: false }).limit(24);
    var rows = r.data || [], want = new URLSearchParams(location.search).get("sheet");
    if (want && rows.some(function (x) { return x.id === want; })) st.sheet = want;
    st.sheetUrls = {};
    $("lcSheetGrid").innerHTML = rows.length ? rows.map(function (x) {
      var u = x.urls || [];
      st.sheetUrls[x.id] = u;
      return '<div class="lc-sheet' + (st.sheet === x.id ? " is-on" : "") + '" data-id="' + esc(x.id) + '"><button type="button" class="lc-sheet-pick" aria-pressed="' + (st.sheet === x.id) + '"><img alt="" loading="lazy" src="' + esc(abs(u[0])) + '" /><span>' + new Date(x.created_at).toLocaleDateString() + '</span></button><button type="button" class="lc-x" title="Delete this sheet" aria-label="Delete this sheet">&times;</button></div>';
    }).join("") : '<p class="as-empty">No character sheets yet. <a href="character-sheet.html">Make one</a> from a few photos, or switch to “Upload photos”.</p>';
    if (want && st.sheet) $("lcForm").scrollIntoView({ behavior: "smooth" });
  }
  $("lcSheetGrid").addEventListener("click", function (e) {
    var b = e.target.closest(".lc-sheet"); if (!b) return;
    var id = b.getAttribute("data-id");
    if (e.target.closest(".lc-x")) { delSheet(id); return; }
    pickSheet(id);
    Peek.hide();
    View.open(id, b.querySelector(".lc-sheet-pick"));
  });
  function pickSheet(id) {
    st.sheet = id;
    document.querySelectorAll(".lc-sheet").forEach(function (x) { var on = x.getAttribute("data-id") === id; x.classList.toggle("is-on", on); x.querySelector(".lc-sheet-pick").setAttribute("aria-pressed", on ? "true" : "false"); });
  }

  // ---- click a sheet: see it big (the whole sheet, each view, and the face close-up) before training on it
  var View = (function () {
    var box = document.createElement("div");
    box.className = "lc-view"; box.hidden = true;
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Character sheet, enlarged");
    box.innerHTML = '<div class="lc-view-card"><div class="lc-view-stage"><img alt="" id="lcViewImg" /></div>' +
      '<div class="lc-view-bar"><div class="lc-view-tabs" id="lcViewTabs" role="tablist" aria-label="Show"></div>' +
      '<div class="lc-view-acts"><span class="lc-view-on">Selected for training</span><button type="button" class="btn btn-primary" id="lcViewUse">Train this one</button></div></div>' +
      '<button type="button" class="lc-view-x" id="lcViewX" aria-label="Close">&times;</button></div>';
    document.body.appendChild(box);
    var img = box.querySelector("#lcViewImg"), tabs = box.querySelector("#lcViewTabs"), back = null, id = null;
    var NAMES = ["Whole sheet", "Front", "Three-quarter", "Side", "Back"];
    function tab(i) {
      var u = (st.sheetUrls || {})[id] || [];
      var src = i === "face" ? abs("/files/" + id + "/face.jpg") : abs(u[i]);
      img.classList.toggle("is-face", i === "face");
      img.src = src;
      Array.prototype.forEach.call(tabs.children, function (b) { var on = b.getAttribute("data-i") === String(i); b.classList.toggle("is-on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
    }
    function open(sid, from) {
      id = sid; back = from || null;
      var u = (st.sheetUrls || {})[id] || [];
      tabs.innerHTML = u.map(function (_, i) { return '<button type="button" role="tab" data-i="' + i + '">' + (NAMES[i] || "View " + i) + "</button>"; }).join("") +
        '<button type="button" role="tab" data-i="face">Face close-up</button>';
      tab(0);
      box.hidden = false; document.documentElement.classList.add("lc-view-lock");
      box.querySelector("#lcViewUse").focus();
    }
    function close() {
      if (box.hidden) return;
      box.hidden = true; document.documentElement.classList.remove("lc-view-lock");
      if (back) back.focus();
    }
    tabs.addEventListener("click", function (e) { var b = e.target.closest("[data-i]"); if (b) { var v = b.getAttribute("data-i"); tab(v === "face" ? "face" : +v); } });
    box.addEventListener("click", function (e) { if (e.target === box) close(); });
    box.querySelector("#lcViewX").addEventListener("click", close);
    box.querySelector("#lcViewUse").addEventListener("click", function () {
      pickSheet(id); close();
      var n = $("lcName"); (n || $("lcGo")).scrollIntoView({ behavior: "smooth", block: "center" });
      if (n && !n.value) setTimeout(function () { n.focus({ preventScroll: true }); }, 400);
    });
    document.addEventListener("keydown", function (e) {
      if (box.hidden) return;
      if (e.key === "Escape") { close(); e.preventDefault(); }
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        var bs = Array.prototype.slice.call(tabs.children), k = bs.findIndex(function (b) { return b.classList.contains("is-on"); });
        var n2 = bs[(k + (e.key === "ArrowRight" ? 1 : bs.length - 1)) % bs.length]; if (n2) n2.click(); e.preventDefault();
      }
    });
    return { open: open, close: close };
  })();

  // ---- hover a sheet: a close-up of the front-facing face (same as the Character Sheet library)
  var Peek = (function () {
    var none = { hide: function () {} };
    if (!window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return none;
    var grid = $("lcSheetGrid"); if (!grid) return none;
    var peek = document.createElement("div");
    peek.className = "lc-peek"; peek.setAttribute("aria-hidden", "true");
    peek.innerHTML = '<img alt="" /><span class="lc-peek-label">Face close-up · front view</span><span class="lc-peek-wait">Loading close-up…</span>';
    document.body.appendChild(peek);
    var img = peek.querySelector("img"), cur = null, tmr = null;
    function place(card) {
      var r = card.getBoundingClientRect(), w = Math.min(320, Math.max(220, r.width * 0.9)), gap = 12;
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
    grid.addEventListener("mouseover", function (e) {
      var card = e.target.closest && e.target.closest(".lc-sheet");
      if (!card || card === cur || e.target.closest(".lc-x")) return;
      clearTimeout(tmr); tmr = setTimeout(function () { show(card); }, 180);
    });
    grid.addEventListener("mouseout", function (e) {
      var card = e.target.closest && e.target.closest(".lc-sheet");
      if (card && !card.contains(e.relatedTarget)) hide();
    });
    window.addEventListener("scroll", hide, { passive: true });
    return { hide: hide };
  })();
  async function delSheet(id) {
    if (!id || !window.confirm("Delete this character sheet and its four views? This can't be undone.")) return;
    var tok = await token();
    try { await fetch(RENDER() + "/jobs/" + id + "?table=image_jobs", { method: "DELETE", headers: { Authorization: "Bearer " + tok } }); } catch (e) {}
    try { await client.from("image_jobs").delete().eq("id", id); } catch (e) {}
    if (st.sheet === id) st.sheet = null;
    status("Sheet deleted.", "success"); loadSheets();
  }

  // ---- opened from Baddies ("Train her"): pick that picture, fill the name, tick the models, and start
  async function fromLink() {
    var u = Q.get("baddie"); if (!u || st.linked) return; st.linked = true;
    setSrc("baddie");
    if (!st.bdLoaded) await loadBaddies();
    var b = st.bdList.filter(function (x) { return x.url === u; })[0] || { url: u, view: Q.get("view") || "sheet", name: Q.get("name") || "" };
    pickBaddie(b);
    if (Q.get("name")) { $("lcName").value = Q.get("name"); delete $("lcName").dataset.auto; }
    if (Q.get("handle")) { $("lcHandle").value = Q.get("handle").replace(/[^A-Za-z0-9_]/g, "").slice(0, 24); $("lcHandle").dataset.touched = "1"; }
    var f = (Q.get("fams") || "").split(",").filter(Boolean);
    if (f.length) document.querySelectorAll('input[name="fam"]').forEach(function (x) { if (!x.disabled) x.checked = f.indexOf(x.value) >= 0; });
    history.replaceState(null, "", location.pathname);
    $("lcForm").scrollIntoView({ behavior: "smooth" });
    if (Q.get("go") === "1") $("lcGo").click();
  }

  // ---- start
  $("lcGo").addEventListener("click", async function () {
    var fams = Array.prototype.map.call(document.querySelectorAll('input[name="fam"]:checked'), function (x) { return x.value; });
    var name = $("lcName").value.trim(), handle = $("lcHandle").value.trim();
    if (!name) return status("Give your character a name.", "error");
    if (handle.length < 2) return status("Pick an @handle (letters, numbers, underscore).", "error");
    if (!fams.length) return status("Pick at least one training type.", "error");
    if (st.src === "sheet" && !st.sheet) return status("Pick one of your character sheets.", "error");
    if (st.src === "photos" && st.files.length < 3) return status("Add at least 3 photos of the same character.", "error");
    if (st.src === "preset" && !st.preset) return status("Pick one of the hub's influencers.", "error");
    if (st.src === "baddie" && !st.bd) return status("Pick one of your baddies.", "error");
    var tok = await token(); if (!tok) return status("Your session expired. Please log in again.", "error");
    var fd = new FormData();
    fd.append("name", name); fd.append("handle", handle); fd.append("families", fams.join(","));
    if (st.src === "sheet") fd.append("sheet_id", st.sheet); else if (st.src === "preset") fd.append("preset", st.preset);
    else if (st.src === "baddie") { fd.append("baddie", st.bd.url); fd.append("baddie_view", st.bd.view === "sheet" ? "sheet" : "single"); }
    else st.files.forEach(function (f) { fd.append("images", f); });
    $("lcGo").disabled = true; status("Sending to the GPU…");
    try {
      var r = await fetch(RENDER() + "/train-character", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.detail || "The GPU didn't accept the job.");
      status(st.src === "baddie" ? "Started. First it sharpens her pictures and builds the training set (about 20 minutes), then trains. You can leave this page."
        : "Started. First it builds a ~30-picture dataset, then trains. You can leave this page.", "success");
      if (st.src === "baddie") { st.bd = null; paintBaddies(); setTimeout(function () { var m = $("lcMineWrap"); if (m) m.scrollIntoView({ behavior: "smooth" }); }, 400); }
      $("lcName").value = ""; $("lcHandle").value = ""; delete $("lcHandle").dataset.touched; st.files = []; paintFiles();
      loadMine();
    } catch (e) { status(e.message || "Couldn't reach the GPU.", "error"); }
    $("lcGo").disabled = false;
  });

  // ---- your trained characters
  function chip(fam, c) {
    var j = (c.jobs || []).filter(function (x) { return x.family === fam || (x.kind === "lora_dataset" && !x.family); });
    var t = (c.jobs || []).filter(function (x) { return x.family === fam; })[0];
    var ds = (c.jobs || []).filter(function (x) { return x.kind === "lora_dataset"; })[0];
    var f = FAM[fam] || { label: fam };
    var stt, cls;
    if ((c.loras || {})[fam] || (c.loras || {})[fam + "_low"]) { stt = "Ready"; cls = "ok"; }
    else if (t && t.status === "processing") { stt = (t.progress || 0) + "%" + (t.eta_seconds ? " · " + Math.ceil(t.eta_seconds / 60) + " min left" : ""); cls = "run"; }
    else if (t && t.status === "error") { stt = "Failed"; cls = "err"; }
    else if (ds && ds.status === "processing") { stt = "Building dataset " + (ds.progress || 0) + "%"; cls = "run"; }
    else if (c.status === "error") { stt = "Failed"; cls = "err"; }
    else { stt = "Queued"; cls = "wait"; }
    return '<span class="lc-chip lc-' + cls + '" title="' + esc((t && t.error) || (t && t.stage) || "") + '"><b>' + esc(f.label) + "</b> " + esc(stt) + "</span>";
  }
  function liveIds(c) {
    return (c.jobs || []).filter(function (j) { return j.status === "queued" || j.status === "processing"; }).map(function (j) { return j.id; });
  }
  $("lcMine").addEventListener("click", async function (e) {
    var del = e.target.closest("[data-del]");
    if (del) { delChar(del); return; }
    var more = e.target.closest("[data-more]");
    if (more) { var pn = $("lcMore-" + more.getAttribute("data-more")); if (pn) { pn.hidden = !pn.hidden; more.setAttribute("aria-expanded", pn.hidden ? "false" : "true"); } return; }
    var go = e.target.closest("[data-more-go]");
    if (go) { trainMore(go); return; }
    var b = e.target.closest("[data-cancel]"); if (!b) return;
    if (!window.confirm("Cancel the training for " + (b.getAttribute("data-name") || "this character") + "? Anything still waiting in the queue is removed too.")) return;
    b.disabled = true; b.textContent = "Cancelling…";
    var tok = await token();
    await Promise.all(b.getAttribute("data-cancel").split(",").filter(Boolean).map(function (id) {
      return fetch(RENDER() + "/jobs/" + id + "/cancel", { method: "POST", headers: { Authorization: "Bearer " + tok } }).catch(function () {});
    }));
    status("Training cancelled.", "success");
    setTimeout(loadMine, 1500);
  });
  // ---- delete a trained character (its files go to a _deleted folder on the GPU PC, so it can be restored)
  async function delChar(b) {
    var name = b.getAttribute("data-name"), handle = b.getAttribute("data-handle"), hub = b.getAttribute("data-hub") === "1";
    var msg = "Delete " + name + " (@" + handle + ")?\n\n" +
      (b.getAttribute("data-live") === "1" ? "Its training stops. " : "") +
      "It's removed everywhere on the site: this list, @mentions, Baddies, Scene mode and Image Studio. Its trained files are moved to a _deleted folder on the GPU PC, not erased." +
      (hub ? "\n\n@" + handle + " is also a hub character that everyone can @mention. That goes too (its video LoRAs included), and its AI Influencer card is hidden." : "");
    if (!window.confirm(msg)) return;
    b.disabled = true; b.textContent = "Deleting…";
    try {
      var tok = await token();
      var r = await fetch(RENDER() + "/trained-characters/" + encodeURIComponent(b.getAttribute("data-del")), { method: "DELETE", headers: { Authorization: "Bearer " + tok } });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      var card = b.closest(".lc-card");
      if (card) { card.classList.add("is-gone"); setTimeout(function () { card.remove(); if (!$("lcMine").querySelector(".lc-card")) loadMine(); }, 350); }
      status(name + " deleted everywhere." + ((d.hub_removed || []).length ? " The hub @" + handle + " is gone too." : ""), "success");
    } catch (err) {
      b.disabled = false; b.textContent = "Delete";
      status("Couldn't delete " + name + ": " + (err.message || err), "error");
    }
  }
  // ---- train more models for a character that already exists (same pictures, same trigger, same @handle)
  function missingFams(c) {
    var l = c.loras || {};
    return Object.keys(FAM).filter(function (f) { return FAM[f].state !== "soon" && !l[f] && !l[f + "_low"]; });
  }
  function morePanel(c) {
    var miss = missingFams(c);
    if (!miss.length || c.status !== "ready" || liveIds(c).length) return "";
    var id = esc(c.id);
    var note = c.can_add === "sheet" ? "Its saved training pictures were cleared, so it first rebuilds them from the same character sheet (about 15–20 minutes), then trains." :
      c.can_add ? "Uses the " + (c.dataset_images ? c.dataset_images + " " : "") + "training pictures it already has and the same trigger. Each new model joins @" + esc(c.handle) + " as soon as it finishes." :
      "This character's training pictures aren't on the GPU any more, so it can't add models without being trained again from pictures.";
    return '<div class="lc-more-wrap"><button type="button" class="lc-more" data-more="' + id + '" aria-expanded="false" aria-controls="lcMore-' + id + '">+ Train more models</button>' +
      '<div class="lc-more-panel" id="lcMore-' + id + '" hidden>' +
      (c.can_add ? '<div class="lc-more-fams">' + miss.map(function (f) {
        return '<label class="lc-more-fam"><input type="checkbox" value="' + f + '" checked /> <b>' + esc(FAM[f].label) + "</b> <span>" + esc(FAM[f].model) + " · about " + esc(FAM[f].hours) + "</span></label>";
      }).join("") + "</div>" : "") +
      '<p class="lc-more-note">' + note + "</p>" +
      (c.can_add ? '<button type="button" class="btn btn-primary lc-more-go" data-more-go="' + id + '" data-name="' + esc(c.name) + '">Start training</button>' : "") +
      "</div></div>";
  }
  async function trainMore(b) {
    var id = b.getAttribute("data-more-go"), pn = $("lcMore-" + id);
    var fams = Array.prototype.map.call(pn.querySelectorAll("input:checked"), function (x) { return x.value; });
    if (!fams.length) { status("Tick at least one model to train.", "error"); return; }
    b.disabled = true; b.textContent = "Starting…";
    try {
      var tok = await token(), fd = new FormData(); fd.append("families", fams.join(","));
      var r = await fetch(RENDER() + "/trained-characters/" + encodeURIComponent(id) + "/train-more", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      status("Training " + fams.map(function (f) { return FAM[f].label; }).join(", ") + " for " + b.getAttribute("data-name") + (d.rebuilding ? ". Rebuilding its training pictures first." : ". You can leave the page; it keeps going."), "success");
      loadMine();
    } catch (err) {
      b.disabled = false; b.textContent = "Start training";
      status("Couldn't start: " + (err.message || err), "error");
    }
  }
  async function loadMine() {
    clearTimeout(st.timer);
    var tok = await token(); if (!tok) return;
    var d = {};
    try { var r = await fetch(RENDER() + "/my-loras", { headers: { Authorization: "Bearer " + tok } }); d = await r.json(); } catch (e) { $("lcMine").innerHTML = '<p class="as-empty">The GPU is offline right now, so live progress isn’t available.</p>'; return; }
    var rows = d.characters || [], live = false;
    $("lcMine").innerHTML = rows.length ? rows.map(function (c) {
      if (c.status !== "ready" && c.status !== "error") live = true;
      return '<article class="lc-card"><div class="lc-thumb">' + (c.thumb ? '<img alt="" loading="lazy" src="' + esc(abs(c.thumb)) + '" />' : "") + "</div>" +
        '<div class="lc-body"><h3>' + esc(c.name) + ' <span class="lc-handle">@' + esc(c.handle) + "</span></h3>" +
        '<p class="lc-meta">Trigger <code>' + esc(c.trigger) + "</code>" + (c.dataset_images ? " · " + c.dataset_images + " training pictures" : "") + "</p>" +
        '<div class="lc-chips">' + (c.families || []).map(function (f) { return chip(f, c); }).join("") + "</div>" +
        (c.status === "ready" ? '<p class="lc-use">Type <b>@' + esc(c.handle) + '</b> in <a href="influencer.html#scene">Scene mode</a> or <a href="wan-video.html">Create Video</a>.</p>' : "") +
        morePanel(c) +
        (liveIds(c).length ? '<p class="lc-cancel-row"><button type="button" class="btn btn-danger" style="padding:6px 12px;font-size:0.8rem;margin-top:8px;" data-cancel="' + esc(liveIds(c).join(",")) + '" data-name="' + esc(c.name) + '">Cancel training</button></p>' : "") +
        "</div>" +
        '<button type="button" class="lc-del" data-del="' + esc(c.id) + '" data-name="' + esc(c.name) + '" data-handle="' + esc(c.handle) + '" data-hub="' + (c.hub ? 1 : 0) + '" data-live="' + (liveIds(c).length ? 1 : 0) + '" title="Delete ' + esc(c.name) + '" aria-label="Delete ' + esc(c.name) + '">' +
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg><span>Delete</span></button>' +
        "</article>";
    }).join("") : '<p class="as-empty">Nothing trained yet. Your characters show up here with live progress.</p>';
    if (live) st.timer = setTimeout(loadMine, 15000);
  }
})();
