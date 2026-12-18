// AI Resource Hub — Photo Editor: generative spot heal, generative fill and generative expand.
// The photo stays in the browser at full size; for each edit the current picture and the painted area (a black and
// white mask) go to the render PC (/photo-edit-jobs), where FLUX.1 Fill rebuilds only the painted part.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  if (!$("peTools")) return;

  var client = (window.supabase && typeof SUPABASE_URL !== "undefined") ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
  var RENDER = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  var MAX_PX = 40e6, MAX_SIDE = 8192;
  var GO = { heal: "Heal", fill: "Generate", expand: "Expand", face: "Heal blemishes" };

  var st = {
    tool: "heal", mode: "brush", size: 40, count: 1, scale: 1, fit: true,
    W: 0, H: 0, hist: [], hi: -1, name: "photo", painted: false, maskUndo: [],
    job: null, user: null, vars: [], sides: [0, 0, 0, 0]   // left, top, right, bottom
  };
  var img = $("peImg"), mask = $("peMask"), ictx = img.getContext("2d"), mctx = mask.getContext("2d");

  // ---------------------------------------------------------------- helpers
  function status(t, k) { var s = $("peStatus"); s.textContent = t || ""; s.className = "form-status" + (t ? " show" : "") + (k ? " " + k : ""); }
  function canvas(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function cur() { return st.hist[st.hi] || null; }
  function abs(u) { return /^https?:\/\//i.test(u) ? u : RENDER() + (u.charAt(0) === "/" ? "" : "/") + u; }
  function typing(e) { var t = e.target; return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable); }
  async function token() { if (!client) return null; var r = await client.auth.getSession(); return r.data.session ? r.data.session.access_token : null; }
  function blobOf(c, type, q) { return new Promise(function (ok) { c.toBlob(ok, type || "image/png", q); }); }
  async function canvasFromBlob(b) {
    var bmp = await createImageBitmap(b);
    var w = bmp.width, h = bmp.height, k = Math.min(1, Math.sqrt(MAX_PX / (w * h)), MAX_SIDE / Math.max(w, h));
    var c = canvas(w * k, h * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return c;
  }

  // ---------------------------------------------------------------- opening a photo
  async function openBlob(b, name) {
    if (!b || !/^image\//.test(b.type || "image/")) { status("That file isn't a picture.", "error"); return; }
    try {
      var c = await canvasFromBlob(b);
      st.name = String(name || "photo").replace(/\.[^.]+$/, "").replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "photo";
      st.hist = [c]; st.hi = 0; st.vars = []; st.maskUndo = []; st.sides = [0, 0, 0, 0];
      $("peEmpty").hidden = true; $("peView").hidden = false; $("peBar").hidden = false; $("peVars").hidden = true;
      st.fit = true; render(); clearMask(true); sidesUI(); status("");
    } catch (e) { status("Couldn't open that picture (" + (e.message || e) + ").", "error"); }
  }
  $("peFile").addEventListener("change", function () { var f = this.files && this.files[0]; if (f) openBlob(f, f.name); this.value = ""; });
  ["dragover", "drop"].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") < 0) return;
      e.preventDefault();
      if (ev === "drop") { var f = e.dataTransfer.files[0]; if (f) openBlob(f, f.name); }
    });
  });
  document.addEventListener("paste", function (e) {
    if (typing(e)) return;
    var it = Array.prototype.find.call((e.clipboardData || {}).items || [], function (x) { return x.type && x.type.indexOf("image/") === 0; });
    if (it) { e.preventDefault(); openBlob(it.getAsFile(), "pasted"); }
  });
  (async function fromUrl() {   // photo-editor.html?src=<picture url> (e.g. from My Images)
    var src = new URLSearchParams(location.search).get("src"); if (!src) return;
    try { if (/^\/files\//.test(src)) src = abs(src); var r = await fetch(src); if (!r.ok) throw new Error("HTTP " + r.status); openBlob(await r.blob(), src.split("/").pop().split("?")[0]); }
    catch (e) { status("Couldn't load that picture (" + (e.message || e) + "). Download it and open it here instead.", "error"); }
  })();

  // ---------------------------------------------------------------- drawing the view
  function render(showOriginal) {
    var c = showOriginal ? st.hist[0] : cur(); if (!c) return;
    if (img.width !== c.width || img.height !== c.height) { img.width = c.width; img.height = c.height; }
    ictx.clearRect(0, 0, img.width, img.height); ictx.drawImage(c, 0, 0);
    var nc = cur();
    if (st.W !== nc.width || st.H !== nc.height) {
      st.W = nc.width; st.H = nc.height;
      mask.width = st.W; mask.height = st.H; st.painted = false; st.maskUndo = [];
    }
    mask.style.visibility = showOriginal ? "hidden" : "";
    layout();
    $("peDim").textContent = st.W + " × " + st.H;
    $("peUndo").disabled = st.hi <= 0 && !st.maskUndo.length; $("peRedo").disabled = st.hi >= st.hist.length - 1;
  }
  function fitScale() {
    var sc = $("peScroll"), l = st.sides, ew = st.W + (st.tool === "expand" ? l[0] + l[2] : 0), eh = st.H + (st.tool === "expand" ? l[1] + l[3] : 0);
    var aw = Math.max(200, sc.clientWidth - 24), ah = Math.max(240, Math.min(window.innerHeight - 250, 1400));
    return Math.min(1, aw / ew, ah / eh);
  }
  function layout() {
    if (!st.W) return;
    if (st.fit) st.scale = fitScale();
    var s = st.scale, w = Math.round(st.W * s), h = Math.round(st.H * s);
    [img, mask].forEach(function (c) { c.style.width = w + "px"; c.style.height = h + "px"; });
    var cv = $("peCanvas"); cv.style.width = w + "px"; cv.style.height = h + "px";
    var l = st.sides, ex = st.tool === "expand" && (l[0] || l[1] || l[2] || l[3]);
    cv.style.borderWidth = ex ? Math.round(l[1] * s) + "px " + Math.round(l[2] * s) + "px " + Math.round(l[3] * s) + "px " + Math.round(l[0] * s) + "px" : "0";
    var e = $("peExt"); e.hidden = !ex;
    if (ex) { e.style.left = -Math.round(l[0] * s) + "px"; e.style.top = -Math.round(l[1] * s) + "px"; e.style.right = -Math.round(l[2] * s) + "px"; e.style.bottom = -Math.round(l[3] * s) + "px"; }
    $("peZoomTxt").textContent = st.fit ? "Fit" : Math.round(s * 100) + "%";
  }
  window.addEventListener("resize", function () { if (st.fit) layout(); });
  function zoom(f) { if (!st.W) return; st.fit = false; st.scale = Math.max(0.05, Math.min(8, st.scale * f)); layout(); }
  $("peZoomIn").addEventListener("click", function () { zoom(1.25); });
  $("peZoomOut").addEventListener("click", function () { zoom(0.8); });
  $("peZoomFit").addEventListener("click", function () { st.fit = !st.fit || st.scale !== fitScale(); if (!st.fit) st.scale = 1; layout(); });
  $("peScroll").addEventListener("wheel", function (e) { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(e.deltaY < 0 ? 1.12 : 0.89); }, { passive: false });

  // ---------------------------------------------------------------- tool + options
  function setTool(t) {
    st.tool = t;
    Array.prototype.forEach.call($("peTools").children, function (b) { var on = b.getAttribute("data-t") === t; b.classList.toggle("is-on", on); b.setAttribute("aria-checked", String(on)); });
    document.querySelector('.pe-sub[data-for="paint"]').hidden = t === "expand";
    document.querySelector('.pe-sub[data-for="fill"]').hidden = t !== "fill";
    document.querySelector('.pe-sub[data-for="expand"]').hidden = t !== "expand";
    document.querySelector('.pe-sub[data-for="face"]').hidden = t !== "face";
    mask.style.pointerEvents = t === "expand" ? "none" : "";
    mask.classList.toggle("is-fill", t === "fill");
    $("peView").classList.toggle("is-expand", t === "expand");
    goUI(); layout();
  }
  $("peTools").addEventListener("click", function (e) { var b = e.target.closest("[data-t]"); if (b) setTool(b.getAttribute("data-t")); });
  function setMode(m) {
    st.mode = m;
    Array.prototype.forEach.call($("peBrushMode").children, function (b) { var on = b.getAttribute("data-b") === m; b.classList.toggle("is-on", on); b.setAttribute("aria-checked", String(on)); });
    mask.style.cursor = m === "box" ? "crosshair" : "none";
  }
  $("peBrushMode").addEventListener("click", function (e) { var b = e.target.closest("[data-b]"); if (b) setMode(b.getAttribute("data-b")); });
  function setSize(v) { st.size = Math.max(4, Math.min(400, Math.round(v))); $("peSize").value = st.size; $("peSizeOut").textContent = st.size; cursorSize(); }
  $("peSize").addEventListener("input", function () { setSize(+this.value); });
  $("peCntDn").addEventListener("click", function () { st.count = Math.max(1, st.count - 1); $("peCnt").textContent = st.count; });
  $("peCntUp").addEventListener("click", function () { st.count = Math.min(3, st.count + 1); $("peCnt").textContent = st.count; });
  $("pePrompt").addEventListener("input", goUI);
  function goUI() {
    var b = $("peGo"), busy = !!st.job; b.textContent = busy ? "Working…" : GO[st.tool];
    var ready = !!cur() && !!st.user && (st.tool === "expand" ? st.sides.some(function (v) { return v > 0; }) : st.painted)
      && (st.tool !== "fill" || $("pePrompt").value.trim());
    b.disabled = busy || !ready;
  }

  // ---------------------------------------------------------------- painting the area to change
  var drag = null;
  function pt(e) { var r = mask.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * st.W, y: (e.clientY - r.top) / r.height * st.H }; }
  function saveMask() { var c = canvas(mask.width, mask.height); c.getContext("2d").drawImage(mask, 0, 0); st.maskUndo.push(c); if (st.maskUndo.length > 20) st.maskUndo.shift(); }
  function brushW() { return st.size / (mask.getBoundingClientRect().width / st.W || 1); }
  function stroke(a, b) {
    mctx.save();
    mctx.globalCompositeOperation = st.mode === "erase" ? "destination-out" : "source-over";
    mctx.strokeStyle = mctx.fillStyle = "#ff2d55"; mctx.lineCap = mctx.lineJoin = "round"; mctx.lineWidth = brushW();
    mctx.beginPath(); mctx.moveTo(a.x, a.y); mctx.lineTo(b.x + 0.01, b.y); mctx.stroke(); mctx.restore();
  }
  mask.addEventListener("pointerdown", function (e) {
    if (!cur() || st.tool === "expand" || st.job || e.button !== 0) return;
    e.preventDefault(); mask.setPointerCapture(e.pointerId); saveMask();
    var p = pt(e); drag = { a: p, start: p };
    if (st.mode === "box") { boxUI(p, p); } else { stroke(p, p); if (st.mode !== "erase") st.painted = true; }
  });
  mask.addEventListener("pointermove", function (e) {
    cursorAt(e);
    if (!drag) return;
    var p = pt(e);
    if (st.mode === "box") boxUI(drag.start, p);
    else { stroke(drag.a, p); drag.a = p; }
  });
  function endDrag(e) {
    if (!drag) return;
    if (st.mode === "box") {
      var p = pt(e), x0 = Math.min(drag.start.x, p.x), y0 = Math.min(drag.start.y, p.y), w = Math.abs(p.x - drag.start.x), h = Math.abs(p.y - drag.start.y);
      $("peBox").hidden = true;
      if (w > 3 && h > 3) { mctx.fillStyle = "#ff2d55"; mctx.fillRect(x0, y0, w, h); st.painted = true; } else st.maskUndo.pop();
    } else if (st.mode === "erase") st.painted = hasPaint();
    drag = null; goUI(); $("peUndo").disabled = st.hi <= 0 && !st.maskUndo.length;
  }
  mask.addEventListener("pointerup", endDrag); mask.addEventListener("pointercancel", endDrag);
  mask.addEventListener("pointerleave", function () { $("peCursor").hidden = true; });
  function boxUI(a, b) {
    var s = mask.getBoundingClientRect().width / st.W, bx = $("peBox"); bx.hidden = false;
    bx.style.left = Math.min(a.x, b.x) * s + "px"; bx.style.top = Math.min(a.y, b.y) * s + "px";
    bx.style.width = Math.abs(b.x - a.x) * s + "px"; bx.style.height = Math.abs(b.y - a.y) * s + "px";
  }
  function hasPaint() {
    var k = Math.min(1, 400 / Math.max(st.W, st.H)), c = canvas(st.W * k, st.H * k), x = c.getContext("2d");
    x.drawImage(mask, 0, 0, c.width, c.height);
    var d = x.getImageData(0, 0, c.width, c.height).data;
    for (var i = 3; i < d.length; i += 4) if (d[i] > 20) return true;
    return false;
  }
  function cursorAt(e) {
    var cu = $("peCursor");
    if (st.tool === "expand" || st.mode === "box" || !cur()) { cu.hidden = true; return; }
    cu.hidden = false; var r = $("peView").getBoundingClientRect();
    cu.style.left = (e.clientX - r.left) + "px"; cu.style.top = (e.clientY - r.top) + "px";
    cu.classList.toggle("is-erase", st.mode === "erase");
  }
  function cursorSize() { var cu = $("peCursor"); cu.style.width = cu.style.height = st.size + "px"; }
  function clearMask(quiet) { if (!quiet && st.painted) saveMask(); mctx.clearRect(0, 0, mask.width, mask.height); st.painted = false; goUI(); }
  $("peClearMask").addEventListener("click", function () { clearMask(); });

  function maskBlob() {
    var t = canvas(st.W, st.H), tx = t.getContext("2d");
    tx.drawImage(mask, 0, 0); tx.globalCompositeOperation = "source-in"; tx.fillStyle = "#fff"; tx.fillRect(0, 0, st.W, st.H);
    var o = canvas(st.W, st.H), ox = o.getContext("2d"); ox.fillStyle = "#000"; ox.fillRect(0, 0, st.W, st.H); ox.drawImage(t, 0, 0);
    return blobOf(o, "image/png");
  }

  // ---------------------------------------------------------------- expand sides
  function r8(v) { return Math.max(0, Math.round(v / 8) * 8); }
  function sidesUI() {
    var l = st.sides; $("peLeft").value = l[0]; $("peTop").value = l[1]; $("peRight").value = l[2]; $("peBottom").value = l[3];
    var nw = st.W + l[0] + l[2], nh = st.H + l[1] + l[3];
    $("peNewSize").textContent = st.W ? ("New size: " + nw + " × " + nh + (Math.max(nw, nh) > MAX_SIDE ? " (too big, the limit is " + MAX_SIDE + " a side)" : "")) : "";
    goUI(); layout();
  }
  ["peLeft", "peTop", "peRight", "peBottom"].forEach(function (id, i) {
    $(id).addEventListener("input", function () { st.sides[i] = Math.max(0, Math.min(4096, Math.round(+this.value || 0))); sidesUI(); });
  });
  $("peRatios").addEventListener("click", function (e) {
    var b = e.target.closest("[data-r]"); if (!b || !st.W) return;
    var r = b.getAttribute("data-r"), W = st.W, H = st.H;
    if (r === "pad25") { var x = r8(W * 0.125), y = r8(H * 0.125); st.sides = [x, y, x, y]; }
    else {
      var p = r.split(":"), want = +p[0] / +p[1];
      if (W / H < want) { var add = Math.round(H * want) - W, a1 = Math.round(add / 2); st.sides = [a1, 0, add - a1, 0]; }
      else { var addh = Math.round(W / want) - H, b1 = Math.round(addh / 2); st.sides = [0, b1, 0, addh - b1]; }
    }
    sidesUI();
  });

  // ---------------------------------------------------------------- history
  function push(c) { st.hist = st.hist.slice(0, st.hi + 1); st.hist.push(c); st.hi = st.hist.length - 1; if (st.hist.length > 30) { st.hist.splice(1, 1); st.hi--; } }
  function undo() {
    if (st.maskUndo.length) { var m = st.maskUndo.pop(); mctx.clearRect(0, 0, mask.width, mask.height); mctx.drawImage(m, 0, 0); st.painted = hasPaint(); goUI(); render(); return; }
    if (st.hi > 0) { st.hi--; smoothAt = -1; st.vars = []; $("peVars").hidden = true; render(); sidesUI(); }
  }
  function redo() { if (st.hi < st.hist.length - 1) { st.hi++; st.vars = []; $("peVars").hidden = true; render(); sidesUI(); } }
  $("peUndo").addEventListener("click", undo); $("peRedo").addEventListener("click", redo);
  var bf = $("peBefore");
  ["pointerdown"].forEach(function (ev) { bf.addEventListener(ev, function () { if (cur()) render(true); }); });
  ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) { bf.addEventListener(ev, function () { if (cur()) render(); }); });

  // ---------------------------------------------------------------- download
  async function download(type) {
    var c = cur(); if (!c) return;
    var b = await blobOf(c, type, 0.95), a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = st.name + "-edited." + (type === "image/jpeg" ? "jpg" : "png");
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  $("peDl").addEventListener("click", function () { download("image/png"); });
  $("peDlJpg").addEventListener("click", function () { download("image/jpeg"); });

  // ---------------------------------------------------------------- run an edit on the GPU
  function busy(on, txt) { $("peBusy").hidden = !on; if (txt) $("peBusyTxt").textContent = txt; goUI(); }
  $("peGo").addEventListener("click", run);
  async function run() {
    var c = cur(); if (!c || st.job) return;
    var tk = await token(); if (!tk) { status("Log in to use the Photo Editor.", "error"); return; }
    var l = st.sides;
    if (st.tool === "expand" && Math.max(st.W + l[0] + l[2], st.H + l[1] + l[3]) > MAX_SIDE) { status("That would be bigger than " + MAX_SIDE + " pixels on a side.", "error"); return; }
    var fd = new FormData();
    fd.append("op", st.tool === "face" ? "skin" : st.tool); fd.append("count", String(st.count)); fd.append("quality", $("peQuality").value);
    fd.append("prompt", st.tool === "fill" ? $("pePrompt").value.trim() : st.tool === "expand" ? $("peExpPrompt").value.trim() : "");
    fd.append("left", l[0]); fd.append("top", l[1]); fd.append("right", l[2]); fd.append("bottom", l[3]);
    st.job = "starting"; busy(true, "Sending the photo…"); status("");
    try {
      fd.append("image", await blobOf(c, "image/png"), "photo.png");
      if (st.tool !== "expand") fd.append("mask", await maskBlob(), "mask.png");
      var r = await fetch(RENDER() + "/photo-edit-jobs", { method: "POST", headers: { Authorization: "Bearer " + tk }, body: fd });
      if (!r.ok) { var t = ""; try { t = (await r.json()).detail; } catch (e) {} throw new Error(t || "The render service said HTTP " + r.status); }
      st.job = (await r.json()).job_id;
      var j = await poll(st.job);
      busy(true, "Loading the result…");
      var vars = [];
      for (var i = 0; i < (j.urls || [j.result_url]).length; i++) {
        var u = (j.urls || [j.result_url])[i], rr = await fetch(abs(u) + "?t=" + Date.now());
        if (rr.ok) vars.push(await canvasFromBlob(await rr.blob()));
      }
      if (!vars.length) throw new Error("The result couldn't be loaded.");
      var was = st.tool;
      push(vars[0]); smoothAt = -1; st.vars = vars; clearMask(true); st.maskUndo = [];
      if (was === "expand") st.sides = [0, 0, 0, 0];
      render(); sidesUI(); varsUI(0);
      status(was === "heal" ? "Healed. Paint more spots, or undo to try again." : was === "face" ? "Blemishes healed. Undo to compare, or find more." : was === "fill" ? "Done. Pick another version below, or undo." : "Expanded.", "success");
    } catch (e) {
      status(String(e.message || e), /cancel/i.test(e.message || "") ? "" : "error");
    } finally { st.job = null; busy(false); }
  }
  async function poll(id) {
    var tk = await token();
    for (;;) {
      await new Promise(function (r) { setTimeout(r, 2000); });
      var r = await fetch(RENDER() + "/jobs/" + id, { headers: { Authorization: "Bearer " + tk } });
      if (r.status === 404) throw new Error("The render service restarted; try again.");
      var j = await r.json();
      if (j.status === "done") return j;
      if (j.status === "error") throw new Error(j.error || "The edit failed.");
      if (j.status === "cancelled") throw new Error("Cancelled.");
      busy(true, (j.stage || "Working…") + (j.progress ? " " + Math.round(j.progress) + "%" : ""));
    }
  }
  $("peCancel").addEventListener("click", async function () {
    if (!st.job || st.job === "starting") return;
    try { await fetch(RENDER() + "/jobs/" + st.job + "/cancel", { method: "POST", headers: { Authorization: "Bearer " + await token() } }); } catch (e) {}
    busy(true, "Cancelling…");
  });
  function varsUI(sel) {
    var row = $("peVarsRow"); row.innerHTML = "";
    $("peVars").hidden = st.vars.length < 2;
    st.vars.forEach(function (c, i) {
      var b = document.createElement("button"); b.type = "button"; b.className = "pe-var" + (i === sel ? " is-on" : ""); b.title = "Version " + (i + 1);
      var t = canvas(160, 160 * c.height / c.width); t.getContext("2d").drawImage(c, 0, 0, t.width, t.height); b.appendChild(t);
      b.addEventListener("click", function () { st.hist[st.hi] = c; render(); varsUI(i); });
      row.appendChild(b);
    });
  }

  // ---------------------------------------------------------------- face: find blemishes, smooth skin (fast, on the render PC's processor)
  var sens = 2, smoothAt = -1;
  var SM_LBL = ["", "Very light", "Light", "Medium", "Strong", "Very strong"];
  $("peSens").addEventListener("click", function (e) {
    var b = e.target.closest("[data-s]"); if (!b) return; sens = +b.getAttribute("data-s");
    Array.prototype.forEach.call(this.children, function (x) { var on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-checked", String(on)); });
  });
  $("peSmooth").addEventListener("input", function () { $("peSmoothOut").textContent = SM_LBL[+this.value]; });
  async function faceCall(op, level, base) {
    var tk = await token(); if (!tk) throw new Error("Log in to use the Photo Editor.");
    var fd = new FormData(); fd.append("op", op); fd.append("level", String(level));
    fd.append("image", await blobOf(base, "image/png"), "photo.png");
    var r = await fetch(RENDER() + "/photo-face", { method: "POST", headers: { Authorization: "Bearer " + tk }, body: fd });
    if (!r.ok) { var t = ""; try { t = (await r.json()).detail; } catch (e) {} throw new Error(t || "The render service said HTTP " + r.status); }
    return r;
  }
  $("peFind").addEventListener("click", async function () {
    var c = cur(); if (!c || st.job) return;
    st.job = "face"; busy(true, "Looking for blemishes…"); status("");
    try {
      var r = await faceCall("blemishes", sens, c), n = +(r.headers.get("X-Found") || 0);
      var m = await canvasFromBlob(await r.blob());
      var t = canvas(st.W, st.H), tx = t.getContext("2d"); tx.drawImage(m, 0, 0, st.W, st.H);
      var d = tx.getImageData(0, 0, st.W, st.H), p = d.data;
      for (var i = 0; i < p.length; i += 4) { var v = p[i]; p[i] = 255; p[i + 1] = 45; p[i + 2] = 85; p[i + 3] = v > 40 ? 255 : 0; }
      tx.putImageData(d, 0, 0);
      saveMask(); mctx.save(); mctx.globalCompositeOperation = "source-over"; mctx.drawImage(t, 0, 0); mctx.restore();
      st.painted = hasPaint();
      status(n ? "Found " + n + " spot" + (n > 1 ? "s" : "") + ". Check the marks (Eraser removes one, Brush adds one), then press Heal blemishes."
               : "No blemishes found at this setting. Try Strong, or paint spots yourself with the Brush.", n ? "success" : "");
    } catch (e) { status(String(e.message || e), "error"); }
    finally { st.job = null; busy(false); render(); }
  });
  $("peSmoothGo").addEventListener("click", async function () {
    var c = cur(); if (!c || st.job) return;
    var again = smoothAt === st.hi && st.hi > 0, base = again ? st.hist[st.hi - 1] : c, lv = +$("peSmooth").value;
    st.job = "face"; busy(true, "Smoothing the skin…"); status("");
    try {
      var out = await canvasFromBlob(await (await faceCall("smooth", lv, base)).blob());
      if (again) st.hist[st.hi] = out; else push(out);
      smoothAt = st.hi; st.vars = []; $("peVars").hidden = true;
      render(); status("Skin smoothed (" + SM_LBL[lv].toLowerCase() + "). Hold the original button to compare.", "success");
    } catch (e) { status(String(e.message || e), "error"); }
    finally { st.job = null; busy(false); }
  });

  // ---------------------------------------------------------------- keys
  document.addEventListener("keydown", function (e) {
    if (typing(e) || !cur()) return;
    var k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === "[") setSize(st.size * 0.85); else if (k === "]") setSize(st.size * 1.18);
    else if (k === "b" || k === "B") setMode("brush"); else if (k === "e" || k === "E") setMode("erase"); else if (k === "m" || k === "M") setMode("box");
    else if (k === "0") { st.fit = true; layout(); } else if (k === "+" || k === "=") zoom(1.25); else if (k === "-") zoom(0.8);
    else if (k === "\\") render(true);
    else if (k === "Enter" && !$("peGo").disabled) run();
  });
  document.addEventListener("keyup", function (e) { if (e.key === "\\" && cur()) render(); });

  // ---------------------------------------------------------------- sign-in
  function gate(user) {
    st.user = user;
    var g = $("peGate");
    if (!user) { g.style.display = ""; g.innerHTML = '<a href="auth.html?next=photo-editor.html">Log in</a> to use the Photo Editor. It runs on the hub\u2019s GPU.'; }
    else g.style.display = "none";
    goUI();
  }
  if (client) {
    client.auth.getSession().then(function (r) { gate(r.data.session ? r.data.session.user : null); });
    client.auth.onAuthStateChange(function (_e, s) { gate(s ? s.user : null); });
  } else gate(null);
  setSize(40); setMode("brush"); setTool("heal");
})();
