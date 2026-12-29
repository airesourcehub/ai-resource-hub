// AI Resource Hub — Audio Studio: AI Music (ACE-Step 1.5 / MiniMax Music 3), Sound FX (Stable Audio Open),
// Voice (Chatterbox Turbo / Chatterbox / Chatterbox Multilingual / Kokoro) and Stems (RoFormer / Demucs).
// Every job runs on the hub's GPU through the render server (/audio-jobs), one at a time.
(function () {
  var RENDER = function () { return window.AIRH_GPU ? window.AIRH_GPU.base() : "https://render.airesourcehub.vip"; };
  if (!window.supabase || typeof SUPABASE_URL === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("asForm")) return;
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  var MAX_UP = 200 * 1024 * 1024;

  // Fallback catalog (the server's /audio-models replaces it when reachable).
  var CAT = {
    music: { aceflash: { label: "ACE Music V1 Flash", max_seconds: 600, note: "Best vocals. Aims for your length (up to 10 min); can end a bit early." },
             ace15: { label: "ACE-Step 1.5 XL Turbo", max_seconds: 240, note: "Fast. Exact length; set BPM, key and time signature." },
             minimax3: { label: "MiniMax Music 3", max_seconds: 240, note: "Rich, detailed songs. Length is a maximum: it may end sooner." } },
    sfx: { stable_audio_open: { label: "Stable Audio Open 1.0", max_seconds: 47, note: "Sound effects, foley, ambience, risers and loops up to 47 s." } },
    voice: { chatterbox_turbo: { label: "Chatterbox Turbo", note: "Fast, natural English. Clone any voice from a 10 s clip. Tags like [laugh] [sigh] work." },
             chatterbox: { label: "Chatterbox (emotion)", note: "English with an emotion slider for more dramatic reads. Clones voices." },
             chatterbox_mtl: { label: "Chatterbox Multilingual", note: "23 languages. Clones voices." },
             kokoro: { label: "Kokoro", note: "Very fast, clean preset voices. No cloning." } },
    stems: { vocals: { label: "Vocals + instrumental", note: "BS-RoFormer. The cleanest acapella and instrumental." },
             "4stem": { label: "4 stems", note: "Demucs: vocals, drums, bass, other." },
             "6stem": { label: "6 stems", note: "Demucs: vocals, drums, bass, guitar, piano, other." } }
  };
  var KEYS = ["C major","C# major","Db major","D major","D# major","Eb major","E major","F major","F# major","Gb major","G major","G# major","Ab major","A major","A# major","Bb major","B major","C minor","C# minor","Db minor","D minor","D# minor","Eb minor","E minor","F minor","F# minor","Gb minor","G minor","G# minor","Ab minor","A minor","A# minor","Bb minor","B minor"];
  var KOKORO = { af_heart: "Heart (US female)", af_bella: "Bella (US female)", af_nicole: "Nicole (US female, soft)", af_sarah: "Sarah (US female)", am_michael: "Michael (US male)", am_fenrir: "Fenrir (US male, deep)", am_puck: "Puck (US male, upbeat)", am_eric: "Eric (US male)", bf_emma: "Emma (UK female)", bf_isabella: "Isabella (UK female)", bm_george: "George (UK male)", bm_fable: "Fable (UK male)" };
  var VLANGS = ["ar","da","de","el","en","es","fi","fr","he","hi","it","ja","ko","ms","nl","no","pl","pt","ru","sv","sw","tr","zh"];
  var LANG_NAMES = { ar: "Arabic", da: "Danish", de: "German", el: "Greek", en: "English", es: "Spanish", fi: "Finnish", fr: "French", he: "Hebrew", hi: "Hindi", it: "Italian", ja: "Japanese", ko: "Korean", ms: "Malay", nl: "Dutch", no: "Norwegian", pl: "Polish", pt: "Portuguese", ru: "Russian", sv: "Swedish", sw: "Swahili", tr: "Turkish", zh: "Chinese", yue: "Cantonese" };
  var COPY = {
    music: { h: "Generate More Ways Than One", lead: "Full songs from a style and your lyrics, made on the hub's GPU. Pick a model, describe the sound, paste your lyrics.", label: "Style",
             ph: { ace15: "Late-night trap, 95 BPM, heavy 808 bass, dark synths, male rap vocals, atmospheric club vibe", minimax3: "Dancehall. Bouncy and sunny, island drums, deep bass, confident male vocals with a catchy hook", aceflash: "Sarcastic contemporary R&B with a slow-burning pocket, dry close-miked male vocal, warm keys and sub bass" },
             hint: { ace15: "Genre, mood, instruments and vocal type. BPM and key go below.", minimax3: "Genre, mood, instruments and vocals. BPM, key and time go below; don't put the length here.", aceflash: "Genre, mood, instruments and vocals. BPM, key and time go below; the length is the slider." } },
    sfx: { h: "Sound Effects", lead: "Foley, ambience, risers, hits and loops from a description. Up to 47 seconds.", label: "Describe the sound",
           ph: { stable_audio_open: "Heavy wooden door slamming shut in a large stone hall, long echo" }, hint: { stable_audio_open: "Be concrete: the object, the action, the space it's in." } },
    voice: { h: "Voice & Text to Speech", lead: "Voiceovers in seconds. Clone a voice from a short clip, or pick a ready-made voice.", label: "Script",
             ph: { chatterbox_turbo: "Yo, what's good everybody, welcome back to the channel [laugh]. Today we're cooking up something special.", chatterbox: "I told you this day would come. And now it's here.", chatterbox_mtl: "Bonjour à tous, et bienvenue.", kokoro: "Welcome to AI Resource Hub, where your ideas turn into images, videos and music." },
             hint: { chatterbox_turbo: "Up to 5,000 characters. Tags: [laugh] [chuckle] [sigh] [cough] [gasp].", chatterbox: "Up to 5,000 characters. Turn Emotion up for a more dramatic read.", chatterbox_mtl: "Write the script in the language you pick.", kokoro: "Up to 5,000 characters." } },
    stems: { h: "Stem Splitter", lead: "Pull any song apart into vocals, drums, bass and more. Download each stem or all of them as a zip." }
  };

  var st = { tool: "music", multi: ["aceflash"], pend: {}, model: { music: "aceflash", sfx: "stable_audio_open", voice: "chatterbox_turbo", stems: "vocals" }, user: null, job: null, timer: null, fails: 0, filter: "" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function absUrl(u) { if (!u) return u; return /^https?:\/\//i.test(u) ? u : RENDER() + (u.charAt(0) === "/" ? "" : "/") + u; }
  function status(t, k) { var s = $("asStatus"); s.textContent = t || ""; s.className = "form-status" + (k ? " " + k : ""); }
  function fmt(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
  async function token() {
    var r = await client.auth.getSession(); var s = r.data.session;
    if (s && s.expires_at && s.expires_at - Date.now() / 1000 < 120) { try { var rr = await client.auth.refreshSession(); if (rr.data && rr.data.session) s = rr.data.session; } catch (e) {} }
    return s ? s.access_token : null;
  }

  // ---------- form
  function fill(sel, items, val) { $(sel).innerHTML = items.map(function (it) { return '<option value="' + esc(it[0]) + '"' + (it[0] === val ? " selected" : "") + ">" + esc(it[1]) + "</option>"; }).join(""); }
  fill("asKey", KEYS.map(function (k) { return [k, k]; }), "C minor");
  fill("asLang", ["en","es","fr","pt","de","it","ja","ko","zh","yue","hi","ru","ar","nl","tr","unknown"].map(function (k) { return [k, LANG_NAMES[k] || "Other / mixed"]; }), "en");
  fill("asVoice", Object.keys(KOKORO).map(function (k) { return [k, KOKORO[k]]; }), "af_heart");
  fill("asVLang", VLANGS.map(function (k) { return [k, LANG_NAMES[k] || k]; }), "en");

  // one colour per model: the model card on the left and every result it made on the right share it
  var MODEL_COLORS = { ace15: "#38bdf8", minimax3: "#d946ef", aceflash: "#f59e0b", stable_audio_open: "#84cc16",
    chatterbox_turbo: "#fb7185", chatterbox: "#ef4444", chatterbox_mtl: "#f97316", kokoro: "#a78bfa", voice_pipeline: "#14b8a6",
    vocals: "#6366f1", "4stem": "#8b5cf6", "6stem": "#10b981", seedvc: "#2dd4bf" };
  function mc(k) { return MODEL_COLORS[k] || ""; }
  function mcStyle(k) { return mc(k) ? ' style="--mc:' + mc(k) + '" data-mp="' + esc(k) + '"' : ""; }

  // Music: pick one or more models; each picked model makes its own version of the song.
  function musicPicked() { var all = Object.keys(CAT.music || {}); var p = all.filter(function (k) { return st.multi.indexOf(k) >= 0; }); return p.length ? p : [all[0]]; }
  function setMusic(list) {
    st.multi = list.slice(); st.model.music = musicPicked()[0];
  }
  // Every visit starts with ACE Music V1 Flash alone; ticking more models lasts only until you leave the page.
  try { localStorage.removeItem("as.models"); } catch (e) {}
  function paint() {
    setTimeout(function () { if (typeof foldPaint === "function") foldPaint(); if (typeof AIW !== "undefined" && AIW && AIW.s) aiwPaint(); }, 0);
    if (st.tool === "music") st.model.music = musicPicked()[0];
    var t = st.tool, m = st.model[t], models = CAT[t] || {}, picked = t === "music" ? musicPicked() : [m];
    Array.prototype.forEach.call(document.querySelectorAll(".as-tabs [data-tool]"), function (b) { var on = b.getAttribute("data-tool") === t; b.classList.toggle("is-on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
    $("asModels").innerHTML = Object.keys(models).map(function (k) {
      var on = picked.indexOf(k) >= 0, multi = t === "music";
      return '<button type="button" role="' + (multi ? "checkbox" : "radio") + '" class="as-model' + (on ? " is-on" : "") + (multi ? " as-model-multi" : "") + '"' + mcStyle(k) + ' aria-checked="' + on + '" data-m="' + esc(k) + '"><strong>' + (multi ? '<i class="as-check" aria-hidden="true"></i>' : "") + '<i class="as-dot" aria-hidden="true"></i>' + esc(models[k].label) + "</strong><span>" + esc(models[k].note || "") + "</span></button>";
    }).join("");
    Array.prototype.forEach.call(document.querySelectorAll("#asForm [data-for]"), function (el) {
      var okT = el.getAttribute("data-for").split(" ").indexOf(t) >= 0;
      var dm = el.getAttribute("data-model"); var okM = !dm || picked.some(function (x) { return dm.split(" ").indexOf(x) >= 0; });
      el.style.display = okT && okM ? "" : "none";
    });
    var c = COPY[t];
    $("asTitleH").textContent = c.h; $("asLead").textContent = c.lead;
    if (c.label) {
      $("asPromptLabel").textContent = c.label;
      $("asPrompt").placeholder = (c.ph && c.ph[m]) || "";
      $("asPromptHint").textContent = (c.hint && c.hint[m]) || "";
      $("asPrompt").rows = t === "voice" ? 7 : 3;
      $("asPrompt").maxLength = t === "voice" ? 5000 : 1000;
    }
    var sec = $("asSeconds"), max = t === "sfx" ? 47 : Math.max.apply(null, picked.map(function (x) { return (models[x] || {}).max_seconds || 240; }));
    sec.max = max; sec.min = t === "sfx" ? 1 : 10;
    if (+sec.value > max) sec.value = t === "sfx" ? 8 : Math.min(210, max);
    if (t === "sfx" && +sec.value > 47) sec.value = 8;
    $("asSecondsOut").textContent = fmt(+sec.value); lenPaint();
    $("asModelsHint").hidden = t !== "music";
    $("asLenHint").textContent = t !== "music" ? "" : picked.length > 1 ? "Each model gets this length" + (picked.some(function (x) { return (models[x] || {}).max_seconds < +sec.value; }) ? " (up to its own limit: " + picked.filter(function (x) { return (models[x] || {}).max_seconds < +sec.value; }).map(function (x) { return models[x].label + " " + fmt(models[x].max_seconds); }).join(", ") + ")" : "") + ". MiniMax may end sooner; ACE Music can end a little early."
      : m === "minimax3" ? "MiniMax decides where the song ends: this is the longest it can be, so it often comes out shorter."
      : m === "aceflash" ? "ACE Music aims for this length. It can end a little early, mostly when the lyrics are short for the time; ACE-Step 1.5 is exact."
      : "The song is made at exactly this length.";
    $("asGo").textContent = { music: picked.length > 1 ? "Generate " + picked.length + " songs" : "Generate song", sfx: "Generate sound", voice: "Generate voice", stems: "Split song" }[t];
    try { localStorage.setItem("airh-audio-tool", t); } catch (e) {}
  }
  document.querySelector(".as-tabs").addEventListener("click", function (e) {
    var b = e.target.closest("[data-tool]"); if (!b) return;
    var prev = st.tool; st.tool = b.getAttribute("data-tool");
    if (prev === "sfx" || st.tool === "sfx") $("asSeconds").value = st.tool === "sfx" ? 8 : 210;
    paint();
  });
  $("asModels").addEventListener("click", function (e) {
    var b = e.target.closest("[data-m]"); if (!b) return; var k = b.getAttribute("data-m");
    if (st.tool === "music") {
      var cur = musicPicked(), i = cur.indexOf(k);
      if (i >= 0) { if (cur.length === 1) return; cur.splice(i, 1); } else cur.push(k);
      setMusic(cur);
    } else st.model[st.tool] = k;
    paint();
  });
  $("asSeconds").addEventListener("change", function () { if (st.tool === "music") paint(); });
  $("asSeconds").addEventListener("input", function () { $("asSecondsOut").textContent = fmt(+this.value); lenPaint(); });
  // How long the lyrics will take to perform, so short lyrics on a long song get a warning
  // (the model fills leftover time with humming, noise or a stretched-out sung part).
  function syllables(txt) {
    var n = 0;
    String(txt || "").split("\n").forEach(function (l) {
      if (/^\s*\[/.test(l)) return;
      (l.match(/[A-Za-z']+/g) || []).forEach(function (w) { w = w.toLowerCase(); var v = (w.match(/[aeiouy]+/g) || []).length; if (v > 1 && /e$/.test(w) && w.length > 3) v--; n += Math.max(1, v); });
    });
    return n;
  }
  // How long lyrics take to perform. Calibrated on Suno V6.1 ("Mind Up, Chin Up": 525 syllables -> 3:30,
  // vocals ~3.6 syllables/s for 70% of the song; the rest is intro, breaks and outro).
  function needSeconds(syl, dl) {
    var p = dl === "rap" ? [4.5, 1.3] : dl === "sing" ? [2.8, 1.4] : [3.6, 1.4];
    return syl / p[0] * p[1] + 5;
  }
  // Length: Auto (from the lyrics) by default; a switch opens the slider and presets for a custom length.
  var LEN = { auto: true, open: false };
  try { LEN.auto = localStorage.getItem("as.lenAuto") !== "0"; LEN.open = localStorage.getItem("as.lenOpen") === "1"; } catch (er) {}
  // Instrumentals have no words to measure, so the style sets a typical length for that kind of track.
  var INST_LEN = [
    [/\b(jingle|sting|stinger|ident|logo|bumper|notification|ringtone)\b/, 30],
    [/\b(intro|outro|interlude|transition|short|loop|snippet)\b/, 60],
    [/\b(house|techno|trance|edm|club|dnb|drum and bass|drum ?& ?bass|extended|dj|progressive|deep house|afro house|dance)\b/, 240],
    [/\b(ambient|meditation|sleep|drone|relax|spa|yoga|study|focus|soundscape)\b/, 210],
    [/\b(lo-?fi|chillhop|boom ?bap|type beat|trap beat|beat|instrumental hip ?hop|hip ?hop|trap|drill)\b/, 150],
    [/\b(cinematic|trailer|score|orchestral|epic|soundtrack)\b/, 150]
  ];
  function instSeconds() {
    var s = ($("asPrompt").value || "").toLowerCase();
    for (var i = 0; i < INST_LEN.length; i++) if (INST_LEN[i][0].test(s)) return INST_LEN[i][1];
    return 150;
  }
  function autoSeconds() {
    var syl = syllables($("asLyrics").value || ""), s = $("asSeconds"), max = +s.max || 240;
    if (syl < 20) return Math.min(instSeconds(), max);              // instrumental: a length that suits the style
    var art = (st.artists || []).filter(function (x) { return x.id === $("asArtist").value; })[0];
    var dl = (typeof DL !== "undefined" && DL.v) || (art && art.delivery) || "";
    return Math.max(30, Math.min(max, Math.round(needSeconds(syl, dl) / 5) * 5));
  }
  function lenFoldPaint() {
    var f = $("asLenField"), music = st.tool === "music", s = $("asSeconds");
    if (music && LEN.auto) { var v = autoSeconds(); if (+s.value !== v) { s.value = v; $("asSecondsOut").textContent = fmt(v); } }
    f.classList.toggle("is-foldable", music); f.classList.toggle("is-folded", music && !LEN.open);
    $("asLenFold").setAttribute("aria-expanded", music && LEN.open);
    $("asLenAuto").checked = LEN.auto;
    $("asLenAutoRow").hidden = !music;
    $("asLenCustom").hidden = music && LEN.auto;
    var syl = syllables($("asLyrics").value || "");
    $("asLenPv").textContent = !music ? "" : LEN.auto ? "Auto \u00b7 " + fmt(+s.value) + (syl < 20 ? " (instrumental, from your style)" : " (fits your lyrics)") : "Custom \u00b7 " + fmt(+s.value);
    Array.prototype.forEach.call(document.querySelectorAll("#asLenPresets [data-len]"), function (b) { var on = +s.value === +b.getAttribute("data-len"); b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on); });
  }
  $("asLenFold").addEventListener("click", function () { LEN.open = !LEN.open; try { localStorage.setItem("as.lenOpen", LEN.open ? "1" : "0"); } catch (er) {} lenFoldPaint(); });
  $("asLenAuto").addEventListener("change", function () {
    LEN.auto = this.checked; try { localStorage.setItem("as.lenAuto", LEN.auto ? "1" : "0"); } catch (er) {}
    lenFoldPaint(); fitPaint(); if (!LEN.auto) $("asSeconds").focus();
  });
  function fitPaint() {
    var el = $("asFitHint"); if (!el) return;
    lenFoldPaint();
    if (LEN.auto && st.tool === "music") { el.hidden = true; return; }
    var txt = $("asLyrics").value || "", syl = syllables(txt), target = +$("asSeconds").value;
    if (st.tool !== "music" || syl < 20) { el.hidden = true; return; }
    var art = (st.artists || []).filter(function (x) { return x.id === $("asArtist").value; })[0];
    var dl = DL.v || (art && art.delivery) || "", rate = dl === "rap" ? 4.5 / 1.3 : dl === "sing" ? 2.8 / 1.4 : 3.6 / 1.4;
    var need = Math.round(needSeconds(syl, dl)), lines = txt.split("\n").filter(function (l) { return l.trim() && !/^\s*\[/.test(l); }).length || 1;
    var perLine = syl / lines, how = dl === "rap" ? "rapped" : dl === "mix" ? "performed" : "sung";
    el.className = "as-hint as-fit";
    if (need < target * 0.75) {
      var more = Math.ceil((target - need) * rate / perLine);
      el.innerHTML = "Your lyrics fill about <strong>" + fmt(need) + "</strong> " + how + ", but the song is <strong>" + fmt(target) + "</strong>. Add about " + more + " more lines or pick a shorter length, or the model fills the rest with humming and odd sounds.";
      el.classList.add("is-warn");
    } else if (need > target * 1.35) {
      el.innerHTML = "Your lyrics need about <strong>" + fmt(need) + "</strong> " + how + ". At <strong>" + fmt(target) + "</strong> some lines get rushed or cut. Pick a longer length or trim the lyrics.";
      el.classList.add("is-warn");
    } else {
      el.innerHTML = "Lyrics fit: about " + fmt(need) + " " + how + " for a " + fmt(target) + " song.";
      el.classList.add("is-ok");
    }
    el.hidden = false;
  }
  function lenPaint() {
    setTimeout(fitPaint, 0);
    var s = $("asSeconds"), box = $("asLenPresets"); box.hidden = st.tool !== "music";
    Array.prototype.forEach.call(box.querySelectorAll("[data-len]"), function (b) {
      var v = +b.getAttribute("data-len"), on = +s.value === v;
      b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on); b.disabled = v > +s.max;
      b.title = b.disabled ? "Longer than the picked model allows" : "Set the length to " + b.textContent;
    });
  }
  $("asLenPresets").addEventListener("click", function (e) {
    var b = e.target.closest("[data-len]"); if (!b || b.disabled) return;
    var s = $("asSeconds"); s.value = b.getAttribute("data-len");
    s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true }));
  });

  // ---------- copy a Suno song's settings: style, lyrics, length, title (from Suno); BPM and key (from Suno's style text, or detected from the audio)
  async function sunoImport() {
    var url = ($("asSunoUrl").value || "").trim(), say = function (t, k) { var el = $("asSunoSt"); el.innerHTML = t || ""; el.className = "as-hint as-suno-st" + (k ? " is-" + k : ""); };
    if (!/suno\.(com|ai)\//i.test(url)) { say("Paste a Suno song link, like https://suno.com/song/…", "error"); $("asSunoUrl").focus(); return; }
    var b = $("asSunoGo"); b.disabled = true; say("Reading the song from Suno…");
    try {
      var r = await fetch(RENDER() + "/suno-import?url=" + encodeURIComponent(url), { headers: { Authorization: "Bearer " + (await token()) } });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      if (d.style) $("asPrompt").value = d.style;
      $("asLyrics").value = d.lyrics || ""; foldPaint();
      if (d.title) $("asTitle").value = d.title.slice(0, 80);
      var note = [];
      if (d.seconds) {
        var s = $("asSeconds"), max = +s.max;
        if (d.seconds > max && musicPicked().indexOf("aceflash") < 0 && d.seconds <= 600) { setMusic(musicPicked().concat(["aceflash"])); paint(); max = +$("asSeconds").max; note.push("switched to ACE Music V1 Flash for the full " + fmt(d.seconds)); }
        LEN.auto = false; try { localStorage.setItem("as.lenAuto", "0"); } catch (er) {}
        s.value = Math.max(+s.min, Math.min(max, d.seconds)); $("asSecondsOut").textContent = fmt(+s.value); lenPaint();
      }
      if (d.bpm || d.key) { musical(true); note.push("tempo/key switch turned on"); }
      if (d.bpm) $("asBpm").value = d.bpm;
      if (d.key && Array.prototype.some.call($("asKey").options, function (o) { return o.value === d.key; })) $("asKey").value = d.key;
      var bits = ["<strong>" + esc(d.title || "Song") + "</strong>" + (d.creator ? " by " + esc(d.creator) : ""),
        "length " + fmt(d.seconds || 0), d.instrumental ? "instrumental" : (d.lyrics ? "lyrics filled in" : "no lyrics")];
      if (d.bpm) bits.push(d.bpm + " BPM from the style");
      if (d.key) bits.push(esc(d.key) + " from the style");
      say("Copied: " + bits.join(" · ") + (note.length ? ". " + esc(note.join("; ")) : "") + "." +
        (d.needs_file ? " For the BPM and key: press <strong>1. Open the song</strong>, play it, then <strong>2. Listen</strong>." : ""), "ok");
    } catch (er) { say(esc(er.message || "Couldn't read that song."), "error"); }
    b.disabled = false;
  }
  // ---------- tempo / key / time switch: off = none of them are sent, so they can't steer the song
  function musical(on, keep) {
    var c = $("asMusicalOn"); if (on != null) c.checked = !!on;
    $("asMusicalRow").hidden = !c.checked;
    $("asMusicalHint").textContent = c.checked ? "On: the song is made at this BPM, key and time." : "Off: nothing is sent, so the model picks them from your style and lyrics.";
    if (!keep) try { localStorage.setItem("as.musical", c.checked ? "1" : "0"); } catch (e) {}
  }
  $("asMusicalOn").addEventListener("change", function () { musical(); });
  // Optimize prompt: off by default on every visit
  function optHint() {
    $("asOptHint").textContent = $("asOptOn").checked
      ? "On: before each song, the hub rewrites your Style text into the format that model follows best (adds 10 to 35 seconds). The rewrite shows on the result."
      : "Off: your Style text goes to each model exactly as written.";
  }
  $("asOptOn").addEventListener("change", optHint); optHint();
  try { musical(localStorage.getItem("as.musical") === "1", true); } catch (e) { musical(false, true); }
  // BPM + key from the song file (Suno locks its audio, so a link alone can't be measured)
  async function sunoDetect(file) {
    var say = function (t, k) { var el = $("asSunoSt"); el.innerHTML = t || ""; el.className = "as-hint as-suno-st" + (k ? " is-" + k : ""); };
    if (!file) return;
    if (!/^audio\//.test(file.type) && !/\.(mp3|wav|m4a|flac|ogg|aac)$/i.test(file.name)) { say("That isn't an audio file. Use the MP3 or WAV from Suno.", "error"); return; }
    var drop = $("asSunoDrop"); drop.classList.add("is-busy");
    say("Measuring the tempo and key of " + esc(file.name) + "… (about 15 seconds)");
    try {
      var fd = new FormData(); fd.append("file", file);
      var r = await fetch(RENDER() + "/song-detect", { method: "POST", headers: { Authorization: "Bearer " + (await token()) }, body: fd });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      musical(true);
      $("asBpm").value = d.bpm;
      if (d.key && Array.prototype.some.call($("asKey").options, function (o) { return o.value === d.key; })) $("asKey").value = d.key;
      var sure = d.margin != null && d.margin < 0.03 && d.alt_key;
      say("Measured <strong>" + d.bpm + " BPM</strong> and <strong>" + esc(d.key) + "</strong>" +
        (sure ? " (close call: it could also be " + esc(d.alt_key) + ")" : "") +
        (d.alt_bpm ? ". The tempo could also be " + d.alt_bpm + " BPM" : "") +
        ". The tempo switch is on and both are filled in. If the song feels twice as fast or slow, halve or double the BPM.", "ok");
    } catch (er) { say(esc(er.message || "Couldn't measure that song."), "error"); }
    drop.classList.remove("is-busy"); $("asSunoFile").value = "";
  }
  // BPM + key by listening: the hub records ~30 s of the Suno tab's own playback (the user shares that tab's audio),
  // then measures it like a dropped file. Suno's links can't be downloaded, but the tab can be heard.
  function sunoSay(t, k) { var el = $("asSunoSt"); el.innerHTML = t || ""; el.className = "as-hint as-suno-st" + (k ? " is-" + k : ""); }
  $("asSunoOpen").addEventListener("click", function () {
    var url = ($("asSunoUrl").value || "").trim();
    if (!/suno\.(com|ai)\//i.test(url)) { sunoSay("Paste the Suno song link above first.", "error"); $("asSunoUrl").focus(); return; }
    var w = window.open(url, "airhSuno", "width=1000,height=760");
    if (!w) { sunoSay("Your browser blocked the window. Allow pop-ups for airesourcehub.vip, or open the song in a new tab.", "error"); return; }
    sunoSay("Press <strong>play</strong> on the Suno window, then come back and press <strong>2. Listen</strong>.", "ok");
  });
  var listening = null;
  $("asSunoRec").addEventListener("click", async function () {
    if (listening) { listening(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia || !window.MediaRecorder) { sunoSay("This browser can't share tab audio. Use Chrome or Edge on a computer, or drop the song file below.", "error"); return; }
    var stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        preferCurrentTab: false, selfBrowserSurface: "exclude", surfaceSwitching: "include", systemAudio: "exclude", monitorTypeSurfaces: "exclude" });
    } catch (e) { sunoSay("Listening was cancelled. Press <strong>2. Listen</strong> and pick the Suno tab.", "error"); return; }
    var at = stream.getAudioTracks();
    if (!at.length) { stream.getTracks().forEach(function (t) { t.stop(); }); sunoSay("No sound was shared. Press Listen again, pick the <strong>Suno tab</strong> and turn on <strong>Also share tab audio</strong>.", "error"); return; }
    var btn = $("asSunoRec"), meter = $("asSunoMeter"), lvl = $("asSunoLvl");
    var as = new MediaStream(at), ctx = new (window.AudioContext || window.webkitAudioContext)(), an = ctx.createAnalyser();
    an.fftSize = 2048; ctx.createMediaStreamSource(as).connect(an);
    var mt = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
    var rec = new MediaRecorder(as, mt ? { mimeType: mt, audioBitsPerSecond: 192000 } : undefined), chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    var NEED = 30, WAIT = 60, buf = new Float32Array(an.fftSize), heard = 0, waited = 0, last = performance.now(), done = false, raf;
    function finish(ok, msg) {
      if (done) return; done = true; listening = null; cancelAnimationFrame(raf);
      btn.textContent = "2. Listen"; meter.hidden = true;
      var after = function () {
        stream.getTracks().forEach(function (t) { t.stop(); }); try { ctx.close(); } catch (e) {}
        if (!ok) { sunoSay(msg, "error"); return; }
        var blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        sunoDetect(new File([blob], "suno-listen.webm", { type: "audio/webm" }));
      };
      if (rec.state !== "inactive") { rec.onstop = after; rec.stop(); } else after();
    }
    listening = function () { finish(heard >= 12, heard >= 12 ? "" : "Stopped before the hub heard enough of the song (it needs about 30 seconds)."); };
    at[0].addEventListener("ended", function () { listening && listening(); });
    btn.textContent = "Stop"; meter.hidden = false;
    sunoSay("Waiting for sound… press <strong>play</strong> on Suno.");
    (function tick() {
      var now = performance.now(), dt = (now - last) / 1000; last = now;
      an.getFloatTimeDomainData(buf); var s = 0; for (var i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      var rms = Math.sqrt(s / buf.length); lvl.style.width = Math.min(100, rms * 400) + "%";
      if (rms > 0.01) {
        if (rec.state === "inactive") rec.start(1000);
        if (rec.state === "paused") rec.resume();
        heard += dt;
        sunoSay("Listening… " + Math.min(NEED, Math.round(heard)) + " of " + NEED + " seconds. Keep the song playing.");
      } else if (rec.state === "inactive") {
        waited += dt;
        if (waited > WAIT) return finish(false, "No sound came from that tab. Press play on Suno, then press Listen again.");
      }
      if (heard >= NEED) return finish(true);
      raf = requestAnimationFrame(tick);
    })();
  });
  $("asSunoFile").addEventListener("change", function () { sunoDetect(this.files[0]); });
  ["dragenter", "dragover"].forEach(function (ev) { $("asSunoDrop").addEventListener(ev, function (e) { e.preventDefault(); this.classList.add("is-over"); }); });
  ["dragleave", "drop"].forEach(function (ev) { $("asSunoDrop").addEventListener(ev, function (e) { e.preventDefault(); this.classList.remove("is-over"); }); });
  $("asSunoDrop").addEventListener("drop", function (e) { sunoDetect(e.dataTransfer.files[0]); });
  $("asSunoGo").addEventListener("click", sunoImport);
  $("asSunoUrl").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); sunoImport(); } });
  $("asEmo").addEventListener("input", function () { $("asEmoOut").textContent = (+this.value).toFixed(2); }); $("asEmoOut").textContent = "0.50";
  $("asSpeed").addEventListener("input", function () { $("asSpeedOut").textContent = (+this.value).toFixed(2) + "×"; }); $("asSpeedOut").textContent = "1.00×";

  // ---------- gate + catalog
  (async function init() {
    var tq = new URLSearchParams(location.search).get("tool");
    var saved = null; try { saved = localStorage.getItem("airh-audio-tool"); } catch (e) {}
    st.tool = CAT[tq] ? tq : (CAT[saved] ? saved : "music");
    paint();
    try {
      var r = await fetch(RENDER() + "/audio-models", { cache: "no-store" });
      if (r.ok) {
        var d = await r.json();
        if (d.music) CAT.music = d.music;
        if (d.voice) CAT.voice = d.voice;
        if (d.stems) Object.keys(d.stems).forEach(function (k) { if (CAT.stems[k]) CAT.stems[k].label = d.stems[k].label; });
        st.ready = { voice: d.voice_ready !== false, stems: d.stems_ready !== false };
        paint();
      }
    } catch (e) {}
    var s = await client.auth.getSession();
    st.user = s.data.session ? s.data.session.user : null;
    gate();
    loadStyles();
    client.auth.onAuthStateChange(function (_e, sess) { st.user = sess ? sess.user : null; gate(); });
  })();
  // ---------- your music styles (ACE-Step 1.5 LoRAs from the Train LoRA page)
  async function loadStyles() {
    if (!st.user) return;
    try {
      var r = await fetch(RENDER() + "/music-styles", { headers: { Authorization: "Bearer " + (await token()) } });
      if (!r.ok) return;
      var list = ((await r.json()).styles || []).filter(function (x) { return x.versions.some(function (v) { return v.status === "done"; }); });
      if (!list.length) return;
      var opts = ['<option value="">None: the plain model</option>'];
      list.forEach(function (x) {
        var done = x.versions.filter(function (v) { return v.status === "done"; });
        opts.push('<option value="' + esc(x.id + ":latest") + '">' + esc(x.name) + " (newest, v" + done[done.length - 1].v + ")</option>");
        done.slice().reverse().slice(1).forEach(function (v) { opts.push('<option value="' + esc(x.id + ":" + v.v) + '">' + esc(x.name) + " v" + v.v + "</option>"); });
      });
      $("asStyle").innerHTML = opts.join("");
      var want = new URLSearchParams(location.search).get("style");
      if (want) {
        var sid = want.split(":")[0], wv = want.split(":")[1];
        var newest = list.filter(function (x) { return x.id === sid; })[0];
        if (newest) {
          var dn = newest.versions.filter(function (v) { return v.status === "done"; });
          $("asStyle").value = String(dn[dn.length - 1].v) === wv ? sid + ":latest" : want;
          st.tool = "music"; setMusic(["ace15"]); paint();
        }
      }
      styleUI();
    } catch (e) {}
  }
  function styleUI() { $("asStyleStrWrap").hidden = !$("asStyle").value; }
  $("asStyle").addEventListener("change", styleUI);
  $("asStyleStr").addEventListener("input", function () { $("asStyleStrOut").textContent = (+this.value).toFixed(2); });

  function gate() {
    var g = $("asGate"), f = $("asForm");
    if (!st.user) { g.innerHTML = 'Audio tools run on the hub’s GPU. <a href="auth.html">Log in</a> to use them.'; g.style.display = ""; f.style.display = "none"; return; }
    g.style.display = "none"; f.style.display = ""; loadLibrary(); loadVoices(); pollPend(); aiwLoad();
  }

  // ---------- saved voices (js/voices.js)
  var VO = window.AIRH_VOICES;
  st.voices = [];
  async function loadVoices(selectId) {
    if (!VO || !st.user) return;
    st.vcfg = await VO.freshCfg(); st.admin = await VO.isAdmin(client, st.user);
    st.voices = await VO.list(client, st.user).catch(function () { return []; });
    var on = st.vcfg.enabled !== false || st.admin;
    paintArtists(on);
    var keep = selectId || $("asSaved").value || new URLSearchParams(location.search).get("voice") || "";
    $("asSaved").innerHTML = '<option value="">None: upload a clip below</option>' + st.voices.map(function (v) { return '<option value="' + esc(v.id) + '">' + esc(v.name) + "</option>"; }).join("");
    if (keep) { var hit = st.voices.filter(function (v) { return v.id === keep || VO.norm(v.name) === VO.norm(keep); })[0]; if (hit) $("asSaved").value = hit.id; }
    $("asSaved").closest(".field").hidden = !on || !st.voices.length;
    $("asPrVoice").innerHTML = '<option value="">All voices</option>' + st.voices.map(function (v) { return '<option value="' + esc(v.id) + '">' + esc(v.name) + "</option>"; }).join("");
    $("asPron").hidden = !on; loadPron();
    savedChanged();
    var plain = st.voices.filter(function (v) { return !v.sings; });
    var box = $("asVoices"); box.hidden = !on || !plain.length;
    $("asVCount").textContent = plain.length + (plain.length === 1 ? " voice" : " voices");
    $("asVList").innerHTML = plain.map(function (v) {
      return pcard(v, "voice", '<button type="button" class="btn btn-primary btn-sm" data-vuse="1">Use</button>' +
        '<a class="btn btn-secondary btn-sm" href="influencer.html?tab=voice">Make them talk</a>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-vren="1">Rename</button><button type="button" class="btn btn-secondary btn-sm" data-vdel="1">Delete</button>');
    }).join("");
    carousel($("asVoices"));
  }
  // ---------- artists: saved singing voices (render server: /artists, songs re-sung with Seed-VC)
  function paintArtists(on) {
    var arts = st.voices.filter(function (v) { return v.sings; });
    st.artists = arts;
    var keep = $("asArtist").value || new URLSearchParams(location.search).get("artist") || "";
    $("asArtist").innerHTML = '<option value="">The model\u2019s own singer</option>' + arts.map(function (v) { return '<option value="' + esc(v.id) + '">' + esc(v.name) + "</option>"; }).join("");
    if (keep) { var hit = arts.filter(function (v) { return v.id === keep || VO.norm(v.name) === VO.norm(keep); })[0]; if (hit) $("asArtist").value = hit.id; }
    $("asArtistField").hidden = !arts.length;
    $("asArtists").hidden = !on;
    $("asArtCount").textContent = arts.length + (arts.length === 1 ? " artist" : " artists");
    $("asArtList").innerHTML = arts.map(function (v) {
      var g = "";
      return pcard(v, "artist", '<button type="button" class="btn btn-primary btn-sm" data-asing="1">Make a song</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-atalk="1">Make them talk</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-aredo="1" title="Pick a different part of a song for this voice">Redo voice</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-vren="1">Rename</button><button type="button" class="btn btn-secondary btn-sm" data-vdel="1">Delete</button>', [g, v.style].filter(Boolean).join(" \u00b7 "), genderOf(v));
    }).join("") + '<button type="button" class="as-vcard as-pcard as-pcard-new" data-anew="1"><span class="as-av as-av-plus" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span><strong>New artist</strong><small>From a recording or a song</small></button>';
    carousel($("asArtists"));
  }

  // ---------- avatars: a preset bubble, or the user's own photo (stored in the avatars bucket, saved on the voice row)
  var AV_HUES = ["#22d3ee", "#a78bfa", "#f472b6", "#34d399", "#fbbf24", "#60a5fa", "#fb7185", "#c084fc"];
  var AV_IC = { artist: "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\"><circle cx=\"12\" cy=\"8.2\" r=\"4.2\"/><path d=\"M3.8 21c.6-4.6 4-7.4 8.2-7.4s7.6 2.8 8.2 7.4z\"/></svg>", voice: "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\"><path d=\"M2.5 11.2c2.3-2.6 4.6-3.6 6.4-3 .9.3 1.9.9 3.1.9s2.2-.6 3.1-.9c1.8-.6 4.1.4 6.4 3-1.8 4.2-5.2 6.4-9.5 6.4s-7.7-2.2-9.5-6.4z\"/><path d=\"M4.6 11.7c2.4 1 4.9 1.5 7.4 1.5s5-.5 7.4-1.5\" fill=\"none\" stroke=\"rgba(0,0,0,.42)\" stroke-width=\"1.3\" stroke-linecap=\"round\"/></svg>" };
  function avIdx(v) {
    var m = /^p:(\d+)$/.exec(v.avatar || ""); if (m) return +m[1] % AV_HUES.length;
    var h = 0, s = String(v.id || v.name || ""); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % AV_HUES.length;
  }
  function avHue(v) { return AV_HUES[avIdx(v)]; }
  function avatar(v, kind) {
    var hue = avHue(v);
    if (/^https:\/\//.test(v.avatar || "")) return '<span class="as-av is-photo" style="--av:' + hue + '"><img src="' + esc(v.avatar) + '" alt="" loading="lazy"></span>';
    return '<span class="as-av" data-k="' + kind + '" style="--av:' + hue + '">' + AV_IC[kind] + "</span>";
  }
  function genderOf(v) {
    if (v.gender === "male" || v.gender === "female") return v.gender;
    return v.f0_hz ? (v.f0_hz < 235 ? "male" : "female") : "";
  }
  function pcard(v, kind, acts, meta, gender) {
    return '<div class="as-vcard as-pcard" ' + (kind === "artist" ? "data-aid" : "data-vid") + '="' + esc(v.id) + '" data-kind="' + kind + '" style="--mc:' + avHue(v) + '">' +
      '<div class="as-pcard-top"><button type="button" class="as-av-btn" data-avedit="1" title="Change picture" aria-label="Change ' + esc(v.name) + '\u2019s picture">' + avatar(v, kind) +
      '<span class="as-av-pen" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></span></button>' +
      '<div class="as-pcard-id"><strong>' + esc(v.name) + "</strong>" + (v.handle ? "<small>@" + esc(v.handle) + "</small>" : "") + (gender !== undefined ? '<span class="as-gsw as-gsw-dl" role="group" aria-label="How they perform">' +
        [["rap", "Raps"], ["sing", "Sings"], ["mix", "Both"]].map(function (k) { return '<button type="button" data-adl="' + k[0] + '" aria-pressed="' + (v.delivery === k[0]) + '" class="' + (v.delivery === k[0] ? "is-on" : "") + '">' + k[1] + "</button>"; }).join("") + "</span>" : "") +
      (gender !== undefined ? '<span class="as-gsw" role="group" aria-label="Voice type">' +
        ["male", "female"].map(function (k) { return '<button type="button" data-agender="' + k + '" aria-pressed="' + (gender === k) + '" class="' + (gender === k ? "is-on" : "") + '">' + (k === "male" ? "Male" : "Female") + "</button>"; }).join("") + "</span>" : "") +
      (meta ? '<small class="as-art-meta">' + esc(meta) + "</small>" : "") + "</div></div>" +
      player(v.preview_url || v.vocal_url || v.sample_url, null) +
      '<div class="as-vcard-acts">' + acts + "</div></div>";
  }
  // picker
  var avPick = document.createElement("div");
  avPick.className = "as-avpick"; avPick.hidden = true; avPick.setAttribute("role", "dialog"); avPick.setAttribute("aria-label", "Choose a picture");
  document.body.appendChild(avPick);
  function closePick() { if (!avPick.hidden) { avPick.hidden = true; if (avPick._btn) avPick._btn.focus(); } }
  function openPick(btn) {
    var card = btn.closest(".as-pcard"), id = card.getAttribute("data-aid") || card.getAttribute("data-vid"), kind = card.getAttribute("data-kind");
    var v = st.voices.filter(function (x) { return x.id === id; })[0]; if (!v) return;
    var cur = avIdx(v), photo = /^https:/.test(v.avatar || "");
    avPick._v = v; avPick._kind = kind; avPick._btn = btn;
    avPick.innerHTML = '<p class="as-avpick-t">Picture for ' + esc(v.name) + '</p><div class="as-avpick-grid">' + AV_HUES.map(function (h, i) {
      return '<button type="button" data-avp="' + i + '" class="' + (!photo && i === cur ? "is-on" : "") + '" aria-label="Bubble ' + (i + 1) + '">' + avatar({ avatar: "p:" + i }, kind) + "</button>";
    }).join("") + '</div><div class="as-avpick-acts"><label class="btn btn-secondary btn-sm">Upload a photo<input type="file" accept="image/png,image/jpeg,image/webp" data-avfile="1" hidden></label>' +
      (photo ? '<button type="button" class="btn btn-secondary btn-sm" data-avp="' + cur + '">Remove photo</button>' : "") + '</div><small class="as-avpick-st" aria-live="polite"></small>';
    avPick.hidden = false;
    var r = btn.getBoundingClientRect(), w = avPick.offsetWidth, hgt = avPick.offsetHeight;
    var left = Math.min(window.innerWidth - w - 12, Math.max(12, r.left)), top = r.bottom + 10;
    if (top + hgt > window.innerHeight - 12) top = Math.max(12, r.top - hgt - 10);
    avPick.style.left = left + "px"; avPick.style.top = top + "px";
    var first = avPick.querySelector(".is-on, [data-avp]"); if (first) first.focus();
  }
  async function saveAvatar(val) {
    var v = avPick._v, say = avPick.querySelector(".as-avpick-st");
    var r = await client.from("voices").update({ avatar: val, updated_at: new Date().toISOString() }).eq("id", v.id);
    if (r.error) { say.textContent = r.error.message; return false; }
    v.avatar = val; closePick(); refreshPeople(); return true;
  }
  function refreshPeople() {
    var on = !$("asArtists").hidden || !$("asVoices").hidden;
    paintArtists(on || st.admin || (st.vcfg && st.vcfg.enabled !== false));
    var plain = st.voices.filter(function (v) { return !v.sings; });
    $("asVList").innerHTML = plain.map(function (v) {
      return pcard(v, "voice", '<button type="button" class="btn btn-primary btn-sm" data-vuse="1">Use</button>' +
        '<a class="btn btn-secondary btn-sm" href="influencer.html?tab=voice">Make them talk</a>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-vren="1">Rename</button><button type="button" class="btn btn-secondary btn-sm" data-vdel="1">Delete</button>');
    }).join("");
    carousel($("asVoices"));
  }
  async function squarePhoto(file) {
    var bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    var s = Math.min(bmp.width, bmp.height), c = document.createElement("canvas"); c.width = c.height = 512;
    c.getContext("2d").drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 512, 512);
    return await new Promise(function (res) { c.toBlob(res, "image/jpeg", 0.88); });
  }
  document.querySelector(".as-people").addEventListener("click", function (e) {
    var b = e.target.closest("[data-avedit]"); if (!b) return;
    e.stopPropagation(); if (!avPick.hidden && avPick._btn === b) return closePick(); openPick(b);
  });
  avPick.addEventListener("click", function (e) {
    var b = e.target.closest("[data-avp]"); if (b) saveAvatar("p:" + b.getAttribute("data-avp"));
  });
  avPick.addEventListener("change", async function (e) {
    var inp = e.target.closest("[data-avfile]"); if (!inp || !inp.files[0]) return;
    var f = inp.files[0], say = avPick.querySelector(".as-avpick-st");
    if (f.size > 25 * 1024 * 1024) { say.textContent = "That picture is too big (25 MB max)."; return; }
    say.textContent = "Uploading…";
    try {
      var blob = await squarePhoto(f), path = st.user.id + "/voice-" + avPick._v.id + "-" + Date.now() + ".jpg";
      var up = await client.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", upsert: true });
      if (up.error) throw new Error(up.error.message);
      var url = client.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      await saveAvatar(url);
    } catch (er) { say.textContent = (er && er.message) || "Couldn\u2019t use that picture. Try a JPG or PNG."; }
  });
  document.addEventListener("click", function (e) { if (!avPick.hidden && !avPick.contains(e.target)) closePick(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closePick(); });
  window.addEventListener("scroll", function () { closePick(); }, { passive: true });

  // ---------- the shelves: tap the bubble, the cards slide out to the right; arrows / dots / swipe move through them
  st.carPage = {};
  function carousel(shelf) {
    var view = shelf.querySelector(".as-car-view"), track = shelf.querySelector(".as-car-track");
    var cards = track.children, n = cards.length, dots = shelf.querySelector(".as-car-dots");
    if (!n) { dots.innerHTML = ""; return; }
    var gap = 14, cw = cards[0].offsetWidth || 270, vw = view.clientWidth || 600;
    var per = Math.max(1, Math.floor((vw + gap) / (cw + gap))), pages = Math.max(1, Math.ceil(n / per));
    var pg = Math.min(st.carPage[shelf.id] || 0, pages - 1); st.carPage[shelf.id] = pg;
    var max = Math.max(0, track.scrollWidth - vw), x = Math.min(max, pg * per * (cw + gap));
    track.style.transform = "translateX(" + (-x) + "px)";
    Array.prototype.forEach.call(cards, function (c, i) { var vis = i >= pg * per && i < pg * per + per; c.inert = !vis; c.classList.toggle("is-off", !vis); });
    shelf.querySelector('[data-dir="-1"]').disabled = pg <= 0;
    shelf.querySelector('[data-dir="1"]').disabled = pg >= pages - 1;
    shelf.classList.toggle("has-pages", pages > 1);
    dots.innerHTML = pages > 1 ? Array.from({ length: pages }, function (_, i) { return '<button type="button" data-pg="' + i + '" class="' + (i === pg ? "is-on" : "") + '" aria-label="Page ' + (i + 1) + '"></button>'; }).join("") : "";
  }
  function carGo(shelf, d, abs) {
    st.carPage[shelf.id] = abs != null ? abs : Math.max(0, (st.carPage[shelf.id] || 0) + d); carousel(shelf);
  }
  Array.prototype.forEach.call(document.querySelectorAll(".as-shelf"), function (shelf) {
    var orb = shelf.querySelector(".as-orb"), tray = shelf.querySelector(".as-tray");
    orb.addEventListener("click", function () {
      var open = !shelf.classList.contains("is-open");
      shelf.classList.toggle("is-open", open); orb.setAttribute("aria-expanded", open); tray.inert = !open;
      try { localStorage.setItem("as.shelf." + shelf.id, open ? "1" : "0"); } catch (er) {}
      if (open) requestAnimationFrame(function () { carousel(shelf); });
      if (!open && shelf.id === "asArtists") $("asArtNew").hidden = true;
    });
    try { if (localStorage.getItem("as.shelf." + shelf.id) === "1") { shelf.classList.add("is-open"); orb.setAttribute("aria-expanded", "true"); tray.inert = false; } } catch (er) {}
    shelf.addEventListener("click", function (e) {
      var nv = e.target.closest(".as-car-nav"); if (nv) return carGo(shelf, +nv.getAttribute("data-dir"));
      var dt = e.target.closest("[data-pg]"); if (dt) return carGo(shelf, 0, +dt.getAttribute("data-pg"));
    });
    shelf.addEventListener("keydown", function (e) {
      if (!e.target.closest(".as-car-view") || e.target.closest("[data-plbar], input, textarea")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); carGo(shelf, 1); } if (e.key === "ArrowLeft") { e.preventDefault(); carGo(shelf, -1); }
    });
    var sx = null;
    shelf.querySelector(".as-car-view").addEventListener("pointerdown", function (e) { if (!e.target.closest("[data-plbar]")) sx = e.clientX; });
    shelf.querySelector(".as-car-view").addEventListener("pointerup", function (e) { if (sx == null) return; var dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 50) carGo(shelf, dx < 0 ? 1 : -1); });
    shelf.querySelector(".as-car-view").addEventListener("wheel", function (e) {
      if (Math.abs(e.deltaX) < 30 || Math.abs(e.deltaX) < Math.abs(e.deltaY)) return; e.preventDefault();
      if (shelf._wh) return; shelf._wh = setTimeout(function () { shelf._wh = null; }, 450); carGo(shelf, e.deltaX > 0 ? 1 : -1);
    }, { passive: false });
  });
  window.addEventListener("resize", function () { Array.prototype.forEach.call(document.querySelectorAll(".as-shelf.is-open"), carousel); });
  $("asArtList").addEventListener("click", function (e) {
    if (!e.target.closest("[data-anew]")) return;
    if (!$("asArtNew").hidden && !ART.redo && !ART.srcJob) { $("asArtNew").hidden = true; return; }
    openArtForm({});
  });
  $("asArtList").addEventListener("click", async function (e) {
    var card = e.target.closest("[data-aid]"); if (!card) return;
    var v = (st.artists || []).filter(function (x) { return x.id === card.getAttribute("data-aid"); })[0]; if (!v) return;
    if (e.target.closest("[data-asing]")) {
      st.tool = "music"; paint(); $("asArtist").value = v.id;
      if (v.delivery) setDl(v.delivery, true);
      if (v.style && !$("asPrompt").value.trim()) $("asPrompt").value = v.style;
      $("asLyrics").focus(); window.scrollTo({ top: 0, behavior: "smooth" });
      status(v.name + " will sing it. Add a style and lyrics, then hit Generate song.");
    }
    if (e.target.closest("[data-atalk]")) {
      st.tool = "voice"; if (st.model.voice === "kokoro") st.model.voice = "chatterbox"; paint();
      $("asSaved").value = v.id; savedChanged(); $("asPrompt").focus(); window.scrollTo({ top: 0, behavior: "smooth" });
      status("Using " + v.name + "\u2019s voice. Type the script and hit Generate voice.");
    }
    if (e.target.closest("[data-aredo]")) { openArtForm({ redo: v }); return; }
    var db = e.target.closest("[data-adl]");
    if (db) {
      var dv = db.getAttribute("data-adl"), off = v.delivery === dv, nv = off ? null : dv;
      Array.prototype.forEach.call(db.parentNode.children, function (b) { var on = !off && b === db; b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on); });
      var dr = await client.from("voices").update({ delivery: nv, updated_at: new Date().toISOString() }).eq("id", v.id);
      if (dr.error) { status(dr.error.message, "error"); loadVoices(); return; }
      v.delivery = nv;
      status(nv ? v.name + "\u2019s songs now default to " + ({ rap: "rapping only", sing: "singing only", mix: "rap verses with a sung hook" })[nv] + "." : v.name + " has no default; the Vocals switch decides.");
      return;
    }
    var gb = e.target.closest("[data-agender]");
    if (gb) {
      var gv = gb.getAttribute("data-agender"); if (genderOf(v) === gv && v.gender) return;
      var grp = gb.parentNode; Array.prototype.forEach.call(grp.children, function (b) { var on = b === gb; b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on); });
      var rr = await client.from("voices").update({ gender: gv, updated_at: new Date().toISOString() }).eq("id", v.id);
      if (rr.error) { status(rr.error.message, "error"); loadVoices(); return; }
      v.gender = gv; status(v.name + " is set as a " + gv + " voice. New songs will ask for a " + gv + " singer.");
      return;
    }
    if (e.target.closest("[data-vren]")) {
      var n = window.prompt("New name for this artist.", v.name);
      if (!n || !n.trim()) return;
      try { await VO.rename(client, v.id, n); loadVoices(); } catch (er) { status(er.message, "error"); }
    }
    if (e.target.closest("[data-vdel]")) {
      if (!window.confirm("Delete the artist " + v.name + "? Songs you already made stay.")) return;
      try { await VO.remove(client, v.id); loadVoices(); } catch (er) { status(er.message, "error"); }
    }
  });
  $("asArtSave").addEventListener("click", async function () {
    var f = $("asArtFile").files[0], n = ($("asArtName").value || "").trim(), say = function (t, k) { var el = $("asArtSt"); el.textContent = t || ""; el.className = "as-mk-st" + (k ? " is-" + k : ""); };
    if (!f && !ART.srcJob) return say("Add a vocal or a song first.", "error");
    if (f && f.size > MAX_UP) return say("That file is too big (200 MB max).", "error");
    if (ART.redo) n = ART.redo.name;
    if (!n) { $("asArtName").focus(); return say("Give the artist a name.", "error"); }
    if (!ART.srcJob && !$("asArtConsent").checked) return say("Tick the permission box first.", "error");
    var picked = pickTotal();
    if (PK.ranges.length && picked < 8) return say("Pick at least 8 seconds in total (you have " + picked.toFixed(1) + ").", "error");
    var fd = new FormData();
    fd.append("name", n); fd.append("style", ($("asArtStyle").value || "").trim());
    if (PK.ranges.length) fd.append("ranges", JSON.stringify(PK.ranges.map(function (r) { return [+r[0].toFixed(2), +r[1].toFixed(2)]; })));
    if (ART.redo) fd.append("replace_id", ART.redo.id);
    var url;
    if (ART.srcJob) { fd.append("job_id", ART.srcJob); url = "/artists/from-job"; }
    else { fd.append("file", f); fd.append("is_song", $("asArtIsSong").checked ? "1" : "0"); fd.append("consent", "1"); url = "/artists/from-upload"; }
    this.disabled = true; say(ART.srcJob ? "Starting…" : "Uploading…");
    try {
      var r = await fetch(RENDER() + url, { method: "POST", headers: { Authorization: "Bearer " + (await token()) }, body: fd });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      await waitJob(d.job_id, say);
      say(n + (ART.redo ? "\u2019s voice is updated." : " is saved."), "ok");
      $("asArtFile").value = ""; $("asArtName").value = ""; $("asArtStyle").value = ""; $("asArtConsent").checked = false;
      pickReset(); ART.redo = null; ART.srcJob = null;
      $("asArtNew").hidden = true; await loadVoices(); loadLibrary(d.job_id);
    } catch (er) { say(er.message || "Something went wrong.", "error"); }
    this.disabled = false;
  });
  // ---------- Vocals: Auto / Sing / Rap / Rap + sung hook
  var DL = { v: "" };
  var DL_HINT = { "": "Auto: the style and lyrics decide (a saved artist\u2019s default is used).",
    sing: "Sing: melodic, sung vocals only.",
    rap: "Rap: rapped only, even the hook. Tags every section so the model doesn\u2019t switch to singing.",
    mix: "Rap verses with a sung, melodic hook." };
  function setDl(v, quiet) {
    DL.v = v || "";
    Array.prototype.forEach.call(document.querySelectorAll(".as-dlsw [data-dl]"), function (b) { var on = b.getAttribute("data-dl") === DL.v; b.classList.toggle("is-on", on); b.setAttribute("aria-checked", on); });
    $("asDlHint").textContent = DL_HINT[DL.v]; fitPaint();
  }
  document.querySelector(".as-dlsw").addEventListener("click", function (e) { var b = e.target.closest("[data-dl]"); if (b) setDl(b.getAttribute("data-dl")); });
  document.querySelector(".as-dlsw").addEventListener("keydown", function (e) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    var bs = Array.prototype.slice.call(this.querySelectorAll("[data-dl]")), i = bs.findIndex(function (b) { return b.classList.contains("is-on"); });
    var n = bs[(i + (e.key === "ArrowRight" ? 1 : bs.length - 1)) % bs.length]; e.preventDefault(); setDl(n.getAttribute("data-dl")); n.focus();
  });
  setDl("");   // every visit starts on Auto; a saved artist's default still applies when you pick them

  // ---------- Prompt helpers: buttons under Style and Lyrics for each writer switched on in the profile
  var AIW = { s: null, undo: {} };
  var AIW_LBL = { local: "Local prompting activated", anthropic: "Prompt with Claude", openai: "Prompt with ChatGPT" };
  var AIW_IC = { local: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="6" width="18" height="11" rx="2"/><circle cx="9" cy="11.5" r="2.4"/><path d="M14 10h4M14 13h3M6 17v2M10 17v2M14 17v2"/></svg>',
    anthropic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l1.9 6.2 6.6.1-5.3 3.9 2 6.3-5.2-3.9-5.2 3.9 2-6.3L3.5 8.8l6.6-.1z"/></svg>',
    openai: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M7.5 12h9"/></svg>' };
  async function aiwLoad() {
    try {
      var r = await fetch(RENDER() + "/ai/settings", { headers: { Authorization: "Bearer " + (await token()) } });
      if (!r.ok) { AIW.s = {}; aiwPaint(); return; } AIW.s = await r.json(); aiwPaint();
    } catch (er) {}
  }
  function aiwOn() { var s = AIW.s || {}; return ["local", "anthropic", "openai"].filter(function (p) { return s[p] && s[p].on; }); }
  function aiwPaint() {
    var row = document.querySelector('.as-aiw[data-f="idea"]'), on = aiwOn();
    if (row.querySelector(".is-busy")) return;
    row.innerHTML = on.map(function (p) { return '<button type="button" class="as-aiw-b is-' + p + '" data-aiw="' + p + '" title="Write the Style and Lyrics with ' + (p === "local" ? AIW.s.local.model + " on the hub\u2019s GPU" : p === "openai" ? "ChatGPT" : "Claude") + '">' + AIW_IC[p] + "<span>" + AIW_LBL[p] + "</span></button>"; }).join("") +
      (on.length ? "" : '<a class="as-aiw-off" href="profile.html#prompt-helpers">Switch on a prompt helper in your profile</a>') +
      '<button type="button" class="as-aiw-undo" data-aiwundo="1" hidden>Undo</button><span class="as-aiw-st" aria-live="polite"></span>';
  }
  async function aiwCall(p, field, text, ctx) {
    var fd = new FormData(); fd.append("provider", p); fd.append("field", field); fd.append("text", text || ""); fd.append("context", JSON.stringify(ctx));
    fd.append("async", "1");          // start it, then check back: a big local writer can take minutes to load
    var tok = await token();
    var r = await fetch(RENDER() + "/ai/write", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd });
    var d = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
    if (d.job) {
      var t0 = Date.now();
      for (;;) {
        await new Promise(function (res) { setTimeout(res, 2000); });
        if (Date.now() - t0 > 600000) throw new Error("The writer took too long. Try again.");
        var q = await fetch(RENDER() + "/ai/write/" + d.job, { headers: { Authorization: "Bearer " + tok } }).catch(function () { return null; });
        if (!q) continue;
        var j2 = await q.json().catch(function () { return {}; });
        if (!q.ok) throw new Error(j2.detail || ("HTTP " + q.status));
        if (j2.status === "error") throw new Error(j2.error || "The writer stopped.");
        if (j2.status === "done") { d = j2; break; }
      }
    }
    if (field === "lyrics") d.text = String(d.text).replace(/\[\s*([^\]\n]*?)\s*\]/g, "[$1]").replace(/[ \t]+$/gm, "");
    return d;
  }
  document.addEventListener("click", async function (e) {
    var b = e.target.closest("[data-aiw]"), u = e.target.closest("[data-aiwundo]");
    var row = (b || u) && (b || u).closest(".as-aiw"); if (!row) return;
    var say = row.querySelector(".as-aiw-st"), sty = $("asPrompt"), lyr = $("asLyrics");
    if (u) { if (AIW.undo) { sty.value = AIW.undo.style; lyr.value = AIW.undo.lyrics; if (AIW.undo.title != null) { $("asTitle").value = AIW.undo.title; AIW.lastTitle = null; } AIW.undo = null; foldPaint(); } u.hidden = true; say.textContent = "Put back your Style and Lyrics."; return; }
    var idea = ($("asIdea").value || "").trim();
    if (!idea && !sty.value.trim() && !lyr.value.trim()) { say.className = "as-aiw-st is-error"; say.textContent = "Type your idea first."; $("asIdea").focus(); return; }
    var p = b.getAttribute("data-aiw"), art = (st.artists || []).filter(function (x) { return x.id === $("asArtist").value; })[0];
    var ctx = { model: musicPicked()[0], delivery: DL.v || (art && art.delivery) || "",
                seconds: LEN.auto ? Math.min(210, +$("asSeconds").max || 240) : +$("asSeconds").value,
                style: sty.value, lyrics: "", artist: art ? art.name : "", artist_style: art ? art.style || "" : "" };
    var t0 = Date.now(), before = { style: sty.value, lyrics: lyr.value }, last = AIW.last || {};
    var ownStyle = sty.value.trim() && sty.value !== last.style ? sty.value.trim() : "";
    var ownLyrics = lyr.value.trim() && lyr.value !== last.lyrics ? lyr.value.trim() : "";
    if (idea) ctx.style = ownStyle;
    Array.prototype.forEach.call(row.querySelectorAll("button"), function (x) { x.disabled = true; });
    b.classList.add("is-busy"); say.className = "as-aiw-st"; say.textContent = "Writing the style\u2026";
    try {
      var s = await aiwCall(p, "style", idea ? idea + (ownStyle ? "\nTheir own style notes: " + ownStyle : "") : sty.value, ctx);
      sty.value = s.text; ctx.style = s.text; foldPaint();
      say.textContent = "Writing the lyrics for about " + ctx.seconds + " seconds\u2026";
      var l = await aiwCall(p, "lyrics", idea ? "Song idea: " + idea + (ownLyrics ? "\nLines they already wrote (keep them):\n" + ownLyrics : "") : lyr.value, ctx);
      lyr.value = l.text; foldPaint(); AIW.last = { style: sty.value, lyrics: lyr.value };
      var tb = $("asTitle");
      if (l.title && (!tb.value.trim() || tb.value === AIW.lastTitle)) { before.title = tb.value; tb.value = l.title; AIW.lastTitle = l.title; }
      [sty, lyr].forEach(function (t) { t.dispatchEvent(new Event("input", { bubbles: true })); });
      AIW.undo = before; row.querySelector("[data-aiwundo]").hidden = false;
      say.textContent = "Style and Lyrics written by " + l.model + " in " + Math.round((Date.now() - t0) / 1000) + " s.";
    } catch (er) {
      say.className = "as-aiw-st is-error"; say.textContent = er.message || "The writer didn\u2019t answer.";
      if (sty.value !== before.style) { AIW.undo = before; row.querySelector("[data-aiwundo]").hidden = false; }
    }
    b.classList.remove("is-busy");
    Array.prototype.forEach.call(row.querySelectorAll("button"), function (x) { x.disabled = false; });
  });

  // ---------- Style and Lyrics fold into buttons on the Music tool
  var FOLD = {};
  try { FOLD = JSON.parse(localStorage.getItem("as.fold") || "{}"); } catch (er) {}
  function foldPaint() {
    var music = st.tool === "music"; setTimeout(fitPaint, 0);
    Array.prototype.forEach.call(document.querySelectorAll("[data-fold]"), function (btn) {
      var id = btn.getAttribute("data-fold"), f = btn.closest(".field"), ta = $(id), open = FOLD[id] === true;
      f.classList.toggle("is-foldable", music); f.classList.toggle("is-folded", music && !open);
      btn.setAttribute("aria-expanded", open);
      var v = (ta.value || "").replace(/\s+/g, " ").trim();
      btn.querySelector(".as-fold-pv").textContent = v ? v : (id === "asLyrics" ? "Empty: instrumental" : "Empty");
      btn.classList.toggle("is-empty", !v);
    });
  }
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-fold]"); if (!btn) return;
    var id = btn.getAttribute("data-fold"); FOLD[id] = !(FOLD[id] === true);
    try { localStorage.setItem("as.fold", JSON.stringify(FOLD)); } catch (er) {}
    foldPaint(); if (FOLD[id]) $(id).focus();
  });
  ["asPrompt", "asLyrics"].forEach(function (id) { $(id).addEventListener("input", function () { clearTimeout(FOLD._t); FOLD._t = setTimeout(function () { foldPaint(); fitPaint(); }, 300); }); });
  $("asArtist").addEventListener("change", function () { setTimeout(fitPaint, 0); });
  foldPaint();

  // ---------- New artist / Redo voice form, and the part picker
  var ART = { redo: null, srcJob: null };
  function openArtForm(o) {
    var f = $("asArtNew"), shelf = $("asArtists");
    ART.redo = o.redo || null; ART.srcJob = o.song ? o.song.id : null;
    pickReset();
    $("asArtFile").value = ""; var df = f.querySelector(".vs-drop-file"); if (df) df.textContent = "";
    f.querySelector(".vs-drop").hidden = !!ART.srcJob;
    $("asArtIsSong").closest("label").hidden = !!ART.srcJob;
    $("asArtConsent").closest("label").hidden = !!ART.srcJob;
    $("asArtName").hidden = !!ART.redo; $("asArtName").value = "";
    var mode = $("asArtMode");
    if (ART.redo) { mode.hidden = false; mode.textContent = "Redo " + ART.redo.name + "\u2019s voice: add the song again and pick the part where they sing or rap alone. Their name, picture and style stay."; }
    else if (o.song) { mode.hidden = false; mode.textContent = "Saving a voice from \u201c" + (((o.song.meta || {}).title || o.song.prompt || "this song").slice(0, 70)) + "\u201d. Pick the part where the singer you want sings alone."; }
    else mode.hidden = true;
    $("asArtSave").textContent = ART.redo ? "Update voice" : "Save artist";
    $("asArtSt").textContent = "";
    if (shelf && !shelf.classList.contains("is-open")) shelf.querySelector(".as-orb").click();
    f.hidden = false;
    if (o.song) {
      pickLoad(fetch(absUrl(o.song.result_url)).then(function (r) { if (!r.ok) throw new Error("couldn't load the song"); return r.arrayBuffer(); }), absUrl(o.song.result_url));
      $("asArtName").focus();
    }
    f.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  $("asArtFile").addEventListener("change", function () {
    var file = this.files[0]; if (!file) return;
    pickLoad(file.arrayBuffer(), URL.createObjectURL(file));
  });

  var PK = { buf: null, dur: 0, ranges: [], audio: null, peaks: null, drag: null, hear: null, raf: 0 };
  function pickReset() {
    if (PK.audio) { PK.audio.pause(); if (/^blob:/.test(PK.audio.src)) URL.revokeObjectURL(PK.audio.src); }
    PK = { buf: null, dur: 0, ranges: [], audio: null, peaks: null, drag: null, hear: null, raf: 0 };
    $("asPick").hidden = true; $("asPickParts").innerHTML = ""; $("asPickSum").textContent = "";
  }
  async function pickLoad(abP, src) {
    pickReset();
    $("asPick").hidden = false; $("asPickLoad").hidden = false; $("asPickLoad").textContent = "Reading the song…";
    try {
      var ab = await abP, ac = new (window.AudioContext || window.webkitAudioContext)();
      PK.buf = await ac.decodeAudioData(ab); ac.close && ac.close();
      PK.dur = PK.buf.duration; PK.peaks = null;
      PK.audio = new Audio(src); PK.audio.preload = "auto";
      PK.audio.addEventListener("play", pickUi); PK.audio.addEventListener("pause", pickUi); PK.audio.addEventListener("ended", pickUi);
      $("asPickLoad").hidden = true; pickDraw(); pickUi();
    } catch (er) {
      $("asPickLoad").textContent = "Couldn\u2019t read this file in the browser, so the hub will pick the part for you.";
    }
  }
  function pickTotal() { return PK.ranges.reduce(function (s, r) { return s + (r[1] - r[0]); }, 0); }
  function pickX(t, w) { return t / (PK.dur || 1) * w; }
  function pickT(clientX) { var r = $("asPickCv").getBoundingClientRect(); return Math.max(0, Math.min(PK.dur, (clientX - r.left) / r.width * PK.dur)); }
  function pickDraw() {
    var cv = $("asPickCv"); if (!PK.buf || !cv.isConnected) return;
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); PK.peaks = null; }
    var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    if (!PK.peaks) {
      var ch = PK.buf.getChannelData(0), ch2 = PK.buf.numberOfChannels > 1 ? PK.buf.getChannelData(1) : null, n = Math.floor(w), step = Math.floor(ch.length / n) || 1, pk = new Float32Array(n);
      for (var i = 0; i < n; i++) { var m = 0, s0 = i * step; for (var k = 0; k < step; k += 4) { var v = Math.abs(ch[s0 + k] || 0); if (ch2) v = (v + Math.abs(ch2[s0 + k] || 0)) / 2; if (v > m) m = v; } pk[i] = m; }
      var mx = 0; for (i = 0; i < n; i++) if (pk[i] > mx) mx = pk[i]; for (i = 0; i < n; i++) pk[i] = pk[i] / (mx || 1);
      PK.peaks = pk;
    }
    var mid = h / 2, inR = function (x) { var t = x / w * PK.dur; return PK.ranges.some(function (r) { return t >= r[0] && t <= r[1]; }); };
    PK.ranges.forEach(function (r) {
      var a = pickX(r[0], w), b = pickX(r[1], w);
      g.fillStyle = "rgba(16,185,129,.18)"; g.fillRect(a, 0, b - a, h);
      g.fillStyle = "rgba(110,231,183,.95)"; g.fillRect(a - 1, 0, 2, h); g.fillRect(b - 1, 0, 2, h);
      g.fillRect(a - 4, mid - 9, 8, 18); g.fillRect(b - 4, mid - 9, 8, 18);
    });
    for (var x = 0; x < PK.peaks.length; x += 2) {
      var y = Math.max(1, PK.peaks[x] * (h / 2 - 4));
      g.fillStyle = inR(x) ? "#6ee7b7" : "rgba(255,255,255,.38)";
      g.fillRect(x, mid - y, 1.4, y * 2);
    }
  }
  function pickUi() {
    var a = PK.audio, playing = a && !a.paused;
    $("asPick").classList.toggle("is-playing", !!playing);
    $("asPickPlay").setAttribute("aria-label", playing ? "Pause" : "Play the song");
    $("asPickT").textContent = fmt(a ? a.currentTime : 0) + " / " + fmt(PK.dur);
    $("asPickLine").style.left = (a && PK.dur ? a.currentTime / PK.dur * 100 : 0) + "%";
    var tot = pickTotal();
    $("asPickSum").textContent = PK.ranges.length ? tot.toFixed(1) + " s picked" + (tot < 8 ? " \u2014 pick at least 8 s" : tot > 25 ? " \u2014 the best 25 s will be used" : " \u2014 good") : "Nothing picked yet";
    $("asPickSum").className = PK.ranges.length && tot < 8 ? "is-warn" : "";
    $("asPickHear").disabled = !PK.ranges.length; $("asPickClear").disabled = !PK.ranges.length;
    $("asPickParts").innerHTML = PK.ranges.map(function (r, i) {
      return '<span class="as-pick-part"><button type="button" data-pkplay="' + i + '" aria-label="Play part ' + (i + 1) + '">' + fmt(r[0]) + "\u2013" + fmt(r[1]) + " \u00b7 " + (r[1] - r[0]).toFixed(1) + ' s</button><button type="button" data-pkdel="' + i + '" aria-label="Remove part ' + (i + 1) + '">\u00d7</button></span>';
    }).join("");
    if (playing && !PK.raf) PK.raf = requestAnimationFrame(function loop() {
      PK.raf = 0; if (!PK.audio || PK.audio.paused) return;
      if (PK.hear) {   // playing the picked parts back to back
        var r = PK.ranges[PK.hear.i];
        if (!r) { PK.audio.pause(); PK.hear = null; }
        else if (PK.audio.currentTime >= r[1] && PK.hear.one) { PK.audio.pause(); PK.hear = null; }
        else if (PK.audio.currentTime >= r[1]) { PK.hear.i++; var nx = PK.ranges[PK.hear.i]; if (nx) PK.audio.currentTime = nx[0]; else { PK.audio.pause(); PK.hear = null; } }
      }
      pickUi();
    });
  }
  function pickPlayFrom(t, hear) {
    if (!PK.audio) return; PK.hear = hear || null;
    PK.audio.currentTime = t; PK.audio.play();
    Array.prototype.forEach.call(document.querySelectorAll(".as-pl audio"), function (x) { x.pause(); });
  }
  $("asPickPlay").addEventListener("click", function () { if (!PK.audio) return; if (PK.audio.paused) { PK.hear = null; PK.audio.play(); } else PK.audio.pause(); });
  $("asPickHear").addEventListener("click", function () { if (PK.ranges.length) pickPlayFrom(PK.ranges[0][0], { i: 0 }); });
  $("asPickClear").addEventListener("click", function () { PK.ranges = []; pickDraw(); pickUi(); });
  $("asPickParts").addEventListener("click", function (e) {
    var p = e.target.closest("[data-pkplay]"), d = e.target.closest("[data-pkdel]");
    if (p) { var i = +p.getAttribute("data-pkplay"); pickPlayFrom(PK.ranges[i][0], { i: i, one: true }); }
    if (d) { PK.ranges.splice(+d.getAttribute("data-pkdel"), 1); pickDraw(); pickUi(); }
  });
  var cvEl = $("asPickCv");
  cvEl.addEventListener("pointerdown", function (e) {
    if (!PK.buf) return;
    var w = cvEl.clientWidth, t = pickT(e.clientX), px = PK.dur / w * 7, hit = null;
    PK.ranges.forEach(function (r, i) { if (Math.abs(t - r[0]) < px) hit = { i: i, edge: 0 }; else if (Math.abs(t - r[1]) < px) hit = { i: i, edge: 1 }; });
    if (!hit) PK.ranges.forEach(function (r, i) { if (t > r[0] && t < r[1]) hit = { i: i, move: true, off: t - r[0], len: r[1] - r[0] }; });
    if (!hit) {
      if (PK.ranges.length >= 4) { PK.drag = { seekOnly: true, t0: t, x0: e.clientX }; }
      else { PK.ranges.push([t, t]); hit = { i: PK.ranges.length - 1, edge: 1, fresh: true }; }
    }
    if (hit) PK.drag = Object.assign(hit, { t0: t, x0: e.clientX });
    cvEl.setPointerCapture(e.pointerId);
  });
  cvEl.addEventListener("pointermove", function (e) {
    var D = PK.drag; if (!PK.buf) return;
    var w = cvEl.clientWidth, t = pickT(e.clientX), px = PK.dur / w * 7;
    if (!D) { var near = PK.ranges.some(function (r) { return Math.abs(t - r[0]) < px || Math.abs(t - r[1]) < px; }); cvEl.style.cursor = near ? "ew-resize" : PK.ranges.some(function (r) { return t > r[0] && t < r[1]; }) ? "grab" : "crosshair"; return; }
    if (D.seekOnly) return;
    var r = PK.ranges[D.i];
    if (D.move) { var a = Math.max(0, Math.min(PK.dur - D.len, t - D.off)); r[0] = a; r[1] = a + D.len; }
    else { r[D.edge] = t; if (r[0] > r[1]) { r.reverse(); D.edge = 1 - D.edge; } }
    pickDraw(); pickUi();
  });
  cvEl.addEventListener("pointerup", function (e) {
    var D = PK.drag; PK.drag = null; if (!D) return;
    var moved = Math.abs(e.clientX - D.x0) > 3;
    if (!moved) {   // a click: drop a part that was only just started, then jump there
      if (D.fresh) PK.ranges.splice(D.i, 1);
      pickPlayFrom(D.t0);
    } else if (!D.seekOnly) {
      var r = PK.ranges[D.i]; if (r && r[1] - r[0] < 1) PK.ranges.splice(D.i, 1);
      // merge parts that now overlap
      PK.ranges.sort(function (a, b) { return a[0] - b[0]; });
      for (var i = PK.ranges.length - 1; i > 0; i--) if (PK.ranges[i][0] <= PK.ranges[i - 1][1]) { PK.ranges[i - 1][1] = Math.max(PK.ranges[i - 1][1], PK.ranges[i][1]); PK.ranges.splice(i, 1); }
    }
    pickDraw(); pickUi();
  });
  window.addEventListener("resize", function () { if (PK.buf && !$("asPick").hidden) { PK.peaks = null; pickDraw(); } });

  async function saveArtistFrom(row, art) {
    var stEl = art.querySelector(".as-art-st"), say = function (t, k) { stEl.textContent = t || ""; stEl.className = "as-mk-st as-art-st" + (k ? " is-" + k : ""); };
    var n = window.prompt("Name this artist. You'll pick them by this name under \u201cSung by\u201d.", "");
    if (!n || !n.trim()) return;
    var fd = new FormData(); fd.append("job_id", row.id); fd.append("name", n.trim());
    var b = art.querySelector("[data-art]"); b.disabled = true; say("Pulling the voice out…");
    try {
      var r = await fetch(RENDER() + "/artists/from-job", { method: "POST", headers: { Authorization: "Bearer " + (await token()) }, body: fd });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      await waitJob(d.job_id, say);
      say(n.trim() + " is saved as an artist.", "ok"); await loadVoices();
    } catch (er) { say(er.message || "Something went wrong.", "error"); }
    b.disabled = false;
  }

  function savedChanged() {
    var picked = !!$("asSaved").value;
    $("asVoBox").hidden = !picked;
    $("asCloneField").style.opacity = picked ? "0.45" : "";
    $("asRef").disabled = picked;
    syncSaveBox();
  }
  function syncSaveBox() {
    var canSave = VO && st.user && st.vcfg && (st.admin || (st.vcfg.enabled !== false && st.vcfg.members !== false));
    $("asSaveBox").hidden = !(canSave && $("asRef").files[0] && !$("asSaved").value);
  }
  $("asSaved").addEventListener("change", savedChanged);
  $("asRef").addEventListener("change", function () {
    syncSaveBox();
    var f = this.files[0]; if (f && !$("asSaveName").value) $("asSaveName").value = ($("asTitle").value || "").trim();
  });
  $("asVList").addEventListener("click", async function (e) {
    var card = e.target.closest("[data-vid]"); if (!card) return;
    var v = st.voices.filter(function (x) { return x.id === card.getAttribute("data-vid"); })[0]; if (!v) return;
    if (e.target.closest("[data-vuse]")) {
      st.tool = "voice"; if (st.model.voice === "kokoro") st.model.voice = "chatterbox"; paint();
      $("asSaved").value = v.id; savedChanged(); $("asPrompt").focus(); window.scrollTo({ top: 0, behavior: "smooth" });
      status("Using " + v.name + "'s voice. Type the script and hit Generate voice.");
    }
    if (e.target.closest("[data-vren]")) {
      var n = window.prompt("New name for this voice. Name it the same as a character to give that character this voice.", v.name);
      if (!n || !n.trim()) return;
      try { await VO.rename(client, v.id, n); loadVoices(v.id); } catch (er) { status(er.message, "error"); }
    }
    if (e.target.closest("[data-vdel]")) {
      if (!window.confirm("Delete the saved voice " + v.name + "? Audio you already made with it stays.")) return;
      try { await VO.remove(client, v.id); loadVoices(); } catch (er) { status(er.message, "error"); }
    }
  });

  // ---------- generate
  $("asGo").addEventListener("click", async function () {
    var t = st.tool, m = st.model[t];
    var p = ($("asPrompt").value || "").trim();
    if (t === "music") return makeSongs(p);
    var svo = t === "voice" && m !== "kokoro" && VO ? st.voices.filter(function (x) { return x.id === $("asSaved").value; })[0] : null;
    if (svo) return voiceOver(svo, p);
    if (t !== "stems" && !p) { status(t === "voice" ? "Type what the voice should say." : "Describe what you want to hear.", "error"); $("asPrompt").focus(); return; }
    if (st.ready && ((t === "voice" && !st.ready.voice) || (t === "stems" && !st.ready.stems))) { status("This tool is still being installed on the render PC. Try again in a few minutes.", "error"); return; }
    var fd = new FormData();
    fd.append("tool", t); fd.append("model", m); fd.append("prompt", p); fd.append("title", ($("asTitle").value || "").trim());
    if (t === "music") { fd.append("lyrics", $("asLyrics").value || ""); fd.append("seconds", $("asSeconds").value); if ($("asMusicalOn").checked) { fd.append("musical", "1"); fd.append("bpm", $("asBpm").value); fd.append("keyscale", $("asKey").value); fd.append("timesig", $("asTime").value); } else fd.append("musical", "0"); fd.append("language", $("asLang").value);
      if (DL.v) fd.append("delivery", DL.v);
      if (m === "ace15" && $("asStyle").value) { fd.append("style", $("asStyle").value); fd.append("style_scale", $("asStyleStr").value); }
      if ($("asArtist").value) {
        if (!($("asLyrics").value || "").trim()) { status("Add lyrics: an artist can only sing a song that has words.", "error"); $("asLyrics").focus(); return; }
        fd.append("artist", $("asArtist").value);
      } }
    if (t === "sfx") { fd.append("seconds", $("asSeconds").value); fd.append("negative", $("asNegative").value || ""); }
    if (t === "voice") {
      fd.append("voice", $("asVoice").value); fd.append("speed", $("asSpeed").value); fd.append("exaggeration", $("asEmo").value); fd.append("language", $("asVLang").value);
      var ref = $("asRef").files[0];
      var sv = m !== "kokoro" && VO ? st.voices.filter(function (x) { return x.id === $("asSaved").value; })[0] : null;
      if (sv) {
        try { fd.append("file", await VO.sampleFile(sv)); } catch (er) { status(er.message, "error"); return; }
        if (!fd.get("title")) fd.set("title", sv.name + " · " + p.slice(0, 40));
      } else if (ref && m !== "kokoro") {
        if (ref.size > MAX_UP) { status("The voice sample is too big.", "error"); return; }
        fd.append("file", ref);
        if (!$("asSaveBox").hidden && $("asSaveOn").checked) {
          status("Saving the voice to your account…");
          try {
            var saved = await VO.save(client, st.user, { name: $("asSaveName").value, file: ref, consent: $("asSaveConsent").checked, model: m, language: $("asVLang").value });
            $("asSaveOn").checked = false; $("asRef").value = ""; await loadVoices(saved && saved.id);
          } catch (er) { status(er.message, "error"); return; }
        }
      }
    }
    if (t === "stems") {
      var song = $("asSong").files[0];
      if (!song) { status("Add a song to split.", "error"); return; }
      if (song.size > MAX_UP) { status("Songs must be under 200 MB.", "error"); return; }
      fd.append("file", song);
    }
    var tok = await token();
    if (!tok) { status("Your session expired. Please log in again.", "error"); return; }
    $("asGo").disabled = true; status(t === "stems" ? "Uploading your song…" : "Sending to the GPU…"); progress(2, "Starting…");
    try {
      var r = await fetch(RENDER() + "/audio-jobs", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd });
      var d = await r.json().catch(function () { return {}; });
      if (r.status === 423 || r.status === 403) throw new Error("The GPU is reserved for another user right now.");
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      st.job = d.job_id; st.fails = 0;
      $("asCancel").style.display = ""; $("asCancel").disabled = false;
      status({ music: fd.get("artist") ? "Making your song, then " + ($("asArtist").selectedOptions[0] || {}).textContent + " sings it…" : "Making your song…", sfx: "Making your sound…", voice: "Recording the voice…", stems: "Splitting the song…" }[t]);
      poll();
    } catch (e) {
      status(e.message && e.message.indexOf("HTTP") !== 0 ? e.message : "Couldn’t reach the render PC. It may be offline.", "error");
      done();
    }
  });
  // ---------- songs: one job per picked model; each shows up on the right at once as a live card
  function musicForm(m, p) {
    var fd = new FormData();
    fd.append("tool", "music"); fd.append("model", m); fd.append("prompt", p); fd.append("title", ($("asTitle").value || "").trim());
    fd.append("lyrics", $("asLyrics").value || ""); fd.append("seconds", Math.min(+$("asSeconds").value, ((CAT.music[m] || {}).max_seconds || 240)));
    if ($("asMusicalOn").checked) { fd.append("musical", "1"); fd.append("bpm", $("asBpm").value); fd.append("keyscale", $("asKey").value); fd.append("timesig", $("asTime").value); } else fd.append("musical", "0");
    fd.append("language", $("asLang").value);
    if ($("asOptOn").checked) fd.append("optimize", "1");
    if (DL.v) fd.append("delivery", DL.v);
    if (m === "ace15" && $("asStyle").value) { fd.append("style", $("asStyle").value); fd.append("style_scale", $("asStyleStr").value); }
    if ($("asArtist").value) fd.append("artist", $("asArtist").value);
    return fd;
  }
  async function makeSongs(p) {
    if (!p) { status("Describe what you want to hear.", "error"); $("asPrompt").focus(); return; }
    if ($("asArtist").value && !($("asLyrics").value || "").trim()) { status("Add lyrics: an artist can only sing a song that has words.", "error"); $("asLyrics").focus(); return; }
    var tok = await token();
    if (!tok) { status("Your session expired. Please log in again.", "error"); return; }
    var models = musicPicked(), started = 0, title = ($("asTitle").value || "").trim() || p.slice(0, 60);
    $("asGo").disabled = true; status(models.length > 1 ? "Sending " + models.length + " songs to the GPU…" : "Sending to the GPU…");
    for (var i = 0; i < models.length; i++) {
      var m = models[i];
      try {
        var r = await fetch(RENDER() + "/audio-jobs", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: musicForm(m, p) });
        var d = await r.json().catch(function () { return {}; });
        if (r.status === 423 || r.status === 403) throw new Error("The GPU is reserved for another user right now.");
        if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
        st.pend[d.job_id] = { model: m, title: title, t: Date.now() - i * 10, stage: "Waiting for the GPU…", progress: 0 };   // first picked model on top
        started++;
      } catch (e) {
        status((CAT.music[m] || {}).label + ": " + (e.message && e.message.indexOf("HTTP") !== 0 ? e.message : "couldn’t reach the render PC."), "error");
      }
    }
    savePend(); paintPend(); pollPend();
    $("asGo").disabled = false;
    if (started) {
      status(started > 1 ? started + " songs started. They're made one after another; watch them on the right." : "Song started. Watch it on the right.", "success");
      var hd = $("asList").previousElementSibling || $("asList");
      hd.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
  }
  function savePend() { try { localStorage.setItem("as.pend", JSON.stringify(st.pend)); } catch (e) {} }
  try { st.pend = JSON.parse(localStorage.getItem("as.pend") || "{}") || {}; } catch (e) { st.pend = {}; }
  Object.keys(st.pend).forEach(function (id) { if (Date.now() - (st.pend[id].t || 0) > 6 * 3600e3) delete st.pend[id]; });
  // Generating cover: a slow aurora, different on every card (seeded from the job id so updates don't restart it).
  function aurora(id) {
    var h = 0; for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    function r(n) { h = (h * 1103515245 + 12345) >>> 0; return (h % 1000) / 1000 * n; }
    var hues = [150 + r(30), 175 + r(40), 265 + r(50)], s = "";
    for (var k = 0; k < 3; k++) s += '<i style="--h:' + Math.round(hues[k]) + ";--d:" + (-r(18)).toFixed(1) + "s;--t:" + (14 + r(10)).toFixed(1) + "s;--y:" + Math.round(8 + r(34)) + '%"></i>';
    return '<span class="as-aur" aria-hidden="true">' + s + '<b></b></span>';
  }
  function pendCard(id) {
    var x = st.pend[id], err = x.status === "error";
    return '<article class="as-item has-cov as-pending' + (err ? " is-failed" : "") + '"' + mcStyle(x.model) + ' data-pid="' + esc(id) + '">' +
      '<div class="as-cov as-cov-live">' + (err ? '<span class="as-cov-x" aria-hidden="true">!</span>' : aurora(String(id))) + "</div>" +
      '<div class="as-item-head"><span class="as-tag">Song</span><span class="as-tl"><strong class="as-title">' + esc(x.title) + "</strong></span><small>" +
      '<i class="as-dot" aria-hidden="true"></i><span class="as-mname">' + esc(MODEL_NAMES[x.model] || (CAT.music[x.model] || {}).label || x.model) + "</span> · " +
      (err ? "Failed: " + esc(x.error || "unknown error") : esc(x.stage || "Working…") + (x.progress ? " · " + Math.round(x.progress) + "%" : "")) + "</small></div>" +
      (err ? "" : '<div class="as-pbar' + (x.progress ? "" : " is-wait") + '"><span style="width:' + Math.max(3, Math.min(100, x.progress || 0)) + '%"></span></div>') +
      '<div class="as-acts"><button type="button" class="btn btn-secondary btn-sm" data-pcancel="1">' + (err ? "Dismiss" : "Cancel") + "</button></div></article>";
  }
  function paintPend() {
    var list = $("asList"); if (!list) return;
    Array.prototype.forEach.call(list.querySelectorAll(".as-pending"), function (el) { if (!st.pend[el.getAttribute("data-pid")]) el.remove(); });
    var ids = Object.keys(st.pend).sort(function (a, b) { return st.pend[b].t - st.pend[a].t; });
    if (ids.length) { var em = list.querySelector(".as-empty"); if (em) em.remove(); }
    ids.slice().reverse().forEach(function (id) {
      var html = pendCard(id), el = list.querySelector('[data-pid="' + id + '"]');
      if (el) {   // update in place so the bars keep moving
        var tmp = document.createElement("div"); tmp.innerHTML = html; var nu = tmp.firstChild;
        el.className = nu.className; el.querySelector(".as-item-head small").innerHTML = nu.querySelector(".as-item-head small").innerHTML;
        var pb = el.querySelector(".as-pbar span"), npb = nu.querySelector(".as-pbar span");
        if (pb && npb) { pb.style.width = npb.style.width; pb.parentNode.className = npb.parentNode.className; } else if (!npb && pb) { el.innerHTML = nu.innerHTML; }
      } else list.insertAdjacentHTML("afterbegin", html);
    });
  }
  function pollPend() {
    clearTimeout(st.ptimer);
    if (!Object.keys(st.pend).some(function (id) { return st.pend[id].status !== "error"; })) return;
    st.ptimer = setTimeout(async function () {
      var tok = await token(), finished = null;
      await Promise.all(Object.keys(st.pend).map(async function (id) {
        var x = st.pend[id]; if (x.status === "error") return;
        try {
          var r = await fetch(RENDER() + "/jobs/" + id, { headers: { Authorization: "Bearer " + tok } });
          if (r.status === 404) { x.status = "error"; x.error = "the render PC restarted and lost it. Try again."; return; }
          var j = await r.json();
          if (j.status === "done") { delete st.pend[id]; finished = id; return; }
          if (j.status === "error") { x.status = "error"; x.error = j.error || "unknown error"; return; }
          if (j.status === "cancelled") { delete st.pend[id]; return; }
          x.stage = j.status === "queued" ? (j.queue_ahead ? "Waiting for the GPU · " + j.queue_ahead + " ahead" : "Up next") : (j.stage || "Working…");
          x.progress = j.status === "queued" ? 0 : (j.progress || 0);
        } catch (e) {}
      }));
      savePend();
      if (finished) await loadLibrary(finished); else paintPend();
      pollPend();
    }, 2500);
  }
  $("asList").addEventListener("click", async function (e) {
    var b = e.target.closest("[data-pcancel]"); if (!b) return;
    var id = b.closest("[data-pid]").getAttribute("data-pid"), x = st.pend[id]; if (!x) return;
    if (x.status !== "error") { b.disabled = true; try { await fetch(RENDER() + "/jobs/" + id + "/cancel", { method: "POST", headers: { Authorization: "Bearer " + (await token()) } }); } catch (er) {} }
    delete st.pend[id]; savePend(); paintPend();
  });
  function poll() {
    clearTimeout(st.timer);
    st.timer = setTimeout(async function () {
      try {
        var r = await fetch(RENDER() + "/jobs/" + st.job, { headers: { Authorization: "Bearer " + (await token()) } });
        if (r.status === 404) { status("The render PC restarted and this job was lost. Please try again.", "error"); return done(); }
        var j = await r.json(); st.fails = 0;
        if (j.status === "done") { status("Done.", "success"); done(); loadLibrary(st.job); return; }
        if (j.status === "error") { status("It failed: " + (j.error || "unknown error"), "error"); return done(); }
        if (j.status === "cancelled") { status("Cancelled.", "error"); return done(); }
        progress(Math.max(3, Math.min(99, j.progress || 0)), (j.stage || "Working…") + (j.elapsed_seconds ? " · " + fmt(j.elapsed_seconds) : ""));
        poll();
      } catch (e) { if (++st.fails > 6) { status("Lost connection. Your audio may still finish; it will show in Your audio.", "error"); return done(); } poll(); }
    }, 2500);
  }
  function progress(p, l) { $("asProgress").style.display = ""; $("asProgressFill").style.width = p + "%"; $("asProgressLabel").textContent = l || ""; }
  function done() { clearTimeout(st.timer); $("asGo").disabled = false; $("asCancel").style.display = "none"; $("asProgress").style.display = "none"; }
  $("asCancel").addEventListener("click", async function () {
    if (!st.job) return; this.disabled = true;
    try { await fetch(RENDER() + "/jobs/" + st.job + "/cancel", { method: "POST", headers: { Authorization: "Bearer " + (await token()) } }); status("Cancelling…"); } catch (e) {}
  });


  // ---------- Voice Over pipeline (saved voice): pronunciation fixes, per-line retakes, voice profile, HD, mastered WAV
  async function voiceOver(v, p) {
    var src = $("asVoSrc").files[0];
    if (!p && !src) { status("Type the script, or add a recording to re-voice.", "error"); $("asPrompt").focus(); return; }
    var tok = await token(); if (!tok) { status("Your session expired. Please log in again.", "error"); return; }
    var fd = new FormData();
    fd.append("voice", v.id); fd.append("script", p); fd.append("mode", src ? "redub" : "script");
    fd.append("hd", $("asVoHd").checked ? "1" : "0"); fd.append("title", ($("asTitle").value || "").trim() || (v.name + " · " + (p || "re-voice").slice(0, 40)));
    if (src) { if (src.size > MAX_UP) { status("The recording is too big.", "error"); return; } fd.append("source", src); }
    $("asGo").disabled = true; status("Sending to the GPU…"); progress(2, "Starting…");
    try {
      var r = await fetch(RENDER() + "/voice-over-jobs", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd });
      var d = await r.json().catch(function () { return {}; });
      if (r.status === 423 || r.status === 403) throw new Error("The GPU is reserved for another user right now.");
      if (!r.ok) throw new Error(d.detail || ("HTTP " + r.status));
      st.job = d.job_id; st.fails = 0;
      $("asCancel").style.display = ""; $("asCancel").disabled = false;
      status("Recording " + v.name + "… each sentence is checked and retaken if needed.");
      poll();
    } catch (e) { status(e.message && e.message.indexOf("HTTP") !== 0 ? e.message : "Couldn’t reach the render PC. It may be offline.", "error"); done(); }
  }

  // ---------- pronunciations
  var PR_PER = 10; st.prPage = 0; st.prRows = [];
  async function loadPron() {
    if (!st.user) return;
    var r = await client.from("voice_pronunciations").select("id,phrase,say_as,voice_id").eq("user_id", st.user.id).order("phrase");
    st.prRows = r.data || []; paintPron();
  }
  function paintPron() {
    var rows = st.prRows, names = {}, pages = Math.max(1, Math.ceil(rows.length / PR_PER));
    st.voices.forEach(function (v) { names[v.id] = v.name; });
    st.prPage = Math.min(st.prPage, pages - 1);
    $("asPrCount").textContent = rows.length ? rows.length + (rows.length === 1 ? " fix" : " fixes") : "None yet";
    $("asPrList").innerHTML = rows.length ? rows.slice(st.prPage * PR_PER, st.prPage * PR_PER + PR_PER).map(function (x) {
      return '<div class="as-pron-row" data-id="' + esc(x.id) + '"><strong>' + esc(x.phrase) + '</strong><span>&rarr; said like &ldquo;' + esc(x.say_as) + '&rdquo;</span><small>' + esc(x.voice_id ? (names[x.voice_id] || "one voice") : "All voices") + '</small><button type="button" class="btn btn-secondary btn-sm" data-prdel="1">Remove</button></div>';
    }).join("") : '<p class="as-empty">No fixes yet. If a voice says a name wrong, add how to spell it here.</p>';
    var pg = $("asPrPager");
    if (pages < 2) { pg.innerHTML = ""; return; }
    var cur = st.prPage, nums = [];
    for (var i = 0; i < pages; i++) if (pages <= 7 || i === 0 || i === pages - 1 || Math.abs(i - cur) <= 1) nums.push(i); else if (nums[nums.length - 1] !== "…") nums.push("…");
    pg.innerHTML = '<button type="button" data-prp="' + (cur - 1) + '"' + (cur ? "" : " disabled") + ' aria-label="Previous page">‹</button>' +
      nums.map(function (x) { return x === "…" ? '<span aria-hidden="true">…</span>' : '<button type="button" data-prp="' + x + '" class="' + (x === cur ? "is-on" : "") + '"' + (x === cur ? ' aria-current="page"' : "") + ">" + (x + 1) + "</button>"; }).join("") +
      '<button type="button" data-prp="' + (cur + 1) + '"' + (cur < pages - 1 ? "" : " disabled") + ' aria-label="Next page">›</button>' +
      '<small>' + (cur * PR_PER + 1) + "–" + Math.min(rows.length, cur * PR_PER + PR_PER) + " of " + rows.length + "</small>";
  }
  $("asPrPager").addEventListener("click", function (e) { var b = e.target.closest("[data-prp]"); if (!b || b.disabled) return; st.prPage = +b.getAttribute("data-prp"); paintPron(); });
  $("asPrBar").addEventListener("click", function () {
    var open = this.getAttribute("aria-expanded") !== "true";
    this.setAttribute("aria-expanded", open); $("asPrBody").hidden = !open; $("asPron").classList.toggle("is-open", open);
  });
  $("asPrAdd").addEventListener("click", async function () {
    var ph = ($("asPrPhrase").value || "").trim(), sa = ($("asPrSay").value || "").trim();
    if (!ph || !sa) { status("Fill in both: the word as written, and how it should sound.", "error"); return; }
    var row = { user_id: st.user.id, phrase: ph, say_as: sa, voice_id: $("asPrVoice").value || null };
    var r = await client.from("voice_pronunciations").insert(row);
    if (r.error) { status(r.error.message, "error"); return; }
    $("asPrPhrase").value = ""; $("asPrSay").value = ""; status("Saved: " + ph + " → " + sa, "success"); loadPron();
  });
  $("asPrList").addEventListener("click", async function (e) {
    var b = e.target.closest("[data-prdel]"); if (!b) return;
    var id = b.closest("[data-id]").getAttribute("data-id");
    await client.from("voice_pronunciations").delete().eq("id", id); loadPron();
  });

  // ---------- library
  var LABEL = { audio_music: "Song", audio_sfx: "Sound FX", audio_voice: "Voice", audio_voiceover: "Voice Over", audio_stems: "Stems", audio_artist: "Artist" };
  var MODEL_NAMES = { voice_pipeline: "Voice Over (HD)", ace15: "ACE-Step 1.5", minimax3: "MiniMax Music 3", aceflash: "ACE Music V1 Flash", stable_audio_open: "Stable Audio Open", chatterbox_turbo: "Chatterbox Turbo", chatterbox: "Chatterbox", chatterbox_mtl: "Chatterbox Multilingual", kokoro: "Kokoro", vocals: "RoFormer", "4stem": "Demucs 4-stem", "6stem": "Demucs 6-stem", seedvc: "Seed-VC" };
  document.querySelector(".as-filter").addEventListener("click", function (e) {
    var b = e.target.closest("[data-f]"); if (!b) return; st.filter = b.getAttribute("data-f");
    Array.prototype.forEach.call(this.querySelectorAll("[data-f]"), function (x) { x.classList.toggle("is-on", x === b); });
    loadLibrary();
  });
  // ---------- Copy buttons in the Style and Lyrics boxes
  document.addEventListener("click", async function (e) {
    var b = e.target.closest("[data-copy]"); if (!b) return;
    var ta = $(b.getAttribute("data-copy")), txt = ta ? ta.value : "", lab = b.querySelector("span");
    if (!txt.trim()) { lab.textContent = "Empty"; setTimeout(function () { lab.textContent = "Copy"; }, 1200); return; }
    var ok = false;
    try { await navigator.clipboard.writeText(txt); ok = true; } catch (er) {
      try { ta.focus(); ta.select(); ok = document.execCommand("copy"); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (er2) {}
    }
    lab.textContent = ok ? "Copied" : "Press Ctrl+C"; b.classList.toggle("is-done", ok);
    setTimeout(function () { lab.textContent = "Copy"; b.classList.remove("is-done"); }, 1500);
  });

  var PLAY_IC = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>';
  // Download menu: the full song (MP3 + WAV masters), and once it's split, the acapella and instrumental too
  var DL_Q = { wav: [["48", "24-bit · 48 kHz"], ["44", "16-bit · 44.1 kHz"]], mp3: [["320", "320 kbps"], ["192", "192 kbps"]] };
  var STEM_NAMES = { vocals: "Acapella", instrumental: "Instrumental", no_vocals: "Instrumental", drums: "Drums", bass: "Bass", other: "Other", guitar: "Guitar", piano: "Piano" };
  function stemParts(m) {
    var ks = Object.keys(m.stems || {}), order = ["vocals", "instrumental", "no_vocals", "drums", "bass", "guitar", "piano", "other"];
    ks.sort(function (a, b) { return (order.indexOf(a) + 99) % 108 - (order.indexOf(b) + 99) % 108; });
    return ks.map(function (k) { return [k, STEM_NAMES[k] || k.replace(/_/g, " ")]; });
  }
  function dlRows(id, fmt, split, parts) {
    parts = parts || [["full", "Full song"]].concat(split ? [["vocals", "Acapella"], ["instrumental", "Instrumental"]] : []);
    return parts.map(function (p) {
      return '<div class="as-dlm-row"><span>' + p[1] + "</span>" + DL_Q[fmt].map(function (q) {
        return '<a class="as-dlm-q" href="' + esc(RENDER() + "/download/" + id + "/" + p[0] + "?fmt=" + fmt + "&q=" + q[0]) + '" download>' + q[1] + "</a>";
      }).join("") + "</div>";
    }).join("");
  }
  function dlMenu(m, url, id) {
    var split = !!m.split, sp = m.stems && !m.split ? [["full", "Full mix"]].concat(stemParts(m)) : null;
    if (sp) split = true;
    return '<details class="as-dlm"><summary class="btn btn-primary btn-sm">Download <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>' +
      '<div class="as-dlm-menu" data-dlid="' + esc(id) + '"><div class="as-dlm-tabs" role="tablist"><button type="button" role="tab" class="is-on" aria-selected="true" data-dlfmt="wav">WAV</button><button type="button" role="tab" aria-selected="false" data-dlfmt="mp3">MP3</button></div>' +
      '<div class="as-dlm-body" data-dlsplit="' + (split ? 1 : 0) + '"' + (sp ? " data-dlparts='" + esc(JSON.stringify(sp)) + "'" : "") + ">" + dlRows(id, "wav", split, sp) + "</div>" +
      (sp && m.zip ? '<a class="as-dlm-zip" href="' + esc(absUrl(m.zip)) + '" download>All stems in one zip (WAV)</a>' : "") +
      (split ? "" : '<p class="as-dlm-note">Split the track to download the acapella and instrumental too.</p>') + "</div></details>";
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-dlfmt]"); if (!t) return;
    e.preventDefault();
    var menu = t.closest(".as-dlm-menu"), fmt = t.getAttribute("data-dlfmt"), body = menu.querySelector(".as-dlm-body");
    Array.prototype.forEach.call(menu.querySelectorAll("[data-dlfmt]"), function (x) { x.classList.toggle("is-on", x === t); x.setAttribute("aria-selected", x === t); });
    var pj = body.getAttribute("data-dlparts");
    body.innerHTML = dlRows(menu.getAttribute("data-dlid"), fmt, body.getAttribute("data-dlsplit") === "1", pj ? JSON.parse(pj) : null);
  });
  document.addEventListener("click", function (e) {   // one menu open at a time; a click elsewhere closes it
    Array.prototype.forEach.call(document.querySelectorAll(".as-dlm[open]"), function (d) { if (!d.contains(e.target) || e.target.closest(".as-dlm-menu a")) d.open = false; });
    Array.prototype.forEach.call(document.querySelectorAll(".as-item.has-open"), function (c) { if (!c.querySelector(".as-dlm[open]")) c.classList.remove("has-open"); });
    var op = e.target.closest(".as-dlm"); if (op) { var card = op.closest(".as-item"); if (card) setTimeout(function () { card.classList.toggle("has-open", op.open); }, 0); }
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") Array.prototype.forEach.call(document.querySelectorAll(".as-dlm[open]"), function (d) { d.open = false; d.querySelector("summary").focus(); }); });
  // ---------- the song player: glowing play button + progress bar (the <audio> element underneath does the playing)
  function player(url, secs) {
    return '<div class="as-pl"><button type="button" class="as-pl-btn" data-pl="1" aria-label="Play"><svg class="as-pl-play" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg><svg class="as-pl-pause" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg></button>' +
      '<div class="as-pl-bar" data-plbar="1" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="as-pl-fill"></div><div class="as-pl-knob"></div></div>' +
      '<span class="as-pl-t">0:00 / ' + (secs ? fmt(secs) : "–:––") + '</span><audio preload="none" src="' + esc(url) + '"></audio></div>';
  }
  function plOf(el) { var p = el.closest(".as-pl"); return p ? { p: p, a: p.querySelector("audio") } : null; }
  function plPaint(p, a) {
    var d = a.duration || 0, t = a.currentTime || 0, f = d ? t / d * 100 : 0;
    p.querySelector(".as-pl-fill").style.width = f + "%"; p.querySelector(".as-pl-knob").style.left = f + "%";
    p.querySelector(".as-pl-bar").setAttribute("aria-valuenow", Math.round(f));
    p.querySelector(".as-pl-t").textContent = fmt(t) + " / " + (d ? fmt(d) : p.querySelector(".as-pl-t").textContent.split(" / ")[1]);
  }
  var STAGE = document.querySelector(".vs-stage");
  STAGE.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pl]"); if (!b) return;
    var o = plOf(b); if (!o) return;
    if (o.a.paused) {
      Array.prototype.forEach.call(document.querySelectorAll(".as-pl audio"), function (x) { if (x !== o.a) x.pause(); });
      if (SPLIT.active && SPLIT.active.playing) pauseSplit(SPLIT.active);
      o.a.play();
    } else o.a.pause();
  });
  ["play", "pause", "ended"].forEach(function (ev) {
    STAGE.addEventListener(ev, function (e) {
      var a = e.target; if (!a || a.tagName !== "AUDIO") return; var p = a.closest(".as-pl"); if (!p) return;
      var on = ev === "play", card = p.closest(".as-item, .as-pcard"); p.classList.toggle("is-playing", on); if (card) card.classList.toggle("is-playing", on);
      p.querySelector(".as-pl-btn").setAttribute("aria-label", on ? "Pause" : "Play");
    }, true);
  });
  ["timeupdate", "loadedmetadata", "seeked"].forEach(function (ev) {
    STAGE.addEventListener(ev, function (e) { var a = e.target; if (a && a.tagName === "AUDIO" && a.closest(".as-pl")) plPaint(a.closest(".as-pl"), a); }, true);
  });
  function plSeek(bar, clientX) {
    var o = plOf(bar), r = bar.getBoundingClientRect(), f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    var go = function () { if (o.a.duration) { o.a.currentTime = f * o.a.duration; plPaint(o.p, o.a); } };
    if (o.a.readyState < 1) { o.a.preload = "metadata"; o.a.addEventListener("loadedmetadata", go, { once: true }); o.a.load(); } else go();
  }
  STAGE.addEventListener("pointerdown", function (e) {
    var bar = e.target.closest("[data-plbar]"); if (!bar) return;
    plSeek(bar, e.clientX); bar.setPointerCapture(e.pointerId); bar.classList.add("is-drag");
    var mv = function (ev) { plSeek(bar, ev.clientX); }, up = function () { bar.classList.remove("is-drag"); bar.removeEventListener("pointermove", mv); bar.removeEventListener("pointerup", up); };
    bar.addEventListener("pointermove", mv); bar.addEventListener("pointerup", up);
  });
  STAGE.addEventListener("keydown", function (e) {
    var bar = e.target.closest("[data-plbar]"); if (!bar || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    var o = plOf(bar); if (!o.a.duration) return; e.preventDefault();
    o.a.currentTime = Math.max(0, Math.min(o.a.duration, o.a.currentTime + (e.key === "ArrowRight" ? 5 : -5))); plPaint(o.p, o.a);
  });

  var SPLIT_IC = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 8h4l3-3M3 16h4l3 3"/><path d="M14 5v3M17 3v7M20 6v1M14 16v3M17 14v7M20 17v1"/></svg>';
  var SHARE_IC = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/></svg>';
  // Plays: one count each time a song starts from the beginning (pausing and resuming doesn't count again).
  $("asList").addEventListener("play", function (e) {
    var a = e.target; if (!a || a.tagName !== "AUDIO") return;
    var art = a.closest(".as-item[data-id]"); if (!art || a._counted && a.currentTime > 1) return;
    a._counted = true;
    client.rpc("song_play", { p_id: art.getAttribute("data-id") }).then(function (r) {
      var n = art.querySelector("[data-plays]"); if (n && typeof r.data === "number") n.textContent = r.data;
    });
  }, true);
  $("asList").addEventListener("ended", function (e) { if (e.target && e.target.tagName === "AUDIO") e.target._counted = false; }, true);
  $("asList").addEventListener("click", async function (e) {
    var d = e.target.closest("[data-desc]");
    if (d) { var open = d.classList.toggle("is-open"); d.setAttribute("aria-expanded", open); d.title = open ? "Show less" : "Show the whole style"; return; }
    var b = e.target.closest("[data-share]"); if (!b) return;
    var art = b.closest(".as-item"), id = art.getAttribute("data-id"), row = ($("asList")._rows || []).find(function (r) { return r.id === id; });
    var st2 = art.querySelector(".as-art-st"); if (!row) return;
    var link = location.origin + "/listen?id=" + id;
    b.disabled = true;
    if (!(row.meta || {}).shared) {
      var meta = Object.assign({}, row.meta || {}, { shared: true });
      var u = await client.from("render_jobs").update({ meta: meta }).eq("id", id);
      if (u.error) { b.disabled = false; st2.textContent = "Couldn't share it: " + u.error.message; return; }
      row.meta = meta;
      var small = art.querySelector(".as-item-head small"); if (small && !small.querySelector(".as-shared")) small.insertAdjacentHTML("beforeend", ' · <span class="as-shared">Shared</span>');
    }
    b.disabled = false;
    var title = (row.meta && row.meta.title) || "A song";
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: title, text: title + " — made on AI Resource Hub", url: link }); return; } catch (er) { if (er && er.name === "AbortError") return; }
    }
    var tail = ' <a href="' + esc(link) + '" target="_blank" rel="noopener">Open it</a> · <button type="button" class="as-unshare" data-unshare="1">Stop sharing</button>';
    st2.innerHTML = "Shared." + tail;
    var copied = await Promise.race([navigator.clipboard ? navigator.clipboard.writeText(link).then(function () { return true; }, function () { return false; }) : Promise.resolve(false),
                                     new Promise(function (r) { setTimeout(function () { r(false); }, 1500); })]);
    st2.innerHTML = (copied ? "Link copied." : 'Shared. Copy this link: <input class="as-share-url" readonly value="' + esc(link) + '" onclick="this.select()">') + tail;
  });
  $("asList").addEventListener("click", async function (e) {
    var b = e.target.closest("[data-unshare]"); if (!b) return;
    var art = b.closest(".as-item"), id = art.getAttribute("data-id"), row = ($("asList")._rows || []).find(function (r) { return r.id === id; });
    var meta = Object.assign({}, row.meta || {}); delete meta.shared;
    var u = await client.from("render_jobs").update({ meta: meta }).eq("id", id);
    if (!u.error) { row.meta = meta; var s = art.querySelector(".as-shared");
      if (s) { var prev = s.previousSibling; if (prev && prev.nodeType === 3) prev.textContent = prev.textContent.replace(/ · $/, ""); s.remove(); }
      art.querySelector(".as-art-st").textContent = "Not shared any more: the link stops working."; }
  });
  // ---------- Split track: acapella on top, instrumental below, both play together with mute / solo per lane
  var SPLIT = { ctx: null, active: null };
  $("asList").addEventListener("click", async function (e) {
    var b = e.target.closest("[data-split]"); if (!b) return;
    var art = b.closest(".as-item"), id = art.getAttribute("data-id"), row = ($("asList")._rows || []).find(function (r) { return r.id === id; });
    if (!row) return;
    var box = art.querySelector(".as-split");
    if (box) { stopSplit(); box.remove(); b.lastChild.textContent = "Show split"; return; }
    if ((row.meta || {}).split || (row.mode === "audio_stems" && (row.meta || {}).stems)) { openSplit(art, row); b.lastChild.textContent = "Hide split"; return; }
    var stt = art.querySelector(".as-art-st"); b.disabled = true;
    try {
      stt.textContent = "Sending the song to the splitter…";
      var blob = await fetch(absUrl(row.result_url)).then(function (r) { if (!r.ok) throw new Error("couldn't load the song"); return r.blob(); });
      var fd = new FormData(); fd.append("tool", "stems"); fd.append("model", "vocals"); fd.append("source_job", id); fd.append("file", blob, "song.mp3");   // the render PC uses the 24-bit master when it has it
      fd.append("title", ((row.meta || {}).title || "Song") + " (split)");
      var tok = await token();
      var r = await fetch(RENDER() + "/audio-jobs", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd });
      var d = await r.json().catch(function () { return {}; }); if (!r.ok) throw new Error(d.detail || "HTTP " + r.status);
      var jid = d.job_id, j;
      for (;;) {
        await new Promise(function (res) { setTimeout(res, 2500); });
        j = await fetch(RENDER() + "/jobs/" + jid, { headers: { Authorization: "Bearer " + tok } }).then(function (x) { return x.json(); });
        if (j.status === "done") break;
        if (j.status === "error" || j.status === "cancelled") throw new Error(j.error || "the split failed");
        stt.textContent = "Splitting: " + (j.status === "queued" ? (j.stage || "waiting for the GPU") : (j.stage || "working…") + (j.progress ? " " + Math.round(j.progress) + "%" : ""));
      }
      var stems = (j.meta || {}).stems || {};
      if (!stems.vocals || !stems.instrumental) throw new Error("the splitter didn't return both parts");
      var meta = Object.assign({}, row.meta || {}, { split: { vocals: stems.vocals, instrumental: stems.instrumental, job: jid } });
      await client.from("render_jobs").update({ meta: meta }).eq("id", id); row.meta = meta;
      var sr = await client.from("render_jobs").select("meta").eq("id", jid).maybeSingle();
      await client.from("render_jobs").update({ meta: Object.assign({}, (sr.data || {}).meta || {}, { split_of: id }) }).eq("id", jid);
      stt.textContent = ""; b.lastChild.textContent = "Hide split";
      var old = art.querySelector(".as-dlm"); if (old) { var t = document.createElement("div"); t.innerHTML = dlMenu(meta, absUrl(row.result_url), id); old.replaceWith(t.firstChild); }
      openSplit(art, row);
    } catch (er) { stt.textContent = "Couldn't split it: " + (er.message || er); }
    b.disabled = false;
  });
  function stopSplit() {
    var a = SPLIT.active; if (!a) return;
    if (a.playing) pauseSplit(a);
    SPLIT.active = null;
  }
  function lane(key, name) {
    return '<div class="as-lane" data-lane="' + key + '"><div class="as-lane-hd"><strong>' + name + '</strong>' +
      '<button type="button" class="as-ms" data-ms="mute" aria-pressed="false" title="Mute ' + name.toLowerCase() + '">M</button>' +
      '<button type="button" class="as-ms" data-ms="solo" aria-pressed="false" title="Solo ' + name.toLowerCase() + '">S</button></div>' +
      '<canvas class="as-wave" height="56"></canvas></div>';
  }
  async function openSplit(art, row) {
    stopSplit();
    var m0 = row.meta || {}, parts = m0.split ? [["vocals", "Acapella", m0.split.vocals], ["instrumental", "Instrumental", m0.split.instrumental]]
      : stemParts(m0).map(function (p) { return [p[0], p[1], m0.stems[p[0]]]; });
    var keys = parts.map(function (p) { return p[0]; }), box = document.createElement("div");
    box.className = "as-split";
    box.innerHTML = '<div class="as-split-bar"><button type="button" class="btn btn-primary btn-sm as-sp-play" data-sp="play" disabled>Loading…</button>' +
      '<span class="as-sp-time">0:00 / 0:00</span><span class="as-sp-dl">Downloads are in the Download menu</span></div>' +
      '<div class="as-lanes">' + parts.map(function (p) { return lane(p[0], p[1]); }).join("") + '<div class="as-headwrap" aria-hidden="true"><div class="as-head"></div></div></div>';
    var acts = art.querySelector(".as-acts"); acts.parentNode.insertBefore(box, acts.nextSibling);
    var S = { art: art, box: box, keys: keys, bufs: {}, gains: {}, srcs: [], mute: {}, solo: null, pos: 0, playing: false, t0: 0, dur: 0 };
    keys.forEach(function (k) { S.mute[k] = false; });
    try {
      if (!SPLIT.ctx) SPLIT.ctx = new (window.AudioContext || window.webkitAudioContext)();
      var ctx = SPLIT.ctx;
      var arr = await Promise.all(parts.map(function (p) {
        var k = p[1].toLowerCase();
        return fetch(absUrl(p[2])).then(function (r) { if (!r.ok) throw new Error("couldn't load the " + k); return r.arrayBuffer(); }).then(function (ab) { return ctx.decodeAudioData(ab); });
      }));
      keys.forEach(function (k, i) { S.bufs[k] = arr[i]; S.dur = Math.max(S.dur, arr[i].duration); });
      keys.forEach(function (k) { var g = ctx.createGain(); g.connect(ctx.destination); S.gains[k] = g; drawWave(S, k); });
      box._S = S; applyMix(S); tickSplit(S);
      var pb = box.querySelector("[data-sp=play]"); pb.disabled = false; pb.textContent = "Play";
    } catch (er) { box.querySelector(".as-sp-time").textContent = "Couldn't load the split: " + (er.message || er); }
  }
  function drawWave(S, k) {
    var cv = S.box.querySelector('[data-lane="' + k + '"] canvas'), w = cv.clientWidth || 600, dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(w * dpr); cv.height = Math.round(56 * dpr);
    var g = cv.getContext("2d"), buf = S.bufs[k], ch = buf.getChannelData(0), n = cv.width, step = Math.max(1, Math.floor(ch.length / n));
    var col = k === "vocals" ? (getComputedStyle(S.art).getPropertyValue("--mc").trim() || "#22c55e") : ({ drums: "#fb923c", bass: "#a3e635", guitar: "#f472b6", piano: "#67e8f9" })[k] || "#94a3b8";
    var muted = S.solo ? S.solo !== k : S.mute[k];
    g.clearRect(0, 0, cv.width, cv.height); g.fillStyle = col; g.globalAlpha = muted ? 0.25 : 0.9;
    var mid = cv.height / 2, frac = buf.duration / S.dur;
    for (var x = 0; x < n * frac; x++) {
      var i0 = Math.floor(x / frac) * step, mx = 0;
      for (var i = i0; i < i0 + step && i < ch.length; i += 4) { var v = Math.abs(ch[i]); if (v > mx) mx = v; }
      var hh = Math.max(1, mx * mid * 0.95); g.fillRect(x, mid - hh, 1, hh * 2);
    }
  }
  function applyMix(S) {
    S.keys.forEach(function (k) {
      var on = S.solo ? S.solo === k : !S.mute[k];
      S.gains[k].gain.setTargetAtTime(on ? 1 : 0, SPLIT.ctx.currentTime, 0.015);
      var ln = S.box.querySelector('[data-lane="' + k + '"]');
      ln.querySelector("[data-ms=mute]").setAttribute("aria-pressed", S.mute[k]);
      ln.querySelector("[data-ms=solo]").setAttribute("aria-pressed", S.solo === k);
      ln.classList.toggle("is-off", !on);
      drawWave(S, k);
    });
  }
  function now(S) { return S.playing ? Math.min(S.dur, S.pos + SPLIT.ctx.currentTime - S.t0) : S.pos; }
  function playSplit(S) {
    var ctx = SPLIT.ctx; if (ctx.state === "suspended") ctx.resume();
    if (SPLIT.active && SPLIT.active !== S) pauseSplit(SPLIT.active);
    Array.prototype.forEach.call(document.querySelectorAll(".as-pl audio"), function (x) { x.pause(); });
    if (S.pos >= S.dur - 0.05) S.pos = 0;
    S.srcs = S.keys.map(function (k) {
      var s = ctx.createBufferSource(); s.buffer = S.bufs[k]; s.connect(S.gains[k]); return s;
    });
    var at = ctx.currentTime + 0.05;
    S.srcs.forEach(function (s) { s.start(at, Math.min(S.pos, s.buffer.duration)); });
    S.t0 = at; S.playing = true; SPLIT.active = S;
    S.box.querySelector("[data-sp=play]").textContent = "Pause";
    if (!S.counted) { S.counted = true; client.rpc("song_play", { p_id: S.art.getAttribute("data-id") }).then(function () {}); }
  }
  function pauseSplit(S) {
    S.pos = now(S); S.playing = false;
    S.srcs.forEach(function (s) { try { s.stop(); } catch (e) {} }); S.srcs = [];
    S.box.querySelector("[data-sp=play]").textContent = "Play";
  }
  function tickSplit(S) {
    if (!S.box.isConnected) { if (S.playing) pauseSplit(S); return; }
    var t = now(S);
    if (S.playing && t >= S.dur - 0.02) { pauseSplit(S); S.pos = 0; t = 0; }
    S.box.querySelector(".as-sp-time").textContent = fmt(t) + " / " + fmt(S.dur);
    S.box.querySelector(".as-head").style.left = (S.dur ? t / S.dur * 100 : 0) + "%";
    requestAnimationFrame(function () { tickSplit(S); });
  }
  $("asList").addEventListener("click", function (e) {
    var box = e.target.closest(".as-split"); if (!box || !box._S) return;
    var S = box._S, b = e.target.closest("[data-sp],[data-ms]"), cv = e.target.closest("canvas.as-wave");
    if (b && b.getAttribute("data-sp") === "play") { S.playing ? pauseSplit(S) : playSplit(S); return; }
    if (b && b.hasAttribute("data-ms")) {
      var k = b.closest("[data-lane]").getAttribute("data-lane");
      if (b.getAttribute("data-ms") === "mute") S.mute[k] = !S.mute[k]; else S.solo = S.solo === k ? null : k;
      applyMix(S); return;
    }
    if (cv) {   // click a waveform to jump there
      var r = cv.getBoundingClientRect(), was = S.playing;
      if (was) pauseSplit(S);
      S.pos = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * S.dur;
      if (was) playSplit(S);
    }
  });
  window.addEventListener("resize", function () { var a = SPLIT.active || (document.querySelector(".as-split") || {})._S; if (a) a.keys.forEach(function (k) { drawWave(a, k); }); });

  async function loadLibrary(highlight) {
    if (!st.user) return;
    var q = client.from("render_jobs").select("id,mode,prompt,status,result_url,created_at,meta,plays").eq("user_id", st.user.id).eq("render_type", "audio").eq("status", "done").order("created_at", { ascending: false }).limit(40);
    if (st.filter) q = q.eq("mode", st.filter);
    var r = await q; var rows = (r.data || []).filter(function (x) { return !(x.meta && x.meta.split_of); });   // a song's split lives inside the song
    var list = $("asList");
    if (!rows.length) { list.innerHTML = '<p class="as-empty">Nothing here yet. Your songs, sounds, voiceovers and stems will show up here.</p>'; paintPend(); return; }
    list.innerHTML = rows.map(function (x) {
      var m = x.meta || {}, url = absUrl(x.result_url), title = m.title || (x.prompt || "").slice(0, 70) || LABEL[x.mode];
      var cov = !m.cover && x.mode === "audio_stems" ? '<div class="as-cov as-cov-stem" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 22h4M14 16v12M20 12v20M26 18v8M32 10v24M38 15v14M44 19v6M50 13v18M56 21v2"/><path d="M6 46h4M14 42v8M20 38v16M26 43v6M32 36v20M38 41v10M44 44v4M50 39v14M56 45v2" opacity=".55"/></svg></div>' : m.cover ? '<img class="as-cov" src="' + esc(absUrl(m.cover)) + '" alt="" loading="lazy" width="84" height="84">' : '<div class="as-cov as-cov-plain" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>';
      var isStems = x.mode === "audio_stems" && m.stems;
      if (isStems) url = RENDER() + "/download/" + x.id + "/full?fmt=mp3&q=320";
      return '<article class="as-item has-cov' + (x.id === highlight ? " is-new" : "") + '"' + mcStyle(m.model) + ' data-id="' + esc(x.id) + '">' + cov + '<div class="as-item-head"><span class="as-tag">' + esc(LABEL[x.mode] || "Audio") + "</span><span class=\"as-tl\"><strong class=\"as-title\">" + esc(title) + '</strong><button type="button" class="as-ren" data-ren="1" title="Rename" aria-label="Rename"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button></span><small>' + (mc(m.model) ? '<i class="as-dot" aria-hidden="true"></i>' : "") + '<span class="as-mname">' + esc(MODEL_NAMES[m.model] || m.model || "") + "</span>" + (m.style ? " · " + esc(m.style) + " v" + esc(m.style_version) : "") + (m.seconds ? " · " + fmt(m.seconds) : "") + " · " + new Date(x.created_at).toLocaleDateString() +
        ' · <span class="as-plays" title="Plays">' + PLAY_IC + '<span data-plays>' + (x.plays || 0) + "</span></span>" + (m.shared ? ' · <span class="as-shared">Shared</span>' : "") + "</small>" +
        ((x.mode === "audio_music" || x.mode === "audio_sfx") && x.prompt ? '<button type="button" class="as-desc" data-desc="1" aria-expanded="false" title="Show the whole style">' + esc(x.prompt) + "</button>" : "") + "</div>" +
        (m.artist && x.mode === "audio_music" ? '<p class="as-sung">Sung by <strong>' + esc(m.artist) + "</strong>" + (m.original ? ' \u00b7 <a href="' + esc(absUrl(m.original)) + '" target="_blank" rel="noopener">original singer</a>' : "") + (m.artist_vocal ? ' \u00b7 <a href="' + esc(absUrl(m.artist_vocal)) + '" target="_blank" rel="noopener">vocal only</a>' : "") + "</p>" : "") +
        player(url, m.seconds) +
        (m.optimized_prompt ? '<details class="as-opt-used"><summary>Optimized prompt</summary><p>' + esc(m.optimized_prompt).replace(/\n/g, "<br>") + "</p></details>"
          : (m.params && m.params.optimize && m.optimized_prompt === null ? '<p class="as-opt-used as-hint">Optimize was on, but the rewrite failed, so your Style text was used as written.</p>' : "")) +
        '<div class="as-acts">' + dlMenu(m, url, x.id) +
        (x.mode === "audio_music" || x.mode === "audio_sfx" ? '<button type="button" class="btn btn-secondary btn-sm as-share" data-share="1">' + SHARE_IC + "Share</button>" : "") +
        (x.mode === "audio_music" ? '<button type="button" class="btn btn-secondary btn-sm as-splitbtn" data-split="1" title="Split the track into acapella and instrumental">' + SPLIT_IC + (m.split ? "Show split" : "Split track") + "</button>" : "") +
        (isStems ? '<button type="button" class="btn btn-secondary btn-sm as-splitbtn" data-split="1" title="Show each stem on its own lane">' + SPLIT_IC + "Show split</button>" : "") +
        (x.prompt && x.mode !== "audio_stems" && x.mode !== "audio_voiceover" && x.mode !== "audio_artist" ? '<button type="button" class="btn btn-secondary btn-sm" data-reuse="1">Use again</button>' : "") +
        (canArtist(x) ? '<button type="button" class="btn btn-secondary btn-sm" data-art="1" title="Keep this singer: use the voice again in new songs">Save voice as artist</button>' : "") +
        '<button type="button" class="btn btn-secondary btn-sm as-del" data-del="1">Delete</button><span class="as-mk-st as-art-st" aria-live="polite"></span></div>' + (x.mode === "audio_artist" ? "" : videoBtns(x)) + "</article>";
    }).join("");
    list._rows = rows;
    paintPend();
  }
  // ------------------------------------------------------------- make a video from this audio
  // Music video: the vocals become a dry acapella track (+ the instrumental), then the Music Video Creator opens with it.
  // Narration video: the audio becomes a track and opens in the Music Video Creator with every scene as B-roll (no lip sync).
  // Lip sync video: short audio opens straight in Lip Sync; longer audio becomes a track you pick a piece of.
  function canArtist(x) {
    var m = x.meta || {};
    if (x.mode === "audio_artist" || x.mode === "audio_sfx") return false;
    if (x.mode === "audio_music") return !!(m.params && m.params.lyrics) || !!m.artist || !m.params;
    if (x.mode === "audio_stems") return !!(m.stems && m.stems.vocals);
    return true;
  }
  function videoBtns(x) {
    var s = (x.meta || {}).stems || {}, out = [];
    if (x.mode === "audio_stems" && !s.vocals) return "";
    if (s.vocals || x.mode === "audio_music") out.push('<button type="button" class="btn btn-primary btn-sm" data-mk="music"' + (s.vocals ? "" : ' title="The vocals are separated from the beat automatically"') + ">Create music video</button>");
    out.push('<button type="button" class="btn ' + (out.length ? "btn-secondary" : "btn-primary") + ' btn-sm" data-mk="lip">Create lip sync video</button>');
    out.push('<button type="button" class="btn btn-secondary btn-sm" data-mk="narration">Create narration video</button>');
    return '<div class="as-mk"><span class="as-mk-lbl">Make a video</span>' + out.join("") + '<span class="as-mk-st" aria-live="polite"></span></div>';
  }
  function waitJob(id, say) {
    return new Promise(function (ok, bad) {
      (async function tick() {
        try {
          var r = await fetch(RENDER() + "/jobs/" + id, { headers: { Authorization: "Bearer " + (await token()) } });
          var j = await r.json();
          if (j.status === "done") return ok(j);
          if (j.status === "error" || j.status === "cancelled") return bad(new Error("The GPU couldn’t process it: " + (j.error || j.status)));
          say((j.stage || "Working…") + (j.progress ? " · " + Math.round(j.progress) + "%" : ""));
        } catch (e) {}
        setTimeout(tick, 2500);
      })();
    });
  }
  async function makeVideo(row, kind, art) {
    var m = row.meta || {}, s = m.stems || {}, src = absUrl(s.vocals || row.result_url), inst = s.instrumental ? absUrl(s.instrumental) : "";
    // A generated song (beat + vocals, not split yet): the render PC separates the vocals from the beat first
    var wholeSong = !s.vocals && (row.mode === "audio_music" || m.tool === "audio_music");
    var title = (m.title || row.prompt || LABEL[row.mode] || "Audio").trim().slice(0, 100);
    var stEl = art.querySelector(".as-mk-st"), btns = art.querySelectorAll("[data-mk]");
    function say(t, k) { stEl.textContent = t || ""; stEl.className = "as-mk-st" + (k ? " is-" + k : ""); }
    function lock(on) { Array.prototype.forEach.call(btns, function (b) { b.disabled = on; }); }
    if (kind === "lip" && m.seconds && m.seconds <= 60 && !wholeSong) {
      location.href = "lip-sync.html?audio=" + encodeURIComponent(src) + "&name=" + encodeURIComponent(title); return;
    }
    function go(id) {
      location.href = kind === "lip" ? "lip-sync.html?track=" + encodeURIComponent(id) : "music-video.html?track=" + encodeURIComponent(id) + (kind === "narration" ? "&kind=narration" : "");
    }
    // Already made a track (and music video) from this audio? Open that one instead of starting over.
    var made = (m.tracks || {})[kind];
    if (made) {
      try {
        var ex = await client.from("vocal_tracks").select("id, instrumental_url").eq("id", made).maybeSingle();
        if (ex.data) {
          if (wholeSong && !ex.data.instrumental_url) {   // made before songs were separated: re-make it in place
            lock(true); say("Separating the vocals from the beat (one time)…");
            var rs = await fetch(RENDER() + "/vocal-tracks/" + made + "/separate", { method: "POST", headers: { Authorization: "Bearer " + (await token()) } });
            if (rs.ok) await waitJob(made, say);
          }
          say("Opening your project…", "ok"); go(made); return;
        }
      } catch (e) { say(e.message || "Something went wrong.", "error"); lock(false); return; }
    }
    lock(true);
    try {
      say("Getting the audio…");
      var blob = await (await fetch(src)).blob(), ext = (/\.(wav|mp3|m4a|flac|ogg)(\?|$)/i.exec(src) || [, "mp3"])[1];
      var fd = new FormData();
      fd.append("audio", new File([blob], title.replace(/[^\w .-]+/g, "").slice(0, 60) + "." + ext, { type: blob.type || "audio/mpeg" }));
      fd.append("mode", kind === "music" ? "dry" : "raw"); fd.append("strength", "standard");
      fd.append("title", title + (kind === "music" ? " (acapella)" : ""));
      if (wholeSong) fd.append("separate", "1");
      var r = await fetch(RENDER() + "/vocal-jobs", { method: "POST", headers: { Authorization: "Bearer " + (await token()) }, body: fd });
      if (r.status === 423 || r.status === 403) throw new Error("The GPU is reserved for another user right now.");
      if (!r.ok) { var t = ""; try { t = (await r.json()).detail; } catch (e) {} throw new Error(t || "The render service said HTTP " + r.status); }
      var id = (await r.json()).job_id;
      say(wholeSong ? "Separating the vocals from the beat, then making them dry…" : kind === "music" ? "Making a dry acapella on the GPU…" : "Saving it as a track…");
      await waitJob(id, say);
      if (inst) {
        say("Adding the instrumental…");
        var ib = await (await fetch(inst)).blob(), f2 = new FormData();
        f2.append("instrumental", new File([ib], "instrumental.mp3", { type: ib.type || "audio/mpeg" }));
        await fetch(RENDER() + "/vocal-tracks/" + id + "/instrumental", { method: "POST", headers: { Authorization: "Bearer " + (await token()) }, body: f2 });
      }
      try {   // remember it, so the next click opens the same project
        var meta = Object.assign({}, row.meta || {}); meta.tracks = Object.assign({}, meta.tracks || {}); meta.tracks[kind] = id;
        var u = await client.from("render_jobs").update({ meta: meta }).eq("id", row.id); if (!u.error) row.meta = meta;
      } catch (e) {}
      say("Opening…", "ok");
      go(id);
    } catch (e) { say(e.message || "Something went wrong.", "error"); lock(false); }
  }
  // "Use again": put back every setting the item was made with (saved by the server in meta.params).
  function reuseSettings(row) {
    var m = row.meta || {}, pr = m.params, t = st.tool;
    function set(id, v) { if (v == null || v === "" || !$(id)) return; $(id).value = String(v); $(id).dispatchEvent(new Event("input")); $(id).dispatchEvent(new Event("change")); }
    if (t === "music") $("asLyrics").value = pr && pr.lyrics != null ? pr.lyrics : "";
    $("asTitle").value = m.title || "";
    if (!pr) {
      status("Style text is back. This one was made before the hub saved every setting, so set the lyrics, length and the rest again.", "");
      return;
    }
    if (t === "music" || t === "sfx") {
      if (pr.seconds && st.tool === "music") { LEN.auto = false; try { localStorage.setItem("as.lenAuto", "0"); } catch (er) {} }
      if (pr.seconds) { var s = $("asSeconds"); if (+s.max < pr.seconds) s.max = pr.seconds; set("asSeconds", Math.round(pr.seconds)); }
      if (t === "music") { musical(pr.musical === false ? false : !!(pr.bpm || pr.keyscale)); $("asOptOn").checked = !!pr.optimize; optHint(); } set("asBpm", pr.bpm); set("asKey", pr.keyscale); set("asTime", pr.timesig); set("asLang", pr.language); set("asNegative", pr.negative);
      if (t === "music" && $("asStyle")) {
        var sv = pr.style || "";
        if (sv && !Array.prototype.some.call($("asStyle").options, function (o) { return o.value === sv; })) {
          var sid = sv.split(":")[0], alt = Array.prototype.filter.call($("asStyle").options, function (o) { return o.value.split(":")[0] === sid; })[0];
          sv = alt ? alt.value : "";
        }
        $("asStyle").value = sv; styleUI();
        $("asArtist").value = pr.artist && (st.artists || []).some(function (a) { return a.id === pr.artist; }) ? pr.artist : "";
        if (pr.style_scale != null) { $("asStyleStr").value = pr.style_scale; $("asStyleStrOut").textContent = (+pr.style_scale).toFixed(2); }
      }
    }
    if (t === "voice") { set("asVoice", pr.voice); set("asSpeed", pr.speed); set("asEmo", pr.exaggeration); set("asVLang", pr.language); }
    status("All the settings from \u201c" + (m.title || row.prompt || "that one").slice(0, 60) + "\u201d are back. Change anything, then generate.", "success");
  }
  function startRename(row, art) {
    var el = art.querySelector(".as-title"); if (!el || el.querySelector("input")) return;
    var old = el.textContent, inp = document.createElement("input");
    inp.type = "text"; inp.value = old; inp.maxLength = 120; inp.className = "as-title-in";
    el.textContent = ""; el.appendChild(inp); inp.focus(); inp.select();
    var done = false;
    async function finish(save) {
      if (done) return; done = true;
      var v = inp.value.trim();
      if (!save || !v || v === old) { el.textContent = old; return; }
      el.textContent = v;
      var meta = Object.assign({}, row.meta || {}, { title: v });
      var u = await client.from("render_jobs").update({ meta: meta }).eq("id", row.id);
      if (u.error) { el.textContent = old; window.alert("Couldn’t rename it: " + u.error.message); return; }
      row.meta = meta;
      // the vocal tracks (and music videos' track list) made from this audio take the new name too
      var tr = meta.tracks || {};
      Object.keys(tr).forEach(function (k) {
        if (tr[k]) client.from("vocal_tracks").update({ title: (v + (k === "music" ? " (acapella)" : "")).slice(0, 120) }).eq("id", tr[k]).then(function () {});
      });
    }
    inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") finish(true); if (ev.key === "Escape") finish(false); });
    inp.addEventListener("blur", function () { finish(true); });
  }
  $("asList").addEventListener("click", async function (e) {
    var art = e.target.closest(".as-item"); if (!art) return;
    var row = (this._rows || []).filter(function (x) { return x.id === art.getAttribute("data-id"); })[0]; if (!row) return;
    if (e.target.closest("[data-ren]")) { startRename(row, art); return; }
    if (e.target.closest("[data-art]")) { openArtForm({ song: row }); return; }
    var mk = e.target.closest("[data-mk]"); if (mk) { makeVideo(row, mk.getAttribute("data-mk"), art); return; }
    if (e.target.closest("[data-reuse]")) {
      st.tool = row.mode.replace("audio_", ""); if (row.meta && row.meta.model && CAT[st.tool][row.meta.model]) { st.model[st.tool] = row.meta.model; if (st.tool === "music") setMusic([row.meta.model]); }
      paint(); $("asPrompt").value = row.prompt || "";
      reuseSettings(row);
      $("asPrompt").focus(); window.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (e.target.closest("[data-del]")) {
      if (!window.confirm("Delete this audio permanently?")) return;
      try { await fetch(RENDER() + "/jobs/" + row.id + "?table=render_jobs", { method: "DELETE", headers: { Authorization: "Bearer " + (await token()) } }); } catch (e2) {}
      await client.from("render_jobs").delete().eq("id", row.id);
      var spj = ((row.meta || {}).split || {}).job;
      if (spj) {
        try { await fetch(RENDER() + "/jobs/" + spj + "?table=render_jobs", { method: "DELETE", headers: { Authorization: "Bearer " + (await token()) } }); } catch (e3) {}
        await client.from("render_jobs").delete().eq("id", spj);
      }
      loadLibrary();
    }
  });
})();
