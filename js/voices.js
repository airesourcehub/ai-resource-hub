// AI Resource Hub — Saved voices (shared by AI Influencer and Audio Studio).
// A saved voice is a short reference clip (Supabase table `voices`, the clip on Cloudinary) that the
// render server clones with Chatterbox on every job. A voice whose name (or @handle) matches a character
// is offered as that character's voice: Voice / Narrate shows up beside Motion.
// Admin → Site Settings → Voices (site_settings 'site' → voices): on/off, members may save voices.
(function () {
  var CLOUD = typeof CLOUDINARY_CLOUD_NAME !== "undefined" ? CLOUDINARY_CLOUD_NAME : "xif5o0uw";
  var PRESET = typeof CLOUDINARY_UPLOAD_PRESET !== "undefined" ? CLOUDINARY_UPLOAD_PRESET : "ai_resource_hub_gallery";
  var DEF = { enabled: true, members: true };

  function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }

  function cfg() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem("airh-site-settings") || "null"); } catch (e) {}
    return Object.assign({}, DEF, (s && s.voices) || {});
  }
  async function freshCfg() {
    if (typeof SUPABASE_URL === "undefined") return cfg();
    try {
      var r = await fetch(SUPABASE_URL + "/rest/v1/site_settings?key=eq.site&select=value", { headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY }, cache: "no-store" });
      var rows = r.ok ? await r.json() : [];
      var v = rows && rows[0] ? rows[0].value : null;
      return Object.assign({}, DEF, (v && v.voices) || {});
    } catch (e) { return cfg(); }
  }

  async function isAdmin(client, user) {
    if (!client || !user) return false;
    try { var r = await client.from("profiles").select("is_admin").eq("id", user.id).maybeSingle(); return !!(r.data && r.data.is_admin); } catch (e) { return false; }
  }

  async function list(client, user) {
    if (!client || !user) return [];
    var r = await client.from("voices").select("id,name,handle,sample_url,model,language,emotion,preview_url,created_at,sings,vocal_url,style,f0_hz,avatar,gender,delivery").eq("user_id", user.id).order("name");
    return r.data || [];
  }

  // Voice for a character: exact name match first, then @handle (either side), then name-without-spaces = handle.
  function match(voices, name, handle) {
    var n = norm(name), h = norm(handle);
    if (!voices || !voices.length || (!n && !h)) return null;
    return voices.filter(function (v) { return n && norm(v.name) === n; })[0] ||
      voices.filter(function (v) { return h && (norm(v.handle) === h || norm(v.name) === h); })[0] ||
      voices.filter(function (v) { return n && v.handle && norm(v.handle) === n; })[0] || null;
  }

  // The reference clip as a File, ready to post to /audio-jobs as `file`.
  var cache = {};
  async function sampleFile(v) {
    if (cache[v.sample_url]) return cache[v.sample_url];
    var r = await fetch(v.sample_url, { cache: "force-cache" });
    if (!r.ok) throw new Error("Couldn't load the voice sample for " + v.name + ".");
    var b = await r.blob();
    var ext = (v.sample_url.match(/\.(wav|mp3|m4a|ogg|webm|flac)(\?|$)/i) || [0, "wav"])[1].toLowerCase();
    cache[v.sample_url] = new File([b], norm(v.name || "voice") + "." + ext, { type: b.type || "audio/" + ext });
    return cache[v.sample_url];
  }

  // Upload a clip to Cloudinary (unsigned preset) and save it as a voice.
  async function save(client, user, o) {
    var name = String(o.name || "").trim().slice(0, 60);
    if (!name) throw new Error("Give the voice a name.");
    if (!o.consent) throw new Error("Tick the box to confirm you have permission to use this voice.");
    var fd = new FormData();
    fd.append("file", o.file); fd.append("upload_preset", PRESET);
    fd.append("tags", "airh-voice"); fd.append("context", "voice=" + name.replace(/[|=]/g, " "));
    var up = await fetch("https://api.cloudinary.com/v1_1/" + CLOUD + "/video/upload", { method: "POST", body: fd });
    var ud = await up.json().catch(function () { return {}; });
    if (!up.ok || !ud.secure_url) throw new Error((ud.error && ud.error.message) || "Couldn't upload the voice clip.");
    var handle = (o.handle || name).replace(/[^A-Za-z0-9_]/g, "").slice(0, 30) || null;
    var row = { user_id: user.id, name: name, handle: handle, sample_url: ud.secure_url, source_url: o.file.name || null, model: o.model || "chatterbox", language: o.language || "en", consent: true };
    // Same name again (any case) = replace that voice's clip.
    var ex = (await list(client, user)).filter(function (v) { return v.name.toLowerCase() === name.toLowerCase(); })[0];
    if (ex) {
      var u = await client.from("voices").update({ sample_url: row.sample_url, source_url: row.source_url, consent: true, updated_at: new Date().toISOString() }).eq("id", ex.id);
      if (u.error) throw new Error(u.error.message);
      return Object.assign(ex, { sample_url: row.sample_url });
    }
    var r = await client.from("voices").insert(row).select().maybeSingle();
    if (r.error) throw new Error(/row-level|policy/i.test(r.error.message) ? "Your account can't save voices yet. Ask the admin for access." : r.error.message);
    return r.data;
  }

  async function rename(client, id, name) {
    var h = String(name).replace(/[^A-Za-z0-9_]/g, "").slice(0, 30) || null;
    var r = await client.from("voices").update({ name: String(name).trim().slice(0, 60), handle: h, updated_at: new Date().toISOString() }).eq("id", id);
    if (r.error) throw new Error(r.error.message);
  }
  async function remove(client, id) { var r = await client.from("voices").delete().eq("id", id); if (r.error) throw new Error(r.error.message); }

  window.AIRH_VOICES = { cfg: cfg, freshCfg: freshCfg, isAdmin: isAdmin, list: list, match: match, sampleFile: sampleFile, save: save, rename: rename, remove: remove, norm: norm };
})();
