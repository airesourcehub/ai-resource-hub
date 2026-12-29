// Jump buttons for long pages (bottom right, above Help):
//   ⇈ all the way to the top · ↑ previous · [number] · ↓ next · ⇊ all the way to the bottom
// Pages with a list of things to step through (scenes, pieces, audio items) step one item at a time and the
// number box jumps to an item number. Every other long page steps one screen ("page") at a time.
(function () {
  "use strict";
  var PAGES = {               // page -> what to step through
    "music-video": { sel: ".mv-scene", name: "Scene" },
    "audio-studio": { sel: ".as-item", name: "Item" },
    "vocal-splitter": { sel: ".vsp-seg", name: "Piece" }
  };
  var page = (location.pathname.split("/").pop() || "index").replace(/\.html$/, "") || "index";
  var cfg = PAGES[page] || null;

  var css = '' +
    '.pj{position:fixed;right:30px;bottom:96px;z-index:900;display:flex;flex-direction:column;align-items:center;gap:5px;padding:6px;border-radius:30px;' +
    'background:rgba(14,14,16,.9);border:1px solid rgba(34,197,94,.35);box-shadow:0 6px 18px rgba(0,0,0,.45);opacity:0;transform:translateY(10px);' +
    'pointer-events:none;transition:opacity .2s,transform .2s;font-family:inherit}' +
    '.pj.is-on{opacity:1;transform:none;pointer-events:auto}' +
    '.pj button{width:40px;height:40px;border-radius:50%;border:0;background:transparent;color:#22c55e;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background .15s,color .15s;padding:0}' +
    '.pj button[data-j=up],.pj button[data-j=down]{background:rgba(34,197,94,.12)}' +
    '.pj button:hover:not(:disabled){background:#22c55e;color:#0b0b0c}' +
    '.pj button:disabled{opacity:.3;cursor:default}' +
    '.pj-num{display:flex;flex-direction:column;align-items:center;gap:1px;padding:2px 0}' +
    '.pj .pj-num input{box-sizing:border-box!important;width:46px!important;min-width:0!important;max-width:46px!important;height:30px!important;min-height:0!important;margin:0!important;border-radius:9px!important;border:1px solid rgba(34,197,94,.5)!important;background:#0b0b0c!important;color:#fff!important;text-align:center!important;font-family:inherit;font-weight:600!important;font-size:14px!important;line-height:1!important;padding:0 2px!important;outline:none;box-shadow:none}' +
    '.pj .pj-num input:focus{border-color:#22c55e!important;box-shadow:0 0 0 2px rgba(34,197,94,.3)}' +
    '.pj-num small{font-size:10px;line-height:1.2;color:rgba(255,255,255,.6);white-space:nowrap}' +
    '@media (max-width:700px){.pj{right:8px;bottom:78px;gap:2px;padding:3px;opacity:.82}.pj:hover,.pj:focus-within{opacity:1}.pj button{width:32px;height:32px}.pj button[data-j=top],.pj button[data-j=bottom],.pj .pj-num{display:none!important}}';
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  var P = { top: "M7 11l5-5 5 5M7 18l5-5 5 5", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6", bottom: "M7 6l5 5 5-5M7 13l5 5 5-5" };
  var unit = cfg ? cfg.name.toLowerCase() : "page";
  var T = { top: "All the way to the top", up: "Previous " + unit, down: "Next " + unit, bottom: "All the way to the bottom" };
  function btn(k) {
    return '<button type="button" data-j="' + k + '" title="' + T[k] + '" aria-label="' + T[k] + '"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + P[k] + '"/></svg></button>';
  }
  var box = document.createElement("div"); box.className = "pj";
  box.innerHTML = btn("top") + btn("up") +
    '<label class="pj-num" title="Type a ' + unit + ' number and press Enter"><input type="text" inputmode="numeric" maxlength="4" aria-label="Jump to ' + unit + ' number" /><small></small></label>' +
    btn("down") + btn("bottom");
  var inp = box.querySelector("input"), of = box.querySelector("small");

  function head() { var h = document.querySelector(".site-header"); return (h ? h.getBoundingClientRect().height : 64) + 12; }
  function maxY() { return Math.max(0, document.documentElement.scrollHeight - window.innerHeight); }
  // Own smooth scroll: re-reads the target every frame, so images loading or the page growing can't cut it short.
  var anim = 0;
  function animate(target) {
    cancelAnimationFrame(anim);
    var y0 = window.scrollY, t0 = performance.now(), D = 420;
    function frame(now) {
      var p = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - p, 3), to = Math.max(0, Math.min(target(), maxY()));
      window.scrollTo({ top: p < 1 ? y0 + (to - y0) * e : to, behavior: "instant" });
      if (p < 1) anim = requestAnimationFrame(frame);
      else { anim = 0; setTimeout(function () { var t2 = Math.max(0, Math.min(target(), maxY())); if (Math.abs(t2 - window.scrollY) > 2) window.scrollTo({ top: t2, behavior: "instant" }); upd(); }, 250); }
    }
    anim = requestAnimationFrame(frame);
  }
  function stopAnim() { if (anim) { cancelAnimationFrame(anim); anim = 0; } }
  function go(y) { animate(function () { return y; }); }
  function goEl(el) { animate(function () { return yOf(el); }); }
  function items() {
    return cfg ? Array.prototype.filter.call(document.querySelectorAll(cfg.sel), function (e) { return e.offsetParent !== null; }) : [];
  }
  function yOf(el) { return el.getBoundingClientRect().top + window.scrollY - head(); }
  function step() { return Math.max(200, window.innerHeight - head() - 40); }
  function pages() { return Math.floor(maxY() / step()) + (maxY() % step() > 40 ? 2 : 1); }

  // what's at the top of the screen now: item index (0-based) or -1 above the first one
  function curItem(list) { var off = head(), c = -1; list.forEach(function (e, i) { if (e.getBoundingClientRect().top <= off + 8) c = i; }); return c; }
  function curPage() { return window.scrollY >= maxY() - 4 ? pages() : Math.floor((window.scrollY + 4) / step()) + 1; }

  function move(k) {
    var list = items();
    if (k === "top") return go(0);
    if (k === "bottom") return go(1e9);
    if (list.length) {
      var c = curItem(list);
      if (k === "down") return list[c + 1] ? goEl(list[c + 1]) : go(1e9);
      if (c < 0) return go(0);
      var y0 = yOf(list[c]);
      if (Math.min(y0, maxY()) < window.scrollY - 8) return goEl(list[c]);        // part-way into one: back to its start
      return list[c - 1] ? goEl(list[c - 1]) : go(0);
    }
    var p = curPage();
    go(k === "down" ? p * step() : (p - 2) * step());
  }
  function jumpTo(n) {
    var list = items();
    if (list.length) { n = Math.max(1, Math.min(list.length, n)); goEl(list[n - 1]); }
    else { n = Math.max(1, Math.min(pages(), n)); go((n - 1) * step()); }
  }

  box.addEventListener("click", function (e) { var b = e.target.closest("[data-j]"); if (b) { move(b.getAttribute("data-j")); inp.blur(); } });
  inp.addEventListener("focus", function () { setTimeout(function () { inp.select(); }, 0); });
  inp.addEventListener("input", function () { inp.value = inp.value.replace(/\D+/g, ""); });
  inp.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); var n = parseInt(inp.value, 10); if (n > 0) jumpTo(n); inp.blur(); }
    else if (e.key === "Escape") inp.blur();
    else if (e.key === "ArrowUp") { e.preventDefault(); move("up"); }
    else if (e.key === "ArrowDown") { e.preventDefault(); move("down"); }
  });
  inp.addEventListener("blur", function () { setTimeout(upd, 0); });

  var raf = 0;
  function upd() {
    raf = 0;
    var list = items(), y = window.scrollY, m = maxY();
    var long = list.length ? (list.length >= 3 && m > 300) : m > window.innerHeight * 1.2;
    box.classList.toggle("is-on", long);
    if (!long) return;
    box.querySelector('[data-j="top"]').disabled = box.querySelector('[data-j="up"]').disabled = y < 4;
    box.querySelector('[data-j="bottom"]').disabled = box.querySelector('[data-j="down"]').disabled = y > m - 4;
    if (document.activeElement !== inp) {
      if (list.length) { var c = Math.max(0, curItem(list)); inp.value = String(c + 1); of.textContent = "of " + list.length; }
      else { inp.value = String(curPage()); of.textContent = "of " + pages(); }
    }
  }
  function soon() { if (!raf) raf = requestAnimationFrame(upd); }
  function start() {
    document.body.appendChild(box);
    window.addEventListener("scroll", soon, { passive: true });
    ["wheel", "touchstart", "mousedown"].forEach(function (t) { window.addEventListener(t, function (e) { if (!box.contains(e.target)) stopAnim(); }, { passive: true }); });
    window.addEventListener("resize", soon);
    setInterval(upd, 1500); upd();
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
