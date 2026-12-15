// AI Resource Hub — voice typing in every text field.
// A small mic sits at the right edge of each text box and prompt field (including fields added later, like new scenes).
// Click it and talk: the words are typed where the cursor is. Click again (or press Esc) to stop.
// Uses the browser's own speech recognition (Chrome, Edge, Safari). Add data-no-mic to a field to leave it out.
(function () {
  if (window.__airhVoiceType) return; window.__airhVoiceType = true;
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var TYPES = { text: 1, search: 1, url: 1, "": 1 };
  var fields = new Set(), active = null, pending = false;
  var MIC = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

  var css = document.createElement("style");
  css.textContent =
    ".vt-mic{position:absolute;z-index:5;width:28px;height:28px;padding:0;margin:0;border:0;border-radius:50%;display:flex;align-items:center;justify-content:center;" +
    "background:transparent;color:var(--color-text-muted,#9aa0a6);cursor:pointer;opacity:.7;transition:opacity .15s,color .15s,background .15s}" +
    ".vt-mic:hover{opacity:1;color:var(--color-accent,#22c55e);background:rgba(127,127,127,.12)}" +
    ".vt-mic.is-on{opacity:1;color:#fff;background:#ef4444;animation:vtPulse 1.2s ease-in-out infinite}" +
    "@keyframes vtPulse{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,.55)}50%{box-shadow:0 0 0 6px rgba(239,68,68,0)}}" +
    ".vt-tip{position:fixed;z-index:99999;max-width:280px;padding:7px 10px;border-radius:8px;background:#111;color:#fff;font:13px/1.35 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.4);pointer-events:none}";
  document.head.appendChild(css);

  function wanted(el) {
    if (el.__vt || el.hasAttribute("data-no-mic") || el.closest("[data-no-mic]")) return false;
    if (el.tagName === "TEXTAREA") return true;
    if (el.tagName !== "INPUT") return false;
    var t = (el.getAttribute("type") || "").toLowerCase();
    return !!TYPES[t];
  }
  function attach(el) {
    if (!wanted(el)) return;
    el.__vt = true;
    var b = document.createElement("button");
    b.type = "button"; b.className = "vt-mic"; b.innerHTML = MIC; b.tabIndex = -1;
    b.title = "Talk to type (click again to stop)"; b.setAttribute("aria-label", "Voice typing");
    b.addEventListener("mousedown", function (e) { e.preventDefault(); });      // keep the cursor in the field
    b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); toggle(el, b); });
    el.__vtBtn = b;
    el.insertAdjacentElement("afterend", b);
    var pr = parseFloat(getComputedStyle(el).paddingRight) || 0;
    if (pr < 34) el.style.paddingRight = "34px";
    fields.add(el);
    if (window.ResizeObserver) { (el.__vtRO = new ResizeObserver(schedule)).observe(el); }
    place(el);
  }
  function place(el) {
    var b = el.__vtBtn; if (!b) return;
    if (!el.isConnected) { b.remove(); fields.delete(el); if (el.__vtRO) el.__vtRO.disconnect(); return; }
    if (!b.isConnected || b.previousElementSibling !== el) el.insertAdjacentElement("afterend", b);
    var hide = el.offsetParent === null || el.disabled || el.readOnly || el.offsetWidth < 90 || el.hidden;
    if (hide) { if (b.style.display !== "none") b.style.display = "none"; return; }
    if (b.style.display) b.style.display = "";
    var op = el.offsetParent;
    if (op && op !== document.body && /^(TD|TH|TABLE)$/.test(op.tagName) && getComputedStyle(op).position === "static") op.style.position = "relative";
    // the button shares the field's containing block, so offsets line up and it scrolls/clips with the field
    var h = el.offsetHeight, top = el.tagName === "TEXTAREA" ? 6 : Math.max(0, (h - 28) / 2);
    var L = (el.offsetLeft + el.offsetWidth - 32) + "px", T = Math.round(el.offsetTop + top) + "px";
    if (b.style.left !== L) b.style.left = L;            // only write on change, so our own edits don't wake the observer
    if (b.style.top !== T) b.style.top = T;
  }
  function schedule() {
    if (pending) return; pending = true;
    requestAnimationFrame(function () { pending = false; fields.forEach(place); });
  }
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches("input,textarea")) attach(root);
    if (root.querySelectorAll) Array.prototype.forEach.call(root.querySelectorAll("input,textarea"), attach);
  }

  // ---------------------------------------------------------------- talking
  function tip(text, el) {
    var t = document.createElement("div"); t.className = "vt-tip"; t.textContent = text;
    document.body.appendChild(t);
    var r = (el || document.body).getBoundingClientRect();
    t.style.left = Math.max(8, Math.min(innerWidth - 290, r.right - 280)) + "px";
    t.style.top = Math.max(8, r.top - t.offsetHeight - 8) + "px";
    setTimeout(function () { t.remove(); }, 3800);
  }
  function setValue(el, v) {
    var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var set = Object.getOwnPropertyDescriptor(proto, "value").set;
    set.call(el, v);                                   // works with frameworks that watch the native setter
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function stop() {
    if (!active) return;
    var a = active; active = null;
    try { a.rec.stop(); } catch (e) {}
    a.btn.classList.remove("is-on"); a.btn.title = "Talk to type (click again to stop)";
    a.el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function toggle(el, btn) {
    if (active && active.el === el) return stop();
    stop();
    if (!SR) { tip("Voice typing works in Chrome, Edge and Safari. This browser doesn't support it.", btn); return; }
    el.focus();
    var start = el.selectionStart != null ? el.selectionStart : el.value.length;
    var end = el.selectionEnd != null ? el.selectionEnd : start;
    var before = el.value.slice(0, start), after = el.value.slice(end), said = "";
    var rec = new SR();
    rec.lang = document.documentElement.lang && document.documentElement.lang.length > 2 ? document.documentElement.lang : (navigator.language || "en-US");
    rec.continuous = true; rec.interimResults = true;
    active = { el: el, btn: btn, rec: rec };
    btn.classList.add("is-on"); btn.title = "Listening… click to stop";
    function tidy(text) {
      text = text.replace(/\s+/g, " ").trim();
      if (!text) return "";
      var prev = before.replace(/\s+$/, "");
      var sentenceStart = !prev || /[.!?\n]$/.test(prev);
      if (sentenceStart) text = text.charAt(0).toUpperCase() + text.slice(1);
      var lead = before && !/\s$/.test(before) ? " " : "";
      var tail = after && !/^[\s.,!?;:]/.test(after) ? " " : "";
      return lead + text + tail;
    }
    rec.onresult = function (e) {
      if (!active || active.rec !== rec) return;
      var interim = "";
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) said += (said ? " " : "") + r[0].transcript.trim(); else interim += " " + r[0].transcript;
      }
      var text = tidy((said + " " + interim));
      setValue(el, before + text + after);
      var pos = (before + text).length;
      try { el.setSelectionRange(pos, pos); } catch (x) {}
      if (el.tagName === "TEXTAREA") el.scrollTop = el.scrollHeight;
    };
    rec.onerror = function (e) {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") tip("Allow the microphone for this site (the icon in the address bar), then click the mic again.", btn);
      else if (e.error === "no-speech") tip("Didn't hear anything. Click the mic and talk.", btn);
      else if (e.error === "audio-capture") tip("No microphone found.", btn);
      else if (e.error !== "aborted") tip("Voice typing stopped (" + e.error + ").", btn);
    };
    rec.onend = function () {
      if (active && active.rec === rec) {
        // Chrome ends after a long pause: keep listening until the user clicks stop
        var cur = el.selectionStart != null ? el.selectionStart : el.value.length;
        before = el.value.slice(0, cur); after = el.value.slice(cur); said = "";
        try { rec.start(); return; } catch (x) {}
        stop();
      }
    };
    try { rec.start(); } catch (x) { stop(); tip("Couldn't start the microphone.", btn); }
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && active) stop(); });

  function init() {
    scan(document.body);
    new MutationObserver(function (list) {
      var real = false;
      list.forEach(function (m) {
        var t = m.target;
        if (m.type === "attributes" && t.nodeType === 1 && (t.classList.contains("vt-mic") || (t.__vt && m.attributeName === "style"))) return;
        if (m.type === "childList") {
          var onlyMics = Array.prototype.every.call(m.addedNodes, function (n) { return n.nodeType === 1 && n.classList.contains("vt-mic"); }) &&
                         Array.prototype.every.call(m.removedNodes, function (n) { return n.nodeType === 1 && n.classList.contains("vt-mic"); });
          if (onlyMics && (m.addedNodes.length || m.removedNodes.length)) return;
          Array.prototype.forEach.call(m.addedNodes, scan);
        }
        real = true;
      });
      if (real) schedule();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "style", "disabled", "readonly"] });
    addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    addEventListener("load", schedule);
    setTimeout(schedule, 500); setTimeout(schedule, 2000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
