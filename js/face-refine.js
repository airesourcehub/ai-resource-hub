/* Face refinement toggle (default ON) — shared by Image Studio, Baddies and AI Influencer.
   The render server redraws small faces close-up and blends them back so eyes come out sharp.
   window.AIRH_FACE_REFINE() -> "1" | "0"  (sent to /image-jobs as face_refine) */
(function () {
  var KEY = "airh_face_refine";
  function on() { try { return localStorage.getItem(KEY) !== "0"; } catch (e) { return true; } }
  function set(v) { try { localStorage.setItem(KEY, v ? "1" : "0"); } catch (e) {} sync(); }
  window.AIRH_FACE_REFINE = function () { return on() ? "1" : "0"; };

  var TIP = "Face refinement: redraws faces close-up after rendering so eyes and features come out sharp in wide and full-body shots. Adds a few seconds per face.";
  var ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10.5" r="1"/><circle cx="15" cy="10.5" r="1"/><path d="M8.8 14.6a4.2 4.2 0 0 0 6.4 0"/></svg>';
  var els = [];

  function css() {
    if (document.getElementById("airhFaceCss")) return;
    var s = document.createElement("style"); s.id = "airhFaceCss";
    s.textContent =
      ".face-chip[aria-pressed='false']{opacity:.55}" +
      ".face-chip[aria-pressed='false'] .face-state{text-decoration:line-through}" +
      ".face-switch{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px;padding:9px 12px;" +
      "border:1px solid var(--line,#22222A);border-radius:12px;background:var(--surface,#111116);cursor:pointer;user-select:none;font-size:13px}" +
      ".face-switch .fs-l{display:flex;align-items:center;gap:8px}" +
      ".face-switch .fs-sub{display:block;font-size:11px;opacity:.65;margin-top:1px}" +
      ".face-switch .fs-k{position:relative;width:36px;height:20px;border-radius:999px;background:var(--line,#33333d);flex:none;transition:background .15s}" +
      ".face-switch .fs-k:after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .15s}" +
      ".face-switch[aria-checked='true'] .fs-k{background:var(--accent,#ff7a1a)}" +
      ".face-switch[aria-checked='true'] .fs-k:after{left:18px}";
    document.head.appendChild(s);
  }

  function sync() {
    var v = on();
    els.forEach(function (el) {
      if (el.classList.contains("face-chip")) {
        el.setAttribute("aria-pressed", v ? "true" : "false");
        var st = el.querySelector(".face-state"); if (st) st.textContent = v ? "Face fix" : "Face fix off";
      } else {
        el.setAttribute("aria-checked", v ? "true" : "false");
      }
    });
  }

  function chip(after) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "chip face-chip"; b.id = "chipFace"; b.title = TIP;
    b.innerHTML = ICON.replace("<svg ", '<svg class="chip-ic" ') + '<span class="face-state">Face fix</span>';
    b.addEventListener("click", function () { set(!on()); });
    after.parentNode.insertBefore(b, after.nextSibling);
    els.push(b);
  }

  function sw(before) {
    var d = document.createElement("div");
    d.className = "face-switch"; d.setAttribute("role", "switch"); d.tabIndex = 0; d.title = TIP;
    d.innerHTML = '<span class="fs-l">' + ICON + '<span>Face refinement<span class="fs-sub">Sharper eyes &amp; faces in wide shots</span></span></span><span class="fs-k"></span>';
    d.addEventListener("click", function () { set(!on()); });
    d.addEventListener("keydown", function (e) { if (e.key === " " || e.key === "Enter") { e.preventDefault(); set(!on()); } });
    before.parentNode.insertBefore(d, before);
    els.push(d);
  }

  function mount() {
    css();
    var res = document.getElementById("chipRes");
    if (res) chip(res);
    else {
      var go = document.getElementById("bdGo") || document.querySelector(".inf-generate");
      if (go) sw(go);
    }
    sync();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();
