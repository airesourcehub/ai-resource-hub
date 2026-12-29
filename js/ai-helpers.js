// AI Resource Hub — "Prompt helpers" settings on your own profile page.
// Local writer (the hub's GPU), ChatGPT (your OpenAI key) and Claude (your Anthropic key). Keys go straight to the
// render server, which stores them encrypted; this page only ever sees "connected" and the last 4 characters.
(function () {
  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var R = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  var NAMES = { local: "Local writer", openai: "ChatGPT", anthropic: "Claude" };
  var HELP = {
    openai: 'Get a key at <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">platform.openai.com/api-keys</a>. Use is billed to your OpenAI account.',
    anthropic: 'Get a key at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com/settings/keys</a>. Use is billed to your Anthropic account.'
  };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  async function token() { var s = await client.auth.getSession(); return s.data.session ? s.data.session.access_token : null; }
  async function api(method, path, form) {
    var t = await token(); if (!t) throw new Error("Log in first.");
    var o = { method: method, headers: { Authorization: "Bearer " + t } };
    if (form) { var fd = new FormData(); Object.keys(form).forEach(function (k) { fd.append(k, form[k]); }); o.body = fd; }
    var r = await fetch(R() + path, o), d = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
    return d;
  }

  function start() {
    var edit = document.getElementById("profEditBtn"), acts = edit && edit.parentNode;
    if (!acts || edit.style.display === "none") return false;
    if (document.getElementById("profAiBtn")) return true;
    var b = document.createElement("button"); b.type = "button"; b.className = "btn btn-secondary"; b.id = "profAiBtn"; b.textContent = "Prompt helpers";
    acts.insertBefore(b, edit.nextSibling);
    var panel = document.createElement("div"); panel.id = "profAi"; panel.className = "status-card ai-help"; panel.hidden = true;
    panel.innerHTML = '<div class="section-header"><h2>Prompt helpers</h2></div>' +
      '<p class="ai-help-lead">Writers that fill in the <strong>Style</strong> and <strong>Lyrics</strong> boxes in the Audio Studio. Each one you switch on gets its own button next to those boxes.</p>' +
      '<div class="ai-help-list" id="profAiList"><p class="ai-help-lead">Loading…</p></div>';
    var anchor = document.getElementById("profEdit"); anchor.parentNode.insertBefore(panel, anchor.nextSibling);
    b.addEventListener("click", function () { panel.hidden = !panel.hidden; if (!panel.hidden) { load(); panel.scrollIntoView({ block: "nearest", behavior: "smooth" }); } });
    if (location.hash === "#prompt-helpers") { panel.hidden = false; load(); setTimeout(function () { panel.scrollIntoView({ block: "start", behavior: "smooth" }); }, 300); }
    return true;
  }
  var tries = 0, iv = setInterval(function () { if (start() || ++tries > 40) clearInterval(iv); }, 250);

  var S = null;
  async function load() {
    try { S = await api("GET", "/ai/settings"); paint(); }
    catch (er) { document.getElementById("profAiList").innerHTML = '<p class="ai-help-err">' + esc(er.message) + "</p>"; }
  }
  function sw(id, on, label) {
    return '<label class="ai-sw"><input type="checkbox" data-on="' + id + '"' + (on ? " checked" : "") + ' role="switch" aria-label="' + esc(label) + '"><span aria-hidden="true"></span>' + (on ? "On" : "Off") + "</label>";
  }
  function paint() {
    var L = S.local, h = "";
    h += '<div class="ai-row" data-p="local"><div class="ai-row-top"><span class="ai-badge is-local">GPU</span><div><strong>Local writer</strong><small>' + esc(L.model) + " on the hub\u2019s graphics card (" + esc(L.gpu_gb) + ' GB). Free, private, about 10 seconds.</small></div>' + sw("local", L.on, "Local writer") + "</div></div>";
    ["anthropic", "openai"].forEach(function (p) {
      var x = S[p];
      h += '<div class="ai-row" data-p="' + p + '"><div class="ai-row-top"><span class="ai-badge is-' + p + '">' + (p === "openai" ? "GPT" : "AI") + "</span><div><strong>" + NAMES[p] + "</strong><small>" +
        (x.connected ? "Connected with your key \u2022\u2022\u2022\u2022" + esc(x.last4) + (x.model ? " \u00b7 " + esc(x.model) : "") : "Not connected") + "</small></div>" +
        (x.connected ? sw(p, x.on, NAMES[p]) : "") + "</div>" +
        (x.connected
          ? '<div class="ai-row-more"><label>Model <select data-model="' + p + '"><option>' + esc(x.model || "") + '</option></select></label><button type="button" class="btn btn-secondary btn-sm" data-del="' + p + '">Remove key</button></div>'
          : '<div class="ai-row-more"><input type="password" autocomplete="new-password" name="airh-api-key-' + p + '" data-lpignore="true" data-1p-ignore="true" readonly onfocus="this.removeAttribute(\'readonly\')" spellcheck="false" data-key="' + p + '" placeholder="Paste your ' + (p === "openai" ? "OpenAI" : "Anthropic") + ' API key" aria-label="' + NAMES[p] + ' API key"><button type="button" class="btn btn-primary btn-sm" data-connect="' + p + '">Connect</button></div><p class="ai-row-help">' + HELP[p] + " Your key is stored encrypted and is never shown again.</p>") +
        '<p class="ai-row-st" data-st="' + p + '" aria-live="polite"></p></div>';
    });
    var list = document.getElementById("profAiList"); list.innerHTML = h;
    ["openai", "anthropic"].forEach(function (p) { if (S[p].connected) fillModels(p); });
  }
  async function fillModels(p) {
    var sel = document.querySelector('[data-model="' + p + '"]'); if (!sel) return;
    try {
      var d = await api("GET", "/ai/models/" + p);
      sel.innerHTML = d.models.map(function (m) { return '<option value="' + esc(m) + '"' + (m === d.model ? " selected" : "") + ">" + esc(m) + "</option>"; }).join("");
    } catch (er) { say(p, er.message, true); }
  }
  function say(p, t, bad) { var el = document.querySelector('[data-st="' + p + '"]'); if (el) { el.textContent = t || ""; el.classList.toggle("is-err", !!bad); } }
  document.addEventListener("click", async function (e) {
    var c = e.target.closest("[data-connect]"), d = e.target.closest("[data-del]");
    if (c) {
      var p = c.getAttribute("data-connect"), inp = document.querySelector('[data-key="' + p + '"]'), key = (inp.value || "").trim();
      if (key.length < 20) return say(p, "Paste the whole API key.", true);
      c.disabled = true; say(p, "Checking the key…");
      try { S = await api("POST", "/ai/settings", { provider: p, key: key }); inp.value = ""; paint(); say(p, NAMES[p] + " is connected. Its button now shows in the Audio Studio."); }
      catch (er) { say(p, er.message, true); c.disabled = false; }
    }
    if (d) {
      var q = d.getAttribute("data-del");
      if (!window.confirm("Remove your " + NAMES[q] + " key from the hub?")) return;
      try { S = await api("DELETE", "/ai/settings/" + q); paint(); } catch (er) { say(q, er.message, true); }
    }
  });
  document.addEventListener("change", async function (e) {
    var t = e.target.closest("[data-on]"), m = e.target.closest("[data-model]");
    if (t) {
      var p = t.getAttribute("data-on");
      try { S = await api("POST", "/ai/settings", { provider: p, on: t.checked ? "1" : "0" }); paint(); say(p, NAMES[p] + (t.checked ? " is on." : " is off. Its button is hidden.")); }
      catch (er) { t.checked = !t.checked; say(p, er.message, true); }
    }
    if (m) {
      var q = m.getAttribute("data-model");
      try { S = await api("POST", "/ai/settings", { provider: q, model: m.value }); say(q, "Using " + m.value + "."); }
      catch (er) { say(q, er.message, true); }
    }
  });
})();
