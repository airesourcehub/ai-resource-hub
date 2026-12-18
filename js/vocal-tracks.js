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
  VT.COLS = "id,title,mode,strength,status,error,duration,wav_url,preview_url,raw_url,split_len,splits,lyrics,lyrics_status,song_url,song_offset,instrumental_url,inst_offset,bpm,beat0,beats,bpm_source,created_at,updated_at";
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
  // Fine-grained peaks (one value per `per` seconds) so a zoomed-in view stays sharp.
  VT.hiPeaks = function (buf, per) {
    per = per || 0.004;
    var chs = []; for (var c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
    var sr = buf.sampleRate, step = Math.max(1, Math.round(sr * per)), n = Math.ceil(chs[0].length / step), out = new Float32Array(n), mx = 0.0001;
    for (var i = 0; i < n; i++) {
      var s0 = i * step, e0 = Math.min(chs[0].length, s0 + step), m = 0;
      for (var k = s0; k < e0; k++) for (c = 0; c < chs.length; c++) { var v = chs[c][k]; if (v < 0) v = -v; if (v > m) m = v; }
      out[i] = m; if (m > mx) mx = m;
    }
    return { data: out, per: step / sr, max: mx };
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
  // Scene splits: every piece is at most `len` seconds and each cut lands between words. It prefers, in order,
  // the end of a lyric line, the end of a sentence or ad-lib, a comma, then any clear pause; among good breaks it
  // takes the latest one that still fits (a 9 s piece that ends on a line beats a 10 s piece that cuts a phrase).
  // Falls back to the quietest moment when no word break fits (long instrumental parts, no lyrics).
  VT.smartSplit = function (an, dur, len, words) {
    var ws = (words || []).filter(function (w) { return w && w.w && !/^\[|\]$/.test(w.w) && isFinite(w.s) && isFinite(w.e); })
      .sort(function (a, b) { return a.s - b.s; });
    if (!ws.length) return VT.autoSplit(an, dur, len, true);
    var hop = an ? an.hop : 0.02, sm = an ? smooth(an.env, Math.max(2, Math.round(0.12 / hop))) : null, ref = 1;
    if (sm && sm.length) { var srt = Array.prototype.slice.call(sm).sort(function (a, b) { return a - b; }); ref = Math.max(1e-4, srt[Math.floor(srt.length * 0.9)]); }
    function quiet(a, b) {                    // quietest moment in [a, b]: {t, q (0 loud .. 1 silent)}
      if (!sm || b - a < hop) return { t: (a + b) / 2, q: 0.3 };
      var best = Infinity, bt = (a + b) / 2;
      for (var i = Math.max(0, Math.floor(a / hop)); i <= Math.floor(b / hop) && i < sm.length; i++) if (sm[i] < best) { best = sm[i]; bt = i * hop; }
      return { t: bt, q: Math.max(0, Math.min(1, 1 - best / ref)) };
    }
    function mid(w) { return (w.s + w.e) / 2; }
    var cands = [];
    if (ws[0].s > 1) { var q0 = quiet(Math.max(0, ws[0].s - 1.5), ws[0].s); cands.push({ t: Math.min(q0.t, ws[0].s - 0.05), sc: 3 + 2 * q0.q }); }
    for (var k = 0; k < ws.length; k++) {
      var a = ws[k], b = ws[k + 1];
      var lo = Math.max(mid(a), a.e - 0.25), hi = b ? Math.min(mid(b), b.s + 0.25) : Math.min(dur, a.e + 1.5);
      if (hi < lo) hi = lo;
      var qq = quiet(lo, hi), sc = 2 * qq.q;
      if (!b || b.ln !== a.ln) sc += 3;                                         // end of a lyric line
      if (/[.!?…]["”’')\]]*$/.test(a.w)) sc += 2;                               // end of a sentence
      else if (/[,;:—–]["”’')\]]*$/.test(a.w)) sc += 1;                         // comma / pause in the phrase
      if (/\)["”’]*[.,!?]?$/.test(a.w) || (b && /^["“‘]?\(/.test(b.w))) sc += 1.5; // ad-lib starts or ends
      if (b && b.s - a.e > 0.6) sc += 1;                                        // a real gap between the words
      cands.push({ t: Math.max(0, Math.min(dur, qq.t)), sc: sc });
    }
    var bounds = [], last = 0, minLen = Math.min(3, len * 0.4);
    while (dur - last > len + 0.25) {
      var best = null, bs = -Infinity;
      for (var c = 0; c < cands.length; c++) {
        var L = cands[c].t - last; if (L < minLen || L > len) continue;
        var s = cands[c].sc + 1.2 * L / len; if (s > bs) { bs = s; best = cands[c]; }
      }
      var cut = best ? best.t : quiet(last + len * 0.6, last + len).t;
      cut = Math.round(cut * 100) / 100;
      if (cut - last < 0.5 || cut - last > len) cut = Math.round((last + len) * 100) / 100;
      bounds.push(cut); last = cut;
    }
    if (bounds.length && dur - last < 1.5 && dur - (bounds.length > 1 ? bounds[bounds.length - 2] : 0) <= len + 0.25) bounds.pop();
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
  // Words whose middle falls inside [start, end)
  VT.wordsIn = function (lyr, start, end) {
    if (!lyr || !lyr.words) return [];
    return lyr.words.filter(function (w) { var m = (w.s + w.e) / 2; return m >= start && m < end; });
  };
  VT.wordsText = function (ws) {             // keep the lyric line breaks
    var out = "", ln = null;
    ws.forEach(function (w) { if (ln != null && w.ln !== ln) out += " / "; else if (out) out += " "; out += w.w; ln = w.ln; });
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
    var vs = o.view ? o.view.start : 0, vw = o.view ? o.view.span : dur, gain = o.gain || 1, ve = vs + vw;
    var X = function (t) { return (t - vs) / vw * w; };
    var segs = VT.segmentsFrom(o.bounds || [], dur);
    segs.forEach(function (s, i) {
      if (s.end < vs || s.start > ve) return;
      if (i === o.sel) { g.fillStyle = "rgba(255,106,31,0.14)"; g.fillRect(X(s.start), 0, X(s.end) - X(s.start), h); }
      else if (i % 2) { g.fillStyle = "rgba(127,127,127,0.07)"; g.fillRect(X(s.start), 0, X(s.end) - X(s.start), h); }
    });
    var mid = h / 2, hp = o.hp, cols = [], mx = 0.0001, i;
    if (hp) {                                   // zoom-aware: one bar per ~2 px, from the fine peaks
      var bwp = 2, nc = Math.ceil(w / bwp);
      for (i = 0; i < nc; i++) {
        var t0 = vs + i * bwp / w * vw, t1 = vs + (i + 1) * bwp / w * vw, a = Math.max(0, Math.floor(t0 / hp.per)), z = Math.min(hp.data.length, Math.max(a + 1, Math.ceil(t1 / hp.per))), m = 0;
        for (var k = a; k < z; k++) if (hp.data[k] > m) m = hp.data[k];
        cols.push(m);
      }
      mx = hp.max;
    } else {
      var n = peaks ? peaks.length : 0; for (i = 0; i < n; i++) { cols.push(peaks[i]); if (peaks[i] > mx) mx = peaks[i]; }
    }
    var bw = w / Math.max(1, cols.length);
    for (i = 0; i < cols.length; i++) {
      var t = vs + (i + 0.5) / cols.length * vw, inSel = o.sel != null && segs[o.sel] && t >= segs[o.sel].start && t < segs[o.sel].end;
      var ph = Math.max(1, Math.min(h * 0.49, cols[i] / mx * (h * 0.46) * gain));
      g.fillStyle = inSel ? acc : (o.playhead != null && t < o.playhead ? acc : mute);
      g.globalAlpha = inSel ? 1 : (o.playhead != null && t < o.playhead ? 0.75 : 0.55);
      g.fillRect(i * bw, mid - ph, Math.max(1, bw - 0.6), ph * 2);
    }
    g.globalAlpha = 1;
    if (vw < dur) {                              // time ruler when zoomed
      var stepT = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60].filter(function (x) { return x / vw * w >= 70; })[0] || 60;
      g.font = "10px Inter, system-ui, sans-serif"; g.fillStyle = mute;
      for (var tt = Math.ceil(vs / stepT) * stepT; tt <= ve; tt += stepT) {
        var xx = X(tt); g.fillRect(xx, 0, 1, 5); g.fillText(VT.fmt(tt, stepT < 1 ? 2 : stepT < 10 ? 1 : 0), xx + 3, 14);
      }
    }
    (o.bounds || []).forEach(function (b, k) {
      if (b < vs || b > ve) return;
      var x = Math.round(X(b)) + 0.5;
      g.strokeStyle = k === o.drag ? "#fff" : acc; g.lineWidth = k === o.drag ? 2.5 : 2;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
      g.fillStyle = acc; g.beginPath(); g.moveTo(x - 6, 0); g.lineTo(x + 6, 0); g.lineTo(x, 9); g.closePath(); g.fill();
    });
    // lyric words (when zoomed in far enough to read them); colour = who sings it (A / B / both)
    if (o.words && o.words.length && vw <= 40) {
      g.font = "600 11px Inter, system-ui, sans-serif"; var lastX = -1e9;
      var SPC = { A: acc, B: "#a78bfa", AB: "#4ade80" };
      o.words.forEach(function (wd) {
        if (wd.e < vs || wd.s > ve) return;
        var x = X(wd.s), tw = g.measureText(wd.w).width;
        if (x < lastX + 4) return;
        g.fillStyle = "rgba(0,0,0,0.55)"; g.fillRect(x - 2, 18, tw + 4, 15);
        g.fillStyle = (wd.sp && SPC[wd.sp]) || VT.css("--color-text", "#fff"); g.fillText(wd.w, x, 29);
        g.fillStyle = "rgba(255,255,255,0.25)"; g.fillRect(x, 34, Math.max(2, X(wd.e) - x), 2);
        lastX = x + tw;
      });
    }
    if (o.labels !== false) {
      g.font = "600 11px Inter, system-ui, sans-serif"; g.fillStyle = VT.css("--color-text", "#f3f3f1");
      segs.forEach(function (s, i) { var xa = Math.max(0, X(s.start)), xb = Math.min(w, X(s.end)); if (xb - xa > 22) g.fillText(String(i + 1), xa + 5, h - 6); });
    }
    if (o.playhead != null && o.playhead >= vs && o.playhead <= ve) { var px = Math.round(X(o.playhead)) + 0.5; g.strokeStyle = VT.css("--color-text", "#fff"); g.lineWidth = 1.5; g.beginPath(); g.moveTo(px, 0); g.lineTo(px, h); g.stroke(); }
  };

  // ---- simple player over a decoded buffer: play(from, to), stop(), position()
  // beat (optional): { buf, off, gain } — an instrumental played under the vocal; its time = vocal time + off
  VT.Player = function () {
    var src = null, bsrc = null, bgain = null, vgain = null, t0 = 0, from = 0, to = null, self = this;
    this.playing = false; this.onend = null; this.vgain = 1;   // vgain: the vocal's own level (0 = muted)
    this.play = function (buf, a, b, beat) {
      self.stop(true); var c = VT.ctx(); if (c.state === "suspended") c.resume();
      var node = c.createBufferSource(); node.buffer = buf;
      var vg = c.createGain(); vg.gain.value = self.vgain; node.connect(vg); vg.connect(c.destination); vgain = vg;
      from = Math.max(0, a || 0); to = b != null ? Math.min(buf.duration, b) : buf.duration;
      node.onended = function () { if (src === node) { self.playing = false; src = null; self._stopBeat(); if (self.onend) self.onend(); } };
      var now = c.currentTime + 0.03;
      src = node; node.start(now, from, Math.max(0.01, to - from)); t0 = now; self.playing = true;
      if (beat && beat.buf) {
        var bs = c.createBufferSource(), g = c.createGain(); bs.buffer = beat.buf; g.gain.value = beat.gain == null ? 0.8 : beat.gain;
        bs.connect(g); g.connect(c.destination);
        var bt = from + (beat.off || 0), wait = bt < 0 ? -bt : 0, len = to - from - wait;
        if (len > 0.01 && bt + wait < beat.buf.duration) { bs.start(now + wait, bt + wait, len); bsrc = bs; bgain = g; }
      }
    };
    this.setBeatGain = function (v) { if (bgain) bgain.gain.value = v; };
    this.setVoxGain = function (v) { self.vgain = v; if (vgain) vgain.gain.value = v; };
    this._stopBeat = function () { if (bsrc) { try { bsrc.stop(); } catch (e) {} bsrc = null; bgain = null; } };
    this.stop = function (quiet) { if (src) { var s = src; src = null; try { s.onended = null; s.stop(); } catch (e) {} } self._stopBeat(); self.playing = false; if (!quiet && self.onend) self.onend(); };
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

  // A styled "are you sure?" pop-up. Resolves true when the person confirms.
  VT.confirm = function (o) {
    return new Promise(function (done) {
      var d = document.createElement("dialog"); d.className = "vt-ask";
      d.innerHTML = '<h3></h3><p class="vt-ask-msg"></p><ul class="vt-ask-list"></ul><div class="vt-ask-btns"><button type="button" class="btn btn-secondary btn-small" data-a="0">Cancel</button><button type="button" class="btn btn-danger btn-small" data-a="1"></button></div>';
      d.querySelector("h3").textContent = o.title || "Are you sure?";
      d.querySelector(".vt-ask-msg").textContent = o.text || "";
      var ul = d.querySelector(".vt-ask-list"); (o.items || []).forEach(function (t) { var li = document.createElement("li"); li.textContent = t; ul.appendChild(li); }); if (!(o.items || []).length) ul.remove();
      d.querySelector('[data-a="1"]').textContent = o.ok || "Delete";
      if (!document.getElementById("vtAskCss")) {
        var st = document.createElement("style"); st.id = "vtAskCss";
        st.textContent = ".vt-ask{border:1px solid var(--color-border);border-radius:14px;background:var(--color-surface);color:var(--color-text);padding:18px 20px;width:min(440px,92vw)}.vt-ask::backdrop{background:rgba(0,0,0,.6)}.vt-ask h3{margin:0 0 8px;font-size:1.05rem}.vt-ask-msg{margin:0 0 8px;color:var(--color-text-muted);font-size:.9rem;line-height:1.4}.vt-ask-list{margin:0 0 10px 18px;padding:0;font-size:.88rem}.vt-ask-list li{margin:2px 0}.vt-ask-btns{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}";
        document.head.appendChild(st);
      }
      document.body.appendChild(d);
      d.addEventListener("click", function (e) { var b = e.target.closest("[data-a]"); if (b || e.target === d) { var ok = !!(b && b.getAttribute("data-a") === "1"); d.close(); d.remove(); done(ok); } });
      d.addEventListener("cancel", function () { d.remove(); done(false); });
      d.showModal(); d.querySelector('[data-a="0"]').focus();
    });
  };
  // Delete a vocal track (acapella + instrumental). Music videos made from it are deleted too, after the person agrees.
  VT.deleteTrack = async function (client, t) {
    var r = await client.from("music_videos").select("id,title").eq("track_id", t.id), mvs = r.data || [];
    var ok = await VT.confirm({
      title: "Delete “" + (t.title || "this track") + "”?",
      text: mvs.length ? "This deletes the acapella, its instrumental and its splits. These music video projects use this track and will be deleted too:" : "This deletes the acapella, its instrumental and its splits. Lip syncs you already made stay.",
      items: mvs.map(function (m) { return m.title || "Music video"; }),
      ok: mvs.length ? "Delete track + " + mvs.length + " music video" + (mvs.length > 1 ? "s" : "") : "Delete track"
    });
    if (!ok) return false;
    if (mvs.length) { var d1 = await client.from("music_videos").delete().in("id", mvs.map(function (m) { return m.id; })); if (d1.error) throw d1.error; }
    var d2 = await client.from("vocal_tracks").delete().eq("id", t.id); if (d2.error) throw d2.error;
    return true;
  };

  window.VT = VT;
})();
