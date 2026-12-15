// AI Resource Hub — Lip Sync: use a piece of a saved Vocal Splitter track as the audio.
// Deep link from Vocal Splitter: lip-sync.html?track=<id>&seg=<n>&s=<start>&e=<end>
(function () {
  if (!window.supabase || typeof SUPABASE_URL === "undefined" || !window.VT) return;
  var VT = window.VT, $ = function (id) { return document.getElementById(id); };
  var field = $("lipTrackField"); if (!field) return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var tracks = [], cur = null, buf = null, peaks = null, an = null, list = [], sel = null, player = new VT.Player();
  var qs = new URLSearchParams(location.search), want = { track: qs.get("track"), seg: qs.get("seg"), s: qs.get("s"), e: qs.get("e") };

  window.LipTracks = {
    active: function () { return !!(cur && sel != null && list[sel]); },
    piece: function () { var p = list[sel]; return { start: p.start, end: p.end, len: p.end - p.start, label: p.label, index: sel, title: cur.title, id: cur.id }; },
    file: async function (onProgress) {
      var p = list[sel], w = await VT.getWav(VT.abs(cur.wav_url), onProgress);
      return new File([VT.sliceWav(w, p.start, p.end)], VT.safeName(cur.title) + " piece " + (sel + 1) + ".wav", { type: "audio/wav" });
    },
    clear: function () { pick(null); }
  };

  init();
  async function init() {
    var s = await client.auth.getSession();
    if (!s.data.session) return;
    try { tracks = await VT.list(client, true); } catch (e) { return; }
    var opts = '<option value="">Pick a saved track…</option>' + tracks.map(function (t) {
      return '<option value="' + t.id + '">' + esc(t.title || "Track") + " · " + (t.mode === "dry" ? "Dry" : "Raw") + " · " + VT.fmt(t.duration, 0) + "</option>";
    }).join("");
    $("lipTrackSel").innerHTML = opts;
    field.hidden = !tracks.length && !want.track;
    if (!tracks.length) $("lipTrackSel").innerHTML = '<option value="">No tracks yet — make one in Vocal Splitter</option>';
    $("lipTrackSel").addEventListener("change", function () { pick(null); if (this.value) load(this.value); else clearWave(); });
    $("lipPieces").addEventListener("click", function (e) { var b = e.target.closest(".lip-piece"); if (b) { var i = +b.getAttribute("data-i"); pick(sel === i ? null : i); } });
    $("lipPiecePlay").addEventListener("click", function () {
      if (player.playing) { player.stop(); return; }
      var p = sel != null ? list[sel] : null; if (!buf) return;
      player.play(buf, p ? p.start : 0, p ? p.end : null); this.textContent = "❚❚ Stop";
    });
    $("lipUseUpload").addEventListener("click", function () { pick(null); });
    player.onend = function () { $("lipPiecePlay").textContent = "▶ Play piece"; draw(); };
    var cv = $("lipTrackWave");
    cv.addEventListener("click", function (e) {
      if (!buf) return; var r = cv.getBoundingClientRect(), t = (e.clientX - r.left) / r.width * buf.duration;
      for (var i = 0; i < list.length; i++) if (t >= list[i].start && t < list[i].end) { pick(i); return; }
    });
    window.addEventListener("resize", draw);
    (function tick() { if (player.playing) draw(); requestAnimationFrame(tick); })();
    if (want.track) {
      $("lipTrackSel").value = want.track;
      if ($("lipTrackSel").value === want.track) await load(want.track, true);
    }
  }
  async function load(id, fromLink) {
    cur = tracks.filter(function (t) { return t.id === id; })[0]; if (!cur) return;
    $("lipTrackOpen").href = "vocal-splitter.html?track=" + id;
    $("lipPieceInfo").textContent = "Loading the track…";
    try { buf = await VT.decode(VT.abs(cur.preview_url)); } catch (e) { $("lipPieceInfo").textContent = "Couldn’t load it from your GPU."; return; }
    an = VT.envelope(buf, 0.02); peaks = VT.peaks(buf, 700);
    list = (cur.splits && cur.splits.length) ? cur.splits : VT.segmentsFrom([], buf.duration);
    $("lipPieces").innerHTML = list.map(function (p, i) {
      var quiet = VT.voiced(an, p.start, p.end) < 0.12;
      return '<button type="button" class="lip-piece' + (quiet ? " is-quiet" : "") + '" data-i="' + i + '" title="' + VT.fmt(p.start) + " – " + VT.fmt(p.end) + (quiet ? " (almost no voice)" : "") + '">' +
        (i + 1) + (p.label ? " · " + esc(p.label) : "") + ' <small>' + (p.end - p.start).toFixed(0) + 's</small></button>';
    }).join("");
    var i = null;
    if (fromLink) {
      var s = +want.s, e = +want.e;
      list.forEach(function (p, k) { if (Math.abs(p.start - s) < 0.05 && Math.abs(p.end - e) < 0.05) i = k; });
      if (i == null && want.seg != null && list[+want.seg]) i = +want.seg;
    }
    if (i == null && list.length === 1) i = 0;
    pick(i);
    if (fromLink && i != null) field.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function pick(i) {
    player.stop(true); $("lipPiecePlay").textContent = "▶ Play piece";
    sel = i;
    Array.prototype.forEach.call(document.querySelectorAll(".lip-piece"), function (b) { b.classList.toggle("is-on", +b.getAttribute("data-i") === i); });
    var using = $("lipUsingPiece"), upload = $("lipUploadBox");
    if (i != null && list[i]) {
      var p = list[i], len = p.end - p.start;
      $("lipPieceInfo").innerHTML = "Piece " + (i + 1) + (p.label ? " (" + esc(p.label) + ")" : "") + ": " + VT.fmt(p.start) + " – " + VT.fmt(p.end) + " · <strong>" + len.toFixed(1) + " s</strong>" +
        (len > 60 ? ' <span class="vsp-chip m-long">Over 60 s — split it shorter</span>' : len > 30 ? ' <span class="vsp-chip m-mid">Over 30 s — use InfiniteTalk or Wan 2.2 S2V</span>' : "");
      using.hidden = false; $("lipUsingText").textContent = "Using piece " + (i + 1) + " of “" + (cur.title || "Track") + "” (" + len.toFixed(1) + " s" + (cur.mode === "dry" ? ", dry" : "") + ")";
      if (upload) upload.classList.add("is-replaced");
    } else {
      if (cur) $("lipPieceInfo").textContent = list.length > 1 ? "Pick a piece above, or click it on the waveform." : "This track has no splits yet — it’s used whole.";
      using.hidden = true; if (upload) upload.classList.remove("is-replaced");
    }
    draw();
  }
  function draw() {
    if (!peaks || !buf) return;
    VT.draw($("lipTrackWave"), peaks, { dur: buf.duration, bounds: VT.boundsFrom(list), sel: sel, playhead: player.playing ? player.position() : null, labels: true });
  }
  function clearWave() { cur = null; buf = null; peaks = null; list = []; $("lipPieces").innerHTML = ""; $("lipPieceInfo").textContent = ""; var c = $("lipTrackWave"); c.getContext("2d").clearRect(0, 0, c.width, c.height); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
})();
