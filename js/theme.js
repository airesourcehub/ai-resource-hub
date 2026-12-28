// AI Resource Hub — the site is dark only. The head script on every page sets data-theme="dark";
// this file keeps it that way and removes the old Light / Dark switch from the menu bar.
(function () {
  document.documentElement.setAttribute("data-theme", "dark");
  try { localStorage.setItem("ai-resource-hub-theme", "dark"); } catch (e) {}
  document.addEventListener("DOMContentLoaded", function () {
    document.documentElement.setAttribute("data-theme", "dark");
    var btn = document.getElementById("themeToggle");
    if (btn) { var li = btn.closest("li"); (li || btn).remove(); }
  });
})();
