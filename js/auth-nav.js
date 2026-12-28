// AI Resource Hub — shared auth-aware nav
// Shows "Log In" or "you@email.com — Log out" in the nav slot on every page.

document.addEventListener("DOMContentLoaded", function () {
  var slot = document.getElementById("navAuthSlot");
  if (!slot) return;

  var isConfigured = typeof SUPABASE_URL !== "undefined" &&
    SUPABASE_URL.indexOf("YOUR_SUPABASE") === -1 &&
    SUPABASE_ANON_KEY.indexOf("YOUR_SUPABASE") === -1;

  if (!isConfigured || typeof window.supabase === "undefined") {
    slot.innerHTML = '<a href="auth.html">Log In</a>';
    return;
  }

  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  render(null);

  function setGuest(session) { document.documentElement.classList.toggle("is-guest", !(session && session.user)); }

  client.auth.getSession().then(function (result) {
    render(result.data.session); setGuest(result.data.session);
  });

  client.auth.onAuthStateChange(function (_event, session) {
    render(session); setGuest(session);
  });

  var AV_CACHE = "airh-nav-avatar";
  function avHtml(user, url, name) {
    var label = (name || user.email || "You").trim(), init = label.charAt(0).toUpperCase() || "?";
    return '<a href="profile.html" class="nav-auth-av" style="width:36px;height:36px;flex:none;border-radius:50%;overflow:hidden" title="' + escapeHtml(user.email || "Your profile") + ' \u2014 view your profile" aria-label="Your profile">' +
      (url ? '<img src="' + escapeHtml(url) + '" alt="" width="36" height="36" style="width:36px;height:36px;border-radius:50%;object-fit:cover;display:block" referrerpolicy="no-referrer">' : '<span>' + escapeHtml(init) + '</span>') + '</a>';
  }
  function render(session) {
    if (session && session.user) {
      var u = session.user, cached = null;
      try { cached = JSON.parse(localStorage.getItem(AV_CACHE) || "null"); } catch (e) {}
      if (cached && cached.id !== u.id) cached = null;
      slot.innerHTML = avHtml(u, cached && cached.url, cached && cached.name) +
        '<button type="button" class="nav-auth-signout" id="navSignOutBtn">Log out</button>';
      var btn = document.getElementById("navSignOutBtn");
      if (btn) {
        btn.addEventListener("click", function () {
          try { localStorage.removeItem(AV_CACHE); } catch (e) {}
          client.auth.signOut().then(function () {
            window.location.href = "index.html";
          });
        });
      }
      client.from("profiles").select("avatar_url,display_name").eq("id", u.id).maybeSingle().then(function (r) {
        var d = (r && r.data) || {}, url = d.avatar_url || (u.user_metadata && (u.user_metadata.avatar_url || u.user_metadata.picture)) || "";
        try { localStorage.setItem(AV_CACHE, JSON.stringify({ id: u.id, url: url, name: d.display_name || "" })); } catch (e) {}
        var old = slot.querySelector(".nav-auth-av"); if (!old) return;
        var t = document.createElement("div"); t.innerHTML = avHtml(u, url, d.display_name); old.replaceWith(t.firstChild);
        var img = slot.querySelector(".nav-auth-av img");
        if (img) img.onerror = function () { var s = document.createElement("span"); s.textContent = ((d.display_name || u.email || "?").charAt(0) || "?").toUpperCase(); img.replaceWith(s); };
      });
    } else {
      slot.innerHTML = '<a href="auth.html">Log In</a>';
    }
  }

  function truncate(str, n) {
    return str.length > n ? str.slice(0, n - 1) + "…" : str;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
});
