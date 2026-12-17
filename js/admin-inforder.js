// AI Resource Hub — Admin → Influencer Management.
// Saves { order: [preset ids], hidden: [preset ids], deleted: [preset ids], purged: [preset ids] } to site_settings key "influencer"
// (public read, admin-only write). js/influencer.js applies it to the preset wall for every visitor.
// Deleted presets are gone from the site for everyone; they stay listed under "Deleted" here so they can be restored.
// "Delete forever" moves one to purged: gone from the site and from this panel, with no restore.
(function () {
  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("admin-inforder") || !window.AIRH_INF_PRESETS) return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var ALL = window.AIRH_INF_PRESETS_ALL || window.AIRH_INF_PRESETS, byId = {};
  ALL.forEach(function (p) { byId[p.id] = p; });
  var TIER = { normal: "Average", freak: "Bold", total: "Extreme" };
  var order = ALL.map(function (p) { return p.id; }), hidden = [], deleted = [], purged = [], dirty = false, dragId = null;

  load();
  async function load() {
    var r = await client.from("site_settings").select("value").eq("key", "influencer").maybeSingle();
    var v = r.data && r.data.value;
    if (v && v.order && v.order.length) {
      var seen = {}; order = [];
      v.order.forEach(function (id) { if (byId[id] && !seen[id]) { seen[id] = 1; order.push(id); } });
      ALL.forEach(function (p) { if (!seen[p.id]) order.push(p.id); });
    }
    hidden = (v && v.hidden) || [];
    purged = ((v && v.purged) || []).filter(function (id) { return byId[id]; });
    deleted = ((v && v.deleted) || []).filter(function (id) { return byId[id] && purged.indexOf(id) < 0; });
    render();
  }

  function tierName(p) { return TIER[p.tier] || (p.tier.charAt(0).toUpperCase() + p.tier.slice(1)); }
  function live() { return order.filter(function (id) { return deleted.indexOf(id) < 0 && purged.indexOf(id) < 0; }); }

  function render() {
    var n = 0, list = live();
    $("ioGrid").innerHTML = list.map(function (id, i) {
      var p = byId[id], off = hidden.indexOf(id) > -1;
      var pos = off ? "Hidden" : "#" + (++n);
      return '<div class="io-card' + (off ? " is-off" : "") + '" draggable="true" data-id="' + id + '">' +
        '<div class="io-img" style="background-image:url(img/influencer/pv/' + id + '-close.jpg)"></div>' +
        '<div class="io-meta"><span class="io-pos">' + pos + '</span><strong>' + esc(p.name) + '</strong><small>' + esc(tierName(p)) + "</small></div>" +
        '<div class="io-acts"><button type="button" data-mv="-1" aria-label="Move earlier"' + (i === 0 ? " disabled" : "") + '>&larr;</button>' +
        '<button type="button" data-mv="1" aria-label="Move later"' + (i === list.length - 1 ? " disabled" : "") + '>&rarr;</button>' +
        '<button type="button" class="io-del" data-del aria-label="Delete ' + esc(p.name) + '" title="Delete">Delete</button>' +
        '<label><input type="checkbox" data-show' + (off ? "" : " checked") + " /> Show</label></div></div>";
    }).join("");
    var wrap = $("ioDeletedWrap");
    if (wrap) {
      wrap.hidden = !deleted.length;
      $("ioDelCount").textContent = deleted.length ? String(deleted.length) : "";
      $("ioDeleted").innerHTML = deleted.map(function (id) {
        var p = byId[id];
        return '<div class="io-card is-off" data-id="' + id + '">' +
          '<div class="io-img" style="background-image:url(img/influencer/pv/' + id + '-close.jpg)"></div>' +
          '<div class="io-meta"><strong>' + esc(p.name) + '</strong><small>' + esc(tierName(p)) + "</small></div>" +
          '<div class="io-acts"><button type="button" class="io-restore" data-restore>Restore</button>' +
          '<button type="button" class="io-del io-forever" data-forever title="Delete forever">Delete forever</button></div></div>';
      }).join("");
    }
  }

  function move(id, to) {
    var list = live(), from = list.indexOf(id);
    if (from < 0 || to < 0 || to >= list.length || to === from) return;
    var target = list[to];
    order.splice(order.indexOf(id), 1);
    var at = order.indexOf(target);
    order.splice(to > from ? at + 1 : at, 0, id);
    dirty = true; render(); status("Not saved yet.");
  }

  var grid = $("ioGrid");
  grid.addEventListener("click", function (e) {
    var d = e.target.closest("[data-del]");
    if (d) { askDelete(d.closest(".io-card").getAttribute("data-id")); return; }
    var b = e.target.closest("[data-mv]"); if (!b) return;
    var id = b.closest(".io-card").getAttribute("data-id");
    move(id, live().indexOf(id) + Number(b.getAttribute("data-mv")));
  });
  grid.addEventListener("change", function (e) {
    if (!e.target.hasAttribute("data-show")) return;
    var id = e.target.closest(".io-card").getAttribute("data-id");
    hidden = hidden.filter(function (x) { return x !== id; });
    if (!e.target.checked) hidden.push(id);
    dirty = true; render(); status("Not saved yet.");
  });
  grid.addEventListener("dragstart", function (e) {
    var c = e.target.closest(".io-card"); if (!c) return;
    dragId = c.getAttribute("data-id"); c.classList.add("is-drag");
    try { e.dataTransfer.setData("text/plain", dragId); e.dataTransfer.effectAllowed = "move"; } catch (err) {}
  });
  grid.addEventListener("dragend", function () { dragId = null; clearOver(); render(); });
  grid.addEventListener("dragover", function (e) {
    var c = e.target.closest(".io-card"); if (!dragId || !c) return;
    e.preventDefault(); clearOver(); c.classList.add("is-over");
  });
  grid.addEventListener("drop", function (e) {
    var c = e.target.closest(".io-card"); if (!dragId || !c) return;
    e.preventDefault();
    var to = live().indexOf(c.getAttribute("data-id"));
    var id = dragId; dragId = null; clearOver(); move(id, to);
  });
  function clearOver() { Array.prototype.forEach.call(grid.querySelectorAll(".is-over,.is-drag"), function (x) { x.classList.remove("is-over", "is-drag"); }); }

  if ($("ioDeleted")) $("ioDeleted").addEventListener("click", async function (e) {
    var f = e.target.closest("[data-forever]");
    if (f) { askDelete(f.closest(".io-card").getAttribute("data-id"), true); return; }
    var b = e.target.closest("[data-restore]"); if (!b) return;
    var id = b.closest(".io-card").getAttribute("data-id"), name = byId[id].name;
    deleted = deleted.filter(function (x) { return x !== id; });
    render();
    if (await save()) status("Restored " + name + ". It's back on the AI Influencer page for everyone.");
  });

  // ---- "Are you sure?" popup ---------------------------------------------
  var pending = null, pendingForever = false;
  function askDelete(id, forever) {
    var p = byId[id]; if (!p) return;
    pending = id; pendingForever = !!forever;
    var lead = forever ? "Are you sure you want to permanently delete " : "Are you sure you want to delete ";
    var txt = forever
      ? "This can't be undone. It won't be listed under Deleted anymore, and there's no Restore."
      : "It will be removed from the AI Influencer page for everyone. You can restore it later from the Deleted list.";
    if (!$("ioModalLead")) {   // an older cached admin.html: build the title / text spots on the fly
      var t = $("ioModalTitle"); t.innerHTML = '<span id="ioModalLead"></span><span id="ioModalName"></span>?';
      var para = t.nextElementSibling; if (para && para.tagName === "P") para.id = "ioModalText";
    }
    $("ioModalLead").textContent = lead;
    if ($("ioModalText")) $("ioModalText").textContent = txt;
    $("ioModalYes").textContent = forever ? "Yes, delete forever" : "Yes, delete";
    $("ioModalName").textContent = p.name;
    $("ioModalImg").style.backgroundImage = "url(img/influencer/pv/" + id + "-close.jpg)";
    $("ioModal").hidden = false;
    $("ioModalNo").focus();
  }
  function closeModal() { $("ioModal").hidden = true; pending = null; pendingForever = false; }
  $("ioModalNo").addEventListener("click", closeModal);
  $("ioModal").addEventListener("click", function (e) { if (e.target === $("ioModal")) closeModal(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("ioModal").hidden) closeModal(); });
  $("ioModalYes").addEventListener("click", async function () {
    var id = pending; if (!id) return;
    var name = byId[id].name, forever = pendingForever;
    closeModal();
    if (forever) {
      deleted = deleted.filter(function (x) { return x !== id; });
      if (purged.indexOf(id) < 0) purged.push(id);
      hidden = hidden.filter(function (x) { return x !== id; });
      render();
      if (await save()) status("Permanently deleted " + name + ".");
      return;
    }
    if (deleted.indexOf(id) < 0) deleted.push(id);
    hidden = hidden.filter(function (x) { return x !== id; });
    render();
    if (await save()) status("Deleted " + name + ". It's gone from the AI Influencer page for everyone (you can restore it below).");
  });

  async function save() {
    status("Saving…");
    var u = await client.auth.getUser();
    var v = { order: order.slice(), hidden: hidden.slice(), deleted: deleted.slice(), purged: purged.slice() };
    var r = await client.from("site_settings").upsert({ key: "influencer", value: v, updated_at: new Date().toISOString(), updated_by: u.data && u.data.user ? u.data.user.id : null });
    if (r.error) { status("Couldn't save: " + r.error.message, true); return false; }
    try { localStorage.setItem("airh-inf-order", JSON.stringify(v)); } catch (e) {}
    dirty = false;
    return true;
  }

  $("ioSave").addEventListener("click", async function () {
    if (await save()) status("Saved. Everyone sees this on their next visit.");
  });
  $("ioDefault").addEventListener("click", function () {
    if (!window.confirm("Put the presets back in the default order and show them all? Deleted presets stay deleted. (Click Save to make it live.)")) return;
    order = ALL.map(function (p) { return p.id; }); hidden = []; dirty = true; render();
    status("Default order loaded. Click Save to make it live.");
  });
  window.addEventListener("beforeunload", function (e) { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

  function status(t, err) { var s = $("ioStatus"); s.textContent = t; s.style.color = err ? "var(--color-red)" : ""; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
})();
