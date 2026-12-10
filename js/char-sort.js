// AI Resource Hub — "Sort by character" for any list of generations (images, character sheets, videos).
// Every finished generation is tagged with the characters in it (render server: @mentions + face matching),
// stored in the `characters` column of image_jobs / render_jobs. This bar sits above a list: switch it on,
// pick a character from the thumbnails, and the list shows only that character's generations for this section.
//
//   var cs = CharSort.attach({
//     client: supabaseClient, render: function () { return RENDER_BASE; },
//     table: "image_jobs",                       // or "render_jobs"
//     before: document.getElementById("myList"), // the bar goes right above this element
//     scope: function (q) { return q.eq("model", "character_sheet").eq("status", "done"); },  // this section
//     key: "sheets",                             // remembers the choice per section
//     onChange: function () { reloadMyList(); }
//   });
//   ...in the list query:  q = cs.apply(q);
(function () {
  var CSS = '' +
    '.chs{margin:0 0 14px;font-size:14px}' +
    '.chs-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}' +
    '.chs-toggle{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.18));background:var(--surface,rgba(255,255,255,.04));color:inherit;font:inherit;font-weight:600;cursor:pointer}' +
    '.chs-toggle:hover{border-color:var(--accent,#7c5cff)}' +
    '.chs-toggle.is-on{background:var(--accent,#7c5cff);border-color:var(--accent,#7c5cff);color:#fff}' +
    '.chs-toggle svg{flex:none}' +
    '.chs-hint{opacity:.7;font-size:13px}' +
    '.chs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:12px;margin-top:12px}' +
    '.chs-card{position:relative;display:flex;flex-direction:column;align-items:stretch;padding:0;border-radius:14px;overflow:hidden;border:2px solid transparent;background:var(--surface,rgba(255,255,255,.05));color:inherit;font:inherit;cursor:pointer;text-align:left;transition:transform .12s,border-color .12s}' +
    '.chs-card:hover{transform:translateY(-2px);border-color:var(--accent,#7c5cff)}' +
    '.chs-card img{width:100%;aspect-ratio:1/1;object-fit:cover;object-position:50% 20%;display:block;background:#222}' +
    '.chs-card .chs-name{padding:7px 9px 0;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.chs-card .chs-n{padding:0 9px 8px;font-size:12px;opacity:.7}' +
    '.chs-chip{display:inline-flex;align-items:center;gap:8px;padding:4px 6px 4px 4px;border-radius:999px;background:var(--surface,rgba(255,255,255,.06));border:1px solid var(--accent,#7c5cff)}' +
    '.chs-chip img{width:30px;height:30px;border-radius:50%;object-fit:cover;object-position:50% 20%}' +
    '.chs-chip b{font-weight:700}.chs-chip span{opacity:.7;font-size:12px}' +
    '.chs-link{background:none;border:0;color:var(--accent,#9d86ff);font:inherit;font-size:13px;cursor:pointer;padding:4px 6px;text-decoration:underline}' +
    '.chs-x{width:24px;height:24px;border-radius:50%;border:0;background:rgba(255,255,255,.12);color:inherit;cursor:pointer;font-size:15px;line-height:24px;padding:0}' +
    '.chs-x:hover{background:rgba(255,80,80,.5)}' +
    '.chs-empty{margin-top:10px;opacity:.75}';
  function injectCss() {
    if (document.getElementById("chsCss")) return;
    var s = document.createElement("style"); s.id = "chsCss"; s.textContent = CSS; document.head.appendChild(s);
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 14.2c2.4-.3 4.3 1.2 4.7 4.3"/></svg>';

  var charsCache = null;
  async function loadChars(client, render) {
    if (charsCache) return charsCache;
    var list = [];
    try {
      var s = await client.auth.getSession(), tok = s.data.session ? s.data.session.access_token : null;
      var r = tok ? await fetch(render() + "/my-characters", { headers: { Authorization: "Bearer " + tok } }) : await fetch(render() + "/characters");
      var d = await r.json();
      list = (d.characters || []).map(function (c) {
        var th = c.thumb || "";
        if (th.indexOf("/files/") === 0) th = render() + th;
        return { handle: c.handle, name: c.name || c.handle, thumb: th };
      });
    } catch (e) {}
    charsCache = list;
    return list;
  }

  function attach(o) {
    injectCss();
    var LS = "chs-" + (o.key || o.table);
    var st = { on: false, handle: null, counts: null, chars: [], user: null };
    try { var sv = JSON.parse(localStorage.getItem(LS) || "null"); if (sv) { st.on = !!sv.on; st.handle = sv.handle || null; } } catch (e) {}
    var box = document.createElement("div"); box.className = "chs";
    o.before.parentNode.insertBefore(box, o.before);

    function save() { try { localStorage.setItem(LS, JSON.stringify({ on: st.on, handle: st.handle })); } catch (e) {} }
    function charOf(h) { for (var i = 0; i < st.chars.length; i++) if (st.chars[i].handle === h) return st.chars[i]; return { handle: h, name: h, thumb: "" }; }

    async function counts() {
      var s = await o.client.auth.getSession(); st.user = s.data.session ? s.data.session.user : null;
      if (!st.user) { st.counts = {}; return; }
      var q = o.client.from(o.table).select("characters").eq("user_id", st.user.id).neq("characters", "{}");
      if (o.scope) q = o.scope(q);
      var r = await q.limit(10000), c = {};
      (r.data || []).forEach(function (row) { (row.characters || []).forEach(function (h) { c[h] = (c[h] || 0) + 1; }); });
      st.counts = c;
    }

    function draw() {
      var tog = '<button type="button" class="chs-toggle' + (st.on ? " is-on" : "") + '" data-a="toggle" aria-pressed="' + st.on + '">' + ICON + 'Sort by character</button>';
      if (!st.on) { box.innerHTML = '<div class="chs-row">' + tog + '</div>'; return; }
      if (st.handle) {
        var c = charOf(st.handle), n = (st.counts || {})[st.handle] || 0;
        box.innerHTML = '<div class="chs-row">' + tog +
          '<span class="chs-chip">' + (c.thumb ? '<img alt="" src="' + esc(c.thumb) + '" />' : "") + '<b>' + esc(c.name) + '</b><span>' + n + '</span>' +
          '<button type="button" class="chs-x" data-a="clear" title="Pick another character" aria-label="Pick another character">&times;</button></span>' +
          '<button type="button" class="chs-link" data-a="clear">All characters</button></div>';
        return;
      }
      var shown = st.chars.filter(function (c) { return (st.counts || {})[c.handle]; });
      // characters tagged in this section that aren't in the list any more still get a tile
      Object.keys(st.counts || {}).forEach(function (h) { if (!shown.some(function (c) { return c.handle === h; }) && !st.chars.some(function (c) { return c.handle === h; })) shown.push({ handle: h, name: h, thumb: "" }); });
      shown.sort(function (a, b) { return (st.counts[b.handle] || 0) - (st.counts[a.handle] || 0); });
      box.innerHTML = '<div class="chs-row">' + tog + '<span class="chs-hint">Pick a character to see only their generations here.</span></div>' +
        (st.counts == null ? '<p class="chs-empty">Loading characters…</p>' :
          shown.length ? '<div class="chs-grid">' + shown.map(function (c) {
            var n = st.counts[c.handle] || 0;
            return '<button type="button" class="chs-card" data-h="' + esc(c.handle) + '" title="' + esc(c.name) + '">' +
              (c.thumb ? '<img alt="" loading="lazy" src="' + esc(c.thumb) + '" />' : '<img alt="" />') +
              '<span class="chs-name">' + esc(c.name) + '</span><span class="chs-n">' + n + (n === 1 ? " generation" : " generations") + '</span></button>';
          }).join("") + '</div>' : '<p class="chs-empty">No characters found in this section yet.</p>');
    }

    var api = {
      get handle() { return st.on ? st.handle : null; },
      apply: function (q) { return (st.on && st.handle) ? q.contains("characters", [st.handle]) : q; },
      refresh: async function () { await counts(); draw(); },
      // hides the list while the character grid is showing (nothing picked yet)
      get picking() { return st.on && !st.handle; }
    };

    box.addEventListener("click", async function (e) {
      var b = e.target.closest("[data-a],[data-h]"); if (!b) return;
      var a = b.getAttribute("data-a"), h = b.getAttribute("data-h");
      if (a === "toggle") { st.on = !st.on; if (!st.on) st.handle = null; }
      else if (a === "clear") st.handle = null;
      else if (h) st.handle = h;
      save(); draw(); sync();
      if (st.on && !st.handle) { await counts(); draw(); }
      if (o.onChange) o.onChange(api.handle);
      if (h) box.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    function sync() { if (o.hideWhilePicking !== false && o.before) o.before.style.display = api.picking ? "none" : ""; if (o.alsoHide) o.alsoHide().forEach(function (el) { if (el) el.style.display = api.picking ? "none" : ""; }); }

    draw(); sync();
    (async function () { st.chars = await loadChars(o.client, o.render); await counts(); draw(); sync(); })();
    o.client.auth.onAuthStateChange(function () { counts().then(draw); });
    return api;
  }

  window.CharSort = { attach: attach };
})();
