// AI Resource Hub — shared code for saved vocal tracks (Vocal Splitter + Lip Sync).
// A track = one acapella (dry or raw) saved in Supabase `vocal_tracks`, with its split points.
// Audio files live on the render PC: /files/<id>/result.wav (full quality), result.mp3 (playback), stem_raw.mp3.
(function () {
  var VT = {};
  VT.base = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  VT.abs = function (u) { if (!u) return u; return /^https?:\/\//i.test(u) ? u : VT.base() + (u.charAt(0) === "/" ? "" : "/") + u; };
  VT.fmt = function (t, dec) {
    t = Math.max(0, t || 0); var m = Math.floor(t / 60), s = t - m * 60;
    var ss = s.toFixed(dec == null ? 1 : dec); if (s < 10) ss = "0" + ss;
    return m + ":" + ss;
  };
  VT.COLS = "id,title,mode,strength,status,error,duration,wav_url,preview_url,raw_url,split_len,splits,created_at,updated_at";
  VT.list = async function (client, doneOnly) {
    var q = client.from("vocal_tracks").select(VT.COLS).order("created_at", { ascending: false });
    if (doneOnly) q = q.eq("status", "done");
    var r = await q; if (r.error) throw r.error; return r.data || [];
  };
  VT.get = async function (client, id) {
    var r = await client.from("vocal_tracks").select(VT.COLS).eq("id", id).maybeSingle();
    if (r.error) throw r.error; return r.data;
  };

  // ---- audio for display + playback (decoded MP3)
  var ctx = null;
  VT.ctx = function () { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); return ctx; };
  var decCache = {};
  VT.decode = function (url) {
    if (!decCache[url]) decCache[url] = fetch(url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); })
      .then(function (ab) { return VT.ctx().decodeAudioData(ab); })
      .catch(function (e) { delete decCache[url]; throw e; });
    return decCache[url];
  };

  // ---- full-quality WAV, fetched once, sliced without re-encoding
  var wavCache = {};
  VT.getWav = function (url, onProgress) {
    if (wavCache[url]) return wavCache[url];
    wavCache[url] = (async function () {
      var r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status);
      var total = +r.headers.get("content-length") || 0;
      if (!r.body || !r.body.getReader) { var ab0 = await r.arrayBuffer(); return VT.parseWav(ab0); }
      var rd = r.body.getReader(), parts = [], got = 0;
      for (;;) { var c = await rd.read(); if (c.done) break; parts.push(c.value); got += c.value.length; if (onProgress && total) onProgress(got / total); }
      var buf = new Uint8Array(got), o = 0; parts.forEach(function (p) { buf.set(p, o); o += p.length; });
      return VT.parseWav(buf.buffer);
    })().catch(function (e) { delete wavCache[url]; throw e; });
    return wavCache[url];
  };
  VT.parseWav = function (ab) {
    var dv = new DataView(ab), tag = function (o) { return String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3)); };
    if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV file");
    var p = 12, fmt = null, data = null;
    while (p + 8 <= dv.byteLength) {
      var id = tag(p), len = dv.getUint32(p + 4, true);
      if (id === "fmt ") fmt = { format: dv.getUint16(p + 8, true), ch: dv.getUint16(p + 10, true), sr: dv.getUint32(p + 12, true), bits: dv.getUint16(p + 22, true) };
      else if (id === "data") { data = { off: p + 8, len: Math.min(len, dv.byteLength - p - 8) }; break; }
      p += 8 + len + (len & 1);
    }
    if (!fmt || !data) throw new Error("WAV is missing its format or data");
    fmt.frame = fmt.ch * fmt.bits / 8;
    return { ab: ab, fmt: fmt, data: data, duration: data.len / fmt.frame / fmt.sr };
  };
  VT.sliceWav = function (w, start, end) {
    var f = w.fmt, a = Math.max(0, Math.round(start * f.sr)) * f.frame, b = Math.min(w.data.len, Math.round(end * f.sr) * f.frame);
    var n = Math.max(0, b - a), out = new ArrayBuffer(44 + n), dv = new DataView(out);
    var put = function (o, s) { for (var i = 0; i < 4; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    put(0, "RIFF"); dv.setUint32(4, 36 + n, true); put(8, "WAVE"); put(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, f.format === 65534 ? (f.bits === 32 ? 3 : 1) : f.format, true); dv.setUint16(22, f.ch, true);
    dv.setUint32(24, f.sr, true); dv.setUint32(28, f.sr * f.frame, true); dv.setUint16(32, f.frame, true); dv.setUint16(34, f.bits, true);
    put(36, "data"); dv.setUint32(40, n, true);
    new Uint8Array(out, 44).set(new Uint8Array(w.ab, w.data.off + a, n));
    return new Blob([out], { type: "audio/wav" });
  };

  // ---- analysis
  VT.envelope = function (buf, hop) {           // RMS every `hop` seconds, channels mixed
    hop = hop || 0.02;
    var sr = buf.sampleRate, n = Math.floor(buf.duration / hop), step = Math.max(1, Math.floor(sr * hop));
    var chs = []; for (var c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
    var env = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var s = i * step, e = Math.min(s + step, chs[0].length), acc = 0;
      for (var k = s; k < e; k += 2) { var v = 0; for (c = 0; c < chs.length; c++) v += chs[c][k]; v /= chs.length; acc += v * v; }
      env[i] = Math.sqrt(acc / Math.max(1, (e - s) / 2));
    }
    return { env: env, hop: hop };
  };
  VT.peaks = function (buf, n) {
    var chs = []; for (var c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
    var len = chs[0].length, per = Math.max(1, Math.floor(len / n)), out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var s = i * per, e = Math.min(len, s + per), m = 0;
      for (var k = s; k < e; k += 3) for (c = 0; c < chs.length; c++) { var v = Math.abs(chs[c][k]); if (v > m) m = v; }
      out[i] = m;
    }
    return out;
  };
  function smooth(env, w) {
    var out = new Float32Array(env.length), h = Math.floor(w / 2), acc = 0, cnt = 0;
    for (var i = 0; i < env.length + h; i++) {
      if (i < env.length) { acc += env[i]; cnt++; }
      if (i - w >= 0) { acc -= env[i - w]; cnt--; }
      var j = i - h; if (j >= 0 && j < env.length) out[j] = acc / Math.max(1, cnt);
    }
    return out;
  }
  // Split points every `len` seconds; with `snap`, each cut moves to the quietest moment (a breath or pause) nearby,
  // so a cut never lands in the middle of a word.
  VT.autoSplit = function (an, dur, len, snap) {
    var hop = an.hop, sm = smooth(an.env, Math.max(3, Math.round(0.3 / hop)));
    // The chosen length is a maximum (LTX 2 takes 30 s): cuts only move EARLIER to find a pause (0.5 s grace).
    var bounds = [], last = 0, win = Math.min(5, Math.max(1, len * 0.35));
    while (dur - last > len + 0.5) {
      var t = last + len, cut = t;
      if (snap) {
        var a = Math.max(last + Math.max(1.5, len * 0.5), t - win), z = Math.min(dur - 0.5, t + 0.5), best = Infinity;
        for (var i = Math.floor(a / hop); i <= Math.floor(z / hop) && i < sm.length; i++) {
          var sc = sm[i] * (1 + 0.25 * Math.abs(i * hop - t) / win);
          if (sc < best) { best = sc; cut = i * hop; }
        }
      }
      cut = Math.round(cut * 100) / 100;
      if (cut - last < 1) cut = last + len;
      bounds.push(cut); last = cut;
    }
    // a tiny leftover at the end joins the piece before it, if that stays within the length
    if (bounds.length && dur - last < Math.min(3, len * 0.3) && dur - (bounds.length > 1 ? bounds[bounds.length - 2] : 0) <= len + 0.5) bounds.pop();
    return bounds;
  };
  // How much of a segment has voice in it (0..1)
  VT.voiced = function (an, s, e) {
    if (!an.thr) {
      var sorted = Array.prototype.slice.call(an.env).sort(function (x, y) { return x - y; });
      an.thr = Math.max(0.004, sorted[Math.floor(sorted.length * 0.9)] * 0.12);
    }
    var a = Math.floor(s / an.hop), b = Math.min(an.env.length, Math.ceil(e / an.hop)), on = 0;
    for (var i = a; i < b; i++) if (an.env[i] > an.thr) on++;
    return b > a ? on / (b - a) : 0;
  };
  VT.segmentsFrom = function (bounds, dur, labels) {
    var pts = [0].concat(bounds.slice().sort(function (a, b) { return a - b; })).concat([dur]), out = [];
    for (var i = 0; i < pts.length - 1; i++) out.push({ start: +pts[i].toFixed(3), end: +pts[i + 1].toFixed(3), label: (labels && labels[i]) || "" });
    return out;
  };
  VT.boundsFrom = function (segs) { return (segs || []).slice(0, -1).map(function (s) { return +s.end; }); };

  // ---- drawing
  VT.css = function (name, fb) { var v = getComputedStyle(document.documentElement).getPropertyValue(name); return (v && v.trim()) || fb; };
  VT.draw = function (cv, peaks, o) {
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var acc = VT.css("--color-accent", "#ff6a1f"), mute = VT.css("--color-text-muted", "#9a9aa3"), dur = o.dur || 1;
    var X = function (t) { return t / dur * w; };
    var segs = VT.segmentsFrom(o.bounds || [], dur);
    segs.forEach(function (s, i) {
      if (i === o.sel) { g.fillStyle = "rgba(255,106,31,0.14)"; g.fillRect(X(s.start), 0, X(s.end) - X(s.start), h); }
      else if (i % 2) { g.fillStyle = "rgba(127,127,127,0.07)"; g.fillRect(X(s.start), 0, X(s.end) - X(s.start), h); }
    });
    var n = peaks ? peaks.length : 0, mid = h / 2, bw = w / Math.max(1, n), mx = 0.0001;
    for (var i = 0; i < n; i++) if (peaks[i] > mx) mx = peaks[i];
    for (i = 0; i < n; i++) {
      var t = (i + 0.5) / n * dur, inSel = o.sel != null && segs[o.sel] && t >= segs[o.sel].start && t < segs[o.sel].end;
      var ph = Math.max(1, peaks[i] / mx * (h * 0.46));
      g.fillStyle = inSel ? acc : (o.playhead != null && t < o.playhead ? acc : mute);
      g.globalAlpha = inSel ? 1 : (o.playhead != null && t < o.playhead ? 0.75 : 0.55);
      g.fillRect(i * bw, mid - ph, Math.max(1, bw - 0.6), ph * 2);
    }
    g.globalAlpha = 1;
    (o.bounds || []).forEach(function (b, k) {
      var x = Math.round(X(b)) + 0.5;
      g.strokeStyle = k === o.drag ? "#fff" : acc; g.lineWidth = k === o.drag ? 2.5 : 2;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
      g.fillStyle = acc; g.beginPath(); g.moveTo(x - 6, 0); g.lineTo(x + 6, 0); g.lineTo(x, 9); g.closePath(); g.fill();
    });
    if (o.labels !== false) {
      g.font = "600 11px Inter, system-ui, sans-serif"; g.fillStyle = VT.css("--color-text", "#f3f3f1");
      segs.forEach(function (s, i) { if (X(s.end) - X(s.start) > 22) g.fillText(String(i + 1), X(s.start) + 5, h - 6); });
    }
    if (o.playhead != null) { var px = Math.round(X(o.playhead)) + 0.5; g.strokeStyle = VT.css("--color-text", "#fff"); g.lineWidth = 1.5; g.beginPath(); g.moveTo(px, 0); g.lineTo(px, h); g.stroke(); }
  };

  // ---- simple player over a decoded buffer: play(from, to), stop(), position()
  VT.Player = function () {
    var src = null, t0 = 0, from = 0, to = null, self = this;
    this.playing = false; this.onend = null;
    this.play = function (buf, a, b) {
      self.stop(true); var c = VT.ctx(); if (c.state === "suspended") c.resume();
      var node = c.createBufferSource(); node.buffer = buf; node.connect(c.destination);
      from = Math.max(0, a || 0); to = b != null ? Math.min(buf.duration, b) : buf.duration;
      node.onended = function () { if (src === node) { self.playing = false; src = null; if (self.onend) self.onend(); } };
      src = node; node.start(0, from, Math.max(0.01, to - from)); t0 = c.currentTime; self.playing = true;
    };
    this.stop = function (quiet) { if (src) { var s = src; src = null; try { s.onended = null; s.stop(); } catch (e) {} } self.playing = false; if (!quiet && self.onend) self.onend(); };
    this.position = function () { return self.playing ? Math.min(to, from + (VT.ctx().currentTime - t0)) : null; };
  };

  VT.saveBlob = function (blob, name) {
    var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios && navigator.canShare) {
      var file = new File([blob], name, { type: blob.type });
      if (navigator.canShare({ files: [file] })) { navigator.share({ files: [file] }).catch(function () {}); return; }
    }
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  };
  VT.safeName = function (s) { return String(s || "Track").replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Track"; };

  window.VT = VT;
})();
