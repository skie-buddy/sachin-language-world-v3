/* ============================================================================
   Sachin Language World v2
   Plain static app: hash routing, no build step, no external requests except
   same-origin JSON packs under data/. All learner state lives in localStorage.

   Data loaded at runtime (relative paths, GitHub-Pages safe):
     data/packs/{ja,zh,de,es,fr,it}.json   starter curriculum packs
     data/sources.json                      source/licence register
     data/imported/manifest.json            dataset manifest (totals + chunks)
     data/imported/{lang}-{level}.json      imported dictionary level chunks
     data/imported/kanji-{n}.json           KANJIDIC2 kanji chunks (lazy)
     data/imported/hanzi-{n}.json           hanzi chunks (lazy)
     data/imported/conj-{lang}.json         verb conjugations (lazy)
     data/imported/examples-{lang}.json     Tatoeba examples (lazy, optional)
     data/grammar/{lang}.json               full grammar pack by level
   Every fetch degrades gracefully: a missing pack shows a clear error state,
   never a crash, and the rest of the app keeps working.

   Spaced repetition: SM-2 (Wozniak, 1990) — see sm2Grade() for the exact
   algorithm and the two documented adaptations for Again/Hard.
   ============================================================================ */
'use strict';

/* ---------------- Language configuration ---------------- */
const LANGS = {
  ja: { code:'ja', name:'Japanese',        native:'日本語',   framework:'JLPT', levels:['N5','N4','N3','N2','N1'], exam:'JLPT-style practice (unofficial)', tts:'ja-JP', script:'Hiragana · Katakana · Kanji', blurb:'Kana, kanji, particles and polite, precise expression — from first greetings to N1 reading.' },
  zh: { code:'zh', name:'Mandarin Chinese',native:'中文',     framework:'HSK',  levels:['HSK1','HSK2','HSK3','HSK4','HSK5','HSK6','HSK7','HSK8','HSK9'], exam:'HSK-style practice (unofficial)', tts:'zh-CN', script:'Simplified characters · Pinyin · Tones', blurb:'Characters, pinyin, tones and classifiers — the full HSK 1–9 ladder in one place.' },
  de: { code:'de', name:'German',          native:'Deutsch',  framework:'CEFR', levels:['A1','A2','B1','B2','C1','C2'], exam:'Goethe-style practice (unofficial)', tts:'de-DE', script:'Latin alphabet · Umlauts · ß', blurb:'Articles, cases and compound words, organised by CEFR level from A1 to C2.' },
  es: { code:'es', name:'Spanish',         native:'Español',  framework:'CEFR', levels:['A1','A2','B1','B2','C1','C2'], exam:'DELE-style practice (unofficial)', tts:'es-ES', script:'Latin alphabet · Accents · ñ', blurb:'Ser and estar, subjunctive and regional variety — Spain and Latin America both noted.' },
  fr: { code:'fr', name:'French',          native:'Français', framework:'CEFR', levels:['A1','A2','B1','B2','C1','C2'], exam:'DELF/DALF-style practice (unofficial)', tts:'fr-FR', script:'Latin alphabet · Accents · Liaison', blurb:'Gender, liaison, nasal vowels and elegant sentence-building, A1 to C2.' },
  it: { code:'it', name:'Italian',         native:'Italiano', framework:'CEFR', levels:['A1','A2','B1','B2','C1','C2'], exam:'CILS/CELI-style practice (unofficial)', tts:'it-IT', script:'Latin alphabet · Double consonants', blurb:'Articles, plurals, avere/essere and musical pronunciation, A1 to C2.' }
};
const LANG_CODES = Object.keys(LANGS);
const FOCUS_AREAS = ['vocabulary','grammar','reading','listening','speaking','writing','characters','exam practice'];
const MINUTE_CHOICES = [5,10,15,20,30,45,60];

/* ---------------- localStorage state ----------------
   Keys: la_profile, la_srs, la_vocab_state, la_mistakes, la_activity,
         la_settings, la_drafts.  Nothing ever leaves the browser. */
const store = {
  get(key, fallback){
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch(e){ return fallback; }
  },
  set(key, value){
    try { localStorage.setItem(key, JSON.stringify(value)); } catch(e){ /* storage full/blocked: app still runs in-memory */ }
  },
  remove(key){ try { localStorage.removeItem(key); } catch(e){} }
};
function defaultProfile(){
  return {
    targets:['ja'], active:'ja',
    levels:{ ja:'N5', zh:'HSK1', de:'A1', es:'A1', fr:'A1', it:'A1' }, goal:'general fluency',
    minutes:20, focus:['vocabulary','grammar','reading'],
    newPerDay:10, maxReviews:50, onboarded:false
  };
}
const __hadProfile = !!localStorage.getItem('la_profile');
let profile  = Object.assign(defaultProfile(), store.get('la_profile', {}));
profile.levels = Object.assign(defaultProfile().levels, profile.levels || {});
if (!LANGS[profile.active]) profile.active = 'ja';
let settings = Object.assign({ theme: document.documentElement.dataset.theme || 'light' }, store.get('la_settings', {}));
let srs         = store.get('la_srs', { cards:{} });            // {cards:{id:card}}
let vocabState  = store.get('la_vocab_state', {});              // {id:{saved,learned,difficult,note,lang}}
let mistakes    = store.get('la_mistakes', []);                 // [{date,lang,skill,topic,question,chosen,correct}]
let activity    = store.get('la_activity', []);                 // [{date,type,language,detail,score}]
let drafts      = store.get('la_drafts', {});                   // {key:{text,checks,updated,completed,...}}
if (!srs.cards) srs = { cards:{} };
const saveProfile  = () => store.set('la_profile', profile);
const saveSettings = () => store.set('la_settings', settings);
const saveSrs      = () => store.set('la_srs', srs);
const saveVocab    = () => store.set('la_vocab_state', vocabState);
const saveMistakes = () => store.set('la_mistakes', mistakes);
const saveActivity = () => store.set('la_activity', activity);
const saveDrafts   = () => store.set('la_drafts', drafts);
/* Migration: anyone with saved profile/activity is an existing user — never
   force them through onboarding or reset their level. */
if (!profile.onboarded && (__hadProfile || activity.length || Object.keys(srs.cards).length)){ profile.onboarded = true; saveProfile(); }


function logActivity(type, detail, score){
  activity.push({ date:new Date().toISOString(), type, language:profile.active, detail:detail||'', score:(score===undefined?null:score) });
  if (activity.length > 2000) activity = activity.slice(-2000);
  saveActivity();
}
function recordMistake(skill, topic, question, chosen, correct){
  mistakes.push({ date:new Date().toISOString(), lang:profile.active, skill, topic:topic||skill, question:String(question||''), chosen:String(chosen||''), correct:String(correct||'') });
  if (mistakes.length > 500) mistakes = mistakes.slice(-500);
  saveMistakes();
}

/* ---------------- Small utilities ---------------- */
const $  = (sel, root) => (root||document).querySelector(sel);
const $$ = (sel, root) => Array.from((root||document).querySelectorAll(sel));
function esc(v){
  return String(v==null?'':v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
const shuffle = arr => { const a = arr.slice(); for (let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; };
const sample  = (arr,n) => shuffle(arr).slice(0,n);
const todayKey = (d) => { const x = d ? new Date(d) : new Date(); return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0'); };
function levelIndex(lang, level){
  const levels = (packCache[lang] && packCache[lang].levels && packCache[lang].levels.length) ? packCache[lang].levels : LANGS[lang].levels;
  const norm = s => String(s||'').toUpperCase().replace(/\s+/g,'');
  let i = levels.findIndex(l => norm(l) === norm(level));
  if (i < 0) i = LANGS[lang].levels.findIndex(l => norm(l) === norm(level));
  return i;
}
function levelsFor(lang){
  const p = packCache[lang];
  return (p && Array.isArray(p.levels) && p.levels.length) ? p.levels : LANGS[lang].levels;
}
function activeLang(){ return LANGS[profile.active]; }
function activeLevel(){ return profile.levels[profile.active] || LANGS[profile.active].levels[0]; }
function download(filename, text){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type:'application/json'}));
  a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
}
function speak(text, langCode, rate){
  /* Browser speech synthesis — always labelled "Synthetic speech" in the UI. */
  if (!('speechSynthesis' in window)) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(String(text||''));
  u.lang = (LANGS[langCode] || activeLang()).tts;
  u.rate = rate || 0.92;
  speechSynthesis.speak(u); return true;
}
/* Frequency ranks >= 1,000,000 are a sort sentinel in the imported data
   (notably zh), NOT a real rank: never display them, and sort them last. */
function displayRank(rank){
  return (typeof rank === 'number' && isFinite(rank) && rank > 0 && rank < 1000000) ? rank : null;
}
function rankSortValue(rank){ const r = displayRank(rank); return r == null ? 1e9 : r; }
const ttsBtn = (text, langCode, label) =>
  `<button type="button" class="btn secondary small tts-btn" data-speak="${esc(text)}" data-speak-lang="${esc(langCode||profile.active)}" aria-label="Listen (synthetic speech): ${esc(label||text)}">▶ Synthetic speech</button>`;

/* ---------------- Data loading (starter packs + sources) ---------------- */
const packCache = {};        // code -> pack object | null (failed)
const packErrors = {};       // code -> error message
const packPromises = {};
function loadPack(code){
  if (packCache[code] !== undefined) return Promise.resolve(packCache[code]);
  if (packPromises[code]) return packPromises[code];
  packPromises[code] = fetch('data/packs/' + code + '.json')
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(pack => { packCache[code] = normalisePack(code, pack); return packCache[code]; })
    .catch(err => { packCache[code] = null; packErrors[code] = err.message; return null; });
  return packPromises[code];
}
function normalisePack(code, pack){
  pack = pack || {};
  pack.language = pack.language || code;
  pack.name = pack.name || LANGS[code].name;
  pack.nativeName = pack.nativeName || LANGS[code].native;
  pack.framework = pack.framework || LANGS[code].framework;
  pack.levels = (Array.isArray(pack.levels) && pack.levels.length) ? pack.levels : LANGS[code].levels;
  pack.examName = pack.examName || LANGS[code].exam;
  ['vocab','grammar','readings','speaking','writing'].forEach(k => { if (!Array.isArray(pack[k])) pack[k] = []; });
  pack.characters = pack.characters || { title:'Characters', intro:'', groups:[], notes:[] };
  pack.pronunciation = pack.pronunciation || { title:'Pronunciation', points:[] };
  pack.exam = pack.exam || { title:'Practice exam', note:'', minutes:10, questions:[] };
  return pack;
}
let sourcesCache; let sourcesPromise;
function loadSources(){
  if (sourcesCache !== undefined) return Promise.resolve(sourcesCache);
  if (sourcesPromise) return sourcesPromise;
  sourcesPromise = fetch('data/sources.json')
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(j => { sourcesCache = j; return j; })
    .catch(() => { sourcesCache = null; return null; });
  return sourcesPromise;
}
function packErrorHtml(code){
  const L = LANGS[code];
  return `<div class="notice error" role="alert"><strong>The ${esc(L.name)} starter pack could not be loaded</strong>
    (data/packs/${code}.json${packErrors[code] ? ' — ' + esc(packErrors[code]) : ''}).
    The pack may not have been published yet, or you may be offline / opening the file directly instead of through a web server.
    Everything else — your profile, flashcards already saved, progress — still works.
    <div class="btn-row"><button class="btn secondary small" data-retry-pack="${code}">Try again</button>
    <a class="btn secondary small" href="#/dashboard">Back to dashboard</a></div></div>`;
}

/* ---------------- Imported datasets (chunked, lazy-loaded) ----------------
   v2 contract: data/imported/manifest.json (version 2) lists, per language,
   level chunks (ja-N5.json … ja-extra-1.json, zh-HSK1.json …, de-A1.json …),
   kanji chunks (kanji-1.json …), hanzi chunks (hanzi-1.json …) and example
   files. Totals are large (ja ~190k), so chunks load ON DEMAND only:
     loadImportedLevel(code, level)  one level's chunk(s)
     loadImportedAll(code)           every chunk, progressively (explicit
                                     "All levels" search only)
   Each chunk is fetched once and cached. If the manifest is missing or is
   the old v1 shape (single data/imported/{lang}.json, kanji.json), we fall
   back to those single files so an old deploy keeps working.
   Vocab entry arrays: [headword, reading, gloss, pos, rank, source_id, meta,
   level]. Kanji: [char, on, kun, meaning, strokes, grade, source_id, freq,
   jlpt]. Hanzi: [char, pinyin, meaning, strokes, freq_rank, level,
   source_id]. */
function normLevel(s){ return String(s == null ? '' : s).toUpperCase().replace(/[\s_-]+/g, ''); }
function formatLevel(code, level){
  const n = normLevel(level);
  if (!n || n === 'EXTRA') return '';
  if (code === 'ja') return /^[1-5]$/.test(n) ? 'N' + n : n;
  if (code === 'zh') return /^[1-9]$/.test(n) ? 'HSK' + n : n;
  return n;
}
function fetchJson(path){
  return fetch(path).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
}
let manifestCache, manifestPromise;
function loadManifest(){
  if (manifestCache !== undefined) return Promise.resolve(manifestCache);
  if (manifestPromise) return manifestPromise;
  manifestPromise = fetchJson('data/imported/manifest.json')
    .then(raw => { manifestCache = normaliseManifest(raw); return manifestCache; })
    .catch(() => { manifestCache = null; return null; });
  return manifestPromise;
}
function normaliseManifest(raw){
  if (!raw || typeof raw !== 'object') return null;
  const out = { version: raw.version || 1, updated_at: raw.updated_at || '', packs:{}, kanji:null, hanzi:null, examples:{} };
  const packs = raw.packs || {};
  LANG_CODES.forEach(code => {
    let p = packs[code];
    if (!p && code === 'ja') p = raw.jmdict;                       /* v1 shape */
    if (!p && raw[code] && raw[code].file) p = raw[code];          /* v1 shape */
    if (!p) return;
    const chunks = Array.isArray(p.chunks) && p.chunks.length ? p.chunks : null;
    const levelCounts = {};
    if (chunks) chunks.forEach(c => {
      const k = normLevel(c.level) || 'EXTRA';
      levelCounts[k] = (levelCounts[k] || 0) + (c.count || 0);
    });
    out.packs[code] = {
      language: code, source: p.source || '', source_url: p.source_url || '',
      license: p.license || '', attribution: p.attribution || '',
      version: p.version || '', imported_at: p.imported_at || '',
      total: p.total != null ? p.total : (p.count != null ? p.count
        : (chunks ? chunks.reduce((s,c) => s + (c.count || 0), 0) : null)),
      level_method: p.level_method || '', level_note: p.level_note || '',
      chunks, file: p.file || null, levelCounts
    };
  });
  const normChar = (sec, fallback) => {
    const s = sec || fallback;
    if (!s) return null;
    const chunks = Array.isArray(s.chunks) && s.chunks.length ? s.chunks : null;
    return { source: s.source || '', license: s.license || '', attribution: s.attribution || '',
      version: s.version || '', file: s.file || null, chunks,
      total: s.total != null ? s.total : (s.count != null ? s.count
        : (chunks ? chunks.reduce((a,c) => a + (c.count || 0), 0) : null)) };
  };
  out.kanji = normChar(raw.kanji, raw.kanjidic2);
  out.hanzi = normChar(raw.hanzi, null);
  if (raw.examples && typeof raw.examples === 'object' && !Array.isArray(raw.examples))
    LANG_CODES.forEach(c => { if (raw.examples[c]) out.examples[c] = raw.examples[c]; });
  LANG_CODES.forEach(c => {
    const ex = packs['examples-' + c];
    if (ex && !out.examples[c])
      out.examples[c] = { file: ex.file || ('examples-' + c + '.json'), count: ex.count, source: ex.source, license: ex.license };
  });
  return out;
}
function manifestPack(code){ return manifestCache && manifestCache.packs ? manifestCache.packs[code] : null; }
function levelCountFromManifest(code, level){
  const p = manifestPack(code);
  if (!p) return null;
  if (normLevel(level) === 'ALL') return p.total;
  const n = p.levelCounts[normLevel(level) || 'EXTRA'];
  return n == null ? null : n;
}
function levelConfidenceWording(packMeta, level){
  if (packMeta && packMeta.level_note) return packMeta.level_note;
  if (packMeta && packMeta.level_method)
    return /freq/i.test(packMeta.level_method)
      ? 'frequency-based estimate (' + packMeta.level_method + ')' : packMeta.level_method;
  return level ? 'estimated' : 'ungraded';
}
function importedEntry(code, raw, e, packMeta){
  const meta = (e && e[6]) || {};
  const headword = e[0] || '', reading = e[1] || '';
  const transcription = meta.romaji || meta.pinyin || meta.ipa || (code === 'zh' ? reading : '');
  const level = formatLevel(code, (e && e[7]) || meta.level || raw.level || '');
  const obj = {
    id: 'imp-' + code + '-' + (e[5] != null && e[5] !== '' ? e[5] : (headword + '|' + reading)),
    headword, reading, transcription,
    gloss: e[2] || '', pos: e[3] || '', level, topic: 'imported dictionary',
    rank: displayRank(e[4]), source_id: (e[5] != null ? String(e[5]) : ''),
    meta, example: null, imported: true,
    provenance: { source_name: raw.source || (packMeta && packMeta.source) || 'Imported dataset',
      license: raw.license || (packMeta && packMeta.license) || '', ai_assisted: false,
      human_reviewed: false, level_confidence: levelConfidenceWording(packMeta, level) }
  };
  const _ep = engPronunciation(obj, code);
  obj._search = [headword, reading, transcription, obj.gloss, obj.pos, meta.traditional || '', meta.article || '', meta.plural || '',
    _ep ? _ep.text.replace(/-/g, ' ') + ' ' + _ep.text : '']
    .join(' ').toLowerCase();
  return obj;
}
const chunkCache = {};       /* file -> {file, level, count, entries} */
const chunkPromises = {};
function loadVocabChunk(code, chunk, packMeta){
  const file = chunk.file;
  if (chunkCache[file]) return Promise.resolve(chunkCache[file]);
  if (chunkPromises[file]) return chunkPromises[file];
  chunkPromises[file] = fetchJson('data/imported/' + file)
    .then(raw => {
      const meta = Object.assign({}, packMeta,
        (!packMeta.level_note && raw.level_note) ? { level_note: raw.level_note } : {},
        (!packMeta.level_method && raw.level_method) ? { level_method: raw.level_method } : {});
      const entries = (raw.entries || []).map(e => importedEntry(code, raw, e, meta));
      chunkCache[file] = { file, level: chunk.level || '', count: raw.count || entries.length,
        entries, source: raw.source || '', license: raw.license || '' };
      return chunkCache[file];
    })
    .catch(() => { chunkCache[file] = { file, level: chunk.level || '', count: 0, entries: [], error: true }; return chunkCache[file]; });
  return chunkPromises[file];
}
async function loadVocabChunks(code, chunks, packMeta, onProgress){
  const results = new Array(chunks.length);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < chunks.length){
      const i = next++;
      results[i] = await loadVocabChunk(code, chunks[i], packMeta);
      done++;
      if (onProgress) onProgress(done, chunks.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, chunks.length)) }, worker));
  const entries = [];
  results.forEach(r => { if (r) for (const e of r.entries) entries.push(e); });
  const first = results.find(r => r && r.source);
  return { source: packMeta.source || (first && first.source) || 'Imported dataset',
    license: packMeta.license || (first && first.license) || '',
    version: packMeta.version || '', imported_at: packMeta.imported_at || '',
    count: entries.length, total: packMeta.total, levelCounts: packMeta.levelCounts,
    level_note: packMeta.level_note || '', level_method: packMeta.level_method || '',
    entries, chunksLoaded: done, chunksTotal: chunks.length, fallback: false };
}
const importedCache = {};    /* v1 single-file fallback cache */
const importedPromises = {};
function loadImportedV1(code, packMeta){
  if (importedCache[code] !== undefined) return Promise.resolve(importedCache[code]);
  if (importedPromises[code]) return importedPromises[code];
  const file = (packMeta && packMeta.file) || (code + '.json');
  importedPromises[code] = fetchJson('data/imported/' + file)
    .then(raw => {
      const entries = (raw.entries || []).map(e => importedEntry(code, raw, e, packMeta));
      importedCache[code] = { source: raw.source || (packMeta && packMeta.source) || 'Imported dataset',
        license: raw.license || (packMeta && packMeta.license) || '', version: raw.version || '',
        imported_at: raw.imported_at || '', count: raw.count || entries.length,
        total: packMeta ? packMeta.total : (raw.count || entries.length),
        levelCounts: packMeta ? packMeta.levelCounts : {}, level_note: '', level_method: '',
        entries, fallback: true };
      return importedCache[code];
    })
    .catch(() => { importedCache[code] = null; return null; });
  return importedPromises[code];
}
async function loadImportedLevel(code, level, onProgress){
  const manifest = await loadManifest();
  const packMeta = manifest && manifest.packs[code];
  const want = normLevel(level);
  if (packMeta && packMeta.chunks && packMeta.chunks.length){
    const chunks = packMeta.chunks.filter(c => {
      const cl = normLevel(c.level);
      if (!want || want === 'ALL') return true;
      if (want === 'EXTRA') return !cl || cl === 'EXTRA';
      return cl === want;
    });
    if (onProgress) onProgress(0, chunks.length);
    return loadVocabChunks(code, chunks, packMeta, onProgress);
  }
  /* Old deploy / no v2 manifest: first try the conventional chunk filenames
     ({code}-{level}.json, {code}-extra-{n}.json) in case chunk files are
     already published ahead of the manifest; then the v1 single file. */
  const guessed = await loadGuessedChunks(code, level, packMeta, onProgress);
  if (guessed) return guessed;
  const v1 = await loadImportedV1(code, packMeta);
  if (!v1) return null;
  const hasLevels = v1.entries.some(v => v.level);
  const entries = (want && want !== 'ALL' && want !== 'EXTRA' && hasLevels)
    ? v1.entries.filter(v => normLevel(v.level) === want) : v1.entries;
  return Object.assign({}, v1, { entries, count: entries.length });
}
async function loadGuessedChunks(code, level, packMeta, onProgress){
  const want = normLevel(level);
  const meta = packMeta || { source:'', license:'', levelCounts:{}, level_note:'', level_method:'' };
  const levelFiles = LANGS[code].levels.map(l => ({ file: code + '-' + l + '.json', level: l }));
  const probeExtra = async () => {
    const found = [];
    for (let i = 1; i <= 40; i++){
      const chunk = { file: code + '-extra-' + i + '.json', level: '' };
      const res = await loadVocabChunk(code, chunk, meta);
      if (res.error || !res.entries.length) break;
      found.push(chunk);
    }
    return found;
  };
  let chunks = [];
  if (want && want !== 'ALL' && want !== 'EXTRA'){
    const levelName = LANGS[code].levels.find(l => normLevel(l) === want) || level;
    chunks = [{ file: code + '-' + levelName + '.json', level: levelName }];
  } else if (want === 'EXTRA'){
    chunks = await probeExtra();
  } else {
    chunks = levelFiles.concat(await probeExtra());
  }
  if (!chunks.length) return null;
  if (onProgress) onProgress(0, chunks.length);
  const ds = await loadVocabChunks(code, chunks, meta, onProgress);
  return ds.entries.length ? ds : null;
}
function loadImportedAll(code, onProgress){ return loadImportedLevel(code, 'all', onProgress); }
/* Legacy helper: the active level's chunk only — never the whole dictionary. */
function loadImported(code){
  return loadImportedLevel(code, profile.levels[code] || LANGS[code].levels[0]);
}
/* Kanji + hanzi share one chunked loader. */
const charCache = {};        /* kind -> dataset | null */
const charPromises = {};
function kanjiEntry(e){
  const jlpt = formatLevel('ja', e[8] == null ? '' : e[8]);
  const freq = displayRank(e[7]);
  return { char: e[0] || '', on: e[1] || '', kun: e[2] || '', meaning: e[3] || '',
    strokes: (typeof e[4] === 'number' ? e[4] : null),
    grade: (typeof e[5] === 'number' ? e[5] : null),
    source_id: (e[6] != null ? String(e[6]) : ''), freq, jlpt,
    _search: [e[0], e[1], e[2], e[3]].join(' ').toLowerCase() };
}
function hanziEntry(e){
  return { char: e[0] || '', pinyin: e[1] || '', meaning: e[2] || '',
    strokes: (typeof e[3] === 'number' ? e[3] : null),
    freq: displayRank(e[4]),
    level: formatLevel('zh', e[5] || ''),
    source_id: (e[6] != null ? String(e[6]) : ''),
    _search: [e[0], e[1], e[2]].join(' ').toLowerCase() };
}
function loadCharDataset(kind, onProgress){
  if (charCache[kind] !== undefined) return Promise.resolve(charCache[kind]);
  if (charPromises[kind]) return charPromises[kind];
  const convert = kind === 'kanji' ? kanjiEntry : hanziEntry;
  charPromises[kind] = (async () => {
    const manifest = await loadManifest();
    const sec = manifest && manifest[kind];
    let entries = [], source = '', license = '', attribution = '', total = null;
    if (sec && sec.chunks && sec.chunks.length){
      source = sec.source; license = sec.license; attribution = sec.attribution; total = sec.total;
      const results = new Array(sec.chunks.length);
      let next = 0, done = 0;
      if (onProgress) onProgress(0, sec.chunks.length);
      const worker = async () => {
        while (next < sec.chunks.length){
          const i = next++;
          try { results[i] = await fetchJson('data/imported/' + sec.chunks[i].file); }
          catch (err) { results[i] = null; }
          done++;
          if (onProgress) onProgress(done, sec.chunks.length);
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, sec.chunks.length) }, worker));
      results.forEach(raw => {
        if (!raw) return;
        if (!source) source = raw.source || '';
        if (!license) license = raw.license || '';
        (raw.entries || []).forEach(e => entries.push(convert(e)));
      });
    } else {
      /* Fallbacks: conventional chunk files ({kind}-1.json, -2.json, …)
         published ahead of the manifest, else the v1 single file. */
      for (let i = 1; i <= 40; i++){
        try {
          const raw = await fetchJson('data/imported/' + kind + '-' + i + '.json');
          if (!source) source = raw.source || '';
          if (!license) license = raw.license || '';
          if (!attribution) attribution = raw.attribution || '';
          (raw.entries || []).forEach(e => entries.push(convert(e)));
          if (onProgress) onProgress(i, i);
        } catch (err) { break; }
      }
      if (!entries.length){
        const files = kind === 'kanji'
          ? [(sec && sec.file) || 'kanji.json'] : ['hanzi.json'];
        for (const file of files){
          try {
            const raw = await fetchJson('data/imported/' + file);
            source = raw.source || (sec && sec.source) || '';
            license = raw.license || (sec && sec.license) || '';
            attribution = raw.attribution || '';
            total = raw.count || (raw.entries || []).length;
            entries = (raw.entries || []).map(convert);
            break;
          } catch (err) { /* try next candidate */ }
        }
      }
    }
    if (!entries.length){ charCache[kind] = null; return null; }
    charCache[kind] = { source: source || (kind === 'kanji' ? 'KANJIDIC2' : 'Imported hanzi dataset'),
      license: license || '', attribution, total: total != null ? total : entries.length,
      count: entries.length, entries };
    return charCache[kind];
  })();
  return charPromises[kind];
}
function loadKanji(onProgress){ return loadCharDataset('kanji', onProgress); }
function loadHanzi(onProgress){ return loadCharDataset('hanzi', onProgress); }
const examplesCache = {}; const examplesPromises = {};
function loadExamples(code){
  if (examplesCache[code] !== undefined) return Promise.resolve(examplesCache[code]);
  if (examplesPromises[code]) return examplesPromises[code];
  examplesPromises[code] = loadManifest().then(manifest => {
    const meta = manifest && manifest.examples[code];
    return fetchJson('data/imported/' + ((meta && meta.file) || ('examples-' + code + '.json')));
  }).then(raw => {
    examplesCache[code] = { source: raw.source || 'Tatoeba', license: raw.license || '',
      count: raw.count || (raw.entries || []).length,
      entries: (raw.entries || []).map(e => ({ id: e[0], target: e[1] || '', en: e[2] || '', license: e[3] || raw.license || '' })) };
    return examplesCache[code];
  }).catch(() => { examplesCache[code] = null; return null; });
  return examplesPromises[code];
}
function findExamples(code, headword, cap){
  const pack = examplesCache[code];
  if (!pack || !headword) return [];
  const out = [];
  for (const ex of pack.entries){
    if (ex.target && ex.target.includes(headword)){ out.push(ex); if (out.length >= (cap || 3)) break; }
  }
  return out;
}

/* ---------------- Grammar packs + conjugations ----------------
   data/grammar/{lang}.json: flat {grammar:[points]} in the v1 starter
   schema. Merged with starter-pack grammar, deduped by id/title, grammar
   file preferred. Missing file => starter grammar only.
   data/imported/conj-{de,es,fr,it}.json: {verbs:[{infinitive, gloss, level,
   rank, forms:{tag:form}}]}. */
const grammarCache = {}; const grammarPromises = {};
function normaliseGrammarPoint(p, packMeta){
  const meta = packMeta || {};
  return Object.assign({}, p, {
    form: p.form || p.pattern || '',
    exercise: p.exercise || (Array.isArray(p.exercises) ? p.exercises[0] : null) || null,
    provenance: p.provenance || {
      source_name: meta.source || 'Sachin Language World grammar pack (original)',
      license: meta.license || '', ai_assisted: meta.ai_assisted !== false,
      human_reviewed: !!meta.human_reviewed, level_confidence: 'estimated' }
  });
}
function loadGrammarPack(code){
  if (grammarCache[code] !== undefined) return Promise.resolve(grammarCache[code]);
  if (grammarPromises[code]) return grammarPromises[code];
  grammarPromises[code] = fetchJson('data/grammar/' + code + '.json')
    .then(raw => {
      const points = (raw.grammar || []).map(p => normaliseGrammarPoint(p, raw));
      grammarCache[code] = { source: raw.source || 'Sachin Language World grammar pack (original)',
        license: raw.license || '', ai_assisted: raw.ai_assisted !== false,
        human_reviewed: !!raw.human_reviewed, count: raw.count || points.length, points };
      return grammarCache[code];
    })
    .catch(() => { grammarCache[code] = null; return null; });
  return grammarPromises[code];
}
async function mergedGrammar(code){
  const [pack, grammarPack] = await Promise.all([loadPack(code), loadGrammarPack(code)]);
  const seenId = new Set(), seenTitle = new Set(), points = [];
  const add = (p, origin) => {
    const id = p.id || '', title = String(p.title || '').trim().toLowerCase();
    if ((id && seenId.has(id)) || (title && seenTitle.has(title))) return;
    if (id) seenId.add(id);
    if (title) seenTitle.add(title);
    points.push(Object.assign({}, p, { _origin: origin }));
  };
  if (grammarPack) grammarPack.points.forEach(p => add(p, 'grammar pack'));
  if (pack) pack.grammar.forEach(p => add(normaliseGrammarPoint(p,
    { source: 'Sachin Language World starter pack (original)', license: 'CC BY 4.0 (project content)', ai_assisted: true }),
    'starter pack'));
  return { pack, grammarPack, points };
}
function grammarCountsByLevel(points){
  const counts = {};
  points.forEach(p => { const k = normLevel(p.level); if (k) counts[k] = (counts[k] || 0) + 1; });
  return counts;
}
const conjCache = {}; const conjPromises = {};
function loadConjugations(code){
  if (conjCache[code] !== undefined) return Promise.resolve(conjCache[code]);
  if (conjPromises[code]) return conjPromises[code];
  conjPromises[code] = fetchJson('data/imported/conj-' + code + '.json')
    .then(raw => {
      const verbs = (raw.verbs || []).map(v => Object.assign({}, v, {
        level: formatLevel(code, v.level || ''),
        forms: v.forms || {},
        _search: [v.infinitive, v.gloss].join(' ').toLowerCase()
      }));
      conjCache[code] = { source: raw.source || 'Kaikki / Wiktextract (Wiktionary)',
        license: raw.license || '', count: raw.count || verbs.length, verbs };
      return conjCache[code];
    })
    .catch(() => { conjCache[code] = null; return null; });
  return conjPromises[code];
}

/* ---------------- Shared level selector ----------------
   One component for Vocabulary / Grammar / Kanji / Hanzi / Conjugations /
   Flashcards / Drills / Exam. It defaults to the user's level for the active
   language, and choosing a real level UPDATES profile.levels[active] (saved
   + header badge), so every page agrees. "All levels" / "Extra" are
   session-only browsing scopes and never overwrite the profile level. */
function levelSelectorHtml(opts){
  const code = opts.code || profile.active;
  const levels = levelsFor(code);
  const counts = opts.counts || {};
  const unit = opts.unit || 'words';
  const value = opts.value || profile.levels[code] || levels[0];
  const opt = (val, label) =>
    `<option value="${esc(val)}"${normLevel(val) === normLevel(value) ? ' selected' : ''}>${esc(label)}</option>`;
  const countLabel = (level, n) => n == null ? level : level + ' · ' + Number(n).toLocaleString() + ' ' + unit;
  let options = '';
  if (opts.includeAll) options += opt('all', countLabel('All levels', opts.total));
  options += levels.map(l => opt(l, countLabel(l, counts[normLevel(l)]))).join('');
  if (opts.includeExtra && counts.EXTRA) options += opt('extra', countLabel('Extra (beyond levels)', counts.EXTRA));
  return `<label class="level-selector"><span>${esc(opts.label || 'Level')}</span>
    <select id="${esc(opts.id)}" data-level-selector aria-label="${esc(opts.label || 'Level')}">${options}</select></label>`;
}
function bindLevelSelector(el, onChange, code){
  if (!el) return;
  el.addEventListener('change', () => {
    const v = el.value;
    if (v && normLevel(v) !== 'ALL' && normLevel(v) !== 'EXTRA'){
      profile.levels[code || profile.active] = v;
      saveProfile(); syncHeader();
    }
    if (onChange) onChange(v);
  });
}
function loadStatusHtml(id, text){
  return `<div class="load-status" id="${esc(id)}" role="status">
    <span class="small muted">${esc(text)}</span>
    <div class="progressbar"><i style="width:0%"></i></div></div>`;
}
function updateLoadStatus(id, done, total, label){
  const box = document.getElementById(id);
  if (!box) return;
  const pct = total ? Math.round(done / total * 100) : 100;
  box.innerHTML = `<span class="small muted">${esc(label || 'Loading dataset')} — chunk ${done} of ${total} (${pct}%)</span>
    <div class="progressbar" role="img" aria-label="${esc(label || 'Loading')} ${pct} percent"><i style="width:${pct}%"></i></div>`;
}

/* ---------------- Provenance rendering ---------------- */
function provenanceHtml(prov, extra){
  if (!prov && !extra) return '';
  const p = prov || {};
  const rows = [];
  if (p.source_name) rows.push(['Source', p.source_name]);
  if (p.license) rows.push(['Licence', p.license]);
  if (extra && extra.source_id) rows.push(['Source ID', extra.source_id]);
  if (extra && displayRank(extra.rank) != null) rows.push(['Frequency rank', '#' + displayRank(extra.rank).toLocaleString()]);
  if (p.level_confidence) rows.push(['Level confidence', p.level_confidence]);
  rows.push(['AI-assisted', p.ai_assisted ? 'yes — labelled as such' : 'no']);
  rows.push(['Human reviewed', p.human_reviewed ? 'yes' : 'not yet']);
  return `<div class="card" style="margin-top:1rem"><h3>Source &amp; provenance</h3>
    <table><tbody>${rows.map(r => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
    <p class="small muted">Full register: <a href="#/sources">Sources &amp; licences</a>.</p></div>`;
}
/* ---------------- English pronunciation (approx.) ----------------
   Deterministic respelling derived ONLY from data already on the entry:
   Japanese kana reading, Mandarin pinyin, or IPA (de/es/fr/it). When a
   European entry has no IPA in the dataset, a labelled spelling-rules
   fallback is used. This is an approximate guide for English speakers —
   never exact/native; the original kana/pinyin/IPA and the (synthetic)
   audio stay beside it. */
function engSyllabify(tokens){
  /* tokens: [{t:text, v:isVowel, stress, brk}] -> hyphenated string */
  const sylls = []; let cur = [], stressNext = false;
  const flush = () => { if (cur.length){ sylls.push(cur); cur = []; } };
  for (let i = 0; i < tokens.length; i++){
    const tk = tokens[i];
    if (tk.brk){ flush(); continue; }
    if (tk.stress){ stressNext = true; continue; }
    if (tk.v && cur.some(x => x.v)){
      /* new vowel nucleus: move onset consonants to the new syllable */
      const cons = [];
      while (cur.length && !cur[cur.length - 1].v) cons.unshift(cur.pop());
      let onset = cons;
      if (cons.length >= 2 && !(cons.length === 2 && ['w','y'].includes(cons[1].t))) onset = cons.slice(1), cur.push(cons[0]);
      flush(); cur = onset;
    }
    if (stressNext && !cur.length){ tk._stress = true; stressNext = false; }
    else if (stressNext && tk.v){ cur.forEach(x => { x._stress = true; }); stressNext = false; }
    cur.push(tk);
  }
  flush();
  const parts = sylls.map(s => s.map(x => x.t).join('')).filter(Boolean);
  const stressed = sylls.map(s => s.some(x => x._stress));
  return parts.map((p, i) => (parts.length > 1 && stressed[i]) ? p.toUpperCase() : p).join('-');
}
const JA_ENG = { 'あ':'ah','い':'ee','う':'oo','え':'eh','お':'oh',
  'か':'kah','き':'kee','く':'koo','け':'keh','こ':'koh',
  'さ':'sah','し':'shee','す':'soo','せ':'seh','そ':'soh',
  'た':'tah','ち':'chee','つ':'tsoo','て':'teh','と':'toh',
  'な':'nah','に':'nee','ぬ':'noo','ね':'neh','の':'noh',
  'は':'hah','ひ':'hee','ふ':'foo','へ':'heh','ほ':'hoh',
  'ま':'mah','み':'mee','む':'moo','め':'meh','も':'moh',
  'や':'yah','ゆ':'yoo','よ':'yoh',
  'ら':'rah','り':'ree','る':'roo','れ':'reh','ろ':'roh',
  'わ':'wah','を':'oh','ゐ':'ee','ゑ':'eh',
  'が':'gah','ぎ':'gee','ぐ':'goo','げ':'geh','ご':'goh',
  'ざ':'zah','じ':'jee','ず':'zoo','ぜ':'zeh','ぞ':'zoh',
  'だ':'dah','ぢ':'jee','づ':'zoo','で':'deh','ど':'doh',
  'ば':'bah','び':'bee','ぶ':'boo','べ':'beh','ぼ':'boh',
  'ぱ':'pah','ぴ':'pee','ぷ':'poo','ぺ':'peh','ぽ':'poh','ゔ':'voo' };
const JA_ENG_EXCEPT = { 'こんにちは':'kon-nee-chee-wah', 'こんばんは':'kon-bahn-wah',
  'ありがとう':'ah-ree-gah-toh', 'ありがとうございます':'ah-ree-gah-toh-goh-zah-ee-mahss',
  'です':'dess', 'ます':'mahss', 'は':'wah', 'へ':'eh', 'を':'oh', 'づ':'zoo' };
function kanaToEnglish(kana){
  let s = String(kana || '').replace(/[\s・]/g, '')
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  if (!/[ぁ-んー]/.test(s)) return '';
  if (JA_ENG_EXCEPT[s]) return JA_ENG_EXCEPT[s];
  const sylls = []; let geminate = false;
  for (let i = 0; i < s.length; i++){
    const c = s[i], next = s[i + 1] || '';
    if (c === 'っ'){ geminate = true; continue; }
    if (c === 'ー'){ continue; } /* vowel already spelled long (ah/ee/oo/eh/oh) */
    if (c === 'ん'){
      const nm = /[ばびぶべぼぱぴぷぺぽまみむめも]/.test(next) ? 'm' : 'n';
      if (sylls.length) sylls[sylls.length - 1] = sylls[sylls.length - 1].replace(/h$/, '') + nm; else sylls.push(nm);
      continue;
    }
    let base = JA_ENG[c];
    if (!base){
      if ('ぁぃぅぇぉ'.includes(c)) base = { 'ぁ':'ah','ぃ':'ee','ぅ':'oo','ぇ':'eh','ぉ':'oh' }[c];
      else continue;
    }
    if (next && 'ゃゅょ'.includes(next)){
      const stem = base.replace(/(ah|ee|oo|eh|oh)$/, '');
      const glide = { 'ゃ':'yah','ゅ':'yoo','ょ':'yoh' }[next];
      base = (stem.endsWith('sh') || stem.endsWith('ch') || stem === 'j')
        ? stem + glide.slice(1) : stem + glide;
      i++;
    } else if (next && 'ぁぃぇぉ'.includes(next) && (c === 'ふ' || c === 'て' || c === 'で' || c === 'う' || c === 'ゔ')){
      const stem = base.replace(/(ah|ee|oo|eh|oh)$/, '');
      base = stem + { 'ぁ':'ah','ぃ':'ee','ぇ':'eh','ぉ':'oh' }[next];
      i++;
    }
    if (geminate){
      const cons = (base.match(/^(sh|ch|ts|[bcdfghjklmnpqrstvwxyz])/) || [''])[0];
      if (sylls.length && cons) sylls[sylls.length - 1] += cons[0];
      geminate = false;
    }
    /* long-vowel spellings: とう/おお -> toh, せい/ええ -> seh/eh, etc. */
    const prev = sylls[sylls.length - 1] || '';
    if ((prev.endsWith('oh') && base === 'oo') || (prev.endsWith('eh') && base === 'ee') ||
        (prev.endsWith('ah') && base === 'ah') || (prev.endsWith('ee') && base === 'ee') ||
        (prev.endsWith('oo') && base === 'oo')) continue;
    sylls.push(base);
  }
  return sylls.join('-');
}
const PINYIN_TONES = {};
'āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ'.split('').forEach((c, i) => {
  PINYIN_TONES[c] = ['a','e','i','o','u','ü'][Math.floor(i / 4)] + ((i % 4) + 1);
});
const PINYIN_FINAL_ENG = { a:'ah', o:'oh', e:'uh', ai:'eye', ei:'ay', ao:'ow', ou:'oh',
  an:'ahn', en:'un', ang:'ahng', eng:'ung', ong:'ohng', er:'ar',
  ia:'yah', ie:'yeh', iao:'yow', iu:'yoh', ian:'yen', in:'een', iang:'yahng', ing:'eeng', iong:'yohng',
  ua:'wah', uo:'woh', uai:'why', ui:'way', uan:'wahn', un:'oon', uang:'wahng', ueng:'wung',
  'üe':'yoo-eh', 'üan':'yoo-en', 'ün':'yoon' };
function pinyinSyllableEng(initial, final){
  const init = { zh:'j', ch:'ch', sh:'sh', q:'ch', x:'sh', j:'j', z:'dz', c:'ts', r:'r' }[initial] || initial;
  if (final === 'i'){
    if (['zh','ch','sh','r','z','c','s'].includes(initial)) return init + 'uh';
    return init + 'ee';
  }
  if (final === 'u' && ['j','q','x'].includes(initial)) return init + 'yoo';
  if (final === 'ü') return init + 'yoo';
  if (initial === 'y') return { i:'ee', u:'yoo', 'üe':'yoo-eh', 'üan':'yoo-en', 'ün':'yoon',
    a:'yah', e:'yeh', ao:'yow', ou:'yoh', an:'yen', ang:'yahng', ong:'yohng', ing:'yeeng' }[final] || ('y' + (PINYIN_FINAL_ENG[final] || ''));
  if (initial === 'w') return { u:'oo', a:'wah', o:'woh', ai:'why', ei:'way', an:'wahn', en:'wun', ang:'wahng', eng:'wung' }[final] || ('w' + (PINYIN_FINAL_ENG[final] || ''));
  if ((final === 'üe' || final === 'ue') && ['j','q','x'].includes(initial)) return init + 'weh';
  if (final === 'ue') return init + 'oo-eh';
  if (final === 'uan' && ['j','q','x'].includes(initial)) return init + 'wen';
  if (final === 'un' && ['j','q','x'].includes(initial)) return init + 'yoon';
  if (final === 'üan' && ['j','q','x'].includes(initial)) return init + 'wen';
  if (final === 'ün' && ['j','q','x'].includes(initial)) return init + 'yoon';
  if (final === 'u') return init + 'oo';
  let f = PINYIN_FINAL_ENG[final];
  if (f == null) return '';
  if (init && f.startsWith('y') && ['j','ch','sh'].includes(init) && final.startsWith('i'))
    f = f.slice(1) === 'ah' ? 'yah' : f; /* jia -> jyah stays; jie -> jyeh stays */
  return init + f;
}
function pinyinToEnglish(pinyin){
  const raw = String(pinyin || '').trim().toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
  if (!/[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(raw)) return '';
  const finals = ['iang','iong','uang','ueng','iao','ian','ang','eng','ing','ong','uai','uan',
    'üan','ia','ie','iu','in','ua','uo','ui','un','ai','ei','ao','ou','an','en','er','üe','ün',
    'ue','a','o','e','i','u','ü'];
  const initials = ['zh','ch','sh','b','p','m','f','d','t','n','l','g','k','h','j','q','x','r','z','c','s','y','w'];
  const parseWord = (word) => {
    /* strip tone marks, remembering tone per vowel position */
    let plain = '', tones = [];
    for (const c of word){
      if (PINYIN_TONES[c]){ plain += PINYIN_TONES[c][0]; tones.push(+PINYIN_TONES[c][1]); }
      else { plain += c; tones.push(0); }
    }
    const out = [];
    const rec = (pos, ti) => {
      if (pos >= plain.length) return true;
      let initial = '';
      for (const ini of initials) if (plain.startsWith(ini, pos)){ initial = ini; break; }
      for (const fin of finals){
        const start = pos + initial.length;
        if (!plain.startsWith(fin, start)) continue;
        const eng = pinyinSyllableEng(initial, fin);
        if (!eng) continue;
        const tone = tones.slice(start, start + fin.length).find(t => t) || 0;
        const erhua = plain[start + fin.length] === 'r' && start + fin.length === plain.length - 1;
        out.push(eng + (erhua ? 'r' : '') + (tone ? '(' + tone + ')' : ''));
        if (rec(start + fin.length + (erhua ? 1 : 0))) return true;
        out.pop();
      }
      if (initial){ /* syllable with no initial (e.g. er, ai) */
        for (const fin of finals){
          if (!plain.startsWith(fin, pos)) continue;
          const eng = pinyinSyllableEng('', fin);
          if (!eng) continue;
          const tone = tones.slice(pos, pos + fin.length).find(t => t) || 0;
          out.push(eng + (tone ? '(' + tone + ')' : ''));
          if (rec(pos + fin.length)) return true;
          out.pop();
        }
      }
      return false;
    };
    return rec(0) && out.length ? out.join('-') : '';
  };
  const words = raw.split(/[\s']+/).filter(Boolean).map(parseWord);
  return words.every(Boolean) ? words.join(' ') : '';
}
const IPA_ENG = [
  ['tʃ','ch',0],['dʒ','j',0],['aɪ','eye',1],['aʊ','ow',1],['ɔʏ','oy',1],['ɔɪ','oy',1],
  ['eɪ','ay',1],['oʊ','oh',1],['əʊ','oh',1],['ɪə','eer',1],['eə','air',1],['ʊə','oor',1],
  ['ɑ̃','ahn',1],['ɛ̃','ehn',1],['ɔ̃','ohn',1],['œ̃','uhn',1],
  ['ʃ','sh',0],['ʒ','zh',0],['ŋ','ng',0],['ɲ','ny',0],['ʎ','ly',0],['θ','th',0],['ð','th',0],
  ['x','kh',0],['ç','kh',0],['ʁ','r',0],['ɣ','g',0],['β','b',0],['ɾ','r',0],['ʔ',"'",0],
  ['ɑ','ah',1],['a','ah',1],['æ','a',1],['ʌ','uh',1],['ə','uh',1],['ɐ','uh',1],['ɜ','ur',1],
  ['e','ay',1],['ɛ','eh',1],['i','ee',1],['ɪ','ih',1],['o','oh',1],['ɔ','aw',1],
  ['u','oo',1],['ʊ','oo',1],['y','ee',1],['ø','uh',1],['œ','uh',1],['ɨ','ih',1],
  ['j','y',0],['w','w',0],['ɥ','wee',0],['h','h',0],['ɦ','h',0]
];
function ipaToEnglish(ipa, code){
  let s = String(ipa || '').trim().split(/[,;]/)[0].replace(/^[\/[]|[\/\]]$/g, '').trim();
  if (!s) return '';
  s = s.replace(/̃/g, '̃'); /* combining tilde kept for nasal match below */
  const tokens = []; let i = 0;
  while (i < s.length){
    const c = s[i];
    if (c === 'ˈ' || c === 'ˌ'){ tokens.push({ t:'', stress:c === 'ˈ' }); i++; continue; }
    if (c === '.'){ tokens.push({ t:'', brk:true }); i++; continue; }
    if (c === 'ː' || c === 'ˑ'){ i++; continue; } /* length: respelling already long */
    if (c === ' '){ tokens.push({ t:' ', brk:true, space:true }); i++; continue; }
    let matched = false;
    for (const [ph, eng, v] of IPA_ENG){
      if (s.startsWith(ph, i)){ tokens.push({ t:(ph === 'e' && (code === 'es' || code === 'it')) ? 'eh' : eng, v:!!v }); i += ph.length; matched = true; break; }
    }
    if (matched) continue;
    if (/[bcdfgklmnpqrstvz]/.test(c)){ tokens.push({ t:c === 'ɡ' ? 'g' : c, v:false }); i++; continue; }
    if (c === 'ɡ'){ tokens.push({ t:'g', v:false }); i++; continue; }
    i++; /* skip diacritics / unknown marks */
  }
  /* split on spaces, syllabify each word */
  const words = [[]];
  tokens.forEach(tk => { if (tk.space) words.push([]); else words[words.length - 1].push(tk); });
  const out = words.map(w => engSyllabify(w)).filter(Boolean);
  return out.join(' ');
}
function spellingToEnglish(word, code){
  /* Labelled fallback when the dataset has no IPA: simple, transparent
     letter-to-sound rules per language. Approximate by design. */
  const w = String(word || '').toLowerCase().trim();
  if (!/^[a-zà-ÿß' -]+$/.test(w)) return '';
  const rules = {
    de: [['sch','sh',0],['ch','kh',0],['ei','eye',1],['ie','ee',1],['eu','oy',1],['äu','oy',1],
      ['au','ow',1],['ä','eh',1],['ö','uh',1],['ü','ee',1],['ß','ss',0],['w','v',0],['v','f',0],
      ['z','ts',0],['j','y',0],['a','ah',1],['e','eh',1],['i','ih',1],['o','oh',1],['u','oo',1]],
    es: [['ll','y',0],['ñ','ny',0],['ch','ch',0],['qu','k',0],['j','h',0],['z','s',0],['v','b',0],
      ['h','',0],['y','y',0],['a','ah',1],['e','eh',1],['i','ee',1],['o','oh',1],['u','oo',1],
      ['á','ah',1],['é','eh',1],['í','ee',1],['ó','oh',1],['ú','oo',1]],
    fr: [['eau','oh',1],['au','oh',1],['ou','oo',1],['oi','wah',1],['ai','eh',1],['ei','eh',1],
      ['eu','uh',1],['ui','wee',1],['ch','sh',0],['gn','ny',0],['qu','k',0],['j','zh',0],
      ['é','ay',1],['è','eh',1],['ê','eh',1],['à','ah',1],['ç','s',0],
      ['a','ah',1],['e','uh',1],['i','ee',1],['o','oh',1],['u','ee',1],['y','ee',1]],
    it: [['gli','lyee',1],['gn','ny',0],['ch','k',0],['gh','g',0],['qu','kw',0],['h','',0],
      ['z','ts',0],['a','ah',1],['e','eh',1],['i','ee',1],['o','oh',1],['u','oo',1],
      ['à','ah',1],['è','eh',1],['é','ay',1],['ì','ee',1],['ò','oh',1],['ù','oo',1]]
  }[code] || [];
  return w.split(/\s+/).map(part => {
    let p = part;
    if (code === 'fr') p = p.replace(/(e|s|t|d|x)$/, '');
    const tokens = []; let i = 0;
    while (i < p.length){
      let matched = false;
      for (const [g, eng, v] of rules){
        if (p.startsWith(g, i)){
          if (eng) tokens.push({ t:eng, v:!!v });
          i += g.length; matched = true; break;
        }
      }
      if (matched) continue;
      const c = p[i];
      if (code === 'es' && c === 'c') tokens.push({ t:/[eiéí]/.test(p[i + 1] || '') ? 's' : 'k', v:false });
      else if (code === 'es' && c === 'g') tokens.push({ t:/[eiéí]/.test(p[i + 1] || '') ? 'h' : 'g', v:false });
      else if (code === 'fr' && c === 'g') tokens.push({ t:/[eiéè]/.test(p[i + 1] || '') ? 'zh' : 'g', v:false });
      else if (code === 'it' && c === 'c') tokens.push({ t:/[eièé]/.test(p[i + 1] || '') ? 'ch' : 'k', v:false });
      else if (code === 'it' && c === 'g') tokens.push({ t:/[eièé]/.test(p[i + 1] || '') ? 'j' : 'g', v:false });
      else if (/[bcdfgklmnpqrstvwxz]/.test(c)) tokens.push({ t:c, v:false });
      i++;
    }
    return engSyllabify(tokens);
  }).filter(Boolean).join(' ');
}
function engPronunciation(v, code){
  if (!v) return null;
  if (v._engPron !== undefined) return v._engPron;
  let result = null;
  try {
    const m = v.meta || {};
    if (code === 'ja'){
      const kana = /[ぁ-んァ-ヶ]/.test(v.reading || '') ? v.reading
        : (/^[ぁ-んァ-ヶー・]+$/.test(v.headword || '') ? v.headword : '');
      const text = kana ? kanaToEnglish(kana) : '';
      if (text) result = { text, via:'from kana reading' };
    } else if (code === 'zh'){
      const text = pinyinToEnglish(m.pinyin || v.transcription || v.reading || '');
      if (text) result = { text, via:'from pinyin · tone numbers in ( )' };
    } else {
      const ipa = m.ipa || (/^[\/[]/.test(v.transcription || '') ? v.transcription : '')
        || (/^[\/[]/.test(v.reading || '') ? v.reading : '');
      const text = ipa ? ipaToEnglish(ipa, code) : '';
      if (text) result = { text, via:'from IPA' };
      else {
        const sp = spellingToEnglish(v.headword, code);
        if (sp) result = { text:sp, via:'from spelling — no IPA in dataset' };
      }
    }
  } catch (e){ result = null; }
  v._engPron = result;
  return result;
}
function engPronHtml(v, code, big){
  const ep = engPronunciation(v, code);
  if (!ep) return '';
  return `<div class="eng-pron${big ? ' eng-pron-big' : ''}" title="Approximate English respelling ${esc(ep.via)} — a guide only, not exact/native pronunciation. Use the audio button for the real sound.">` +
    `🗣 <span class="eng-pron-label">English pronunciation (approx.):</span> <strong lang="en">${esc(ep.text)}</strong>` +
    (big ? ` <span class="small muted">(${esc(ep.via)} — guide only, not exact; tap 🔊 for the real sound)</span>` : '') +
    `</div>`;
}
function vocabMetaChips(v){
  const m = v.meta || {}; const chips = [];
  if (v.level) chips.push(v.level);
  if (v.pos) chips.push(v.pos);
  if (v.topic) chips.push(v.topic);
  if (m.article) chips.push('article: ' + m.article);
  if (m.gender) chips.push('gender: ' + m.gender);
  if (m.plural) chips.push('plural: ' + m.plural);
  if (m.classifier) chips.push('classifier: ' + m.classifier);
  if (m.traditional) chips.push('traditional: ' + m.traditional);
  if (m.feminine) chips.push('feminine: ' + m.feminine);
  if (m.common) chips.push('common word');
  return chips.map(c => `<span class="chip">${esc(c)}</span>`).join('');
}

/* ---------------- Spaced repetition: SM-2 ----------------
   Classic SM-2 (Piotr Woźniak, 1990):
     quality q:  Again=1, Hard=3, Good=4, Easy=5
     easiness factor EF starts at 2.5 and updates as
       EF' = EF + (0.1 − (5−q)·(0.08 + (5−q)·0.02)),  floored at 1.3
     intervals: 1st successful repetition → 1 day, 2nd → 6 days,
       thereafter previous interval × EF.
   Two documented adaptations (common in modern SM-2 apps):
     • Again (q<3) resets repetitions, counts a lapse, and re-queues the card
       in ~10 minutes instead of tomorrow, so it is seen again this session.
     • Hard keeps the SM-2 EF update but grows the interval by ×1.2 (min 1
       day) rather than the full EF multiplier, so shaky cards return sooner.
   State persists in la_srs across reloads; export/import is on the
   Flashcards and Progress pages. */
function sm2Grade(card, grade){
  const q = { again:1, hard:3, good:4, easy:5 }[grade];
  const now = Date.now();
  card.ef = Math.max(1.3, (card.ef || 2.5) + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  if (q < 3){
    card.reps = 0; card.lapses = (card.lapses || 0) + 1; card.interval = 0;
    card.due = now + 10 * 60 * 1000;
  } else {
    card.reps = (card.reps || 0) + 1;
    if (card.reps === 1) card.interval = 1;
    else if (card.reps === 2) card.interval = 6;
    else if (grade === 'hard') card.interval = Math.max(1, Math.round((card.interval || 1) * 1.2));
    else card.interval = Math.max(1, Math.round((card.interval || 1) * card.ef));
    if (grade === 'easy' && card.reps > 2) card.interval = Math.round(card.interval * 1.15);
    card.due = now + card.interval * 24 * 60 * 60 * 1000;
  }
  card.lastGrade = grade; card.lastReviewed = now;
  return card;
}
function ensureCard(id, lang, kind, front, back, extra){
  if (!srs.cards[id]){
    srs.cards[id] = { id, lang, kind, front, back, extra:extra||'', ef:2.5, reps:0, interval:0, lapses:0, due:Date.now(), added:Date.now() };
  } else { /* refresh wording if the pack changed */
    srs.cards[id].front = front; srs.cards[id].back = back; srs.cards[id].extra = extra || srs.cards[id].extra;
  }
  return srs.cards[id];
}
function vocabCard(v, lang){
  const back = [v.gloss, v.reading && v.reading !== v.headword ? v.reading : '', v.transcription].filter(Boolean).join(' · ');
  const extra = v.example && v.example.target ? v.example.target + (v.example.en ? ' — ' + v.example.en : '') : '';
  return ensureCard(v.id, lang, 'vocab', v.headword, back, extra);
}
function dueCards(lang){
  const now = Date.now();
  return Object.values(srs.cards)
    .filter(c => (!lang || c.lang === lang) && c.due <= now)
    .sort((a,b) => a.due - b.due);
}
function vocabStatus(id){
  const s = vocabState[id] || {};
  if (s.learned) return 'learned';
  if (s.difficult) return 'difficult';
  if (s.saved) return 'saved';
  return 'new';
}

/* ---------------- Progress helpers ---------------- */
function streakDays(){
  const days = new Set(activity.map(a => todayKey(a.date)));
  let streak = 0; const cursor = new Date();
  if (!days.has(todayKey(cursor))) cursor.setDate(cursor.getDate() - 1); /* today not done yet: streak still alive */
  while (days.has(todayKey(cursor))){ streak++; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}
function calendarHtml(days){
  const active = new Set(activity.map(a => todayKey(a.date)));
  const cells = [];
  for (let i = days - 1; i >= 0; i--){
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = todayKey(d);
    cells.push(`<div class="day${active.has(key) ? ' active' : ''}${i === 0 ? ' today' : ''}" title="${key}${active.has(key) ? ' — studied' : ''}">
      <span>${'SMTWTFS'[d.getDay()]}</span><strong>${d.getDate()}</strong></div>`);
  }
  return `<div class="cal" role="img" aria-label="Last ${days} days; filled days are days you studied">${cells.join('')}</div>`;
}
function weakAreas(limit){
  const counts = {};
  mistakes.filter(m => m.lang === profile.active).forEach(m => {
    const key = (m.skill || 'general') + ' · ' + (m.topic || '');
    counts[key] = (counts[key] || 0) + 1;
  });
  return Object.entries(counts).sort((a,b) => b[1] - a[1]).slice(0, limit || 5);
}
function skillProgress(){
  const skills = ['vocabulary','grammar','reading','flashcards','drills','typing','chat','speaking','writing','exam','characters'];
  return skills.map(skill => {
    const rows = activity.filter(a => a.type === skill && a.language === profile.active);
    const scored = rows.filter(a => typeof a.score === 'number');
    const avg = scored.length ? Math.round(scored.reduce((s,a) => s + a.score, 0) / scored.length) : null;
    return { skill, sessions:rows.length, avg };
  });
}
function accuracyPct(lang){
  const scored = activity.filter(a => typeof a.score === 'number' && (!lang || a.language === lang) && !/self-reported/i.test(a.detail||''));
  if (!scored.length) return null;
  return Math.round(scored.reduce((s,a) => s + a.score, 0) / scored.length);
}

/* ---------------- Header / theme / drawer ---------------- */
function syncHeader(){
  const sel = $('#langSwitcher');
  sel.innerHTML = LANG_CODES.map(c =>
    `<option value="${c}"${c === profile.active ? ' selected' : ''}>${esc(LANGS[c].name)} · ${esc(LANGS[c].native)}</option>`).join('');
  $('#levelBadge').textContent = activeLevel().startsWith(activeLang().framework) ? activeLevel() : activeLang().framework + ' ' + activeLevel();
  const navChar = document.querySelector('[data-nav-char]');
  if (navChar){
    if (profile.active === 'ja'){ navChar.textContent = 'Kanji'; navChar.setAttribute('href', '#/kanji'); }
    else if (profile.active === 'zh'){ navChar.textContent = 'Hanzi'; navChar.setAttribute('href', '#/hanzi'); }
    else { navChar.textContent = 'Characters'; navChar.setAttribute('href', '#/characters'); }
  }
  const route = (location.hash || '#/').split('/')[1] || '';
  $$('.top-nav a, .bottom-nav a').forEach(a => {
    const r = (a.getAttribute('href') || '').split('/')[1] || '';
    if (r && r === route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}
function applyTheme(theme){
  settings.theme = theme;
  document.documentElement.dataset.theme = theme;
  saveSettings();
}
function initChrome(){
  $('#themeToggle').addEventListener('click', () =>
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $('#langSwitcher').addEventListener('change', e => {
    profile.active = e.target.value;
    if (!profile.targets.includes(profile.active)) profile.targets.push(profile.active);
    saveProfile(); syncHeader(); render();
  });
  const drawer = $('#drawer'), backdrop = $('#drawerBackdrop'), btn = $('#drawerBtn');
  const setDrawer = open => {
    drawer.hidden = !open; backdrop.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) $('#drawerClose').focus();
  };
  btn.addEventListener('click', () => setDrawer(true));
  $('#drawerClose').addEventListener('click', () => setDrawer(false));
  backdrop.addEventListener('click', () => setDrawer(false));
  $$('.drawer-nav a').forEach(a => a.addEventListener('click', () => setDrawer(false)));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) setDrawer(false); });
  /* Global delegated actions: TTS + pack retry work on every page. */
  document.addEventListener('click', e => {
    const sp = e.target.closest('[data-speak]');
    if (sp){ speak(sp.getAttribute('data-speak'), sp.getAttribute('data-speak-lang')); return; }
    const rt = e.target.closest('[data-retry-pack]');
    if (rt){
      const code = rt.getAttribute('data-retry-pack');
      delete packCache[code]; delete packPromises[code]; delete packErrors[code];
      render();
    }
  });
}

/* ---------------- Router ---------------- */
let examTimer = null;
function clearTimers(){ if (examTimer){ clearInterval(examTimer); examTimer = null; }
  if (window.__slwIxTimer){ clearInterval(window.__slwIxTimer); window.__slwIxTimer = null; }
  if (window.__slwV3Cleanup) window.__slwV3Cleanup(); }
function setApp(html){ const app = $('#app'); app.innerHTML = html; syncHeader();
  /* Page transition (transform/opacity only; disabled under reduced-motion). */
  app.classList.remove('page-enter'); void app.offsetWidth; app.classList.add('page-enter'); }
function loadingHtml(what){ return `<div class="loading" role="status">Loading ${esc(what)}…</div>`; }

async function render(){
  clearTimers();
  window.__routeToken = (window.__routeToken || 0) + 1;
  const rawHash = (location.hash || '#/').replace(/^#\/?/, '');
  const [pathPart, queryPart] = rawHash.split('?');
  window.__routeQuery = new URLSearchParams(queryPart || '');
  const parts = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  const route = parts[0] || '';
  const param = parts[1] || '';
  window.scrollTo(0, 0);
  try {
    switch (route){
      case '':           if (!profile.onboarded) return viewProfileForm('onboarding');
                         return window.SLWIX ? SLWIX.route('today','') : viewLanding();
      case 'today': case 'learn': case 'practice': case 'explore': case 'progress-hub':
      case 'planner': case 'cards': case 'grammar-lab': case 'speak': case 'listen':
      case 'read': case 'exam-lab': case 'play':
        if (!profile.onboarded && route === 'today') return viewProfileForm('onboarding');
        if (window.SLWIX && SLWIX.route(route, param)) return; return viewLanding();
      case 'onboarding': return viewProfileForm('onboarding');
      case 'settings':   return viewProfileForm('settings');
      case 'dashboard':  return window.SLWIX ? SLWIX.route('today','') : await viewDashboard();
      case 'dashboard-classic': return await viewDashboard();
      case 'vocab':      return param ? await viewVocabDetail(param) : await viewVocab();
      case 'flashcards': return await viewFlashcards();
      case 'grammar':    return param ? await viewGrammarDetail(param) : await viewGrammar();
      case 'reading':    return param ? await viewReadingDetail(param) : await viewReading();
      case 'typing':     return await viewTyping();
      case 'chat':       return await viewChat();
      case 'drills':     return await viewDrills();
      case 'characters': return await viewCharacters();
      case 'kanji':      return param ? await viewKanjiDetail(param) : await viewKanji();
      case 'hanzi':      return param ? await viewHanziDetail(param) : await viewHanzi();
      case 'conjugations': return await viewConjugations();
      case 'speaking':   return await viewPractice('speaking');
      case 'writing':    return await viewPractice('writing');
      case 'exam':       return await viewExam();
      case 'tutor':      return viewTutor();
      case 'progress':   return window.SLWIX ? SLWIX.route('progress-hub','') : viewProgress();
      case 'progress-classic': return viewProgress();
      case 'sources':    return await viewSources();
      case 'about':      return viewAbout();
      case 'privacy':    return viewPrivacy();
      case 'help':       return viewHelp();
      default:
        /* v3 systems live in assets/js/v3.js (loaded after app.js). */
        if (window.SLWV3 && window.SLWV3.route(route, param)) return;
        if (['universe','curriculum','dictionary','grammar-map','labs','pronunciation','library',
             'listening','speaking-academy','writing-academy','culture','exams','teacher','quality']
             .includes(route))
          return setApp(loadingHtml('Sachin Language World universe'));
        return setApp(`<div class="empty"><h1>Page not found</h1><p>That route does not exist in Sachin Language World.</p>
          <p><a class="btn" href="#/dashboard">Go to your dashboard</a></p></div>`);
    }
  } catch (err){
    setApp(`<div class="notice error" role="alert"><strong>Something went wrong rendering this page.</strong>
      <p class="small">${esc(err && err.message)}</p><p><a class="btn secondary" href="#/">Back home</a></p></div>`);
  }
}

/* ---------------- Landing ---------------- */
function viewLanding(){
  const cards = LANG_CODES.map(code => {
    const L = LANGS[code];
    const range = L.framework === 'JLPT' ? 'JLPT N5–N1' : L.framework === 'HSK' ? 'HSK 1–9' : 'CEFR A1–C2';
    return `<article class="card lang-card">
      <div class="native" lang="${code}">${esc(L.native)}</div>
      <h3>${esc(L.name)}</h3>
      <div class="framework">${esc(range)}</div>
      <div class="small muted">${esc(L.script)}</div>
      <div class="small" data-lang-count="${code}"><strong>Full vocabulary dataset</strong> — every level, loaded chunk by chunk.</div>
      <p>${esc(L.blurb)}</p>
      <div class="spacer"></div>
      <button class="btn" data-start-lang="${code}">Start ${esc(L.name)} — no registration</button>
    </article>`;
  }).join('');
  setApp(`
    <section class="hero">
      <div class="kicker">One world. Six languages.</div>
      <h1>Sachin Language World</h1>
      <p class="lede"><strong>One personal language teacher.</strong><br>
      Japanese, Mandarin Chinese, German, Spanish, French and Italian in one calm study space —
      the <strong>full</strong> vocabulary dataset for every level, all kanji, all hanzi, grammar for
      every level, flashcards, drills and exam-style practice, with your progress remembered on this
      device. No account, no tracking, start in one tap.</p>
      <div class="btn-row" style="justify-content:center">
        <a class="btn gold" href="#/universe">◎ Open my language universe</a>
        <a class="btn secondary" href="#/onboarding">Set up my learning</a>
        <a class="btn secondary" href="#/dashboard">Go to today's dashboard</a>
      </div>
      <p class="small muted"><strong>New in v3:</strong> 12 connected systems — curriculum, personal dictionary,
      grammar map, morphology labs, pronunciation studio, reading library, listening lab, speaking &amp; writing
      academies, culture, exam centre and your personal teacher — with one search and one “learn next”.
      <a href="#/universe">Explore the universe →</a></p>
      <p class="small muted">Tap any word anywhere — similar words, kanji/hanzi breakdown, example sentences and grammar in the sentence, all linked. Earn XP and finish today's challenge on the dashboard.</p>
      <p class="small muted">Currently learning: <strong>${esc(activeLang().name)}</strong> at <strong>${esc(activeLevel())}</strong> · ${profile.minutes} minutes a day</p>
      <div class="dataset-line" style="justify-content:center" id="landingScale" role="status"></div>
    </section>

    <h2>Six languages, three honest frameworks</h2>
    <p class="muted">Each language keeps its own level system — JLPT for Japanese, HSK for Mandarin,
    CEFR for German, Spanish, French and Italian. We never force them into one fake scale,
    and level tags that are estimated are labelled as estimated. Pick a level and you see that
    level's <strong>complete</strong> word list — not a sample.</p>
    <div class="grid grid-lang">${cards}</div>

    <h2>All kanji. All hanzi. Every level.</h2>
    <div class="grid grid-3">
      <a class="card card-link" href="#/kanji"><h3><span lang="ja">漢字</span> Kanji — the full set</h3>
        <p class="muted"><span data-kanji-count>Every kanji in the imported KANJIDIC2 dataset</span>,
        searchable by character, on/kun reading or meaning, filterable by JLPT level, school grade
        and frequency.</p></a>
      <a class="card card-link" href="#/hanzi"><h3><span lang="zh">汉字</span> Hanzi — the full set</h3>
        <p class="muted"><span data-hanzi-count>Every hanzi in the imported dataset</span>,
        searchable by character, pinyin or meaning, filterable by HSK level and frequency.</p></a>
      <a class="card card-link" href="#/grammar"><h3>🧩 Grammar for every level</h3>
        <p class="muted">The complete grammar pack for your language and level — every point,
        with examples and explained exercises. Switch level and the whole list follows.</p></a>
    </div>

    <h2>What you can do here</h2>
    <div class="grid grid-3">
      ${[
        ['📖 Learn','The full levelled vocabulary dataset with readings, examples and provenance for every word.','#/vocab'],
        ['▦ Remember','SM-2 spaced-repetition flashcards drawn from your level\'s complete word list.','#/flashcards'],
        ['🧩 Understand','Grammar studio with form, examples, common errors and explained exercises.','#/grammar'],
        ['📰 Read','Graded passages and a Tatoeba sentence reader — every word tappable, save unknown words in one tap.','#/reading'],
        ['⌨️ Type','Typing practice: type the word, type the sentence, or dictation with slow replay. IME-friendly.','#/typing'],
        ['💬 Chat','Scripted chat practice (clearly not AI): topic scripts, reply chips, tap-a-word help and gentle hints.','#/chat'],
        ['✎ Practise','Quick drills: multiple choice, fill-the-blank, grammar choice, sentence ordering.','#/drills'],
        ['🎧 Listen & speak','Characters, pronunciation and synthetic-speech listening drills — always labelled.','#/characters'],
        ['🔀 Conjugate','Verb conjugation explorer for German, Spanish, French and Italian, by level.','#/conjugations'],
        ['🗣 Speak & write','Guided prompts with honest self-review checklists. No fake AI scores.','#/speaking'],
        ['⏱ Exam centre','Timed, unofficial original practice in the style of your exam — with explanations.','#/exam'],
        ['🧭 Personal tutor','Build a copy-ready prompt from your level and mistakes for your own AI assistant.','#/tutor']
      ].map(c => `<a class="card card-link" href="${c[2]}"><h3>${c[0]}</h3><p class="muted">${c[1]}</p></a>`).join('')}
    </div>

    <div class="notice"><strong>Honest by design.</strong> Starter content is original and labelled
    AI-assisted where it is; imported dictionaries keep their source and licence on every word
    (see <a href="#/sources">Sources &amp; licences</a>). Where a level tag is a frequency-based
    estimate, the vocabulary page says so. Speech is synthetic and says so.
    Exam practice is unofficial. Your data never leaves this browser — read the
    <a href="#/privacy">privacy page</a>.</div>
  `);
  $$('[data-start-lang]').forEach(b => b.addEventListener('click', () => {
    profile.active = b.getAttribute('data-start-lang');
    if (!profile.targets.includes(profile.active)) profile.targets.push(profile.active);
    saveProfile(); syncHeader();
    location.hash = profile.onboarded ? '#/dashboard' : '#/onboarding';
  }));
  /* Real dataset scale from the manifest (small file, fetched lazily).
     Numbers appear only when the manifest actually provides them. */
  loadManifest().then(manifest => {
    if (!manifest) return;
    let grandTotal = 0, haveTotals = false;
    LANG_CODES.forEach(code => {
      const p = manifest.packs[code];
      const el = document.querySelector('[data-lang-count="' + code + '"]');
      if (p && p.total != null){
        grandTotal += p.total; haveTotals = true;
        if (el) el.innerHTML = '<strong>' + p.total.toLocaleString() + ' words</strong> in the full imported dataset' +
          (p.source ? ' (' + esc(p.source) + ')' : '') + ' — browse any level in full.';
      }
    });
    const kanjiEl = document.querySelector('[data-kanji-count]');
    if (kanjiEl && manifest.kanji && manifest.kanji.total != null)
      kanjiEl.textContent = 'All ' + manifest.kanji.total.toLocaleString() + ' kanji in the imported KANJIDIC2 dataset';
    const hanziEl = document.querySelector('[data-hanzi-count]');
    if (hanziEl && manifest.hanzi && manifest.hanzi.total != null)
      hanziEl.textContent = 'All ' + manifest.hanzi.total.toLocaleString() + ' hanzi in the imported dataset';
    const scale = document.getElementById('landingScale');
    if (scale && haveTotals){
      const bits = ['<span class="chip gold">' + grandTotal.toLocaleString() + ' words across six languages</span>'];
      if (manifest.kanji && manifest.kanji.total != null)
        bits.push('<span class="chip">' + manifest.kanji.total.toLocaleString() + ' kanji</span>');
      if (manifest.hanzi && manifest.hanzi.total != null)
        bits.push('<span class="chip">' + manifest.hanzi.total.toLocaleString() + ' hanzi</span>');
      scale.innerHTML = bits.join('');
    }
  });
}

/* ---------------- Onboarding + Settings ---------------- */
function viewProfileForm(mode){
  const isOnboarding = mode === 'onboarding';
  const langRows = LANG_CODES.map(code => {
    const L = LANGS[code];
    const levels = levelsFor(code);
    const current = profile.levels[code] || levels[0];
    return `<div class="list-item"><div class="grow">
        <label><input type="checkbox" name="target" value="${code}"${profile.targets.includes(code) ? ' checked' : ''}>
        <strong>${esc(L.name)}</strong> <span lang="${code}">${esc(L.native)}</span>
        <span class="chip">${esc(L.framework)}</span></label>
      </div>
      <label class="small">Level
        <select name="level-${code}" aria-label="${esc(L.name)} level">
          ${levels.map(l => `<option${l === current ? ' selected' : ''}>${esc(l)}</option>`).join('')}
        </select></label>
    </div>`;
  }).join('');
  setApp(`
    <h1>${isOnboarding ? 'Welcome to Sachin Language World' : 'Settings'}</h1>
    <p class="muted">${isOnboarding
      ? 'Thirty seconds of setup, then straight into learning. Everything is stored only in this browser and you can change it any time in Settings.'
      : 'Your profile lives only in this browser (localStorage). Change anything — it applies immediately.'}</p>
    <form id="profileForm" class="card">
      <h2 style="margin-top:0">Target languages &amp; levels</h2>
      <div class="list">${langRows}</div>
      <label class="field"><span>Active language (shown first everywhere)</span>
        <select name="active">${LANG_CODES.map(c =>
          `<option value="${c}"${c === profile.active ? ' selected' : ''}>${esc(LANGS[c].name)} · ${esc(LANGS[c].native)}</option>`).join('')}
        </select></label>
      <label class="field"><span>Learning goal</span>
        <input type="text" name="goal" value="${esc(profile.goal || 'general fluency')}" placeholder="e.g. pass JLPT N2, work meetings, travel"></label>
      <label class="field"><span>Daily study minutes</span>
        <select name="minutes">${MINUTE_CHOICES.map(m =>
          `<option value="${m}"${m === profile.minutes ? ' selected' : ''}>${m} minutes</option>`).join('')}
        </select></label>
      <fieldset style="border:0;padding:0;margin:.8rem 0">
        <legend><strong>Focus areas</strong></legend>
        <div class="check-grid">${FOCUS_AREAS.map(f =>
          `<label><input type="checkbox" name="focus" value="${esc(f)}"${profile.focus.includes(f) ? ' checked' : ''}> ${esc(f)}</label>`).join('')}
        </div>
      </fieldset>
      <div class="grid grid-2">
        <label class="field"><span>New flashcards per day</span>
          <input type="number" name="newPerDay" min="0" max="100" value="${profile.newPerDay}"></label>
        <label class="field"><span>Maximum reviews per session</span>
          <input type="number" name="maxReviews" min="1" max="500" value="${profile.maxReviews}"></label>
      </div>
      <label class="field"><span>Theme</span>
        <select name="theme">
          <option value="light"${settings.theme === 'light' ? ' selected' : ''}>Light</option>
          <option value="dark"${settings.theme === 'dark' ? ' selected' : ''}>Dark</option>
        </select></label>
      <div class="btn-row">
        <button class="btn gold" type="submit">${isOnboarding ? 'Start learning' : 'Save settings'}</button>
        ${isOnboarding ? '<a class="btn secondary" href="#/today" id="skipOnboarding">Skip for now — Japanese N5, 20 min (change any time)</a>' : ''}
      </div>
      <p class="small muted" id="profileSaved" role="status"></p>
    </form>
    ${isOnboarding ? '' : `<div class="card" style="margin-top:1rem"><h3>Your data</h3>
      <p class="muted">Export a full backup, import one, or reset everything on the <a href="#/progress">Progress page</a>.</p></div>`}
  `);
  $('#profileForm').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const targets = fd.getAll('target');
    profile.targets = targets.length ? targets : [fd.get('active')];
    profile.active = fd.get('active');
    if (!profile.targets.includes(profile.active)) profile.targets.push(profile.active);
    LANG_CODES.forEach(c => { profile.levels[c] = fd.get('level-' + c) || profile.levels[c]; });
    profile.minutes = parseInt(fd.get('minutes'), 10) || 20;
    profile.goal = fd.get('goal') || 'general fluency';
    profile.focus = fd.getAll('focus');
    profile.newPerDay = Math.max(0, Math.min(100, parseInt(fd.get('newPerDay'), 10) || 0));
    profile.maxReviews = Math.max(1, Math.min(500, parseInt(fd.get('maxReviews'), 10) || 50));
    profile.onboarded = true;
    saveProfile(); applyTheme(fd.get('theme')); syncHeader();
    if (isOnboarding) location.hash = '#/today';
    else $('#profileSaved').textContent = 'Saved ✓ — active language ' + activeLang().name + ' at ' + activeLevel() + '.';
  });
  const skip = $('#skipOnboarding');
  if (skip) skip.addEventListener('click', () => { profile.onboarded = true; saveProfile(); syncHeader(); });
}

/* ---------------- Dashboard ---------------- */
function todaysPlan(pack, grammarPoints){
  /* A plan sized to the learner's minutes: reviews first (they decay),
     then new words, one grammar point, one reading. */
  const mins = profile.minutes;
  const due = dueCards(profile.active).length;
  const newWords = Math.min(profile.newPerDay, Math.max(3, Math.round(mins / 2)));
  const plan = [];
  if (due) plan.push({ icon:'▦', title:`Review ${Math.min(due, profile.maxReviews)} due flashcard${due === 1 ? '' : 's'}`, detail:'Spaced repetition first — these are the words about to fade.', href:'#/flashcards', mins:Math.min(15, Math.max(3, Math.round(due / 4))) });
  plan.push({ icon:'📖', title:`Learn ${newWords} new ${activeLang().name} words`, detail:`At ${activeLevel()} level, with examples. Save the useful ones to your deck.`, href:'#/vocab', mins:Math.max(3, Math.round(mins * 0.3)) });
  const grammarPool = (grammarPoints && grammarPoints.length) ? grammarPoints : (pack ? pack.grammar : []);
  if (grammarPool.length){
    const g = grammarPool.find(x => x.level === activeLevel()) || grammarPool[0];
    plan.push({ icon:'🧩', title:'Grammar: ' + g.title, detail:(g.category || 'grammar') + ' · ' + (g.level || ''), href:'#/grammar/' + encodeURIComponent(g.id), mins:Math.max(3, Math.round(mins * 0.25)) });
  }
  if (pack && pack.readings.length){
    const r = pack.readings.find(x => x.level === activeLevel()) || pack.readings[0];
    plan.push({ icon:'📰', title:'Read: ' + r.title, detail:(r.minutes || 3) + ' min · ' + (r.level || '') + (r.topic ? ' · ' + r.topic : ''), href:'#/reading/' + encodeURIComponent(r.id), mins:r.minutes || 3 });
  }
  plan.push({ icon:'⌨️', title:'Typing practice', detail:'Type ' + activeLevel() + ' words and sentences, or try dictation.', href:'#/typing', mins:5 });
  plan.push({ icon:'💬', title:'Chat practice', detail:'Scripted topic chat with reply chips — shopping, travel, food and more.', href:'#/chat', mins:5 });
  if (mins >= 15) plan.push({ icon:'✎', title:'Quick drills (10 questions)', detail:'Mixed vocabulary, grammar and sentence ordering.', href:'#/drills', mins:5 });
  if (mins >= 30) plan.push({ icon:'🗣', title:'Speaking or writing task', detail:'One guided prompt with a self-review checklist.', href:'#/speaking', mins:8 });
  return plan;
}

function dashboardDatasetHtml(pack, manifest, grammar){
  /* Per-level totals for the active language — manifest + grammar file only,
     never invented numbers. */
  const code = profile.active;
  const mp = manifest && manifest.packs[code];
  const gCounts = grammarCountsByLevel(grammar ? grammar.points : []);
  const starterCounts = {};
  if (pack) pack.vocab.forEach(v => { const k = normLevel(v.level); if (k) starterCounts[k] = (starterCounts[k] || 0) + 1; });
  const fmt = n => n == null ? '—' : Number(n).toLocaleString();
  const rows = levelsFor(code).map(level => {
    const k = normLevel(level);
    const isMine = normLevel(level) === normLevel(activeLevel());
    return `<tr${isMine ? ' style="font-weight:700"' : ''}>
      <td>${esc(level)}${isMine ? ' <span class="chip gold">your level</span>' : ''}</td>
      <td class="num">${fmt(mp ? mp.levelCounts[k] : null)}</td>
      <td class="num">${fmt(starterCounts[k] || 0)}</td>
      <td class="num">${fmt(gCounts[k] || 0)}</td></tr>`;
  }).join('');
  const extra = mp && mp.levelCounts.EXTRA
    ? `<tr><td>Extra (beyond levels)</td><td class="num">${fmt(mp.levelCounts.EXTRA)}</td><td class="num">—</td><td class="num">—</td></tr>` : '';
  const charBits = [];
  if (code === 'ja' && manifest && manifest.kanji && manifest.kanji.total != null)
    charBits.push(`<a href="#/kanji"><strong>${manifest.kanji.total.toLocaleString()} kanji</strong></a> in the full KANJIDIC2 set`);
  if (code === 'zh' && manifest && manifest.hanzi && manifest.hanzi.total != null)
    charBits.push(`<a href="#/hanzi"><strong>${manifest.hanzi.total.toLocaleString()} hanzi</strong></a> in the full imported set`);
  if (['de','es','fr','it'].includes(code))
    charBits.push(`<a href="#/conjugations">Verb conjugation explorer</a> for ${esc(activeLang().name)}`);
  return `<section class="card" style="margin-bottom:1rem">
    <h2 style="margin-top:0">${esc(activeLang().name)} dataset — every level in full</h2>
    <p class="muted">${mp && mp.total != null
      ? `<strong>${mp.total.toLocaleString()} imported words</strong>${mp.source ? ' (' + esc(mp.source) + (mp.license ? ', ' + esc(mp.license) : '') + ')' : ''} across all levels. `
      : 'Imported totals appear here once the dataset manifest loads. '}
      ${grammar && grammar.grammarPack
        ? `<strong>${grammar.points.length.toLocaleString()} grammar points</strong> in the full grammar pack.`
        : 'Grammar below is the starter pack until the full grammar file is published.'}
      ${charBits.length ? ' ' + charBits.join(' · ') + '.' : ''}</p>
    <table class="level-table"><thead><tr><th>Level</th><th class="num">Imported words</th>
      <th class="num">Starter words</th><th class="num">Grammar points</th></tr></thead>
      <tbody>${rows}${extra}
      <tr style="font-weight:700"><td>Total</td><td class="num">${fmt(mp ? mp.total : null)}</td>
      <td class="num">${fmt(pack ? pack.vocab.length : 0)}</td>
      <td class="num">${fmt(grammar ? grammar.points.length : 0)}</td></tr></tbody></table>
    <div class="btn-row">
      <a class="btn secondary small" href="#/vocab">Browse ${esc(activeLevel())} vocabulary in full</a>
      <a class="btn secondary small" href="#/grammar">All ${esc(activeLevel())} grammar</a>
      ${code === 'ja' ? '<a class="btn secondary small" href="#/kanji">All kanji</a>' : ''}
      ${code === 'zh' ? '<a class="btn secondary small" href="#/hanzi">All hanzi</a>' : ''}
    </div>
    ${mp && (mp.level_note || mp.level_method) ? `<p class="small muted">Level tags: ${esc(levelConfidenceWording(mp, activeLevel()))}.</p>` : ''}
  </section>`;
}

async function viewDashboard(){
  setApp(loadingHtml(activeLang().name));
  const [pack, manifest, grammar] = await Promise.all([
    loadPack(profile.active), loadManifest(), mergedGrammar(profile.active)]);
  const due = dueCards(profile.active).length;
  const streak = streakDays();
  const plan = todaysPlan(pack, grammar.points);
  const datasetHtml = dashboardDatasetHtml(pack, manifest, grammar);
  const weak = weakAreas(5);
  const skills = skillProgress().filter(s => s.sessions > 0);
  const last = activity.filter(a => a.language === profile.active).slice(-1)[0];
  const lessonKey = 'lesson:' + todayKey() + ':' + profile.active;
  const lesson = drafts[lessonKey] || null;
  setApp(`
    <h1>Today in ${esc(activeLang().name)} <span class="chip gold">${esc(activeLang().framework)} ${esc(activeLevel())}</span></h1>
    <p class="muted">${profile.minutes} minutes planned · focus: ${esc(profile.focus.join(', ') || 'general')}
      ${profile.targets.length > 1 ? '· also learning ' + profile.targets.filter(t => t !== profile.active).map(t => esc(LANGS[t].name)).join(', ') : ''}</p>
    ${pack ? '' : packErrorHtml(profile.active)}
    <div class="stat-row">
      <div class="stat"><div class="num">${due}</div><div class="lbl">Cards due</div></div>
      <div class="stat"><div class="num">${streak}</div><div class="lbl">Day streak</div></div>
      <div class="stat"><div class="num">${Object.values(srs.cards).filter(c => c.lang === profile.active).length}</div><div class="lbl">Cards in deck</div></div>
      <div class="stat"><div class="num">${accuracyPct(profile.active) == null ? '—' : accuracyPct(profile.active) + '%'}</div><div class="lbl">${esc(activeLang().name)} accuracy (all languages ${accuracyPct() == null ? '—' : accuracyPct() + '%'})</div></div>
    </div>

    ${xpCardHtml()}
    ${datasetHtml}
    <div class="grid grid-2">
      <section class="card">
        <h2 style="margin-top:0">Today's plan</h2>
        <div class="list">${plan.map(p => `<div class="list-item"><div class="grow">
          <strong>${p.icon} ${esc(p.title)}</strong><div class="small muted">${esc(p.detail)} · ~${p.mins} min</div></div>
          <a class="btn secondary small" href="${p.href}">Open</a></div>`).join('')}
        </div>
        <div class="btn-row">
          <button class="btn gold" id="buildLesson">${lesson ? "Rebuild today's lesson" : "Build today's lesson"}</button>
          ${last ? `<a class="btn secondary" href="#/vocab">Continue where I left off</a>` : ''}
        </div>
        <div id="lessonBox">${lesson ? lessonHtml(lesson) : '<p class="small muted">“Build today\'s lesson” turns this plan into a checklist you can tick off as you go.</p>'}</div>
      </section>

      <section class="card">
        <h2 style="margin-top:0">Your last 14 days</h2>
        ${calendarHtml(14)}
        <p class="small muted">${streak ? `🔥 ${streak}-day streak — keep it gentle, missing a day is fine.` : 'Study today to start a streak. No punishment for missed days, ever.'}</p>
        <h3>Switch language</h3>
        <div class="check-grid">${LANG_CODES.map(c =>
          `<button class="btn ${c === profile.active ? '' : 'secondary'} small" data-switch-lang="${c}">${esc(LANGS[c].name)} ${esc(profile.levels[c] || '')}</button>`).join('')}
        </div>
      </section>
    </div>

    <div class="grid grid-2" style="margin-top:1rem">
      <section class="card">
        <h2 style="margin-top:0">Progress by skill</h2>
        ${skills.length ? skills.map(s => `<div class="skill-row"><span>${esc(s.skill)}</span>
          <div class="progressbar" role="img" aria-label="${esc(s.skill)} average ${s.avg == null ? 'no score yet' : s.avg + ' percent'}"><i style="width:${s.avg == null ? Math.min(100, s.sessions * 10) : s.avg}%"></i></div>
          <span class="small muted">${s.avg == null ? s.sessions + '×' : s.avg + '%'}</span></div>`).join('')
          : '<p class="muted">No activity yet in ' + esc(activeLang().name) + '. Your first session will appear here.</p>'}
      </section>
      <section class="card">
        <h2 style="margin-top:0">Weak areas</h2>
        ${weak.length ? `<ul>${weak.map(w => `<li><strong>${esc(w[0])}</strong> — ${w[1]} mistake${w[1] === 1 ? '' : 's'}</li>`).join('')}</ul>
          <p class="small muted">Built from your drill, grammar, reading and exam mistakes. The <a href="#/tutor">tutor prompt builder</a> uses these too.</p>`
          : '<p class="muted">No mistakes recorded yet. Do a <a href="#/drills">drill session</a> and this fills in honestly.</p>'}
      </section>
    </div>
  `);
  $$('[data-switch-lang]').forEach(b => b.addEventListener('click', () => {
    profile.active = b.getAttribute('data-switch-lang');
    if (!profile.targets.includes(profile.active)) profile.targets.push(profile.active);
    saveProfile(); render();
  }));
  const build = $('#buildLesson');
  if (build) build.addEventListener('click', () => {
    drafts[lessonKey] = { items: plan.map(p => ({ title:p.title, href:p.href, mins:p.mins })), done:{}, updated:Date.now() };
    saveDrafts(); logActivity('lesson', "Built today's lesson (" + plan.length + ' items)');
    $('#lessonBox').innerHTML = lessonHtml(drafts[lessonKey]);
    bindLesson(lessonKey);
  });
  if (lesson) bindLesson(lessonKey);
}
function lessonHtml(lesson){
  const doneCount = lesson.items.filter((_, i) => lesson.done[i]).length;
  return `<h3>Today's lesson — ${doneCount}/${lesson.items.length} done</h3>
    <div class="progressbar" style="margin-bottom:.8rem"><i style="width:${lesson.items.length ? Math.round(doneCount / lesson.items.length * 100) : 0}%"></i></div>
    <div class="list">${lesson.items.map((item, i) => `
      <div class="list-item lesson-item${lesson.done[i] ? ' done' : ''}">
        <input type="checkbox" data-lesson-done="${i}" ${lesson.done[i] ? 'checked' : ''} aria-label="Mark done: ${esc(item.title)}">
        <div class="grow"><strong>${esc(item.title)}</strong><div class="small muted">~${item.mins} min</div></div>
        <a class="btn secondary small" href="${item.href}">Open</a>
      </div>`).join('')}
    </div>`;
}
function bindLesson(lessonKey){
  $$('[data-lesson-done]').forEach(cb => cb.addEventListener('change', () => {
    const lesson = drafts[lessonKey]; if (!lesson) return;
    lesson.done[cb.getAttribute('data-lesson-done')] = cb.checked;
    lesson.updated = Date.now(); saveDrafts();
    if (cb.checked) logActivity('lesson', 'Completed: ' + lesson.items[cb.getAttribute('data-lesson-done')].title);
    $('#lessonBox').innerHTML = lessonHtml(lesson);
    bindLesson(lessonKey);
  }));
}

/* ---------------- Vocabulary explorer ----------------
   Default scope = your level's COMPLETE imported chunk merged with that
   level's starter words (labelled starter vs imported). Changing level loads
   that chunk on demand; "All levels" loads every chunk progressively, then
   searches across all of them. Results render 100 at a time with the true
   match count and a Show more button. */
const vocabFilters = { q:'', level:null, pos:'', topic:'', status:'', source:'all', lang:null, shown:100, sort:'relevance', examples:false };
async function viewVocab(){
  const query = window.__routeQuery || new URLSearchParams();
  if (vocabFilters.lang !== profile.active)
    Object.assign(vocabFilters, { q:'', level:null, pos:'', topic:'', status:'', source:'all', shown:100, lang:profile.active, sort:'relevance', examples:false });
  if (query.get('q') != null) vocabFilters.q = query.get('q');
  if (query.get('level')) vocabFilters.level = query.get('level');
  if (!vocabFilters.level || (normLevel(vocabFilters.level) !== 'ALL' &&
      normLevel(vocabFilters.level) !== 'EXTRA' &&
      normLevel(vocabFilters.level) !== normLevel(activeLevel())))
    vocabFilters.level = activeLevel();
  vocabFilters.shown = 100;
  setApp(loadingHtml(activeLang().name + ' vocabulary'));
  const [pack, manifest] = await Promise.all([loadPack(profile.active), loadManifest()]);
  const starter = pack ? pack.vocab : [];
  const mp = manifest && manifest.packs[profile.active];
  const counts = mp ? mp.levelCounts : {};
  const topics = [...new Set(starter.map(v => v.topic).filter(Boolean))].sort();
  let imported = null;          /* current scope dataset */
  let lastMatches = [];
  let rowById = new Map();
  setApp(`
    <h1>${esc(activeLang().name)} vocabulary</h1>
    <div class="dataset-line" id="vocabDatasetLine" role="status">
      ${mp && mp.total != null ? `<span class="chip gold">${mp.total.toLocaleString()} imported words in total</span>` : ''}
      <span class="chip">${starter.length} starter-pack words</span>
      <span class="chip" id="vocabScopeChip">Loading ${esc(vocabFilters.level)}…</span>
    </div>
    <p class="muted" id="vocabIntro">Showing the complete word list for your level — starter words
      (original, with examples) merged with the full imported dataset${mp && mp.source ? ' (' + esc(mp.source) + (mp.license ? ', ' + esc(mp.license) : '') + ')' : ''}.
      Search by ${esc(activeLang().native)}, reading, transcription, English meaning or English pronunciation. Every word shows an <strong>English pronunciation (approx.)</strong> respelling — a guide for English speakers, not exact/native; use 🔊 for the real sound.
      Choose <strong>All levels</strong> to load and search the entire dictionary.</p>
    ${mp && (mp.level_note || mp.level_method)
      ? `<p class="small muted">About level tags: ${esc(levelConfidenceWording(mp, activeLevel()))}.</p>` : ''}
    ${pack ? '' : packErrorHtml(profile.active)}
    <form class="filters" id="vocabFilters" role="search">
      <label>Search<input type="search" name="q" value="${esc(vocabFilters.q)}" placeholder="word, reading or English…" autocomplete="off"></label>
      ${levelSelectorHtml({ id:'vocabLevel', value:vocabFilters.level, counts, total:mp ? mp.total : null,
          includeAll:true, includeExtra:true, unit:'words', label:'Level (full list)' })}
      <label>Source<select name="source">
        <option value="all"${vocabFilters.source === 'all' ? ' selected' : ''}>Starter + imported</option>
        <option value="starter"${vocabFilters.source === 'starter' ? ' selected' : ''}>Starter pack only</option>
        <option value="imported"${vocabFilters.source === 'imported' ? ' selected' : ''}>Imported dataset only</option>
      </select></label>
      <label>Part of speech<select name="pos" id="vocabPos"><option value="">All</option></select></label>
      <label>Topic<select name="topic"><option value="">All topics</option>
        ${topics.map(t => `<option${vocabFilters.topic === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label>Status<select name="status"><option value="">Any status</option>
        ${['new','saved','learned','difficult','favourite'].map(s => `<option value="${s}"${vocabFilters.status === s ? ' selected' : ''}>${s === 'favourite' ? '★ favourite' : s}</option>`).join('')}
      </select></label>
      <label>Sort<select name="sort">
        ${[['relevance','Best match / frequency'],['az','Word A–Z'],['reading','Reading / pronunciation A–Z'],['level','Level, then frequency']].map(o => `<option value="${o[0]}"${vocabFilters.sort === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></label>
      <label>Examples<select name="examples">
        <option value=""${!vocabFilters.examples ? ' selected' : ''}>Hidden (faster)</option>
        <option value="1"${vocabFilters.examples ? ' selected' : ''}>Show example sentence</option>
      </select></label>
    </form>
    <p class="small muted">★ favourite and ✓ learned are saved in your existing progress on this device. Topic filters apply to starter-pack words; imported dictionary words have no topic tags in the source data.</p>
    <div id="vocabLoadBox"></div>
    <p class="small muted" id="vocabCount" role="status"></p>
    <div class="list" id="vocabResults"></div>
    <div class="show-more-row" id="vocabShowMore"></div>
  `);
  const form = $('#vocabFilters');
  const scopeLabel = () => normLevel(vocabFilters.level) === 'ALL' ? 'All levels'
    : normLevel(vocabFilters.level) === 'EXTRA' ? 'Extra (beyond levels)' : vocabFilters.level;
  const refreshPosOptions = () => {
    const sel = $('#vocabPos'); if (!sel) return;
    const pool = starter.concat(imported ? imported.entries.slice(0, 2000) : []);
    const poses = [...new Set(pool.map(v => v.pos).filter(Boolean))].sort();
    sel.innerHTML = '<option value="">All</option>' + poses.map(p =>
      `<option${vocabFilters.pos === p ? ' selected' : ''}>${esc(p)}</option>`).join('');
  };
  const renderMatches = () => {
    const shown = lastMatches.slice(0, vocabFilters.shown);
    if (vocabFilters.examples && examplesCache[profile.active])
      shown.forEach(v => { if (!v.example && !v._ex){ const f = examplesContaining(profile.active, v.headword); v._ex = f.examples[0] || null; } });
    rowById = new Map(shown.map(v => [v.id, v]));
    const countEl = $('#vocabCount');
    if (countEl) countEl.textContent = lastMatches.length.toLocaleString() + ' match' +
      (lastMatches.length === 1 ? '' : 'es') + ' in ' + scopeLabel() +
      (lastMatches.length > shown.length ? ' — showing ' + shown.length.toLocaleString() + ' of ' + lastMatches.length.toLocaleString() : '');
    const box = $('#vocabResults');
    if (box) box.innerHTML = shown.length ? shown.map(v => vocabRowHtml(v)).join('')
      : '<div class="empty">No words match in ' + esc(scopeLabel()) + '. Try a shorter search, clear a filter, or choose All levels.</div>';
    const more = $('#vocabShowMore');
    if (more) more.innerHTML = lastMatches.length > shown.length
      ? `<button class="btn secondary" id="vocabMoreBtn">Show more (${(lastMatches.length - shown.length).toLocaleString()} remaining)</button>` : '';
    const btn = $('#vocabMoreBtn');
    if (btn) btn.addEventListener('click', () => { vocabFilters.shown += 100; renderMatches(); });
    bindVocabRows(rowById);
  };
  const runSearch = () => {
    const q = vocabFilters.q.trim().toLowerCase();
    const lvl = normLevel(vocabFilters.level);
    let pool = [];
    if (vocabFilters.source !== 'imported'){
      pool = pool.concat(lvl === 'ALL' ? starter
        : lvl === 'EXTRA' ? [] : starter.filter(v => normLevel(v.level) === lvl));
    }
    if (vocabFilters.source !== 'starter' && imported) pool = pool.concat(imported.entries);
    const matches = [];
    for (const v of pool){
      if (vocabFilters.pos && v.pos !== vocabFilters.pos) continue;
      if (vocabFilters.topic && v.topic !== vocabFilters.topic) continue;
      if (vocabFilters.status === 'favourite'){ if (!(vocabState[v.id] || {}).fav) continue; }
      else if (vocabFilters.status && vocabStatus(v.id) !== vocabFilters.status) continue;
      if (q){
        const hay = v._search || [v.headword, v.reading, v.transcription, v.gloss, v.pos, (engPronunciation(v, profile.active) || {}).text || ''].join(' ').toLowerCase();
        if (!hay.includes(q)) continue;
      }
      matches.push(v);
    }
    const byRank = (a, b) => rankSortValue(a.rank) - rankSortValue(b.rank);
    if (vocabFilters.sort === 'az') matches.sort((a, b) => a.headword.localeCompare(b.headword, profile.active));
    else if (vocabFilters.sort === 'reading') matches.sort((a, b) =>
      String(a.reading || a.transcription || a.headword).localeCompare(String(b.reading || b.transcription || b.headword), profile.active));
    else if (vocabFilters.sort === 'level') matches.sort((a, b) =>
      (levelIndex(profile.active, a.level) - levelIndex(profile.active, b.level)) || byRank(a, b));
    else if (q) matches.sort((a, b) => {
      const score = v => v.headword.toLowerCase() === q ? 0
        : v.headword.toLowerCase().startsWith(q) ? 1 : v.imported ? 3 : 2;
      return score(a) - score(b) || byRank(a, b);
    });
    else matches.sort((a, b) => ((a.imported ? 1 : 0) - (b.imported ? 1 : 0)) || byRank(a, b));
    lastMatches = matches;
    window.__vocabOrder = { lang: profile.active, ids: matches.slice(0, 10000).map(v => v.id) };
    renderMatches();
  };
  const loadScope = async () => {
    const loadBox = $('#vocabLoadBox');
    const chip = $('#vocabScopeChip');
    if (chip) chip.textContent = 'Loading ' + scopeLabel() + '…';
    if (loadBox) loadBox.innerHTML = loadStatusHtml('vocabLoadStatus',
      'Loading the full ' + scopeLabel() + ' word list…');
    imported = await loadImportedLevel(profile.active, vocabFilters.level,
      (done, total) => updateLoadStatus('vocabLoadStatus', done, total,
        'Loading ' + scopeLabel() + ' dataset'));
    if (!document.getElementById('vocabResults')) return;   /* navigated away */
    if (loadBox) loadBox.innerHTML = imported ? '' :
      '<div class="notice">The imported dataset could not be loaded for this language yet — starter words above still work.</div>';
    if (chip) chip.textContent = imported
      ? scopeLabel() + ' · ' + imported.entries.length.toLocaleString() + ' imported words' +
        (imported.fallback ? ' (ungraded single-file dataset)' : '')
      : scopeLabel() + ' · imported dataset unavailable';
    refreshPosOptions();
    runSearch();
  };
  form.addEventListener('input', e => {
    if (e.target && e.target.id === 'vocabLevel') return;   /* handled below */
    const fd = new FormData(form);
    vocabFilters.q = fd.get('q') || ''; vocabFilters.source = fd.get('source');
    vocabFilters.pos = fd.get('pos'); vocabFilters.topic = fd.get('topic');
    vocabFilters.status = fd.get('status'); vocabFilters.shown = 100;
    vocabFilters.sort = fd.get('sort') || 'relevance';
    const wantEx = fd.get('examples') === '1';
    if (wantEx && !vocabFilters.examples){ vocabFilters.examples = true;
      loadExamples(profile.active).then(() => renderMatches()); }
    else vocabFilters.examples = wantEx;
    runSearch();
  });
  form.addEventListener('submit', e => e.preventDefault());
  bindLevelSelector($('#vocabLevel'), v => {
    vocabFilters.level = v; vocabFilters.shown = 100;
    loadScope();
  });
  refreshPosOptions();
  runSearch();          /* starter words instantly, imported scope streams in */
  loadScope();
}
function vocabRowHtml(v){
  const st = vocabStatus(v.id);
  const vst = vocabState[v.id] || {};
  const ex = v.example && v.example.target ? v.example : (vocabFilters.examples ? v._ex : null);
  return `<article class="list-item"><div class="grow">
      <a href="#/vocab/${encodeURIComponent(v.id)}" style="text-decoration:none;color:inherit">
        <span class="headword" lang="${profile.active}">${esc(v.headword)}</span>
        ${v.reading && v.reading !== v.headword ? `<span class="reading" lang="${profile.active}"> ${esc(v.reading)}</span>` : ''}
        ${v.transcription ? `<span class="reading"> · ${esc(v.transcription)}</span>` : ''}
      </a>
      <div class="gloss">${esc(v.gloss)}</div>
      ${engPronHtml(v, profile.active)}
      ${ex ? `<div class="small muted" lang="${profile.active}">${esc(ex.target)}${ex.en ? ' — ' + esc(ex.en) : ''}</div>` : ''}
      <div><span class="chip ${v.imported ? '' : 'gold'}">${v.imported ? 'imported dataset' : 'starter pack'}</span>${vocabMetaChips(v)}${st !== 'new' ? `<span class="chip gold">${st}</span>` : ''}</div>
    </div>
    <div class="btn-row" style="margin:0">
      ${ttsBtn(v.headword, profile.active)}
      <button class="btn ${vst.fav ? '' : 'secondary'} small" data-fav-word="${esc(v.id)}" aria-pressed="${!!vst.fav}" title="Favourite">★</button>
      <button class="btn ${vst.learned ? '' : 'secondary'} small" data-learned-word="${esc(v.id)}" aria-pressed="${!!vst.learned}" title="Mark learned">✓ Learned</button>
      <button class="btn ${st === 'saved' || st === 'learned' ? '' : 'secondary'} small" data-save-word="${esc(v.id)}">
        ${srs.cards[v.id] ? 'In deck ✓' : 'Save to deck'}</button>
    </div></article>`;
}
function bindVocabRows(rowById){
  $$('[data-fav-word]').forEach(b => b.addEventListener('click', () => {
    const id = b.getAttribute('data-fav-word');
    const st = vocabState[id] || {}; st.fav = !st.fav; st.lang = profile.active;
    vocabState[id] = st; saveVocab();
    b.classList.toggle('secondary', !st.fav); b.setAttribute('aria-pressed', String(!!st.fav));
  }));
  $$('[data-learned-word]').forEach(b => b.addEventListener('click', () => {
    const id = b.getAttribute('data-learned-word');
    const st = vocabState[id] || {}; st.learned = !st.learned; st.lang = profile.active;
    if (st.learned && !st.xpLearned){ st.xpLearned = true; awardXP(2, 'Word marked learned'); }
    vocabState[id] = st; saveVocab();
    b.classList.toggle('secondary', !st.learned); b.setAttribute('aria-pressed', String(!!st.learned));
  }));
  $$('[data-save-word]').forEach(b => b.addEventListener('click', async () => {
    const id = b.getAttribute('data-save-word');
    const v = (rowById && rowById.get(id)) || await findVocabById(id);
    if (!v) return;
    saveWordToDeck(v);
    b.textContent = 'In deck ✓'; b.classList.remove('secondary');
  }));
}
function saveWordToDeck(v){
  const isNew = !srs.cards[v.id];
  const st = vocabState[v.id] || {};
  st.saved = true; st.lang = profile.active;
  vocabState[v.id] = st; saveVocab();
  vocabCard(v, profile.active); saveSrs();
  if (isNew){ awardXP(3, 'Word saved to your deck'); noteChallengeProgress('save', 1); }
}
async function findVocabById(id, onProgress){
  const pack = await loadPack(profile.active);
  if (pack){ const hit = pack.vocab.find(v => v.id === id); if (hit) return hit; }
  const m = String(id).match(/^imp-(ja|zh|de|es|fr|it)-/);
  if (m){
    const code = m[1];
    /* 1) anything already loaded, 2) your level's chunk, 3) the remaining
       chunks in level order, stopping at the first hit (bounded, sequential
       by level groups, with progress reported to the detail page). */
    for (const file of Object.keys(chunkCache)){
      const hit = chunkCache[file].entries.find(v => v.id === id);
      if (hit) return hit;
    }
    if (importedCache[code]){
      const hit = importedCache[code].entries.find(v => v.id === id);
      if (hit) return hit;
    }
    const myLevel = profile.levels[code] || LANGS[code].levels[0];
    const scopes = [myLevel].concat(LANGS[code].levels.filter(l => normLevel(l) !== normLevel(myLevel)), ['extra']);
    for (let i = 0; i < scopes.length; i++){
      const ds = await loadImportedLevel(code, scopes[i],
        onProgress ? (done, total) => onProgress(i + 1, scopes.length, done, total) : null);
      if (ds){
        const hit = ds.entries.find(v => v.id === id);
        if (hit) return hit;
        if (ds.fallback) break;   /* single file already searched in full */
      }
    }
  }
  /* Saved card from another language still resolves via its SRS snapshot. */
  const card = srs.cards[id];
  if (card) return { id, headword:card.front, reading:'', transcription:'', gloss:card.back, pos:'', level:'', topic:'', meta:{}, example:null,
    provenance:{ source_name:'Saved flashcard', license:'', ai_assisted:false, human_reviewed:false } };
  return null;
}
/* Rich word detail (viewVocabDetail) lives in the interactive layer below. */

/* ---------------- Flashcards (SM-2) ---------------- */
const flashSession = { queue:[], index:0, flipped:false, mode:'target-en', reviewed:0, lang:null, poolInfo:'' };
async function buildFlashQueue(){
  /* Deck = due reviews (capped) + new words drawn from your level's COMPLETE
     imported chunk (by frequency rank) merged with starter words at/below
     your level. Only the active level's chunk loads — never the whole
     dictionary. Saved words go first; then starter and imported interleave
     (1 starter : 2 imported) so the full dataset is actually reached. */
  const [pack, imported, manifest] = await Promise.all([
    loadPack(profile.active), loadImportedLevel(profile.active, activeLevel()), loadManifest()]);
  const due = dueCards(profile.active).slice(0, profile.maxReviews);
  const inQueue = new Set(due.map(c => c.id));
  const queue = due.slice();
  let newLeft = profile.newPerDay;
  const myLevel = levelIndex(profile.active, activeLevel());
  const starterPool = pack ? pack.vocab.filter(v =>
    levelIndex(profile.active, v.level) <= myLevel || vocabStatus(v.id) === 'saved') : [];
  const importedPool = imported ? imported.entries.slice()
    .sort((a,b) => rankSortValue(a.rank) - rankSortValue(b.rank)) : [];
  const mp = manifest && manifest.packs[profile.active];
  flashSession.poolInfo = activeLevel() + ' pool: ' +
    (importedPool.length ? importedPool.length.toLocaleString() + ' imported words' : 'imported dataset unavailable') +
    ' + ' + starterPool.length + ' starter words at/below ' + activeLevel() +
    (mp && mp.total != null ? ' · ' + mp.total.toLocaleString() + ' imported words across all levels' : '');
  const saved = [], starterNew = [], importedNew = [];
  starterPool.forEach(v => (vocabStatus(v.id) === 'saved' ? saved : starterNew).push(v));
  importedPool.forEach(v => (vocabStatus(v.id) === 'saved' ? saved : importedNew).push(v));
  const candidates = saved.slice();
  let si = 0, ii = 0;
  while (si < starterNew.length || ii < importedNew.length){
    if (si < starterNew.length) candidates.push(starterNew[si++]);
    for (let k = 0; k < 2 && ii < importedNew.length; k++) candidates.push(importedNew[ii++]);
  }
  for (const v of candidates){
    if (newLeft <= 0) break;
    if (inQueue.has(v.id) || srs.cards[v.id]) continue;
    if (vocabStatus(v.id) === 'learned') continue;
    queue.push(vocabCard(v, profile.active));
    inQueue.add(v.id); newLeft--;
  }
  saveSrs();
  return queue;
}
async function viewFlashcards(){
  setApp(loadingHtml('flashcards'));
  if (flashSession.lang !== profile.active || !flashSession.queue.length){
    flashSession.queue = await buildFlashQueue();
    flashSession.index = 0; flashSession.reviewed = 0; flashSession.lang = profile.active;
  }
  flashSession.flipped = false;
  renderFlash();
}
function renderFlash(){
  const { queue, index } = flashSession;
  const card = queue[index];
  const dueTotal = dueCards(profile.active).length;
  const header = `
    <h1>${esc(activeLang().name)} flashcards</h1>
    <p class="muted">Spaced repetition with the <strong>SM-2</strong> algorithm: Again re-queues in ~10 minutes,
    Hard grows the interval slowly (×1.2), Good uses your easiness factor, Easy adds a small bonus.
    Progress is saved on this device and survives reloads.</p>
    <div class="dataset-line">
      ${levelSelectorHtml({ id:'flashLevel', value:activeLevel(),
          counts:(manifestCache && manifestCache.packs[profile.active]) ? manifestCache.packs[profile.active].levelCounts : {},
          unit:'words', label:'Level' })}
      <span class="chip" role="status">${esc(flashSession.poolInfo || (activeLevel() + ' pool'))}</span>
    </div>
    <div class="btn-row">
      <button class="btn ${flashSession.mode === 'target-en' ? '' : 'secondary'} small" data-flash-mode="target-en">${esc(activeLang().native)} → English</button>
      <button class="btn ${flashSession.mode === 'en-target' ? '' : 'secondary'} small" data-flash-mode="en-target">English → ${esc(activeLang().native)}</button>
      <span class="chip">${dueTotal} due now</span>
      <span class="chip">${profile.newPerDay} new/day · max ${profile.maxReviews} reviews</span>
      <a class="btn secondary small" href="#/settings">Change limits</a>
    </div>`;
  if (!card){
    setApp(header + `<div class="card center">
      <h2>${flashSession.reviewed ? 'Session complete 🎉' : 'Nothing due right now'}</h2>
      <p class="muted">${flashSession.reviewed
        ? 'You reviewed ' + flashSession.reviewed + ' card' + (flashSession.reviewed === 1 ? '' : 's') + '. SM-2 has scheduled each one for when you are about to forget it.'
        : 'Save words from the vocabulary explorer, or come back when cards fall due.'}</p>
      <div class="btn-row" style="justify-content:center">
        <button class="btn" id="flashAgain">Build a new session</button>
        <a class="btn secondary" href="#/vocab">Browse vocabulary</a>
        <a class="btn secondary" href="#/dashboard">Dashboard</a>
      </div></div>
      ${srsBackupHtml()}`);
    bindFlashChrome(); bindSrsBackup();
    const again = $('#flashAgain');
    if (again) again.addEventListener('click', async () => {
      flashSession.queue = await buildFlashQueue(); flashSession.index = 0; flashSession.reviewed = 0; renderFlash();
    });
    return;
  }
  const frontIsTarget = flashSession.mode === 'target-en';
  const front = frontIsTarget ? card.front : card.back;
  const back  = frontIsTarget ? card.back : card.front;
  setApp(header + `
    <div class="flash-wrap">
      <p class="small muted">Card ${index + 1} of ${queue.length} · ${esc(card.kind)} ·
        ${card.reps ? 'interval ' + card.interval + 'd · easiness ' + card.ef.toFixed(2) : 'new card'}</p>
      <div class="flashcard${flashSession.flipped ? ' flipped' : ''}" id="flashcard">
        <div class="flash-inner">
          <div class="flash-face front">
            <div class="big" lang="${frontIsTarget ? profile.active : 'en'}">${esc(front)}</div>
            ${frontIsTarget ? ttsBtn(card.front, profile.active) : ''}
            <button class="btn gold" id="flipBtn">Show answer</button>
          </div>
          <div class="flash-face back">
            <div class="big" lang="${frontIsTarget ? 'en' : profile.active}" style="font-size:clamp(1.5rem,5vw,2.2rem)">${esc(back)}</div>
            ${card.extra ? `<p class="target-text muted" lang="${profile.active}">${esc(card.extra)}</p>` : ''}
            ${ttsBtn(card.front, profile.active)}
            <p class="small muted">How well did you remember it?</p>
          </div>
        </div>
      </div>
      <div class="btn-row" style="justify-content:center">
        ${card.kind === 'vocab' ? `<a class="btn secondary small" href="#/vocab/${encodeURIComponent(card.id)}">Open word page: ${esc(card.front)}</a>
        <a class="btn secondary small" href="#/typing?mode=word&word=${encodeURIComponent(card.id)}">Practice typing this word</a>` : ''}
        ${card.kind === 'grammar' ? `<a class="btn secondary small" href="#/grammar/${encodeURIComponent(card.id)}">Open grammar point</a>` : ''}
        ${card.kind === 'kanji' ? `<a class="btn secondary small" href="#/kanji/${encodeURIComponent(card.front)}">Open kanji page</a>` : ''}
        ${card.kind === 'hanzi' ? `<a class="btn secondary small" href="#/hanzi/${encodeURIComponent(card.front)}">Open hanzi page</a>` : ''}
      </div>
      ${flashSession.flipped ? `<div class="grade-row" role="group" aria-label="Grade your recall">
        <button class="btn grade-again" data-grade="again">Again<br><small>~10 min</small></button>
        <button class="btn grade-hard" data-grade="hard">Hard</button>
        <button class="btn" data-grade="good">Good</button>
        <button class="btn grade-easy" data-grade="easy">Easy</button>
      </div>` : '<p class="small muted">Tip: say the answer out loud before flipping — active recall is what makes SM-2 work.</p>'}
    </div>
    ${srsBackupHtml()}`);
  bindFlashChrome(); bindSrsBackup();
  const flip = $('#flipBtn');
  if (flip) flip.addEventListener('click', () => { flashSession.flipped = true; renderFlash(); });
  $$('[data-grade]').forEach(b => b.addEventListener('click', () => {
    const grade = b.getAttribute('data-grade');
    sm2Grade(card, grade); saveSrs();
    awardXP(grade === 'again' ? 1 : 2, 'Flashcard reviewed');
    noteChallengeProgress('flashcards', 1);
    flashSession.reviewed++;
    if (grade === 'again') flashSession.queue.push(card); /* see it again this session */
    flashSession.index++; flashSession.flipped = false;
    if (flashSession.index >= flashSession.queue.length)
      logActivity('flashcards', 'Reviewed ' + flashSession.reviewed + ' cards');
    renderFlash();
  }));
}
function bindFlashChrome(){
  $$('[data-flash-mode]').forEach(b => b.addEventListener('click', () => {
    flashSession.mode = b.getAttribute('data-flash-mode'); flashSession.flipped = false; renderFlash();
  }));
  bindLevelSelector($('#flashLevel'), async () => {
    flashSession.queue = []; flashSession.lang = null;
    setApp(loadingHtml(activeLevel() + ' flashcards'));
    flashSession.queue = await buildFlashQueue();
    flashSession.index = 0; flashSession.reviewed = 0; flashSession.lang = profile.active;
    flashSession.flipped = false; renderFlash();
  });
}
function srsBackupHtml(){
  return `<section class="card" style="margin-top:1.2rem"><h3>Export / import flashcards &amp; profile</h3>
    <p class="small muted">A JSON file with your SRS schedule and learner profile. Importing replaces the current schedule — export first if unsure.</p>
    <div class="btn-row">
      <button class="btn secondary small" id="exportSrs">Export SRS + profile JSON</button>
      <label class="btn secondary small" style="cursor:pointer">Import JSON
        <input type="file" id="importSrs" accept="application/json,.json" class="visually-hidden"></label>
      <span class="small muted" id="srsBackupMsg" role="status"></span>
    </div></section>`;
}
function bindSrsBackup(){
  const exp = $('#exportSrs'), imp = $('#importSrs');
  if (exp) exp.addEventListener('click', () =>
    download('sachin-language-world-srs-' + todayKey() + '.json',
      JSON.stringify({ app:'sachin-language-world', kind:'srs+profile', exported:new Date().toISOString(), profile, srs }, null, 2)));
  if (imp) imp.addEventListener('change', async () => {
    const file = imp.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data.srs || !data.srs.cards) throw new Error('No SRS data in that file.');
      srs = data.srs; saveSrs();
      if (data.profile){ profile = Object.assign(defaultProfile(), data.profile); saveProfile(); }
      flashSession.queue = []; flashSession.lang = null;
      $('#srsBackupMsg').textContent = 'Imported ✓ — reloading your deck…';
      setTimeout(render, 600);
    } catch(e){ $('#srsBackupMsg').textContent = 'Import failed: ' + e.message; }
  });
}

/* ---------------- Grammar studio ----------------
   Full grammar pack (data/grammar/{lang}.json) merged with starter grammar,
   deduped by id/title, grammar file preferred; starter only if file missing.
   Level selector defaults to your level and lists ALL points for that level. */
const grammarFilters = { level:null, lang:null, q:'', cat:'', status:'', sort:'level' };
async function viewGrammar(){
  if (grammarFilters.lang !== profile.active)
    Object.assign(grammarFilters, { level:null, lang:profile.active, q:'', cat:'', status:'', sort:'level' });
  const gQuery = window.__routeQuery || new URLSearchParams();
  if (gQuery.get('q') != null) grammarFilters.q = gQuery.get('q');
  if (gQuery.get('level')) grammarFilters.level = gQuery.get('level');
  if (!grammarFilters.level || (normLevel(grammarFilters.level) !== 'ALL' &&
      normLevel(grammarFilters.level) !== normLevel(activeLevel())))
    grammarFilters.level = activeLevel();
  setApp(loadingHtml(activeLang().name + ' grammar'));
  const { pack, grammarPack, points } = await mergedGrammar(profile.active);
  if (!pack && !grammarPack){ setApp(`<h1>Grammar</h1>${packErrorHtml(profile.active)}`); return; }
  const counts = grammarCountsByLevel(points);
  const categories = [...new Set(points.map(g => g.category).filter(Boolean))].sort();
  const renderList = () => {
    const lvl = normLevel(grammarFilters.level);
    const q = grammarFilters.q.trim().toLowerCase();
    let selected = (lvl === 'ALL' ? points : points.filter(g => normLevel(g.level) === lvl))
      .filter(g => !grammarFilters.cat || g.category === grammarFilters.cat)
      .filter(g => grammarFilters.status !== 'deck' || srs.cards[g.id])
      .filter(g => grammarFilters.status !== 'confusing' || (drafts['grammar-flag:' + g.id] || {}).confused)
      .filter(g => !q || [g.title, g.form, g.explanation, g.category].join(' ').toLowerCase().includes(q));
    if (grammarFilters.sort === 'az') selected = selected.slice().sort((a, b) => a.title.localeCompare(b.title));
    window.__grammarOrder = { lang: profile.active, ids: selected.map(g => g.id) };
    const label = lvl === 'ALL' ? 'All levels' : grammarFilters.level;
    const byLevel = {};
    selected.forEach(g => { (byLevel[g.level || '—'] = byLevel[g.level || '—'] || []).push(g); });
    const ordered = levelsFor(profile.active).filter(l => byLevel[l])
      .concat(Object.keys(byLevel).filter(l => !levelsFor(profile.active).includes(l)));
    const box = $('#grammarList');
    if (!box) return;
    box.innerHTML = `
      <h2>${esc(label)} grammar · ${selected.length.toLocaleString()} point${selected.length === 1 ? '' : 's'}</h2>
      ${selected.length ? ordered.map(level => `
        ${lvl === 'ALL' ? `<h3>${esc(level)} · ${byLevel[level].length} points</h3>` : ''}
        <div class="list">${byLevel[level].map(g => `
          <a class="card card-link" href="#/grammar/${encodeURIComponent(g.id)}">
            <strong>${esc(g.title)}</strong>
            <span class="chip">${esc(g.level || '')}</span>${g.category ? `<span class="chip">${esc(g.category)}</span>` : ''}
            <span class="chip">${esc(g._origin || 'grammar pack')}</span>
            ${(drafts['grammar-flag:' + g.id] || {}).confused ? '<span class="chip gold">still confusing</span>' : ''}
            <div class="muted small" lang="${profile.active}">${esc(g.form || '')}</div>
            <div class="muted small">${esc(String(g.explanation || '').split(/(?<=[.!?])\s/)[0] || '')}</div>
          </a>`).join('')}</div>`).join('')
        : '<div class="empty">No grammar points at ' + esc(label) + ' yet. Choose another level or All levels.</div>'}`;
  };
  setApp(`
    <h1>${esc(activeLang().name)} grammar studio</h1>
    <div class="dataset-line">
      ${levelSelectorHtml({ id:'grammarLevel', value:grammarFilters.level, counts,
          total:points.length, includeAll:true, unit:'points', label:'Level (all points)' })}
      <span class="chip gold">${points.length.toLocaleString()} grammar points in total</span>
      <span class="chip">${grammarPack ? 'Full grammar pack + starter, deduped' : 'Starter pack (full grammar file not published yet)'}</span>
    </div>
    <p class="muted">Every grammar point for the selected level, organised by ${esc(activeLang().framework)}.
    Each has form, plain-English explanation, examples, common errors and an explained exercise.
    Changing the level here also sets your study level everywhere.</p>
    <form class="filters" id="grammarFilters" role="search">
      <label>Search<input type="search" name="q" value="${esc(grammarFilters.q)}" placeholder="pattern or English meaning…" autocomplete="off"></label>
      <label>Category<select name="cat"><option value="">All categories</option>
        ${categories.map(c => `<option${grammarFilters.cat === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label>Status<select name="status">
        ${[['','Any status'],['deck','In review deck'],['confusing','Still confusing']].map(o => `<option value="${o[0]}"${grammarFilters.status === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></label>
      <label>Sort<select name="sort">
        ${[['level','Level order (beginner → advanced)'],['az','Title A–Z']].map(o => `<option value="${o[0]}"${grammarFilters.sort === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></label>
    </form>
    <div id="grammarList"></div>
  `);
  bindLevelSelector($('#grammarLevel'), v => { grammarFilters.level = v; renderList(); });
  const gForm = $('#grammarFilters');
  gForm.addEventListener('input', () => { const fd = new FormData(gForm);
    grammarFilters.q = fd.get('q') || ''; grammarFilters.cat = fd.get('cat') || '';
    grammarFilters.status = fd.get('status') || ''; grammarFilters.sort = fd.get('sort') || 'level';
    renderList(); });
  gForm.addEventListener('submit', e => e.preventDefault());
  renderList();
}
async function viewGrammarDetail(id){
  setApp(loadingHtml('grammar point'));
  const [{ pack, points }, pool] = await Promise.all([
    mergedGrammar(profile.active), loadWordPool(profile.active, activeLevel())]);
  if (!pack && !points.length){ setApp(packErrorHtml(profile.active)); return; }
  const g = points.find(x => x.id === id);
  if (!g){ setApp('<div class="empty"><h1>Grammar point not found</h1><p><a class="btn" href="#/grammar">All grammar</a></p></div>'); return; }
  const levelPoints = points.filter(x => normLevel(x.level) === normLevel(g.level));
  const orderIds = (window.__grammarOrder && window.__grammarOrder.lang === profile.active &&
    window.__grammarOrder.ids.includes(g.id)) ? window.__grammarOrder.ids : levelPoints.map(x => x.id);
  const gi = orderIds.indexOf(g.id);
  const gPrev = points.find(x => x.id === orderIds[gi - 1]);
  const gNext = points.find(x => x.id === orderIds[gi + 1]);
  const related = points.filter(x => x.id !== g.id && x.category && x.category === g.category)
    .sort((a, b) => (normLevel(b.level) === normLevel(g.level)) - (normLevel(a.level) === normLevel(g.level))).slice(0, 8);
  const flagKey = 'grammar-flag:' + g.id;
  const flagged = !!(drafts[flagKey] || {}).confused;
  const ex = g.exercise;
  setApp(`
    <p><a href="#/grammar">← Grammar list</a></p>
    <div class="btn-row" style="justify-content:space-between">
      ${gPrev ? `<a class="btn secondary small" href="#/grammar/${encodeURIComponent(gPrev.id)}">← ${esc(gPrev.title)}</a>` : '<span></span>'}
      <span class="small muted">${gi + 1} of ${orderIds.length} · ${esc(g.level || '')}</span>
      ${gNext ? `<a class="btn secondary small" href="#/grammar/${encodeURIComponent(gNext.id)}">${esc(gNext.title)} →</a>` : '<span></span>'}
    </div>
    <div class="card">
      <h1 style="font-size:2rem">${esc(g.title)}</h1>
      <div><span class="chip gold">${esc(g.level || '')}</span>${g.category ? `<span class="chip">${esc(g.category)}</span>` : ''}
      <span class="chip">${esc(g._origin || 'grammar pack')}</span></div>
      ${g.form ? `<h3>Pattern / formation</h3><p class="target-text" lang="${profile.active}">${esc(g.form)}</p>` : ''}
      ${g.meaning ? `<h3>Meaning</h3><p>${esc(g.meaning)}</p>` : ''}
      ${g.explanation ? `<h3>Explanation</h3><p>${esc(g.explanation)}</p>` : ''}
      ${(g.usage || g.whenToUse) ? `<h3>When to use it</h3><p>${esc(g.usage || g.whenToUse)}</p>` : ''}
      ${g.notes ? `<h3>Usage notes</h3><p>${esc(Array.isArray(g.notes) ? g.notes.join(' ') : g.notes)}</p>` : ''}
      ${(g.examples || []).length ? `<h3>Examples <span class="small muted">(tap any word to explore it)</span></h3>
        <div id="grammarExamples">${g.examples.map(e => `
        <div style="margin:.6rem 0"><p class="target-text" lang="${profile.active}" style="margin:.2rem 0">${renderTappableText(e.target, profile.active, pool.index)}</p>
        <p class="muted" style="margin:.2rem 0">${esc(e.en || '')}${e.note ? ' — <em>' + esc(e.note) + '</em>' : ''}</p>
        ${ttsBtn(e.target, profile.active, 'grammar example')}</div>`).join('')}</div>
        <div id="grammarPopover" aria-live="polite"></div>` : ''}
      ${(g.commonErrors || []).length ? `<h3>Common mistakes</h3><ul>${g.commonErrors.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      ${related.length ? `<h3>Related grammar <span class="small muted">(${esc(g.category)})</span></h3>
        <div class="btn-row">${related.map(r => `<a class="btn secondary small" href="#/grammar/${encodeURIComponent(r.id)}">${esc(r.title)} · ${esc(r.level || '')}</a>`).join('')}</div>` : ''}
      <div class="btn-row">
        <button class="btn" id="grammarToReview">${srs.cards[g.id] ? 'In review deck ✓' : 'Add to review'}</button>
        <button class="btn secondary" id="grammarConfused" aria-pressed="${flagged}">${flagged ? 'Flagged: still confusing ✓' : "Still don't understand"}</button>
      </div>
      <p class="small muted" id="grammarMsg" role="status"></p>
    </div>
    ${ex && ex.options ? `<section class="card" style="margin-top:1rem">
      <h2 style="margin-top:0">Check yourself</h2>
      <p class="target-text" lang="${profile.active}">${esc(ex.question)}</p>
      <div id="grammarExercise">${ex.options.map((o, i) =>
        `<button class="option" data-ex-opt="${i}" lang="${profile.active}">${esc(o)}</button>`).join('')}
      </div><div id="grammarExerciseResult" aria-live="polite"></div>
    </section>` : ''}
    ${provenanceHtml(g.provenance)}
  `);
  bindTappable(document.getElementById('grammarExamples'),
    { code:profile.active, pool, index:pool.index, popover:'#grammarPopover', scopeLabel:pool.scopeLabel });
  $('#grammarToReview').addEventListener('click', e => {
    ensureCard(g.id, profile.active, 'grammar', g.title, (g.form ? g.form + ' — ' : '') + (g.explanation || ''),
      (g.examples && g.examples[0]) ? g.examples[0].target + ' — ' + (g.examples[0].en || '') : '');
    saveSrs(); e.target.textContent = 'In review deck ✓';
    $('#grammarMsg').textContent = 'Added to your flashcard deck — it will appear in Flashcards when due.';
  });
  $('#grammarConfused').addEventListener('click', e => {
    const now = !(drafts[flagKey] || {}).confused;
    drafts[flagKey] = { confused:now, lang:profile.active, title:g.title, updated:Date.now() };
    saveDrafts();
    e.target.textContent = now ? 'Flagged: still confusing ✓' : "Still don't understand";
    e.target.setAttribute('aria-pressed', String(now));
    $('#grammarMsg').textContent = now
      ? 'Flagged. It stays marked in the grammar list, and the tutor prompt builder will mention it.'
      : 'Flag removed — nice, it clicked.';
  });
  if (ex && ex.options){
    $$('[data-ex-opt]').forEach(btn => btn.addEventListener('click', () => {
      const chosen = parseInt(btn.getAttribute('data-ex-opt'), 10);
      const correct = chosen === ex.answer;
      $$('[data-ex-opt]').forEach((b, i) => {
        b.disabled = true;
        if (i === ex.answer) b.classList.add('correct');
        else if (i === chosen) b.classList.add('wrong');
      });
      $('#grammarExerciseResult').innerHTML =
        `<p><strong>${correct ? 'Correct ✓' : 'Not quite — the correct answer is highlighted.'}</strong></p>` +
        (Array.isArray(ex.explanations) && ex.explanations.length
          ? ex.options.map((o, i) => `<p class="explain"><strong>${esc(o)}:</strong> ${esc(ex.explanations[i] || (i === ex.answer ? 'Correct.' : ''))}</p>`).join('')
          : ex.explanation ? `<p class="explain">${esc(ex.explanation)}</p>` : '');
      if (correct) awardXP(5, 'Grammar exercise correct');
      logActivity('grammar', g.title + ' exercise', correct ? 100 : 0);
      if (!correct) recordMistake('grammar', g.category || g.title, ex.question, ex.options[chosen], ex.options[ex.answer]);
    }));
  }
}


/* Reading room + sentence reader live in the interactive layer below. */

/* ---------------- Quick drills ----------------
   Generated fresh from pack data each session: vocabulary MCQ, fill-the-
   blank (headword blanked out of its example), grammar choice (from grammar
   exercises) and sentence ordering (shuffled example chunks). 10 questions,
   explanations, mistakes recorded with skill + topic. */
function buildDrills(pack, grammarPoints, importedEntries){
  const questions = [];
  const myLevel = levelIndex(profile.active, activeLevel());
  const starterVocab = pack.vocab.filter(v => v.headword && v.gloss &&
    (levelIndex(profile.active, v.level) <= myLevel || vocabStatus(v.id) === 'saved'));
  /* New-word candidates come from your level's full imported chunk, most
     frequent first, merged with the starter pool. */
  const importedVocab = (importedEntries || []).filter(v => v.headword && v.gloss)
    .slice().sort((a,b) => rankSortValue(a.rank) - rankSortValue(b.rank))
    .slice(0, 800);
  const vocab = starterVocab.concat(importedVocab);
  drillSession.poolInfo = activeLevel() + ' drill pool: ' + importedVocab.length.toLocaleString() +
    ' imported words (by frequency) + ' + starterVocab.length + ' starter words';
  const withExample = starterVocab.filter(v => v.example && v.example.target && v.example.target.includes(v.headword));
  const kinds = ['vocab','fill','grammar','order'];
  let guard = 0;
  while (questions.length < 10 && guard++ < 200){
    const kind = kinds[questions.length % kinds.length];
    if (kind === 'vocab' && vocab.length >= 4){
      const v = vocab[Math.floor(Math.random() * vocab.length)];
      const distractors = sample(vocab.filter(x => x.id !== v.id && x.gloss !== v.gloss), 3);
      if (distractors.length < 3) continue;
      const options = shuffle([v.gloss].concat(distractors.map(d => d.gloss)));
      questions.push({ kind, skill:'vocabulary', wordId:v.id, headword:v.headword, topic:v.topic || v.pos || 'vocabulary',
        prompt:`What does “${v.headword}”${v.reading && v.reading !== v.headword ? ' (' + v.reading + ')' : ''} mean?`,
        options, answer:options.indexOf(v.gloss),
        explanation:`${v.headword} = ${v.gloss}${v.example ? '. Example: ' + v.example.target + ' — ' + (v.example.en || '') : ''}` });
    } else if (kind === 'fill' && withExample.length >= 4){
      const v = withExample[Math.floor(Math.random() * withExample.length)];
      const distractors = sample(vocab.filter(x => x.id !== v.id), 3);
      if (distractors.length < 3) continue;
      const options = shuffle([v.headword].concat(distractors.map(d => d.headword)));
      questions.push({ kind, skill:'vocabulary', wordId:v.id, headword:v.headword, topic:v.topic || 'fill the blank',
        prompt:'Fill the blank: ' + v.example.target.replace(v.headword, '＿＿＿＿') +
          (v.example.en ? '\n(' + v.example.en + ')' : ''),
        options, answer:options.indexOf(v.headword),
        explanation:`The missing word is ${v.headword} (${v.gloss}). Full sentence: ${v.example.target}` });
    } else if (kind === 'grammar' && (grammarPoints || pack.grammar).some(g => g.exercise && g.exercise.options)){
      const pool = (grammarPoints || pack.grammar).filter(g => g.exercise && g.exercise.options);
      const g = pool[Math.floor(Math.random() * pool.length)];
      questions.push({ kind, skill:'grammar', topic:g.category || g.title,
        prompt:g.exercise.question, options:g.exercise.options.slice(), answer:g.exercise.answer,
        explanation:(g.exercise.explanations || [])[g.exercise.answer] || g.exercise.explanation || ('From: ' + g.title),
        optionExplanations:g.exercise.explanations || [] });
    } else if (kind === 'order' && withExample.length){
      const v = withExample[Math.floor(Math.random() * withExample.length)];
      const sentence = v.example.target;
      let chunks = sentence.split(/\s+/).filter(Boolean);
      if (chunks.length < 3) /* CJK: chunk by characters, capped for sanity */
        chunks = sentence.replace(/[。！？.!?]+$/, '').split('').slice(0, 10);
      if (chunks.length < 3 || chunks.length > 12) continue;
      questions.push({ kind, skill:'sentence ordering', topic:v.topic || 'word order',
        prompt:'Put the chunks in the correct order' + (v.example.en ? ' — “' + v.example.en + '”' : ''),
        chunks, answerText:chunks.join(profile.active === 'ja' || profile.active === 'zh' ? '' : ' '),
        explanation:'Correct order: ' + sentence });
    }
  }
  return questions;
}
const drillSession = { questions:[], index:0, score:0, answered:false, built:[], lang:null, poolInfo:'' };
async function viewDrills(){
  setApp(loadingHtml(activeLang().name + ' drills'));
  const [pack, grammar, imported] = await Promise.all([
    loadPack(profile.active), mergedGrammar(profile.active),
    loadImportedLevel(profile.active, activeLevel()), loadManifest()]);
  if (!pack){ setApp(`<h1>Drills</h1>${packErrorHtml(profile.active)}`); return; }
  if (!pack.vocab.length){ setApp('<h1>Drills</h1><div class="empty">This pack has no vocabulary yet, so drills cannot be generated.</div>'); return; }
  drillSession.questions = buildDrills(pack, grammar.points, imported ? imported.entries : []);
  drillSession.index = 0; drillSession.score = 0; drillSession.answered = false; drillSession.lang = profile.active;
  renderDrill();
}
function renderDrill(){
  const { questions, index } = drillSession;
  if (index >= questions.length){
    const pct = questions.length ? Math.round(drillSession.score / questions.length * 100) : 0;
    setApp(`<h1>Drills complete</h1><div class="card center">
      <div class="stat" style="border:0;box-shadow:none"><div class="num">${drillSession.score}/${questions.length}</div>
      <div class="lbl">${pct}% correct</div></div>
      <p class="muted">Mistakes were saved to your weak-areas list on the dashboard.</p>
      <div class="btn-row" style="justify-content:center">
        <button class="btn gold" id="drillAgain">Another 10 questions</button>
        <a class="btn secondary" href="#/dashboard">Dashboard</a>
        <a class="btn secondary" href="#/flashcards">Review flashcards</a>
      </div></div>`);
    $('#drillAgain').addEventListener('click', render);
    return;
  }
  const q = questions[index];
  drillSession.answered = false; drillSession.built = [];
  const kindLabel = { vocab:'Vocabulary', fill:'Fill the blank', grammar:'Grammar', order:'Sentence ordering' }[q.kind];
  setApp(`
    <h1>Quick drills — ${esc(activeLang().name)}</h1>
    <div class="dataset-line">
      ${levelSelectorHtml({ id:'drillLevel', value:activeLevel(),
          counts:(manifestCache && manifestCache.packs[profile.active]) ? manifestCache.packs[profile.active].levelCounts : {},
          unit:'words', label:'Level' })}
      <span class="chip" role="status">${esc(drillSession.poolInfo)}</span>
    </div>
    <p class="small muted">Question ${index + 1} of ${questions.length} · ${kindLabel} · score so far ${drillSession.score}</p>
    <div class="progressbar"><i style="width:${Math.round(index / questions.length * 100)}%"></i></div>
    <section class="card" style="margin-top:1rem">
      <p class="target-text" style="white-space:pre-line" lang="${profile.active}">${esc(q.prompt)}</p>
      ${q.kind === 'order' ? `
        <div class="answer-line" id="orderAnswer" aria-live="polite"><span class="muted small">Tap chunks below to build the sentence…</span></div>
        <div class="chunk-row" id="orderChunks">${shuffle(q.chunks.map((c, i) => ({ c, i }))).map(x =>
          `<button class="chunk" data-chunk="${esc(x.c)}" lang="${profile.active}">${esc(x.c)}</button>`).join('')}
        </div>
        <div class="btn-row"><button class="btn" id="orderCheck">Check order</button>
        <button class="btn secondary" id="orderReset">Reset</button></div>`
      : `<div id="drillOptions">${q.options.map((o, i) =>
          `<button class="option" data-drill-opt="${i}" lang="${profile.active}">${esc(o)}</button>`).join('')}</div>`}
      <div id="drillResult" aria-live="polite"></div>
    </section>`);
  bindLevelSelector($('#drillLevel'), () => render());
  const finish = (correct, chosenText, correctText) => {
    if (drillSession.answered) return;
    drillSession.answered = true;
    if (correct){ drillSession.score++; awardXP(3, 'Drill correct'); }
    else recordMistake(q.skill, q.topic, q.prompt, chosenText, correctText);
    $('#drillResult').innerHTML = `
      <p><strong>${correct ? 'Correct ✓' : 'Not quite.'}</strong></p>
      <p class="explain">${esc(q.explanation)}</p>
      ${q.optionExplanations ? q.options.map((o, i) =>
        `<p class="explain"><strong>${esc(o)}:</strong> ${esc(q.optionExplanations[i] || '')}</p>`).join('') : ''}
      ${q.wordId ? `<div class="btn-row"><a class="btn secondary small" href="#/vocab/${encodeURIComponent(q.wordId)}">Open word page: ${esc(q.headword || '')}</a>
        <a class="btn secondary small" href="#/typing?mode=word&word=${encodeURIComponent(q.wordId)}">Type this word</a></div>` : ''}
      <button class="btn gold" id="drillNext">${index + 1 >= questions.length ? 'See result' : 'Next question'}</button>`;
    $('#drillNext').addEventListener('click', () => {
      drillSession.index++;
      if (drillSession.index >= questions.length)
        logActivity('drills', 'Drill session ' + drillSession.score + '/' + questions.length,
          Math.round(drillSession.score / questions.length * 100));
      renderDrill();
    });
    $('#drillNext').focus();
  };
  if (q.kind === 'order'){
    const sep = profile.active === 'ja' || profile.active === 'zh' ? '' : ' ';
    const paint = () => {
      $('#orderAnswer').innerHTML = drillSession.built.length
        ? `<span class="target-text" lang="${profile.active}">${esc(drillSession.built.join(sep))}</span>`
        : '<span class="muted small">Tap chunks below to build the sentence…</span>';
    };
    $$('[data-chunk]').forEach(b => b.addEventListener('click', () => {
      if (drillSession.answered) return;
      drillSession.built.push(b.getAttribute('data-chunk'));
      b.classList.add('used'); paint();
    }));
    $('#orderReset').addEventListener('click', () => {
      if (drillSession.answered) return;
      drillSession.built = [];
      $$('[data-chunk]').forEach(b => b.classList.remove('used')); paint();
    });
    $('#orderCheck').addEventListener('click', () => {
      const built = drillSession.built.join(sep);
      finish(built === q.answerText, built, q.answerText);
    });
  } else {
    $$('[data-drill-opt]').forEach(btn => btn.addEventListener('click', () => {
      if (drillSession.answered) return;
      const chosen = parseInt(btn.getAttribute('data-drill-opt'), 10);
      $$('[data-drill-opt]').forEach((b, i) => {
        b.disabled = true;
        if (i === q.answer) b.classList.add('correct');
        else if (i === chosen) b.classList.add('wrong');
      });
      finish(chosen === q.answer, q.options[chosen], q.options[q.answer]);
    }));
  }
}

/* ---------------- Characters & pronunciation (+ listening drill) ----------------
   Kana/radicals/alphabet stay here; the FULL kanji set lives at #/kanji, the
   full hanzi set at #/hanzi, and de/es/fr/it get the conjugation explorer
   embedded below (also at #/conjugations). */
async function viewCharacters(){
  setApp(loadingHtml(activeLang().name + ' characters'));
  const [pack, manifest] = await Promise.all([loadPack(profile.active), loadManifest()]);
  if (!pack){ setApp(`<h1>Characters &amp; pronunciation</h1>${packErrorHtml(profile.active)}`); return; }
  const chars = pack.characters, pron = pack.pronunciation;
  const kanjiTotal = manifest && manifest.kanji ? manifest.kanji.total : null;
  const hanziTotal = manifest && manifest.hanzi ? manifest.hanzi.total : null;
  setApp(`
    <h1>${esc(chars.title || activeLang().name + ' characters')}</h1>
    ${chars.intro ? `<p class="muted">${esc(chars.intro)}</p>` : ''}
    <p class="small muted">All audio here is <strong>synthetic speech</strong> from your browser
    (${esc(activeLang().tts)}) — helpful for practice, not a native-speaker recording.</p>
    ${profile.active === 'ja' ? `<a class="card card-link" href="#/kanji" style="margin-bottom:1rem">
      <h2 style="margin-top:0"><span lang="ja">漢字</span> Kanji — the full set ${kanjiTotal != null ? '· ' + kanjiTotal.toLocaleString() + ' kanji' : ''}</h2>
      <p class="muted">Every kanji in the imported KANJIDIC2 dataset, not just a starter list.
      Search by character, on/kun reading or meaning; filter by JLPT level, school grade and
      frequency; open any kanji for readings, strokes and flashcards.</p>
      <span class="btn gold">Open all kanji</span></a>` : ''}
    ${profile.active === 'zh' ? `<a class="card card-link" href="#/hanzi" style="margin-bottom:1rem">
      <h2 style="margin-top:0"><span lang="zh">汉字</span> Hanzi — the full set ${hanziTotal != null ? '· ' + hanziTotal.toLocaleString() + ' hanzi' : ''}</h2>
      <p class="muted">Every hanzi in the imported dataset, not just a starter list.
      Search by character, pinyin or meaning; filter by HSK level and frequency;
      open any hanzi for detail and flashcards.</p>
      <span class="btn gold">Open all hanzi</span></a>` : ''}
    ${(chars.groups || []).map(group => `
      <h2>${esc(group.title)}</h2>
      <div class="char-grid">${(group.items || []).map(item => `
        <div class="char-cell">
          <div class="char" lang="${profile.active}">${(profile.active === 'ja' || profile.active === 'zh') && item.char.length === 1
            ? `<a href="#/${profile.active === 'ja' ? 'kanji' : 'hanzi'}/${encodeURIComponent(item.char)}" aria-label="Open ${esc(item.char)} character page">${esc(item.char)}</a>`
            : esc(item.char)}</div>
          <div class="reading">${esc(item.reading || '')}</div>
          ${item.meaning ? `<div class="small muted">${esc(item.meaning)}</div>` : ''}
          <button class="btn secondary small tts-btn" data-speak="${esc(item.char)}" data-speak-lang="${profile.active}"
            aria-label="Listen (synthetic speech): ${esc(item.char)}">▶ Synthetic</button>
        </div>`).join('')}
      </div>`).join('')}
    ${(chars.notes || []).length ? `<div class="notice"><strong>Notes</strong><ul>${chars.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}

    ${['de','es','fr','it'].includes(profile.active) ? `
    <h2>Verb conjugations — ${esc(activeLang().name)}</h2>
    <div id="conjExplorer"><div class="loading" role="status">Loading conjugations…</div></div>` : ''}

    <h2>${esc(pron.title || 'Pronunciation')}</h2>
    <div class="grid grid-2">${(pron.points || []).map(p => `
      <article class="card"><h3>${esc(p.title)}</h3><p>${esc(p.body)}</p>
      ${(p.examples || []).map(e => `<p><span class="target-text" lang="${profile.active}">${esc(e)}</span>
        ${ttsBtn(e, profile.active, 'pronunciation example')}</p>`).join('')}
      </article>`).join('') || '<p class="muted">No pronunciation points in this pack yet.</p>'}
    </div>

    <section class="card" style="margin-top:1.2rem">
      <h2 style="margin-top:0">Listening drill <span class="chip">synthetic speech</span></h2>
      <p class="muted">Hear a word (browser speech synthesis, labelled synthetic) and choose its meaning.</p>
      <div id="listeningBox"><button class="btn gold" id="listeningStart">Start listening drill</button></div>
    </section>
  `);
  if (['de','es','fr','it'].includes(profile.active)) mountConjExplorer('conjExplorer');
  const startBtn = $('#listeningStart');
  if (startBtn) startBtn.addEventListener('click', () => listeningRound(pack, 0, 0));
}

/* ---------------- Kanji section (#/kanji, #/kanji/<char>) ---------------- */
const kanjiFilters = { q:'', jlpt:null, grade:'', freq:'all', sort:'freq', shown:100 };
async function viewKanji(){
  if (!kanjiFilters.jlpt || (normLevel(kanjiFilters.jlpt) !== 'ALL' &&
      normLevel(kanjiFilters.jlpt) !== normLevel(profile.levels.ja || 'N5')))
    kanjiFilters.jlpt = profile.levels.ja || 'N5';
  kanjiFilters.shown = 100;
  setApp(`<h1><span lang="ja">漢字</span> Kanji — the full set</h1>
    <p class="muted">Loading every kanji in the imported KANJIDIC2 dataset, chunk by chunk…</p>
    ${loadStatusHtml('kanjiLoadStatus', 'Loading kanji dataset')}`);
  const kanji = await loadKanji((done, total) =>
    updateLoadStatus('kanjiLoadStatus', done, total, 'Loading kanji dataset'));
  if (!kanji){
    setApp(`<h1>Kanji</h1><div class="notice error" role="alert">
      <strong>The kanji dataset could not be loaded.</strong>
      It may not be published yet, or you may be offline. Kana and the starter kanji list are on the
      <a href="#/characters">Characters page</a>.</div>`);
    return;
  }
  const hasJlpt = kanji.entries.some(k => k.jlpt);
  const hasFreq = kanji.entries.some(k => k.freq != null);
  if (!hasJlpt) kanjiFilters.jlpt = 'all';
  const jlptCounts = {};
  kanji.entries.forEach(k => { if (k.jlpt) jlptCounts[normLevel(k.jlpt)] = (jlptCounts[normLevel(k.jlpt)] || 0) + 1; });
  const grades = [...new Set(kanji.entries.map(k => k.grade).filter(g => g != null))].sort((a,b) => a - b);
  setApp(`
    <h1><span lang="ja">漢字</span> Kanji — the full set</h1>
    <div class="dataset-line">
      <span class="chip gold">${kanji.count.toLocaleString()} kanji in total</span>
      <span class="chip">${esc(kanji.source)}${kanji.license ? ' · ' + esc(kanji.license) : ''}</span>
      <a class="chip" href="#/characters">Kana &amp; pronunciation</a>
    </div>
    <p class="muted">Every kanji, searchable by character, on/kun reading or English meaning.
    ${hasJlpt ? 'The JLPT filter starts at your Japanese level (' + esc(profile.levels.ja || '') + ') — choose All levels to see the complete set.'
              : 'This dataset build has no JLPT tags yet, so all kanji are shown; grade and frequency filters still work.'}
    ${hasFreq ? '' : ' Frequency ranks are not in this dataset build yet.'}</p>
    <form class="filters" id="kanjiFilters" role="search">
      <label>Search<input type="search" name="q" value="${esc(kanjiFilters.q)}" placeholder="日, ニチ, ひ, sun…" autocomplete="off"></label>
      ${levelSelectorHtml({ id:'kanjiLevel', code:'ja', value:kanjiFilters.jlpt, counts:jlptCounts,
          total:kanji.count, includeAll:true, unit:'kanji', label:'JLPT level' })}
      <label>School grade<select name="grade"><option value="">All grades</option>
        ${grades.map(g => `<option value="${g}"${String(kanjiFilters.grade) === String(g) ? ' selected' : ''}>Grade ${g}</option>`).join('')}</select></label>
      <label>Frequency<select name="freq">
        ${[['all','All frequencies'],['500','Top 500'],['1000','Top 1,000'],['2000','Top 2,000']]
          .map(o => `<option value="${o[0]}"${kanjiFilters.freq === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></label>
      <label>Sort by<select name="sort">
        ${[['freq','Frequency'],['grade','School grade'],['strokes','Stroke count']]
          .map(o => `<option value="${o[0]}"${kanjiFilters.sort === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></label>
    </form>
    <p class="small muted" id="kanjiCount" role="status"></p>
    <div class="kanji-grid" id="kanjiGrid"></div>
    <div class="show-more-row" id="kanjiShowMore"></div>
  `);
  const run = () => {
    const q = kanjiFilters.q.trim().toLowerCase();
    let matches = kanji.entries.filter(k => {
      if (normLevel(kanjiFilters.jlpt) !== 'ALL' && normLevel(k.jlpt) !== normLevel(kanjiFilters.jlpt)) return false;
      if (kanjiFilters.grade !== '' && String(k.grade) !== String(kanjiFilters.grade)) return false;
      if (kanjiFilters.freq !== 'all' && !(k.freq != null && k.freq <= Number(kanjiFilters.freq))) return false;
      if (q && !k._search.includes(q)) return false;
      return true;
    });
    const by = {
      freq: (a,b) => (a.freq == null ? 1e9 : a.freq) - (b.freq == null ? 1e9 : b.freq),
      grade: (a,b) => (a.grade == null ? 99 : a.grade) - (b.grade == null ? 99 : b.grade) ||
                      (a.freq == null ? 1e9 : a.freq) - (b.freq == null ? 1e9 : b.freq),
      strokes: (a,b) => (a.strokes == null ? 99 : a.strokes) - (b.strokes == null ? 99 : b.strokes) ||
                        (a.freq == null ? 1e9 : a.freq) - (b.freq == null ? 1e9 : b.freq)
    }[kanjiFilters.sort];
    matches = matches.slice().sort(by);
    const shown = matches.slice(0, kanjiFilters.shown);
    $('#kanjiCount').textContent = matches.length.toLocaleString() + ' kanji match' +
      (matches.length > shown.length ? ' — showing ' + shown.length.toLocaleString() + ' of ' + matches.length.toLocaleString() : '');
    $('#kanjiGrid').innerHTML = shown.length ? shown.map(k => `<div class="kanji-cell">
        <a href="#/kanji/${encodeURIComponent(k.char)}" aria-label="Kanji ${esc(k.char)}: ${esc(k.meaning)}">
          <div class="char" lang="ja">${esc(k.char)}</div>
          <div class="small">${esc(k.meaning)}</div>
          <div class="small muted" lang="ja">音 ${esc(k.on || '—')}<br>訓 ${esc(k.kun || '—')}</div>
          <div class="small muted">${[k.jlpt, k.grade != null ? 'grade ' + k.grade : '',
            k.strokes != null ? k.strokes + ' strokes' : '', k.freq != null ? 'freq #' + k.freq : '']
            .filter(Boolean).join(' · ')}</div>
        </a></div>`).join('')
      : '<div class="empty">No kanji match. Clear a filter or choose All levels.</div>';
    $('#kanjiShowMore').innerHTML = matches.length > shown.length
      ? `<button class="btn secondary" id="kanjiMoreBtn">Show more (${(matches.length - shown.length).toLocaleString()} remaining)</button>` : '';
    const btn = $('#kanjiMoreBtn');
    if (btn) btn.addEventListener('click', () => { kanjiFilters.shown += 100; run(); });
  };
  const form = $('#kanjiFilters');
  form.addEventListener('input', e => {
    if (e.target && e.target.id === 'kanjiLevel') return;
    const fd = new FormData(form);
    kanjiFilters.q = fd.get('q') || ''; kanjiFilters.grade = fd.get('grade');
    kanjiFilters.freq = fd.get('freq'); kanjiFilters.sort = fd.get('sort');
    kanjiFilters.shown = 100; run();
  });
  form.addEventListener('submit', e => e.preventDefault());
  bindLevelSelector($('#kanjiLevel'), v => { kanjiFilters.jlpt = v; kanjiFilters.shown = 100; run(); }, 'ja');
  run();
}
async function viewKanjiDetail(char){
  setApp(`<p><a href="#/kanji">← All kanji</a></p>${loadingHtml('kanji ' + char)}
    ${loadStatusHtml('kanjiDetailLoad', 'Loading kanji dataset')}`);
  const kanji = await loadKanji((done, total) =>
    updateLoadStatus('kanjiDetailLoad', done, total, 'Loading kanji dataset'));
  const k = kanji && kanji.entries.find(x => x.char === char);
  if (!k){
    setApp(`<div class="empty"><h1>Kanji not found</h1>
      <p>${kanji ? 'That character is not in the imported dataset.' : 'The kanji dataset could not be loaded.'}</p>
      <p><a class="btn" href="#/kanji">Back to all kanji</a></p></div>`);
    return;
  }
  const cardId = 'kanji-' + k.char;
  setApp(`
    <p><a href="#/kanji">← All kanji</a></p>
    <div class="card">
      <div class="char-detail-big" lang="ja">${esc(k.char)}</div>
      <p class="center" style="font-size:1.25rem">${esc(k.meaning)}</p>
      <div class="center">${[k.jlpt ? 'JLPT ' + k.jlpt : '', k.grade != null ? 'school grade ' + k.grade : '',
        k.strokes != null ? k.strokes + ' strokes' : '', k.freq != null ? 'frequency rank #' + k.freq.toLocaleString() : '']
        .filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>
      <table><tbody>
        <tr><th scope="row">On reading （音読み）</th><td lang="ja">${esc(k.on || '—')}</td></tr>
        <tr><th scope="row">Kun reading （訓読み）</th><td lang="ja">${esc(k.kun || '—')}</td></tr>
        <tr><th scope="row">Meaning</th><td>${esc(k.meaning)}</td></tr>
        ${k.strokes != null ? `<tr><th scope="row">Strokes</th><td>${k.strokes}</td></tr>` : ''}
        ${k.grade != null ? `<tr><th scope="row">School grade</th><td>${k.grade}</td></tr>` : ''}
        ${k.jlpt ? `<tr><th scope="row">JLPT level</th><td>${esc(k.jlpt)}</td></tr>` : ''}
        ${k.freq != null ? `<tr><th scope="row">Frequency rank</th><td>#${k.freq.toLocaleString()}</td></tr>` : ''}
      </tbody></table>
      <div class="btn-row">
        ${ttsBtn(k.char, 'ja', 'kanji ' + k.char)}
        <button class="btn" id="kanjiToDeck">${srs.cards[cardId] ? 'In your deck ✓ (save again)' : 'Add to flashcards'}</button>
        <a class="btn secondary" href="#/vocab?q=${encodeURIComponent(k.char)}&level=all" data-vocab-search-lang="ja">
          Words containing ${esc(k.char)} (search all levels)</a>
      </div>
      <p class="small muted" id="kanjiDeckMsg" role="status"></p>
    </div>
    <div id="charWords"></div>
    ${provenanceHtml({ source_name: kanji.source || 'KANJIDIC2', license: kanji.license || 'CC BY-SA 4.0',
        ai_assisted:false, human_reviewed:false }, { source_id: k.source_id })}
  `);
  bindVocabSearchLang();
  fillCharWords('kanji', k.char);
  $('#kanjiToDeck').addEventListener('click', e => {
    ensureCard(cardId, 'ja', 'kanji', k.char,
      [k.meaning, k.on ? '音 ' + k.on : '', k.kun ? '訓 ' + k.kun : ''].filter(Boolean).join(' · '),
      [k.jlpt, k.grade != null ? 'grade ' + k.grade : '', k.strokes != null ? k.strokes + ' strokes' : '']
        .filter(Boolean).join(' · '));
    saveSrs();
    e.target.textContent = 'In your deck ✓';
    $('#kanjiDeckMsg').textContent = 'Added — it will appear in Flashcards when due.';
    awardXP(3, 'Kanji saved to your deck'); noteChallengeProgress('save', 1);
    logActivity('characters', 'Added kanji to deck: ' + k.char);
  });
}
function bindVocabSearchLang(){
  $$('[data-vocab-search-lang]').forEach(a => a.addEventListener('click', () => {
    const code = a.getAttribute('data-vocab-search-lang');
    if (LANGS[code] && profile.active !== code){
      profile.active = code;
      if (!profile.targets.includes(code)) profile.targets.push(code);
      saveProfile(); syncHeader();
    }
  }));
}

/* ---------------- Hanzi section (#/hanzi, #/hanzi/<char>) ---------------- */
const hanziFilters = { q:'', level:null, freq:'all', sort:'freq', shown:100 };
async function viewHanzi(){
  if (!hanziFilters.level || (normLevel(hanziFilters.level) !== 'ALL' &&
      normLevel(hanziFilters.level) !== normLevel(profile.levels.zh || 'HSK1')))
    hanziFilters.level = profile.levels.zh || 'HSK1';
  hanziFilters.shown = 100;
  setApp(`<h1><span lang="zh">汉字</span> Hanzi — the full set</h1>
    <p class="muted">Loading every hanzi in the imported dataset, chunk by chunk…</p>
    ${loadStatusHtml('hanziLoadStatus', 'Loading hanzi dataset')}`);
  const hanzi = await loadHanzi((done, total) =>
    updateLoadStatus('hanziLoadStatus', done, total, 'Loading hanzi dataset'));
  if (!hanzi){
    setApp(`<h1>Hanzi</h1><div class="notice error" role="alert">
      <strong>The hanzi dataset could not be loaded.</strong>
      It may not be published yet, or you may be offline. Radicals, tones and pronunciation are on the
      <a href="#/characters">Characters page</a>, and the full HSK vocabulary is in
      <a href="#/vocab">Vocabulary</a>.</div>`);
    return;
  }
  const hasLevel = hanzi.entries.some(h => h.level);
  const hasFreq = hanzi.entries.some(h => h.freq != null);
  if (!hasLevel) hanziFilters.level = 'all';
  const levelCounts = {};
  hanzi.entries.forEach(h => { if (h.level) levelCounts[normLevel(h.level)] = (levelCounts[normLevel(h.level)] || 0) + 1; });
  setApp(`
    <h1><span lang="zh">汉字</span> Hanzi — the full set</h1>
    <div class="dataset-line">
      <span class="chip gold">${hanzi.count.toLocaleString()} hanzi in total</span>
      <span class="chip">${esc(hanzi.source)}${hanzi.license ? ' · ' + esc(hanzi.license) : ''}</span>
      <a class="chip" href="#/characters">Radicals &amp; pronunciation</a>
    </div>
    <p class="muted">Every hanzi, searchable by character, pinyin or English meaning.
    ${hasLevel ? 'The HSK filter starts at your Mandarin level (' + esc(profile.levels.zh || '') + ') — choose All levels to see the complete set.'
               : 'This dataset build has no HSK tags yet, so all hanzi are shown.'}
    ${hasFreq ? '' : ' Frequency ranks are not in this dataset build yet.'}</p>
    <form class="filters" id="hanziFilters" role="search">
      <label>Search<input type="search" name="q" value="${esc(hanziFilters.q)}" placeholder="水, shuǐ, water…" autocomplete="off"></label>
      ${levelSelectorHtml({ id:'hanziLevel', code:'zh', value:hanziFilters.level, counts:levelCounts,
          total:hanzi.count, includeAll:true, unit:'hanzi', label:'HSK level' })}
      <label>Frequency<select name="freq">
        ${[['all','All frequencies'],['500','Top 500'],['1000','Top 1,000'],['2000','Top 2,000']]
          .map(o => `<option value="${o[0]}"${hanziFilters.freq === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></label>
      <label>Sort by<select name="sort">
        ${[['freq','Frequency'],['strokes','Stroke count'],['level','HSK level']]
          .map(o => `<option value="${o[0]}"${hanziFilters.sort === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></label>
    </form>
    <p class="small muted" id="hanziCount" role="status"></p>
    <div class="hanzi-grid" id="hanziGrid"></div>
    <div class="show-more-row" id="hanziShowMore"></div>
  `);
  const run = () => {
    const q = hanziFilters.q.trim().toLowerCase();
    let matches = hanzi.entries.filter(h => {
      if (normLevel(hanziFilters.level) !== 'ALL' && normLevel(h.level) !== normLevel(hanziFilters.level)) return false;
      if (hanziFilters.freq !== 'all' && !(h.freq != null && h.freq <= Number(hanziFilters.freq))) return false;
      if (q && !h._search.includes(q)) return false;
      return true;
    });
    const by = {
      freq: (a,b) => (a.freq == null ? 1e9 : a.freq) - (b.freq == null ? 1e9 : b.freq),
      strokes: (a,b) => (a.strokes == null ? 99 : a.strokes) - (b.strokes == null ? 99 : b.strokes) ||
                        (a.freq == null ? 1e9 : a.freq) - (b.freq == null ? 1e9 : b.freq),
      level: (a,b) => levelIndex('zh', a.level || 'HSK9') - levelIndex('zh', b.level || 'HSK9') ||
                      (a.freq == null ? 1e9 : a.freq) - (b.freq == null ? 1e9 : b.freq)
    }[hanziFilters.sort];
    matches = matches.slice().sort(by);
    const shown = matches.slice(0, hanziFilters.shown);
    $('#hanziCount').textContent = matches.length.toLocaleString() + ' hanzi match' +
      (matches.length > shown.length ? ' — showing ' + shown.length.toLocaleString() + ' of ' + matches.length.toLocaleString() : '');
    $('#hanziGrid').innerHTML = shown.length ? shown.map(h => `<div class="hanzi-cell">
        <a href="#/hanzi/${encodeURIComponent(h.char)}" aria-label="Hanzi ${esc(h.char)}: ${esc(h.meaning)}">
          <div class="char" lang="zh">${esc(h.char)}</div>
          <div class="reading">${esc(h.pinyin)}</div>
          <div class="small">${esc(h.meaning)}</div>
          <div class="small muted">${[h.level, h.strokes != null ? h.strokes + ' strokes' : '',
            h.freq != null ? 'freq #' + h.freq : ''].filter(Boolean).join(' · ')}</div>
        </a></div>`).join('')
      : '<div class="empty">No hanzi match. Clear a filter or choose All levels.</div>';
    $('#hanziShowMore').innerHTML = matches.length > shown.length
      ? `<button class="btn secondary" id="hanziMoreBtn">Show more (${(matches.length - shown.length).toLocaleString()} remaining)</button>` : '';
    const btn = $('#hanziMoreBtn');
    if (btn) btn.addEventListener('click', () => { hanziFilters.shown += 100; run(); });
  };
  const form = $('#hanziFilters');
  form.addEventListener('input', e => {
    if (e.target && e.target.id === 'hanziLevel') return;
    const fd = new FormData(form);
    hanziFilters.q = fd.get('q') || ''; hanziFilters.freq = fd.get('freq');
    hanziFilters.sort = fd.get('sort'); hanziFilters.shown = 100; run();
  });
  form.addEventListener('submit', e => e.preventDefault());
  bindLevelSelector($('#hanziLevel'), v => { hanziFilters.level = v; hanziFilters.shown = 100; run(); }, 'zh');
  run();
}
async function viewHanziDetail(char){
  setApp(`<p><a href="#/hanzi">← All hanzi</a></p>${loadingHtml('hanzi ' + char)}
    ${loadStatusHtml('hanziDetailLoad', 'Loading hanzi dataset')}`);
  const hanzi = await loadHanzi((done, total) =>
    updateLoadStatus('hanziDetailLoad', done, total, 'Loading hanzi dataset'));
  const h = hanzi && hanzi.entries.find(x => x.char === char);
  if (!h){
    setApp(`<div class="empty"><h1>Hanzi not found</h1>
      <p>${hanzi ? 'That character is not in the imported dataset.' : 'The hanzi dataset could not be loaded.'}</p>
      <p><a class="btn" href="#/hanzi">Back to all hanzi</a></p></div>`);
    return;
  }
  const cardId = 'hanzi-' + h.char;
  setApp(`
    <p><a href="#/hanzi">← All hanzi</a></p>
    <div class="card">
      <div class="char-detail-big" lang="zh">${esc(h.char)}</div>
      <p class="center reading" style="font-size:1.3rem">${esc(h.pinyin)}</p>
      <p class="center" style="font-size:1.25rem">${esc(h.meaning)}</p>
      <div class="center">${[h.level || '', h.strokes != null ? h.strokes + ' strokes' : '',
        h.freq != null ? 'frequency rank #' + h.freq.toLocaleString() : '']
        .filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>
      <table><tbody>
        <tr><th scope="row">Pinyin</th><td>${esc(h.pinyin || '—')}</td></tr>
        <tr><th scope="row">Meaning</th><td>${esc(h.meaning)}</td></tr>
        ${h.level ? `<tr><th scope="row">HSK level</th><td>${esc(h.level)}</td></tr>` : ''}
        ${h.strokes != null ? `<tr><th scope="row">Strokes</th><td>${h.strokes}</td></tr>` : ''}
        ${h.freq != null ? `<tr><th scope="row">Frequency rank</th><td>#${h.freq.toLocaleString()}</td></tr>` : ''}
      </tbody></table>
      <div class="btn-row">
        ${ttsBtn(h.char, 'zh', 'hanzi ' + h.char)}
        <button class="btn" id="hanziToDeck">${srs.cards[cardId] ? 'In your deck ✓ (save again)' : 'Add to flashcards'}</button>
        <a class="btn secondary" href="#/vocab?q=${encodeURIComponent(h.char)}&level=all" data-vocab-search-lang="zh">
          Words containing ${esc(h.char)} (search all levels)</a>
      </div>
      <p class="small muted" id="hanziDeckMsg" role="status"></p>
    </div>
    <div id="charWords"></div>
    ${provenanceHtml({ source_name: hanzi.source, license: hanzi.license,
        ai_assisted:false, human_reviewed:false }, { source_id: h.source_id })}
  `);
  bindVocabSearchLang();
  fillCharWords('hanzi', h.char);
  $('#hanziToDeck').addEventListener('click', e => {
    ensureCard(cardId, 'zh', 'hanzi', h.char,
      [h.pinyin, h.meaning].filter(Boolean).join(' · '),
      [h.level, h.strokes != null ? h.strokes + ' strokes' : ''].filter(Boolean).join(' · '));
    saveSrs();
    e.target.textContent = 'In your deck ✓';
    $('#hanziDeckMsg').textContent = 'Added — it will appear in Flashcards when due.';
    awardXP(3, 'Hanzi saved to your deck'); noteChallengeProgress('save', 1);
    logActivity('characters', 'Added hanzi to deck: ' + h.char);
  });
}

/* ---------------- Verb conjugations (de/es/fr/it) ---------------- */
async function viewConjugations(){
  if (!['de','es','fr','it'].includes(profile.active)){
    setApp(`<h1>Verb conjugations</h1>
      <div class="notice">Conjugation tables are for <strong>German, Spanish, French and Italian</strong>.
      Switch the active language in the header, or pick one:</div>
      <div class="btn-row">${['de','es','fr','it'].map(c =>
        `<button class="btn secondary" data-conj-lang="${c}">${esc(LANGS[c].name)} conjugations</button>`).join('')}
      </div>
      <p class="muted">For Japanese see <a href="#/kanji">all kanji</a>; for Mandarin see
      <a href="#/hanzi">all hanzi</a>.</p>`);
    $$('[data-conj-lang]').forEach(b => b.addEventListener('click', () => {
      profile.active = b.getAttribute('data-conj-lang');
      if (!profile.targets.includes(profile.active)) profile.targets.push(profile.active);
      saveProfile(); syncHeader(); render();
    }));
    return;
  }
  setApp(`<h1>${esc(activeLang().name)} verb conjugations</h1>
    <p class="muted">Alphabet and pronunciation are on the <a href="#/characters">Characters page</a>.</p>
    <div id="conjExplorer"><div class="loading" role="status">Loading conjugations…</div></div>`);
  mountConjExplorer('conjExplorer');
}
async function mountConjExplorer(containerId){
  const code = profile.active;
  const box = document.getElementById(containerId);
  if (!box) return;
  const conj = await loadConjugations(code);
  const liveBox = document.getElementById(containerId);
  if (!liveBox || profile.active !== code) return;
  if (!conj){
    liveBox.innerHTML = `<div class="notice">The ${esc(activeLang().name)} conjugation dataset
      (data/imported/conj-${code}.json) could not be loaded yet — it may not be published,
      or you may be offline. Vocabulary and grammar above still work.</div>`;
    return;
  }
  const state = { q:'', level:activeLevel(), shown:100, selected:null };
  const levelCounts = {};
  conj.verbs.forEach(v => { if (v.level) levelCounts[normLevel(v.level)] = (levelCounts[normLevel(v.level)] || 0) + 1; });
  const hasLevel = conj.verbs.some(v => v.level);
  if (!hasLevel) state.level = 'all';
  liveBox.innerHTML = `
    <div class="dataset-line">
      ${levelSelectorHtml({ id:containerId + 'Level', value:state.level, counts:levelCounts,
          total:conj.count, includeAll:true, unit:'verbs', label:'CEFR level' })}
      <span class="chip gold">${conj.count.toLocaleString()} verbs in total</span>
      <span class="chip">${esc(conj.source)}${conj.license ? ' · ' + esc(conj.license) : ''}</span>
    </div>
    <form class="filters" id="${containerId}Filters" role="search">
      <label>Search verb<input type="search" name="q" placeholder="infinitive or English…" autocomplete="off"></label>
    </form>
    <p class="small muted" id="${containerId}Count" role="status"></p>
    <div class="list" id="${containerId}List"></div>
    <div class="show-more-row" id="${containerId}More"></div>
    <div id="${containerId}Detail"></div>`;
  const form = document.getElementById(containerId + 'Filters');
  const renderDetail = verb => {
    const detail = document.getElementById(containerId + 'Detail');
    if (!detail) return;
    if (!verb){ detail.innerHTML = ''; return; }
    const rows = Object.entries(verb.forms || {}).map(([tag, form]) =>
      `<tr><th scope="row">${esc(tag)}</th><td lang="${code}">${esc(Array.isArray(form) ? form.join(', ') : form)}</td></tr>`).join('');
    detail.innerHTML = `<section class="card" style="margin-top:1rem">
      <h3 style="margin-top:0"><span lang="${code}">${esc(verb.infinitive)}</span>
        ${verb.level ? `<span class="chip gold">${esc(verb.level)}</span>` : ''}
        ${displayRank(verb.rank) != null ? `<span class="chip">frequency rank #${displayRank(verb.rank).toLocaleString()}</span>` : ''}</h3>
      ${verb.gloss ? `<p class="muted">${esc(verb.gloss)}</p>` : ''}
      ${rows ? `<table class="conj-table"><tbody>${rows}</tbody></table>`
             : '<p class="muted">No forms recorded for this verb in the dataset.</p>'}
      <div class="btn-row">${ttsBtn(verb.infinitive, code, 'verb ' + verb.infinitive)}
        <a class="btn secondary small" href="#/vocab?q=${encodeURIComponent(verb.infinitive)}&level=all">Word page search: ${esc(verb.infinitive)}</a>
        <button class="btn secondary small" id="${containerId}ToDeck">Add infinitive to flashcards</button>
        <span class="small muted" id="${containerId}DeckMsg" role="status"></span></div>
    </section>`;
    const btn = document.getElementById(containerId + 'ToDeck');
    if (btn) btn.addEventListener('click', () => {
      ensureCard('conj-' + code + '-' + verb.infinitive, code, 'vocab', verb.infinitive,
        verb.gloss || '', verb.level || '');
      saveSrs(); awardXP(3, 'Verb saved to your deck'); noteChallengeProgress('save', 1);
      document.getElementById(containerId + 'DeckMsg').textContent = 'Added to your deck ✓';
    });
    detail.scrollIntoView({ block:'nearest' });
  };
  const run = () => {
    const q = state.q.trim().toLowerCase();
    let matches = conj.verbs.filter(v => {
      if (normLevel(state.level) !== 'ALL' && normLevel(v.level) !== normLevel(state.level)) return false;
      if (q && !v._search.includes(q)) return false;
      return true;
    });
    matches = matches.slice().sort((a,b) =>
      rankSortValue(a.rank) - rankSortValue(b.rank) ||
      String(a.infinitive).localeCompare(String(b.infinitive)));
    const shown = matches.slice(0, state.shown);
    document.getElementById(containerId + 'Count').textContent =
      matches.length.toLocaleString() + ' verbs match' +
      (normLevel(state.level) === 'ALL' ? ' across all levels' : ' at ' + state.level) +
      (matches.length > shown.length ? ' — showing ' + shown.length.toLocaleString() + ' of ' + matches.length.toLocaleString() : '') +
      '. Tap a verb for its full conjugation table.';
    document.getElementById(containerId + 'List').innerHTML = shown.length
      ? shown.map((v, i) => `<article class="list-item verb-row" tabindex="0" role="button"
            data-verb-index="${i}" aria-selected="${state.selected === v.infinitive}"
            aria-label="Conjugations of ${esc(v.infinitive)}">
          <div class="grow"><span class="headword" lang="${code}">${esc(v.infinitive)}</span>
            ${v.level ? `<span class="chip">${esc(v.level)}</span>` : ''}
            <div class="gloss">${esc(v.gloss || '')}</div></div>
          <span class="small muted">${Object.keys(v.forms || {}).length} forms</span>
        </article>`).join('')
      : '<div class="empty">No verbs match. Clear the search or choose All levels.</div>';
    document.getElementById(containerId + 'More').innerHTML = matches.length > shown.length
      ? `<button class="btn secondary" id="${containerId}MoreBtn">Show more (${(matches.length - shown.length).toLocaleString()} remaining)</button>` : '';
    const moreBtn = document.getElementById(containerId + 'MoreBtn');
    if (moreBtn) moreBtn.addEventListener('click', () => { state.shown += 100; run(); });
    $$('#' + containerId + 'List [data-verb-index]').forEach(el => {
      const pick = () => {
        const verb = shown[Number(el.getAttribute('data-verb-index'))];
        state.selected = verb.infinitive;
        $$('#' + containerId + 'List [data-verb-index]').forEach(x =>
          x.setAttribute('aria-selected', String(x === el)));
        renderDetail(verb);
      };
      el.addEventListener('click', pick);
      el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); pick(); } });
    });
  };
  form.addEventListener('input', () => {
    state.q = new FormData(form).get('q') || ''; state.shown = 100; run();
  });
  form.addEventListener('submit', e => e.preventDefault());
  bindLevelSelector(document.getElementById(containerId + 'Level'),
    v => { state.level = v; state.shown = 100; run(); });
  run();
}


function listeningRound(pack, round, score){
  const box = $('#listeningBox'); if (!box) return;
  const vocab = pack ? pack.vocab.filter(v => v.headword && v.gloss) : [];
  if (vocab.length < 4){ box.innerHTML = '<p class="muted">Not enough vocabulary in this pack for a listening drill yet.</p>'; return; }
  if (round >= 5){
    box.innerHTML = `<p><strong>Listening score: ${score}/5</strong> (synthetic speech)</p>
      <button class="btn" id="listeningAgain">Play again</button>`;
    logActivity('characters', 'Listening drill ' + score + '/5', score * 20);
    $('#listeningAgain').addEventListener('click', () => listeningRound(pack, 0, 0));
    return;
  }
  const v = vocab[Math.floor(Math.random() * vocab.length)];
  const options = shuffle([v].concat(sample(vocab.filter(x => x.id !== v.id), 3)));
  box.innerHTML = `
    <p class="small muted">Question ${round + 1} of 5 · score ${score}</p>
    <div class="btn-row"><button class="btn gold" id="listeningPlay">▶ Hear the word (synthetic speech)</button></div>
    <div>${options.map((o, i) => `<button class="option" data-listen-opt="${i}">${esc(o.gloss)}</button>`).join('')}</div>
    <div id="listeningResult" aria-live="polite"></div>`;
  const play = () => speak(v.headword, profile.active);
  $('#listeningPlay').addEventListener('click', play);
  play();
  $$('[data-listen-opt]').forEach(btn => btn.addEventListener('click', () => {
    const chosen = options[parseInt(btn.getAttribute('data-listen-opt'), 10)];
    const correct = chosen.id === v.id;
    $$('[data-listen-opt]').forEach((b, i) => {
      b.disabled = true;
      if (options[i].id === v.id) b.classList.add('correct');
      else if (options[i].id === chosen.id) b.classList.add('wrong');
    });
    if (!correct) recordMistake('listening', v.topic || 'vocabulary', 'Heard: ' + v.headword, chosen.gloss, v.gloss);
    $('#listeningResult').innerHTML = `<p><strong>${correct ? 'Correct ✓' : 'Not quite.'}</strong>
      <span class="target-text" lang="${profile.active}">${esc(v.headword)}</span>
      ${v.reading ? '(' + esc(v.reading) + ')' : ''} = ${esc(v.gloss)}</p>
      <button class="btn gold" id="listeningNext">${round + 1 >= 5 ? 'See result' : 'Next'}</button>`;
    $('#listeningNext').addEventListener('click', () => listeningRound(pack, round + 1, score + (correct ? 1 : 0)));
  }));
}

/* ---------------- Speaking & writing ----------------
   Honest by design: typed practice + self-review checklist. There is NO
   automatic scoring here and we say so — paste your text into your own AI
   assistant via the tutor prompt builder if you want corrections. */
async function viewPractice(kind){
  const isSpeaking = kind === 'speaking';
  setApp(loadingHtml(activeLang().name + ' ' + kind));
  const pack = await loadPack(profile.active);
  if (!pack){ setApp(`<h1>${isSpeaking ? 'Speaking' : 'Writing'}</h1>${packErrorHtml(profile.active)}`); return; }
  const tasks = isSpeaking ? pack.speaking : pack.writing;
  setApp(`
    <h1>${esc(activeLang().name)} ${kind} practice</h1>
    <div class="notice"><strong>No fake AI scoring.</strong> This page cannot hear or grade you.
    Write your response, review it honestly against the checklist, save it, and — if you want
    corrections — take it to the <a href="#/tutor">tutor prompt builder</a> and paste it into your own AI assistant.</div>
    ${tasks.length ? tasks.map(t => practiceTaskHtml(kind, t)).join('')
      : '<div class="empty">No ' + kind + ' tasks in this pack yet.</div>'}
  `);
  tasks.forEach(t => bindPracticeTask(kind, t));
}
function practiceTaskHtml(kind, t){
  const key = kind + ':' + t.id;
  const draft = drafts[key] || { text:'', checks:[], completed:false };
  const checklist = t.checklist || [];
  return `<section class="card" style="margin-bottom:1rem" data-task="${esc(t.id)}">
    <h2 style="margin-top:0">${esc(t.title)} <span class="chip">${esc(t.level || '')}</span>
      ${draft.completed ? '<span class="chip gold">completed ✓</span>' : ''}</h2>
    ${t.scenario ? `<p><strong>Scenario:</strong> ${esc(t.scenario)}</p>` : ''}
    ${t.task ? `<p><strong>Task:</strong> ${esc(t.task)}</p>` : ''}
    ${(t.prompts || []).length ? `<h3>Prompts — answer each in ${esc(activeLang().name)}</h3>
      <ol>${t.prompts.map(p => `<li><span class="target-text" lang="${profile.active}">${esc(p)}</span> ${ttsBtn(p, profile.active, 'speaking prompt')}</li>`).join('')}</ol>` : ''}
    ${t.modelOutline ? `<details><summary><strong>Model outline</strong> (try first, then peek)</summary><p>${esc(t.modelOutline)}</p></details>` : ''}
    <label class="field"><span>${kind === 'speaking' ? 'Type what you would say (or notes after speaking aloud)' : 'Your writing'}</span>
      <textarea data-draft-text lang="${profile.active}" placeholder="Write in ${esc(activeLang().name)}…">${esc(draft.text || '')}</textarea></label>
    ${checklist.length ? `<fieldset style="border:0;padding:0"><legend><strong>Self-review checklist</strong></legend>
      ${checklist.map((c, i) => `<label style="display:block;margin:.35rem 0">
        <input type="checkbox" data-draft-check="${i}"${(draft.checks || [])[i] ? ' checked' : ''}> ${esc(c)}</label>`).join('')}
      </fieldset>` : ''}
    <div class="btn-row">
      <button class="btn secondary small" data-draft-save>Save draft</button>
      <button class="btn small" data-draft-complete>${draft.completed ? 'Completed ✓ (save again)' : 'Mark complete'}</button>
      ${kind === 'speaking' ? '<button class="btn secondary small" data-draft-speak>▶ Hear my text (synthetic speech)</button>' : ''}
      <span class="small muted" data-draft-msg role="status">${draft.updated ? 'Last saved ' + new Date(draft.updated).toLocaleString() : ''}</span>
    </div>
  </section>`;
}
function bindPracticeTask(kind, t){
  const root = $(`[data-task="${CSS.escape(t.id)}"]`);
  if (!root) return;
  const key = kind + ':' + t.id;
  const collect = completed => {
    const prev = drafts[key] || {};
    drafts[key] = {
      text:$('[data-draft-text]', root).value,
      checks:$$('[data-draft-check]', root).map(c => c.checked),
      completed: completed || prev.completed || false,
      lang:profile.active, title:t.title, updated:Date.now()
    };
    saveDrafts();
    $('[data-draft-msg]', root).textContent = 'Saved on this device ✓ ' + new Date().toLocaleTimeString();
  };
  $('[data-draft-save]', root).addEventListener('click', () => collect(false));
  $('[data-draft-complete]', root).addEventListener('click', e => {
    collect(true);
    e.target.textContent = 'Completed ✓';
    logActivity(kind, 'Completed ' + kind + ' task: ' + t.title);
  });
  const speakBtn = $('[data-draft-speak]', root);
  if (speakBtn) speakBtn.addEventListener('click', () =>
    speak($('[data-draft-text]', root).value || t.title, profile.active));
  /* Autosave typing (debounced) so a reload never loses a draft. */
  let timer;
  $('[data-draft-text]', root).addEventListener('input', () => {
    clearTimeout(timer); timer = setTimeout(() => collect(false), 800);
  });
}

/* ---------------- Exam centre ---------------- */
const examSession = { started:false, index:0, answers:{}, submitted:false, deadline:0, lang:null };
async function viewExam(){
  setApp(loadingHtml('exam centre'));
  const [pack] = await Promise.all([loadPack(profile.active), loadManifest()]);
  if (!pack){ setApp(`<h1>Exam centre</h1>${packErrorHtml(profile.active)}`); return; }
  const exam = pack.exam || { questions:[] };
  if (examSession.lang !== profile.active){ examSession.started = false; examSession.lang = profile.active; }
  if (!exam.questions || !exam.questions.length){
    setApp(`<h1>Exam centre — ${esc(activeLang().name)}</h1>
      <div class="empty">No practice exam in this pack yet.</div>`); return;
  }
  if (!examSession.started){
    setApp(`
      <h1>${esc(exam.title || activeLang().exam)}</h1>
      <div class="notice"><strong>Unofficial original practice — not an official test.</strong>
      ${esc(exam.note || 'These questions were written for Sachin Language World in the general style of the exam. A score here does not predict or equal an official result.')}</div>
      <div class="dataset-line">
        ${levelSelectorHtml({ id:'examLevel', value:activeLevel(),
            counts:(manifestCache && manifestCache.packs[profile.active]) ? manifestCache.packs[profile.active].levelCounts : {},
            unit:'words', label:'Your level' })}
        <span class="chip" role="status">${esc(examPoolInfo(exam))}</span>
      </div>
      <div class="card">
        <p><strong>${exam.questions.length} questions</strong> · <strong>${exam.minutes || 10} minutes</strong> ·
        skills: ${esc([...new Set(exam.questions.map(q => q.skill).filter(Boolean))].join(', ') || 'mixed')}</p>
        <p class="small muted">The level selector sets your study level everywhere (vocabulary, grammar,
        flashcards, drills). This timed set is the starter pack's original practice questions.</p>
        <p class="muted">The timer starts when you press start and submits automatically at zero.
        You can move between questions freely before submitting.</p>
        <button class="btn gold" id="examStart">Start timed practice</button>
      </div>`);
    bindLevelSelector($('#examLevel'), () => render());
    $('#examStart').addEventListener('click', () => {
      examSession.started = true; examSession.submitted = false;
      examSession.index = 0; examSession.answers = {};
      examSession.deadline = Date.now() + (exam.minutes || 10) * 60 * 1000;
      renderExam(pack);
    });
    return;
  }
  renderExam(pack);
}
function examPoolInfo(exam){
  const mp = manifestCache && manifestCache.packs[profile.active];
  const levelWords = mp ? mp.levelCounts[normLevel(activeLevel())] : null;
  return activeLevel() + ' pool: ' + exam.questions.length + ' practice questions' +
    (levelWords != null ? ' · ' + levelWords.toLocaleString() + ' imported words at ' + activeLevel() : '') +
    (mp && mp.total != null ? ' · ' + mp.total.toLocaleString() + ' words across all levels' : '');
}
function renderExam(pack){
  const exam = pack.exam;
  const qs = exam.questions;
  if (examSession.submitted){
    const correct = qs.filter((q, i) => examSession.answers[i] === q.answer).length;
    const pct = Math.round(correct / qs.length * 100);
    setApp(`
      <h1>Result — ${esc(exam.title || activeLang().exam)}</h1>
      <div class="card center">
        <div class="stat" style="border:0;box-shadow:none"><div class="num">${correct}/${qs.length}</div>
        <div class="lbl">${pct}% · unofficial practice score</div></div>
        <p class="muted">This is original Sachin Language World practice, not an official ${esc(activeLang().framework)} result.</p>
        <div class="dataset-line" style="justify-content:center">
          ${levelSelectorHtml({ id:'examLevel', value:activeLevel(),
              counts:(manifestCache && manifestCache.packs[profile.active]) ? manifestCache.packs[profile.active].levelCounts : {},
              unit:'words', label:'Your level' })}
          <span class="chip" role="status">${esc(examPoolInfo(exam))}</span>
        </div>
        <div class="btn-row" style="justify-content:center">
          <button class="btn gold" id="examRetry">Retake</button>
          <a class="btn secondary" href="#/drills">Quick drills</a>
          <a class="btn secondary" href="#/dashboard">Dashboard</a>
        </div>
      </div>
      <h2>Review every question</h2>
      ${qs.map((q, i) => `<section class="card" style="margin-bottom:.8rem">
        <p><strong>${i + 1}.</strong> <span lang="${profile.active}">${esc(q.q)}</span>
        ${q.skill ? `<span class="chip">${esc(q.skill)}</span>` : ''}
        <span class="chip ${examSession.answers[i] === q.answer ? 'gold' : ''}">${examSession.answers[i] === q.answer ? 'correct ✓' : 'incorrect'}</span></p>
        ${q.options.map((o, oi) => `<div class="option${oi === q.answer ? ' correct' : oi === examSession.answers[i] ? ' wrong' : ''}" lang="${profile.active}">${esc(o)}</div>`).join('')}
        ${q.explanation ? `<p class="explain">${esc(q.explanation)}</p>` : ''}
      </section>`).join('')}`);
    bindLevelSelector($('#examLevel'), () => { examSession.started = false; render(); });
    $('#examRetry').addEventListener('click', () => { examSession.started = false; render(); });
    return;
  }
  const i = examSession.index;
  const q = qs[i];
  setApp(`
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.6rem">
      <h1 style="margin:0">${esc(exam.title || activeLang().exam)}</h1>
      <div class="timer" id="examTimer" role="timer" aria-label="Time remaining">--:--</div>
    </div>
    <p class="small muted">Unofficial original practice · question ${i + 1} of ${qs.length}${q.skill ? ' · ' + esc(q.skill) : ''} ·
      answered ${Object.keys(examSession.answers).length}/${qs.length}</p>
    <nav class="qnav" aria-label="Question navigation">${qs.map((_, qi) =>
      `<button data-exam-nav="${qi}" class="${examSession.answers[qi] !== undefined ? 'answered' : ''}${qi === i ? ' current' : ''}"
        aria-label="Question ${qi + 1}${examSession.answers[qi] !== undefined ? ' (answered)' : ''}">${qi + 1}</button>`).join('')}
    </nav>
    <section class="card">
      <p class="target-text" lang="${profile.active}">${esc(q.q)}</p>
      ${q.options.map((o, oi) => `<button class="option${examSession.answers[i] === oi ? ' selected' : ''}"
        data-exam-opt="${oi}" lang="${profile.active}" aria-pressed="${examSession.answers[i] === oi}">${esc(o)}</button>`).join('')}
      <div class="btn-row">
        <button class="btn secondary" id="examPrev" ${i === 0 ? 'disabled' : ''}>← Previous</button>
        <button class="btn secondary" id="examNext" ${i === qs.length - 1 ? 'disabled' : ''}>Next →</button>
        <button class="btn gold" id="examSubmit">Submit exam</button>
      </div>
    </section>`);
  const tick = () => {
    const el = $('#examTimer'); if (!el) return;
    const left = Math.max(0, examSession.deadline - Date.now());
    const mm = String(Math.floor(left / 60000)).padStart(2, '0');
    const ss = String(Math.floor(left % 60000 / 1000)).padStart(2, '0');
    el.textContent = mm + ':' + ss;
    el.classList.toggle('low', left < 60000);
    if (left <= 0) submitExam(pack);
  };
  tick();
  examTimer = setInterval(tick, 500);
  $$('[data-exam-nav]').forEach(b => b.addEventListener('click', () => {
    examSession.index = parseInt(b.getAttribute('data-exam-nav'), 10); renderExam(pack);
  }));
  $$('[data-exam-opt]').forEach(b => b.addEventListener('click', () => {
    examSession.answers[i] = parseInt(b.getAttribute('data-exam-opt'), 10);
    renderExam(pack);
  }));
  const prev = $('#examPrev'), next = $('#examNext');
  if (prev) prev.addEventListener('click', () => { examSession.index--; renderExam(pack); });
  if (next) next.addEventListener('click', () => { examSession.index++; renderExam(pack); });
  $('#examSubmit').addEventListener('click', () => {
    const unanswered = qs.length - Object.keys(examSession.answers).length;
    if (unanswered && !confirm(unanswered + ' question(s) unanswered. Submit anyway?')) return;
    submitExam(pack);
  });
}
function submitExam(pack){
  if (examSession.submitted) return;
  examSession.submitted = true;
  clearTimers();
  const qs = pack.exam.questions;
  const correct = qs.filter((q, i) => examSession.answers[i] === q.answer).length;
  qs.forEach((q, i) => {
    if (examSession.answers[i] !== q.answer)
      recordMistake('exam', q.skill || 'exam', q.q,
        examSession.answers[i] !== undefined ? q.options[examSession.answers[i]] : '(no answer)',
        q.options[q.answer]);
  });
  logActivity('exam', (pack.exam.title || 'Practice exam') + ' ' + correct + '/' + qs.length,
    Math.round(correct / qs.length * 100));
  renderExam(pack);
}

/* ---------------- Personal tutor (prompt builder) ---------------- */
function viewTutor(){
  const modes = {
    teacher:'a patient language teacher who teaches one concept at a time and checks understanding with questions',
    'exam coach':'an exam coach who drills me in the style of my target exam and explains every answer',
    conversation:'a friendly conversation partner who keeps me talking in the target language and gently corrects me',
    'writing reviewer':'a writing reviewer who corrects my text, explains each change, and gives a natural alternative',
    dictionary:'a dictionary helper who gives readings, nuance, register, collocations and example sentences'
  };
  setApp(`
    <h1>Personal tutor</h1>
    <div class="notice"><strong>No API key, no hidden AI.</strong> Sachin Language World is a static site, so it cannot
    chat with you directly — and it will never ask for your API key. Instead it builds a high-quality,
    personalised prompt from your profile, progress and recent mistakes. Copy it into your own AI assistant
    (ChatGPT, Claude, Gemini…) and learn there. Nothing is sent anywhere by this page.</div>
    <div class="card">
      <label class="field"><span>Tutor mode</span>
        <select id="tutorMode">${Object.keys(modes).map(m => `<option>${m}</option>`).join('')}</select></label>
      <label class="field"><span>What do you want to work on today? (optional)</span>
        <input type="text" id="tutorTopic" placeholder="e.g. particles は vs が, job interview, travel phrases…"></label>
      <label class="field"><span>Your generated prompt</span>
        <textarea id="tutorPrompt" style="min-height:16rem" readonly></textarea></label>
      <div class="btn-row">
        <button class="btn gold" id="tutorCopy">Copy prompt</button>
        <span class="small muted" id="tutorMsg" role="status"></span>
      </div>
    </div>`);
  const build = () => {
    const mode = $('#tutorMode').value;
    const topic = $('#tutorTopic').value.trim();
    const weak = weakAreas(5);
    const recent = mistakes.filter(m => m.lang === profile.active).slice(-8);
    const confused = Object.values(drafts).filter(d => d && d.confused && d.lang === profile.active).map(d => d.title);
    const due = dueCards(profile.active).length;
    $('#tutorPrompt').value =
`You are ${modes[mode]} for a learner of ${activeLang().name} (${activeLang().native}).

My profile:
- Level: ${activeLang().framework} ${activeLevel()} (target exam style: ${activeLang().exam} — unofficial practice only, never claim an official score)
- Also learning: ${profile.targets.filter(t => t !== profile.active).map(t => LANGS[t].name).join(', ') || 'nothing else right now'}
- Time today: ${profile.minutes} minutes
- Focus areas: ${profile.focus.join(', ') || 'general'}
- Flashcards due for review: ${due}
- Study streak: ${streakDays()} day(s)
${weak.length ? '- My weak areas (from recorded mistakes): ' + weak.map(w => w[0] + ' ×' + w[1]).join('; ') : '- No weak areas recorded yet'}
${confused.length ? '- Grammar I flagged as still confusing: ' + confused.join('; ') : ''}
${recent.length ? '- Recent mistakes to help me fix:\n' + recent.map(m => '  • [' + m.skill + '/' + m.topic + '] "' + m.question + '" — I chose "' + m.chosen + '", correct was "' + m.correct + '"').join('\n') : ''}
${topic ? '\nToday I want to work on: ' + topic : '\nPlease plan today\'s ' + profile.minutes + '-minute lesson for me.'}

How to teach me:
1. Explain in simple English, with ${activeLang().name} examples (include reading/transcription where helpful).
2. Teach one concept at a time, then ask me a question before moving on.
3. Correct my errors specifically: show my version, the corrected version, and one short reason.
4. Turn my recurring mistakes into 3–5 flashcard-style prompts at the end.
5. Be honest about uncertainty — never invent readings, genders, or exam facts. If unsure, say so.
6. End with a one-line summary of what to review tomorrow.

Start now with your first question or the first step of the lesson.`;
  };
  $('#tutorMode').addEventListener('change', build);
  $('#tutorTopic').addEventListener('input', build);
  build();
  $('#tutorCopy').addEventListener('click', async () => {
    const text = $('#tutorPrompt').value;
    try { await navigator.clipboard.writeText(text); $('#tutorMsg').textContent = 'Copied ✓ — paste it into your AI assistant.'; }
    catch(e){ $('#tutorPrompt').select(); document.execCommand('copy'); $('#tutorMsg').textContent = 'Copied ✓'; }
    logActivity('tutor', 'Built tutor prompt (' + $('#tutorMode').value + ')');
  });
}

/* ---------------- Progress ---------------- */
function viewProgress(){
  const weak = weakAreas(8);
  const history = activity.slice(-30).reverse();
  setApp(`
    <h1>Progress</h1>
    <div class="stat-row">
      <div class="stat"><div class="num">${streakDays()}</div><div class="lbl">Day streak</div></div>
      <div class="stat"><div class="num">${accuracyPct() == null ? '—' : accuracyPct() + '%'}</div><div class="lbl">Average score</div></div>
      <div class="stat"><div class="num">${activity.length}</div><div class="lbl">Study actions</div></div>
      <div class="stat"><div class="num">${Object.keys(srs.cards).length}</div><div class="lbl">Flashcards total</div></div>
      <div class="stat"><div class="num">${dueCards().length}</div><div class="lbl">Due (all languages)</div></div>
      <div class="stat"><div class="num">Lv ${xpLevelInfo(xpState.total).level}</div><div class="lbl">${xpState.total.toLocaleString()} XP total</div></div>
      <div class="stat"><div class="num">${sentencesReadCount()}</div><div class="lbl">Sentences read (all languages)</div></div>
    </div>
    ${xpCardHtml()}
    <div class="grid grid-2">
      <section class="card"><h2 style="margin-top:0">Last 14 days</h2>${calendarHtml(14)}
        <p class="small muted">Streaks are encouragement, not punishment — a missed day changes nothing about what you know.</p></section>
      <section class="card"><h2 style="margin-top:0">Weak topics in ${esc(activeLang().name)}</h2>
        ${weak.length ? `<table><thead><tr><th>Skill · topic</th><th>Mistakes</th></tr></thead>
          <tbody>${weak.map(w => `<tr><td>${esc(w[0])}</td><td>${w[1]}</td></tr>`).join('')}</tbody></table>`
          : '<p class="muted">No mistakes recorded yet in this language.</p>'}
      </section>
    </div>
    <section class="card" style="margin-top:1rem"><h2 style="margin-top:0">Activity history</h2>
      ${history.length ? `<table><thead><tr><th>When</th><th>Type</th><th>Language</th><th>Detail</th><th>Score</th></tr></thead>
        <tbody>${history.map(a => `<tr><td>${esc(new Date(a.date).toLocaleString())}</td><td>${esc(a.type)}</td>
          <td>${esc((LANGS[a.language] || {}).name || a.language)}</td><td>${esc(a.detail)}</td>
          <td>${a.score == null ? '—' : a.score + '%'}</td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Nothing yet — your study actions will be listed here.</p>'}
    </section>
    <section class="card" style="margin-top:1rem"><h2 style="margin-top:0">Backup &amp; reset</h2>
      <p class="muted">Everything Sachin Language World knows about you is in this browser. Export a full backup
      before clearing browser data or switching devices; import restores it exactly.</p>
      <div class="btn-row">
        <button class="btn" id="exportAll">Export full backup JSON</button>
        <label class="btn secondary" style="cursor:pointer">Import backup
          <input type="file" id="importAll" accept="application/json,.json" class="visually-hidden"></label>
        <button class="btn danger" id="resetAll">Reset all data</button>
        <span class="small muted" id="backupMsg" role="status"></span>
      </div>
    </section>`);
  $('#exportAll').addEventListener('click', () =>
    download('sachin-language-world-backup-' + todayKey() + '.json', JSON.stringify({
      app:'sachin-language-world', kind:'full-backup', exported:new Date().toISOString(),
      profile, settings, srs, vocabState, mistakes, activity, drafts, xp:xpState, readingProgress, ix:store.get('la_ix', null)
    }, null, 2)));
  $('#importAll').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (d.app !== 'sachin-language-world' && d.app !== 'lingua-atlas') throw new Error('That file is not a Sachin Language World backup.');
      if (d.profile){ profile = Object.assign(defaultProfile(), d.profile); saveProfile(); }
      if (d.settings){ settings = d.settings; saveSettings(); applyTheme(settings.theme || 'light'); }
      if (d.srs){ srs = d.srs; saveSrs(); }
      if (d.vocabState){ vocabState = d.vocabState; saveVocab(); }
      if (d.mistakes){ mistakes = d.mistakes; saveMistakes(); }
      if (d.activity){ activity = d.activity; saveActivity(); }
      if (d.drafts){ drafts = d.drafts; saveDrafts(); }
      if (d.xp){ xpState = d.xp; saveXp(); }
      if (d.readingProgress){ readingProgress = d.readingProgress; saveReadingProgress(); }
      if (d.ix){ store.set('la_ix', d.ix); }
      flashSession.queue = []; flashSession.lang = null;
      $('#backupMsg').textContent = 'Backup imported ✓ — refreshing…';
      setTimeout(render, 600);
    } catch(err){ $('#backupMsg').textContent = 'Import failed: ' + err.message; }
  });
  $('#resetAll').addEventListener('click', () => {
    if (!confirm('Reset ALL Sachin Language World data on this device? Profile, flashcards, progress, drafts and mistakes will be deleted. This cannot be undone — export a backup first if unsure.')) return;
    ['la_profile','la_srs','la_vocab_state','la_mistakes','la_activity','la_settings','la_drafts','la_xp','la_reading_progress','la_ix']
      .forEach(k => store.remove(k));
    profile = defaultProfile(); settings = { theme:document.documentElement.dataset.theme };
    srs = { cards:{} }; vocabState = {}; mistakes = []; activity = []; drafts = {};
    xpState = { total:0, byDay:{}, challenge:{ date:'', counts:{}, completed:{} } };
    readingProgress = { sentences:{} };
    flashSession.queue = []; flashSession.lang = null;
    location.hash = '#/onboarding'; location.reload();
  });
}

/* ---------------- Sources & licences ---------------- */
async function viewSources(){
  setApp(loadingHtml('source register'));
  const data = await loadSources();
  if (!data){
    setApp(`<h1>Sources &amp; licences</h1>
      <div class="notice error" role="alert"><strong>The source register (data/sources.json) could not be loaded.</strong>
      It may not be published yet. Until it is, treat every dataset in this app as uncredited and check
      each word's provenance panel instead.</div>
      <p>Starter-pack content is original to Sachin Language World and labelled AI-assisted where it is.
      Imported dictionaries keep their source and licence on every entry.</p>`);
    return;
  }
  const statusLabel = {
    'imported':'Imported — in the app',
    'documented-only':'Documented only — not imported',
    'reference-only':'Reference only — format/curriculum guidance',
    'excluded':'Excluded — deliberately not used'
  };
  const manifest = await loadManifest();
  const manifestHtml = manifest ? `<h2>Imported datasets in the app right now</h2>
    <div class="list">
      ${LANG_CODES.filter(c => manifest.packs[c]).map(c => { const mp = manifest.packs[c]; return `
        <article class="card"><strong>${esc(LANGS[c].name)} vocabulary</strong>
          ${mp.total != null ? `<span class="chip gold">${mp.total.toLocaleString()} words</span>` : ''}
          <span class="chip">${esc(mp.source || 'Imported dataset')}</span>
          ${mp.license ? `<span class="chip">${esc(mp.license)}</span>` : ''}
          <div class="small muted">${levelsFor(c).map(l =>
            esc(l) + ': ' + (mp.levelCounts[normLevel(l)] != null ? mp.levelCounts[normLevel(l)].toLocaleString() : '—')).join(' · ')}
            ${mp.levelCounts.EXTRA ? ' · Extra: ' + mp.levelCounts.EXTRA.toLocaleString() : ''}</div>
          ${mp.level_note || mp.level_method ? `<div class="small muted">Level tags: ${esc(levelConfidenceWording(mp, ''))}.</div>` : ''}
          ${mp.attribution ? `<div class="small muted">${esc(mp.attribution)}</div>` : ''}
        </article>`; }).join('')}
      ${manifest.kanji ? `<article class="card"><strong>Kanji</strong>
        ${manifest.kanji.total != null ? `<span class="chip gold">${manifest.kanji.total.toLocaleString()} kanji</span>` : ''}
        <span class="chip">${esc(manifest.kanji.source || 'KANJIDIC2')}</span>
        ${manifest.kanji.license ? `<span class="chip">${esc(manifest.kanji.license)}</span>` : ''}
        ${manifest.kanji.attribution ? `<div class="small muted">${esc(manifest.kanji.attribution)}</div>` : ''}</article>` : ''}
      ${manifest.hanzi ? `<article class="card"><strong>Hanzi</strong>
        ${manifest.hanzi.total != null ? `<span class="chip gold">${manifest.hanzi.total.toLocaleString()} hanzi</span>` : ''}
        <span class="chip">${esc(manifest.hanzi.source || 'Imported hanzi dataset')}</span>
        ${manifest.hanzi.license ? `<span class="chip">${esc(manifest.hanzi.license)}</span>` : ''}
        ${manifest.hanzi.attribution ? `<div class="small muted">${esc(manifest.hanzi.attribution)}</div>` : ''}</article>` : ''}
    </div>` : '';
  const sources = data.sources || [];
  const byStatus = {};
  sources.forEach(s => { (byStatus[s.status || 'documented-only'] = byStatus[s.status || 'documented-only'] || []).push(s); });
  const order = ['imported','documented-only','reference-only','excluded'];
  setApp(`
    <h1>Sources &amp; licences</h1>
    <p class="muted">${esc(data.note || 'Every dataset considered for Sachin Language World, with its licence and an honest status. A source being listed here does not mean its data is in the app — check the status label.')}
    ${data.generated ? ' Register generated ' + esc(data.generated) + '.' : ''}</p>
    ${manifestHtml}
    ${order.filter(st => byStatus[st]).map(st => `
      <h2>${esc(statusLabel[st] || st)} <span class="chip">${byStatus[st].length}</span></h2>
      <div class="list">${byStatus[st]
        .slice().sort((a,b) => String(a.language).localeCompare(String(b.language)) || String(a.name).localeCompare(String(b.name)))
        .map(s => `<article class="card">
          <strong>${esc(s.name)}</strong>
          ${s.language ? `<span class="chip">${esc((LANGS[s.language] || {}).name || s.language)}</span>` : ''}
          <span class="chip gold">${esc(statusLabel[s.status] || s.status || '')}</span>
          <table><tbody>
            ${s.license ? `<tr><th scope="row">Licence</th><td>${esc(s.license)}</td></tr>` : ''}
            ${s.use ? `<tr><th scope="row">Use</th><td>${esc(s.use)}</td></tr>` : ''}
            ${s.notes ? `<tr><th scope="row">Notes</th><td>${esc(s.notes)}</td></tr>` : ''}
            ${s.url ? `<tr><th scope="row">Source</th><td><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.url)}</a></td></tr>` : ''}
          </tbody></table>
        </article>`).join('')}
      </div>`).join('')}
    ${sources.length ? '' : '<div class="empty">The register is empty.</div>'}
  `);
}

/* ---------------- About / Privacy / Help ---------------- */
function viewAbout(){
  setApp(`
    <h1>About Sachin Language World</h1>
    <p class="lede" style="font-size:1.15rem"><strong>Sachin Language World.</strong>
    One world. Six languages. One personal language teacher.</p>
    <p>Sachin Language World brings Japanese (JLPT N5–N1), Mandarin Chinese (HSK 1–9), and German, Spanish,
    French and Italian (CEFR A1–C2) into one calm study space: the complete imported vocabulary
    dataset for every level (loaded chunk by chunk, never a 20-word sample), all kanji, all hanzi,
    grammar for every level, verb conjugations, SM-2 flashcards, graded reading with tap-a-word
    help, quick drills, characters and pronunciation, speaking and writing practice, timed
    unofficial exam-style practice, and a
    personal-tutor prompt builder that turns your level and mistakes into a lesson plan for your own
    AI assistant. Every word is tappable and linked to similar words, characters, example sentences
    and grammar; typing practice, scripted chat practice (labelled not-AI), a sentence reader, XP
    and a daily challenge make it a place to play with the language, not just look at it.</p>
    <h2>Principles</h2>
    <ul>
      <li><strong>Honest labels.</strong> AI-assisted content says so. Synthetic speech says so.
      Estimated levels say so. Unofficial exam practice says so. Nothing pretends to be what it is not.</li>
      <li><strong>Provenance.</strong> Imported data keeps its source, licence and record ID on every word.
      The full register is on the <a href="#/sources">Sources &amp; licences</a> page.</li>
      <li><strong>Yours.</strong> No account, no tracking, no server. Your progress lives in your browser
      and can be exported as JSON at any time.</li>
      <li><strong>One teacher, six languages.</strong> One profile, one streak, one weak-areas list —
      switch language in the header and everything follows.</li>
    </ul>
    <h2>What this is not</h2>
    <p>Not an official JLPT, HSK, Goethe, DELE, DELF/DALF, CILS or CELI product, and not affiliated with
    those exam bodies. Practice questions are original. Scores here do not predict official results.
    Speech is browser synthesis, not native-speaker recording. Speaking and writing are self-reviewed —
    there is no automatic grader hiding behind the curtain.</p>
    <div class="btn-row"><a class="btn gold" href="#/onboarding">Start learning</a>
    <a class="btn secondary" href="#/sources">Sources &amp; licences</a></div>`);
}
function viewPrivacy(){
  setApp(`
    <h1>Privacy</h1>
    <p><strong>Short version: your data never leaves this browser.</strong></p>
    <h2>What is stored, and where</h2>
    <p>Sachin Language World is a static website. There is no account system, no analytics, no advertising,
    no cookies for tracking, and no server receiving your study data. The following is stored in your
    browser's localStorage, on this device only:</p>
    <table><thead><tr><th>Key</th><th>Contents</th></tr></thead><tbody>
      <tr><td><code>la_profile</code></td><td>Target languages, levels, daily minutes, focus areas, flashcard limits</td></tr>
      <tr><td><code>la_srs</code></td><td>Flashcard schedule (SM-2 state)</td></tr>
      <tr><td><code>la_vocab_state</code></td><td>Saved / learned / difficult words and your personal notes</td></tr>
      <tr><td><code>la_mistakes</code></td><td>Questions you got wrong (for weak-areas)</td></tr>
      <tr><td><code>la_activity</code></td><td>Study activity log (for streaks and progress)</td></tr>
      <tr><td><code>la_settings</code></td><td>Theme preference</td></tr>
      <tr><td><code>la_drafts</code></td><td>Speaking/writing drafts, checklists, lesson checklists, flags</td></tr>
      <tr><td><code>la_xp</code></td><td>XP total, daily XP and daily-challenge progress</td></tr>
      <tr><td><code>la_reading_progress</code></td><td>Which Tatoeba sentences you marked read</td></tr>
    </tbody></table>
    <h2>Network requests</h2>
    <p>The app only fetches its own static files (language packs and the source register) from the
    same site that served this page. The tutor page builds a prompt locally — copying it into an AI
    assistant is your choice, and that assistant's privacy policy then applies. Speech uses your
    browser's built-in synthesis; depending on your browser, voices may be generated on-device or by
    your browser vendor.</p>
    <h2>Your controls</h2>
    <ul>
      <li><a href="#/progress">Export</a> a full JSON backup at any time.</li>
      <li><a href="#/progress">Reset all data</a> deletes every key above from this browser.</li>
      <li>Clearing site data in your browser also removes everything — export first if you want to keep it.</li>
    </ul>`);
}
function viewHelp(){
  setApp(`
    <h1>Help</h1>
    <h2>Getting started</h2>
    <ol>
      <li>Pick a language on the <a href="#/">home page</a> or run <a href="#/onboarding">onboarding</a>
      (defaults: Japanese, JLPT N2, 20 minutes a day).</li>
      <li>Open the <a href="#/dashboard">dashboard</a> and press <strong>Build today's lesson</strong>.</li>
      <li>Save words you want to remember from <a href="#/vocab">Vocabulary</a> — they become
      <a href="#/flashcards">flashcards</a>.</li>
    </ol>
    <h2>How do flashcards decide when to return?</h2>
    <p>They use SM-2, a well-documented spaced-repetition algorithm. <strong>Again</strong> brings a card
    back in about 10 minutes, <strong>Hard</strong> grows its interval slowly, <strong>Good</strong> uses
    your personal easiness factor, and <strong>Easy</strong> pushes it further out. New cards per day and
    maximum reviews are in <a href="#/settings">Settings</a>.</p>
    <h2>Where are all the words / kanji / hanzi?</h2>
    <p>Vocabulary opens at <strong>your level</strong> with that level's complete imported word list
    merged with the starter pack. Use the level selector to browse any other level in full, or
    <strong>All levels</strong> to load and search the entire dictionary (it streams in chunk by
    chunk). <a href="#/kanji">Kanji</a> and <a href="#/hanzi">Hanzi</a> work the same way: the full
    set, filterable by JLPT/HSK level, grade and frequency. Grammar lists every point for the
    selected level, and German/Spanish/French/Italian have a
    <a href="#/conjugations">conjugation explorer</a>. Changing the level in any of these places
    updates your study level everywhere.</p>
    <h2>Why does a word say “imported dataset”?</h2>
    <p>Alongside the original starter pack, the vocabulary explorer searches an imported open dictionary
    for the active language. Every imported word shows its source, licence, source ID and frequency rank
    on its word page. The <a href="#/sources">Sources &amp; licences</a> page explains what is imported,
    what is only documented, and what was deliberately excluded.</p>
    <h2>How do I explore a word, type, and chat?</h2>
    <p>Tap any word — in vocabulary, flashcards, reading, grammar examples, example sentences or chat —
    to open its word page: meaning, reading, similar words (shared kanji/hanzi, same reading, word family),
    kanji/hanzi breakdown, Tatoeba sentences using the word, and grammar patterns spotted in those
    sentences (a labelled heuristic, not a full parse). <a href="#/typing">Typing practice</a> has
    type-the-word, type-the-sentence and dictation modes. <a href="#/chat">Chat practice</a> is a
    <strong>scripted practice bot, not AI</strong> — topic scripts with reply chips and gentle hints.
    XP, your streak and today's challenge live on the <a href="#/dashboard">dashboard</a>.</p>
    <h2>Is the exam practice official?</h2>
    <p>No. It is original, unofficial practice written in the general style of JLPT / HSK / Goethe / DELE /
    DELF-DALF / CILS-CELI tasks. It never reproduces protected exam questions, and a score here is not
    an official result or a prediction of one.</p>
    <h2>Does the tutor page send my data to an AI?</h2>
    <p>No. It builds a prompt locally from your profile and mistakes. You copy it into your own AI
    assistant if you choose to. Sachin Language World has no API key and asks for none.</p>
    <h2>My progress disappeared</h2>
    <p>Progress lives in this browser's localStorage. Private/incognito windows, clearing site data, or a
    different browser/device will not see it. Use <a href="#/progress">Export full backup</a> to move or
    safeguard your data, and import it on the new browser.</p>
    <h2>A language pack failed to load</h2>
    <p>The app shows a clear error and keeps working. Check your connection, make sure you opened the site
    through a web server (not a <code>file://</code> path), then press “Try again”.</p>
    <h2>Keyboard &amp; accessibility</h2>
    <p>Tab through everything, Enter/Space activates controls and reading words, Escape closes the menu.
    The theme toggle respects your system preference on first visit, and animations honour
    <em>prefers-reduced-motion</em>.</p>`);
}


/* ============================================================================
   Interactive learning layer
   Rich word detail (similar words, character breakdown, tappable example
   sentences, grammar spotting), typing practice, scripted chat practice,
   sentence reading, XP + daily challenge. Everything is client-side and
   rule-based: no external APIs, no AI claims. Pure helpers (similarWords,
   tokeniseSentence, spotGrammar, normaliseAnswer, chat engine) are kept
   free of DOM access so they can be unit-tested in Node.
   ============================================================================ */

/* ---------------- XP, levels, daily challenge, reading progress ----------------
   Stored in la_xp / la_reading_progress. XP is encouragement only: it never
   gates content, and every award is for a real completed action. */
let xpState = store.get('la_xp', null) || { total:0, byDay:{}, challenge:{ date:'', counts:{}, completed:{} } };
if (typeof xpState.total !== 'number') xpState.total = 0;
if (!xpState.byDay) xpState.byDay = {};
if (!xpState.challenge) xpState.challenge = { date:'', counts:{}, completed:{} };
let readingProgress = store.get('la_reading_progress', null) || { sentences:{} };
if (!readingProgress.sentences) readingProgress.sentences = {};
const saveXp = () => store.set('la_xp', xpState);
const saveReadingProgress = () => store.set('la_reading_progress', readingProgress);

function xpLevelInfo(total){
  /* Level thresholds: 100 XP to level 2, then +50 more each level
     (100, 250, 450, 700, 1000, … cumulative). */
  let level = 1, floor = 0, need = 100;
  while (total >= floor + need){ floor += need; level++; need = 100 + (level - 1) * 50; }
  return { level, floor, next: floor + need, into: total - floor, span: need,
           pct: Math.min(100, Math.round((total - floor) / need * 100)) };
}
function xpToast(message){
  if (typeof document === 'undefined' || !document.body) return;
  let box = document.getElementById('xpToast');
  if (!box){
    box = document.createElement('div');
    box.id = 'xpToast'; box.className = 'xp-toast'; box.setAttribute('aria-live', 'polite');
    document.body.appendChild(box);
  }
  box.textContent = message;
  box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
  clearTimeout(box._hideTimer);
  box._hideTimer = setTimeout(() => box.classList.remove('show'), 3400);
}
function awardXP(amount, reason){
  if (!amount || amount <= 0) return null;
  const ixState = store.get('la_ix', null);
  if (ixState && ixState.gamify === false) return null;
  const before = xpLevelInfo(xpState.total).level;
  xpState.total += amount;
  const day = todayKey();
  xpState.byDay[day] = (xpState.byDay[day] || 0) + amount;
  saveXp();
  const after = xpLevelInfo(xpState.total).level;
  xpToast('+' + amount + ' XP — ' + reason +
    (after > before ? ' · Level up! You are now level ' + after + ' 🎉' : ''));
  return { total: xpState.total, level: after, leveledUp: after > before };
}
const CHALLENGE_TYPES = [
  { type:'typing',     target:10, label:(lang, level) => 'Type 10 ' + level + ' words or sentences correctly', href:'#/typing', icon:'⌨️' },
  { type:'reading',    target:5,  label:(lang, level) => 'Read 5 ' + lang + ' sentences in the sentence reader', href:'#/reading', icon:'📰' },
  { type:'chat',       target:5,  label:(lang, level) => 'Send 5 replies in ' + lang + ' chat practice', href:'#/chat', icon:'💬' },
  { type:'flashcards', target:10, label:(lang, level) => 'Review 10 flashcards', href:'#/flashcards', icon:'▦' },
  { type:'save',       target:5,  label:(lang, level) => 'Save 5 new words to your deck', href:'#/vocab', icon:'⭐' }
];
function dailyChallenge(dateKey){
  /* Deterministic by calendar date: same challenge all day, rotates daily. */
  const key = dateKey || todayKey();
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const def = CHALLENGE_TYPES[hash % CHALLENGE_TYPES.length];
  if (xpState.challenge.date !== key)
    xpState.challenge = { date:key, counts:{}, completed:{} };
  const count = xpState.challenge.counts[def.type] || 0;
  return Object.assign({}, def, { date:key, count,
    done: !!xpState.challenge.completed[def.type] || count >= def.target,
    labelText: def.label(activeLang().name, activeLevel()) });
}
function noteChallengeProgress(type, amount){
  const challenge = dailyChallenge();
  xpState.challenge.counts[type] = (xpState.challenge.counts[type] || 0) + (amount || 1);
  saveXp();
  if (type === challenge.type && !challenge.done &&
      xpState.challenge.counts[type] >= challenge.target){
    xpState.challenge.completed[type] = true; saveXp();
    awardXP(25, 'Daily challenge complete');
    logActivity('challenge', 'Daily challenge complete: ' + challenge.labelText);
    return true;
  }
  return false;
}
function sentencesReadCount(code){
  return Object.keys(readingProgress.sentences)
    .filter(k => !code || k.startsWith(code + ':')).length;
}
function markSentenceRead(code, id){
  const key = code + ':' + id;
  if (readingProgress.sentences[key]) return false;
  readingProgress.sentences[key] = Date.now();
  saveReadingProgress();
  awardXP(3, 'Sentence read');
  noteChallengeProgress('reading', 1);
  return true;
}
function xpCardHtml(){
  const info = xpLevelInfo(xpState.total);
  const challenge = dailyChallenge();
  const todayXp = xpState.byDay[todayKey()] || 0;
  return `<section class="card xp-card" style="margin-bottom:1rem">
    <div class="xp-head">
      <h2 style="margin:0">⭐ Level ${info.level} · ${xpState.total.toLocaleString()} XP</h2>
      <span class="chip gold">🔥 ${streakDays()}-day streak</span>
      <span class="chip">${todayXp} XP today</span>
      <span class="chip">${sentencesReadCount(profile.active)} ${esc(activeLang().name)} sentences read</span>
    </div>
    <div class="progressbar" role="img" aria-label="Level ${info.level}: ${info.into} of ${info.span} XP to level ${info.level + 1}">
      <i style="width:${info.pct}%"></i></div>
    <p class="small muted">${info.into} / ${info.span} XP to level ${info.level + 1}. XP comes from typing,
      chat replies, sentences read, flashcards reviewed and words saved — it never locks content.</p>
    <div class="challenge-row">
      <div class="grow"><strong>${challenge.icon} Today's challenge:</strong> ${esc(challenge.labelText)}
        <div class="small muted">${challenge.done
          ? 'Completed ✓ — bonus XP awarded. Come back tomorrow for a new one.'
          : Math.min(challenge.count, challenge.target) + ' / ' + challenge.target + ' done · finish for +25 bonus XP'}</div></div>
      ${challenge.done ? '<span class="chip gold">Done ✓</span>'
        : `<a class="btn gold small" href="${challenge.href}">Start challenge</a>`}
    </div>
    <div class="btn-row">
      <a class="btn small" href="#/typing">⌨️ Typing practice</a>
      <a class="btn small" href="#/chat">💬 Chat practice</a>
      <a class="btn secondary small" href="#/reading">📰 Sentence reader</a>
      <a class="btn secondary small" href="#/vocab">📖 Explore words</a>
    </div>
  </section>`;
}

/* ---------------- Pure text helpers ---------------- */
function stripAccents(s){
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/Æ/g, 'Ae')
    .replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/ø/g, 'o').replace(/Ø/g, 'O')
    .replace(/đ/g, 'd').replace(/ł/g, 'l');
}
function katakanaToHiragana(s){
  return String(s || '').replace(/[\u30a1-\u30f6]/g,
    ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}
function normaliseAnswer(text, code, opts){
  /* Typing comparison normalisation. EU: case/space/punctuation-insensitive,
     accents optional. ja: katakana folded to hiragana, spaces/punctuation
     removed (kanji vs kana is handled by accepting the reading as an
     alternative answer, not by folding here). zh: spaces/punctuation
     removed; pinyin answers compare accent-insensitively. */
  const o = opts || {};
  let s = String(text == null ? '' : text).normalize('NFC').trim();
  if (code === 'ja'){
    s = katakanaToHiragana(s).replace(/[\s。、！？!?.,，・「」『』（）()]/g, '');
    return s;
  }
  if (code === 'zh'){
    s = s.replace(/[\s。！？!?.,，、；;：:「」『』（）()]/g, '');
    if (!/\p{Script=Han}/u.test(s)) s = stripAccents(s.toLowerCase()).replace(/[\s'-]/g, '').replace(/u:/g, 'v');
    return s;
  }
  s = s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”«»]/g, '"')
    .replace(/[-–—]/g, ' ').replace(/[.!?,;:()"']/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (o.accentInsensitive) s = stripAccents(s);
  return s;
}
function answerMatches(typed, answers, code, opts){
  const t = normaliseAnswer(typed, code, opts);
  if (!t) return false;
  return (answers || []).some(a => a && normaliseAnswer(a, code, opts) === t);
}
function readingKey(v, code){
  const raw = (v.reading && v.reading !== v.headword) ? v.reading
    : (code === 'de' || code === 'es' || code === 'fr' || code === 'it') ? (v.transcription || '') : (v.reading || '');
  if (!raw) return '';
  if (code === 'ja') return katakanaToHiragana(raw.replace(/[\s・.-]/g, ''));
  if (code === 'zh') return stripAccents(raw.toLowerCase()).replace(/[\s'-]/g, '');
  return raw.replace(/[\/\[\]ˈˌ.]/g, '').toLowerCase().trim();
}
const GLOSS_STOPWORDS = new Set(('the a an to of and or in on for with without by from at as is are be being been ' +
  'one ones thing things person people etc esp especially used use using make made get go come take give put set ' +
  'very more most much many some any no not only also often usually generally').split(' '));
function glossKeywords(gloss){
  const words = stripAccents(String(gloss || '').toLowerCase())
    .split(/[^a-z]+/).filter(w => w.length >= 4 && !GLOSS_STOPWORDS.has(w));
  return [...new Set(words)];
}
function headwordKey(s, code){
  let k = String(s || '').trim().toLowerCase();
  if (code !== 'ja' && code !== 'zh') k = stripAccents(k);
  return k;
}
function hanChars(s){
  return [...new Set(String(s || '').split('').filter(ch => /\p{Script=Han}/u.test(ch)))];
}

/* ---------------- Word index + similar words (pure) ----------------
   Built ONCE per loaded pool (starter + one level chunk). Similar-word
   lookups then hit maps instead of scanning the pool per render, and never
   touch the other ~190k entries that are not loaded. */
function buildWordIndex(entries, code){
  const byChar = new Map(), byReading = new Map(), byHeadword = new Map(),
        byGloss = new Map(), byPrefix = new Map();
  const push = (map, key, v) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(v);
  };
  (entries || []).forEach(v => {
    if (!v || !v.headword) return;
    push(byHeadword, headwordKey(v.headword, code), v);
    if (code === 'ja' || code === 'zh') hanChars(v.headword).forEach(ch => push(byChar, ch, v));
    const rk = readingKey(v, code);
    if (rk && rk.length >= 2) push(byReading, rk, v);
    glossKeywords(v.gloss).forEach(k => push(byGloss, k, v));
    const hk = headwordKey(v.headword, code);
    if (code === 'ja' || code === 'zh'){
      if (hk.length >= 3) push(byPrefix, hk.slice(0, 2), v);
    } else if (hk.length >= 5) push(byPrefix, hk.slice(0, 4), v);
  });
  /* Longest headwords first per first character, for ja/zh tokenisation. */
  const byFirstChar = new Map();
  (entries || []).forEach(v => {
    if (!v || !v.headword) return;
    const first = v.headword[0];
    if (!byFirstChar.has(first)) byFirstChar.set(first, []);
    byFirstChar.get(first).push(v);
  });
  byFirstChar.forEach(list => list.sort((a, b) => b.headword.length - a.headword.length));
  return { entries: entries || [], code, byChar, byReading, byHeadword, byGloss, byPrefix, byFirstChar };
}
function similarSort(a, b, word){
  const levelDist = v => Math.abs(levelIndex(a._code || 'ja', v.level || '') -
                                  levelIndex(a._code || 'ja', word.level || ''));
  return (b._shared || 0) - (a._shared || 0) ||
    ((a.imported ? 1 : 0) - (b.imported ? 1 : 0)) ||
    rankSortValue(a.rank) - rankSortValue(b.rank) ||
    String(a.headword).localeCompare(String(b.headword));
}
function similarWords(word, index, cap){
  cap = cap || 12;
  const code = index.code;
  const selfKey = headwordKey(word.headword, code) + '|' + readingKey(word, code);
  const isSelf = v => v.id === word.id ||
    (headwordKey(v.headword, code) + '|' + readingKey(v, code)) === selfKey;
  const collect = (candidates, sharedFn) => {
    const seen = new Map();
    candidates.forEach(v => {
      if (isSelf(v)) return;
      const key = headwordKey(v.headword, code) + '|' + readingKey(v, code);
      if (!seen.has(key)) seen.set(key, Object.assign({}, v, { _shared: sharedFn ? sharedFn(v) : 1, _code: code }));
      else if (sharedFn) seen.get(key)._shared = Math.max(seen.get(key)._shared, sharedFn(v));
    });
    return [...seen.values()].sort((a, b) => similarSort(a, b, word));
  };
  /* (a) shared kanji/hanzi character */
  let sharedChar = [];
  if (code === 'ja' || code === 'zh'){
    const chars = hanChars(word.headword);
    const pool = [];
    chars.forEach(ch => (index.byChar.get(ch) || []).forEach(v => pool.push(v)));
    sharedChar = collect(pool, v => hanChars(v.headword).filter(ch => chars.includes(ch)).length);
  }
  /* (b) same reading (homophones) */
  const rk = readingKey(word, code);
  const homophones = rk && rk.length >= 2 ? collect(index.byReading.get(rk) || []) : [];
  /* (c) word family: shared prefix/stem or gloss keyword */
  const hk = headwordKey(word.headword, code);
  const familyPool = [];
  if (code === 'ja' || code === 'zh'){
    if (hk.length >= 3) (index.byPrefix.get(hk.slice(0, 2)) || []).forEach(v => familyPool.push(v));
  } else if (hk.length >= 5){
    (index.byPrefix.get(hk.slice(0, 4)) || []).forEach(v => {
      /* require a real shared stem, not just the same first letters */
      let common = 0;
      const other = headwordKey(v.headword, code);
      while (common < Math.min(hk.length, other.length) && hk[common] === other[common]) common++;
      if (common >= 4) familyPool.push(v);
    });
  }
  glossKeywords(word.gloss).forEach(k => (index.byGloss.get(k) || []).forEach(v => familyPool.push(v)));
  let family = collect(familyPool);
  /* A word appears in only its strongest group. */
  const used = new Set();
  const take = list => {
    const fresh = list.filter(v => !used.has(headwordKey(v.headword, code) + '|' + readingKey(v, code)));
    fresh.forEach(v => used.add(headwordKey(v.headword, code) + '|' + readingKey(v, code)));
    return { total: fresh.length, items: fresh.slice(0, cap) };
  };
  return { sharedChar: take(sharedChar), homophones: take(homophones), family: take(family) };
}
function wordsWithChar(index, ch, excludeId, cap){
  return (index.byChar.get(ch) || [])
    .filter(v => v.id !== excludeId)
    .slice().sort((a, b) => rankSortValue(a.rank) - rankSortValue(b.rank))
    .slice(0, cap || 12);
}

/* ---------------- Sentence tokenisation (pure) ----------------
   ja/zh: longest match against loaded headwords, character fallback.
   de/es/fr/it: whitespace/punctuation tokenisation, dictionary lookup by
   normalised form with a stem-prefix fallback for inflected forms. */
function lookupToken(token, index){
  if (!token || !index) return null;
  const code = index.code;
  const exact = index.byHeadword.get(headwordKey(token, code)) || [];
  if (exact.length)
    return exact.slice().sort((a, b) =>
      ((a.imported ? 1 : 0) - (b.imported ? 1 : 0)) || rankSortValue(a.rank) - rankSortValue(b.rank))[0];
  if (code !== 'ja' && code !== 'zh'){
    const tk = headwordKey(token, code);
    if (tk.length >= 5){
      const candidates = (index.byPrefix.get(tk.slice(0, 4)) || []).filter(v => {
        const hk = headwordKey(v.headword, code);
        return tk.startsWith(hk) || hk.startsWith(tk.slice(0, Math.max(4, tk.length - 2)));
      });
      if (candidates.length)
        return candidates.sort((a, b) => a.headword.length - b.headword.length)[0];
    }
  }
  return null;
}
function tokeniseSentence(text, code, index){
  const s = String(text || '');
  const tokens = [];
  if (code === 'ja' || code === 'zh'){
    let i = 0;
    while (i < s.length){
      const ch = s[i];
      if (!/[\p{L}\p{N}]/u.test(ch)){ tokens.push({ text:ch, word:false }); i++; continue; }
      let matched = null;
      if (index){
        const candidates = index.byFirstChar.get(ch) || [];
        for (const v of candidates){
          if (v.headword.length > 1 && s.startsWith(v.headword, i)){ matched = v; break; }
        }
        if (!matched){
          const single = candidates.find(v => v.headword === ch);
          if (single) matched = single;
        }
      }
      if (matched){
        tokens.push({ text:matched.headword, word:true, entry:matched });
        i += matched.headword.length;
      } else {
        tokens.push({ text:ch, word:true, entry:null });
        i++;
      }
    }
    return tokens;
  }
  const parts = s.split(/(\s+|[.,!?;:()"«»“”„…]+)/).filter(p => p !== '');
  parts.forEach(part => {
    const isWord = /[\p{L}\p{N}]/u.test(part) && !/^\s+$/.test(part);
    tokens.push({ text:part, word:isWord, entry:isWord ? lookupToken(part, index) : null });
  });
  return tokens;
}

/* ---------------- Grammar spotting (pure, conservative heuristic) ----------------
   Extracts distinctive pattern strings from each grammar point's form/title
   and matches them against a sentence. Deliberately conservative: ja/zh
   needs a 2+ character CJK pattern, EU needs a multi-word phrase or a
   distinctive 5+ letter word, and English descriptor words from the form
   text are stripped. It is pattern-spotting, not parsing — the UI labels
   it as a heuristic. */
const GRAMMAR_DESCRIPTOR_WORDS = new Set(('verb verbs noun nouns adjective adjectives adverb adverbs subject object ' +
  'clause clauses sentence sentences form forms present past future perfect imperfect subjunctive indicative ' +
  'conditional imperative infinitive participle gerund pronoun pronouns article articles preposition prepositions ' +
  'person singular plural masculine feminine neuter formal informal polite regular irregular stem ending endings ' +
  'word words phrase phrases example examples meaning use used using when where which that this these those with ' +
  'without before after between because although however recognition intro introduction versus compare comparison ' +
  'negative question questions answer statement statements place time manner degree result purpose reason contrast ' +
  'emphasis focus topic marker markers particle particles auxiliary modal modals tense tenses mood voice active ' +
  'passive reflexive separable inseparable compound simple continuous progressive habitual completed background ' +
  'participe gerundif subjonctif conditionnel imperatif infinitif imparfait passe compose participe ' +
  'participio gerundio subjuntivo indicativo imperativo infinitivo preterito imperfecto condicional ' +
  'congiuntivo condizionale infinito passato prossimo remoto imperfetto perfetto presente futuro ' +
  'konjunktiv imperativ infinitiv partizip prateritum futur prasens perfekt passiv aktiv reflexiv ' +
  'foreground narration narrative register style literary spoken written standard regional dialect variant ' +
  'the a an and or of to in on for as at by from is are be').split(' '));
const grammarPatternCache = new WeakMap();
function grammarPatterns(point, code){
  const cached = grammarPatternCache.get(point);
  if (cached) return cached;
  const patterns = new Set();
  const KANA_WHITELIST = new Set(['です','ます','から','まで','より','ほど','だけ','しか','など','でも','ても','たり','ながら','たい','ない','れる','せる']);
  const addCjk = text => {
    const seqs = String(text || '').match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{2,}/gu) || [];
    seqs.forEach(seq => {
      const clean = seq.replace(/^[〜~]+|[〜~]+$/g, '');
      if (clean.length < 2) return;
      /* Two-kana patterns are false-positive prone (なり inside なりません):
         keep only well-known function patterns. Kanji-bearing patterns of
         length 2 (予定, 後で) are distinctive enough. */
      const kanaOnly = !/\p{Script=Han}/u.test(clean);
      if (kanaOnly && clean.length === 2 && !KANA_WHITELIST.has(clean)) return;
      patterns.add(clean);
      /* Polite variants: なければならない -> なければなりません etc. */
      if (clean.includes('ならない')) patterns.add(clean.replace('ならない', 'なりません'));
      if (clean.endsWith('である')) patterns.add(clean.slice(0, -3) + 'です');
    });
    /* Distinctive single-character constructions (zh 把/被, aspect 了/过/着)
       only when the point is explicitly about them. */
    if (code === 'zh'){
      ['把','被','了','过','着'].forEach(ch => {
        if (String(text || '').includes(ch)) patterns.add(ch);
      });
    }
  };
  if (code === 'ja' || code === 'zh'){
    addCjk(String(point.title || '').split('(')[0]);
    addCjk(point.form);
    /* Drop patterns that are substrings of a longer pattern from same point. */
    const all = [...patterns].sort((a, b) => b.length - a.length);
    const result = all.filter(p => !all.some(other => other !== p && other.includes(p) && other.length > p.length + 1));
    grammarPatternCache.set(point, result);
    return result;
  }
  const harvest = text => {
    String(text || '').split(/[,;:/()\[\]]/).forEach(segment => {
      const words = segment.toLowerCase().match(/[\p{L}][\p{L}'’-]*/gu) || [];
      let run = [];
      const flush = () => {
        if (run.length >= 2) patterns.add(run.join(' '));
        else if (run.length === 1 && run[0].length >= 5) patterns.add(run[0]);
        run = [];
      };
      words.forEach(w => {
        const clean = w.replace(/[’]/g, "'");
        if (GRAMMAR_DESCRIPTOR_WORDS.has(stripAccents(clean)) || clean.length < 2) flush();
        else run.push(clean);
      });
      flush();
    });
  };
  harvest(point.form);
  const titleTail = String(point.title || '').split(':').slice(1).join(':');
  if (titleTail) harvest(titleTail);
  const result = [...patterns].filter(p => p.length >= 4).slice(0, 8);
  grammarPatternCache.set(point, result);
  return result;
}
function spotGrammar(sentence, points, code, cap){
  const s = String(sentence || '');
  const lower = ' ' + s.toLowerCase().replace(/[’]/g, "'") + ' ';
  const hits = [];
  (points || []).forEach(point => {
    const patterns = grammarPatterns(point, code);
    let best = null;
    patterns.forEach(pattern => {
      let matched = false;
      if (code === 'ja' || code === 'zh') matched = s.includes(pattern);
      else {
        const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        matched = new RegExp('(^|[^\\p{L}])' + escaped + '([^\\p{L}]|$)', 'u').test(lower);
      }
      if (matched && (!best || pattern.length > best.length)) best = pattern;
    });
    if (best) hits.push({ point, pattern:best, score:best.length + (best.includes(' ') ? 4 : 0) });
  });
  /* One chip per matched pattern (several points may share です / 把):
     keep the point closest to the learner's level. */
  const myIdx = (typeof profile !== 'undefined')
    ? levelIndex(code, profile.levels[code] || '') : 0;
  hits.sort((a, b) => b.score - a.score ||
    Math.abs(levelIndex(code, a.point.level) - myIdx) -
    Math.abs(levelIndex(code, b.point.level) - myIdx));
  const seenPatterns = new Set(), deduped = [];
  hits.forEach(h => {
    if (seenPatterns.has(h.pattern)) return;
    seenPatterns.add(h.pattern); deduped.push(h);
  });
  return deduped.slice(0, cap || 3);
}

/* ---------------- Examples containing a word ---------------- */
function examplesContaining(code, headword){
  const pack = examplesCache[code];
  if (!pack || !headword) return { total:0, examples:[] };
  let matches;
  if (code === 'ja' || code === 'zh'){
    matches = pack.entries.filter(ex => ex.target && ex.target.includes(headword));
  } else {
    const escaped = headword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(^|[^\\p{L}])' + escaped + '([^\\p{L}]|$)', 'iu');
    matches = pack.entries.filter(ex => ex.target && re.test(ex.target));
  }
  matches = matches.slice().sort((a, b) => a.target.length - b.target.length);
  return { total: matches.length, examples: matches.slice(0, 5) };
}

/* ---------------- Word pools (starter + one level chunk, cached) ---------------- */
const poolCache = {};
async function loadExtraFirstChunk(code){
  const manifest = await loadManifest();
  const mp = manifest && manifest.packs[code];
  let file = code + '-extra-1.json';
  if (mp && mp.chunks){
    const extra = mp.chunks.find(c => !normLevel(c.level) || normLevel(c.level) === 'EXTRA');
    if (extra) file = extra.file;
  }
  const chunk = await loadVocabChunk(code, { file, level:'' },
    mp || { source:'', license:'', levelCounts:{}, level_note:'', level_method:'' });
  return chunk && !chunk.error ? chunk.entries : [];
}
async function loadWordPool(code, level, opts){
  const o = opts || {};
  const lvl = level || profile.levels[code] || LANGS[code].levels[0];
  const key = code + '|' + normLevel(lvl) + (o.includeExtraFirst ? '|extra1' : '');
  if (poolCache[key]) return poolCache[key];
  const [pack, imported, extraEntries] = await Promise.all([
    loadPack(code),
    loadImportedLevel(code, lvl),
    o.includeExtraFirst ? loadExtraFirstChunk(code) : Promise.resolve([])
  ]);
  const starter = pack ? pack.vocab : [];
  const importedEntries = imported ? imported.entries : [];
  const byId = new Map();
  starter.concat(importedEntries, extraEntries).forEach(v => {
    if (v && v.headword && !byId.has(v.id)) byId.set(v.id, v);
  });
  const entries = [...byId.values()];
  const pool = { code, level:lvl, entries, index:buildWordIndex(entries, code),
    starterCount: starter.length, importedCount: importedEntries.length,
    extraCount: extraEntries.length,
    scopeLabel: 'from the ' + lvl + ' word list + starter pack' +
      (extraEntries.length ? ' + first extra chunk' : '') +
      ' (' + entries.length.toLocaleString() + ' words searched)' };
  poolCache[key] = pool;
  return pool;
}
function getCachedWordPool(code, level){
  return poolCache[code + '|' + normLevel(level || profile.levels[code] || '')] || null;
}

/* ---------------- Tappable text + word popover ----------------
   Every word in examples, reading, chat and grammar examples is a real
   <button>, so it is keyboard-focusable and Enter/Space activates it. */
function renderTappableText(text, code, index){
  return tokeniseSentence(text, code, index).map(t => {
    if (!t.word) return esc(t.text);
    return `<button type="button" class="tok-btn" data-tok="${esc(t.text)}"
      ${t.entry ? `data-tok-id="${esc(t.entry.id)}"` : ''}
      aria-label="Look up ${esc(t.text)}" lang="${code}">${esc(t.text)}</button>`;
  }).join('');
}
function wordLinkCardHtml(v, code){
  return `<a class="similar-card" href="#/vocab/${encodeURIComponent(v.id)}">
    <span class="similar-head" lang="${code}">${esc(v.headword)}</span>
    ${v.reading && v.reading !== v.headword ? `<span class="reading" lang="${code}">${esc(v.reading)}</span>` : ''}
    ${v.transcription && v.transcription !== v.reading ? `<span class="reading">${esc(v.transcription)}</span>` : ''}
    <span class="similar-gloss">${esc(v.gloss || '')}</span>
    <span>${v.level ? `<span class="chip">${esc(v.level)}</span>` : ''}<span class="chip ${v.imported ? '' : 'gold'}">${v.imported ? 'imported' : 'starter'}</span></span>
  </a>`;
}
function showWordPopover(token, entry, ctx){
  const box = typeof ctx.popover === 'string' ? document.querySelector(ctx.popover) : ctx.popover;
  if (!box) return;
  const code = ctx.code || profile.active;
  const glossary = ctx.glossary || {};
  const glossHit = glossary[token] ? token
    : Object.keys(glossary).find(k => k === token || (token.length > 1 && k.includes(token)));
  let html;
  if (entry){
    html = `<div class="mini-dict word-popover" role="dialog" aria-label="Word: ${esc(entry.headword)}">
      <button type="button" class="icon-btn popover-close" data-pop-close aria-label="Close word popover">✕</button>
      <span class="headword" lang="${code}">${esc(entry.headword)}</span>
      ${entry.reading && entry.reading !== entry.headword ? `<span class="reading" lang="${code}"> ${esc(entry.reading)}</span>` : ''}
      ${entry.transcription ? `<span class="reading"> · ${esc(entry.transcription)}</span>` : ''}
      <p>${esc(entry.gloss || '')}</p>
      <div>${vocabMetaChips(entry)}</div>
      ${glossHit ? `<p class="small muted">In this passage: ${esc(glossary[glossHit])}</p>` : ''}
      <div class="btn-row">${ttsBtn(entry.headword, code)}
        <button type="button" class="btn small" data-pop-save="${esc(entry.id)}">${srs.cards[entry.id] ? 'In deck ✓' : 'Save to flashcards'}</button>
        <a class="btn secondary small" href="#/vocab/${encodeURIComponent(entry.id)}">Full word page →</a>
        <a class="btn secondary small" href="#/typing?mode=word&word=${encodeURIComponent(entry.id)}">Type it</a>
      </div></div>`;
  } else if (glossHit){
    html = `<div class="mini-dict word-popover" role="dialog" aria-label="Word: ${esc(glossHit)}">
      <button type="button" class="icon-btn popover-close" data-pop-close aria-label="Close word popover">✕</button>
      <span class="headword" lang="${code}">${esc(glossHit)}</span>
      <p>${esc(glossary[glossHit])}</p><p class="small muted">From this passage's glossary.</p>
      <div class="btn-row">${ttsBtn(glossHit, code)}
        <a class="btn secondary small" href="#/vocab?q=${encodeURIComponent(glossHit)}&level=all">Search vocabulary</a>
      </div></div>`;
  } else {
    const charLink = code === 'ja' && hanChars(token).length
      ? `<a class="btn secondary small" href="#/kanji/${encodeURIComponent(token[0])}">Kanji page: ${esc(token[0])}</a>`
      : code === 'zh' && hanChars(token).length
      ? `<a class="btn secondary small" href="#/hanzi/${encodeURIComponent(token[0])}">Hanzi page: ${esc(token[0])}</a>` : '';
    html = `<div class="mini-dict word-popover" role="dialog" aria-label="Word: ${esc(token)}">
      <button type="button" class="icon-btn popover-close" data-pop-close aria-label="Close word popover">✕</button>
      <span class="headword" lang="${code}">${esc(token)}</span>
      <p class="muted">Not in the loaded ${esc(ctx.scopeLabel || 'word list')} — it may be an inflected form
      or a word from another level. Search the full dictionary:</p>
      <div class="btn-row">${ttsBtn(token, code)}${charLink}
        <a class="btn secondary small" href="#/vocab?q=${encodeURIComponent(token)}&level=all">Search all levels</a>
      </div></div>`;
  }
  box.innerHTML = html;
  const close = box.querySelector('[data-pop-close]');
  if (close) close.addEventListener('click', () => { box.innerHTML = ''; });
  const save = box.querySelector('[data-pop-save]');
  if (save && entry) save.addEventListener('click', () => {
    saveWordToDeck(entry); save.textContent = 'Saved ✓';
  });
  box.scrollIntoView({ block:'nearest',
    behavior:(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth' });
}
function bindTappable(root, ctx){
  if (!root || root.dataset.tappableBound) return;
  root.dataset.tappableBound = '1';
  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-tok]');
    if (!btn || !root.contains(btn)) return;
    const token = btn.getAttribute('data-tok');
    const id = btn.getAttribute('data-tok-id');
    let entry = null;
    if (id && ctx.pool) entry = ctx.pool.entries.find(v => v.id === id) || null;
    if (!entry && ctx.index) entry = lookupToken(token, ctx.index);
    showWordPopover(token, entry, ctx);
  });
}
function grammarChipsHtml(sentence, points, code){
  if (!points || !points.length) return '';
  const hits = spotGrammar(sentence, points, code, 3);
  if (!hits.length) return '';
  return `<div class="grammar-spotted"><span class="small muted">Grammar spotted
    (pattern-matching heuristic — tap to study):</span>
    ${hits.map(h => `<a class="chip grammar-chip" href="#/grammar/${encodeURIComponent(h.point.id)}"
      title="Matched pattern: ${esc(h.pattern)}">🧩 ${esc(h.point.title)}${h.point.level ? ' · ' + esc(h.point.level) : ''}</a>`).join('')}
  </div>`;
}
function sentenceHtml(ex, code, pool, grammarPoints, opts){
  const o = opts || {};
  const read = o.markRead && readingProgress.sentences[code + ':' + ex.id];
  return `<article class="sentence-card" data-sentence-id="${esc(ex.id)}">
    <p class="target-text sentence-target" lang="${code}">${renderTappableText(ex.target, code, pool ? pool.index : null)}</p>
    ${ex.en ? `<p class="muted sentence-en">${esc(ex.en)}</p>` : ''}
    ${grammarChipsHtml(ex.target, grammarPoints, code)}
    <div class="btn-row">
      ${ttsBtn(ex.target, code, 'sentence')}
      ${o.markRead ? `<button type="button" class="btn ${read ? '' : 'secondary'} small" data-mark-read="${esc(ex.id)}"
        aria-pressed="${!!read}">${read ? 'Read ✓' : 'Mark sentence read'}</button>` : ''}
      ${o.sourceLabel ? `<span class="small muted">${esc(o.sourceLabel)}</span>` : ''}
    </div>
  </article>`;
}
function bindMarkRead(root, code, onMarked){
  if (!root) return;
  root.querySelectorAll('[data-mark-read]').forEach(btn => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const first = markSentenceRead(code, btn.getAttribute('data-mark-read'));
      btn.textContent = 'Read ✓'; btn.classList.remove('secondary');
      btn.setAttribute('aria-pressed', 'true');
      if (first) logActivity('reading', 'Read a ' + LANGS[code].name + ' sentence');
      if (onMarked) onMarked(first);
    });
  });
}

/* ---------------- Rich word detail ---------------- */
function similarGroupHtml(title, group, code){
  if (!group.total) return '';
  return `<h3>${esc(title)} <span class="chip">${group.total.toLocaleString()} found${group.total > group.items.length ? ' · showing ' + group.items.length : ''}</span></h3>
    <div class="similar-grid">${group.items.map(v => wordLinkCardHtml(v, code)).join('')}</div>`;
}
async function viewVocabDetail(id){
  setApp(loadingHtml('word') + '<div id="vocabDetailLoad"></div>');
  const v = await findVocabById(id, (scope, scopes, done, total) => {
    const box = document.getElementById('vocabDetailLoad');
    if (box) box.innerHTML = loadStatusHtml('vocabDetailStatus',
      'Searching the full dataset for this word (level group ' + scope + ' of ' + scopes + ')…');
    updateLoadStatus('vocabDetailStatus', done, total, 'Searching dataset');
  });
  if (!v){
    setApp(`<div class="empty"><h1>Word not found</h1><p>It may belong to another language's pack — switch language in the header, or search again.</p>
      <p><a class="btn" href="#/vocab">Back to vocabulary</a></p></div>`);
    return;
  }
  const code = profile.active;
  const poolLevel = v.level || activeLevel();
  setApp(loadingHtml('word explorer — similar words, characters and examples'));
  const [pool, , grammar, charData] = await Promise.all([
    loadWordPool(code, poolLevel, { includeExtraFirst: !!(v.imported && !v.level) }),
    loadExamples(code),
    mergedGrammar(code),
    code === 'ja' ? loadKanji() : code === 'zh' ? loadHanzi() : Promise.resolve(null)
  ]);
  const grammarPoints = grammar ? grammar.points : [];
  const similar = similarWords(v, pool.index, 12);
  const found = examplesContaining(code, v.headword);
  const st = vocabState[v.id] || {};
  const m = v.meta || {};
  const rank = displayRank(v.rank);
  const pronLabel = code === 'ja' ? 'Reading (kana)' : code === 'zh' ? 'Pinyin' : 'IPA pronunciation';
  const _epDetail = engPronunciation(v, code);
  const metaRows = [
    ['English pronunciation (approx.)', _epDetail ? _epDetail.text + ' (' + _epDetail.via + ')' : ''],
    [pronLabel, v.reading], ['Transcription', v.transcription && v.transcription !== v.reading ? v.transcription : ''], ['Part of speech', v.pos],
    ['Level', v.level], ['Topic', v.topic], ['Article', m.article], ['Gender', m.gender],
    ['Plural', m.plural], ['Classifier / measure word', m.classifier], ['Traditional', m.traditional],
    ['Feminine', m.feminine], ['Romaji', m.romaji], ['Pinyin', m.pinyin], ['IPA', m.ipa],
    ['Frequency rank', rank != null ? '#' + rank.toLocaleString() : '']
  ].filter(r => r[1]);
  /* Kanji / hanzi breakdown */
  let charHtml = '';
  if (code === 'ja' || code === 'zh'){
    const chars = hanChars(v.headword);
    if (chars.length){
      const charByChar = new Map((charData ? charData.entries : []).map(c => [c.char, c]));
      charHtml = `<section class="card" style="margin-top:1rem">
        <h2 style="margin-top:0">${code === 'ja' ? '漢字 Kanji' : '汉字 Hanzi'} in ${esc(v.headword)}</h2>
        <div class="char-breakdown">${chars.map(ch => {
          const c = charByChar.get(ch);
          const others = wordsWithChar(pool.index, ch, v.id, 8);
          const detailHref = (code === 'ja' ? '#/kanji/' : '#/hanzi/') + encodeURIComponent(ch);
          return `<article class="char-card">
            <a class="char-card-big" href="${detailHref}" lang="${code}" aria-label="${code === 'ja' ? 'Kanji' : 'Hanzi'} ${esc(ch)} detail">${esc(ch)}</a>
            ${c ? `<div class="small">${code === 'ja'
                ? '音 ' + esc(c.on || '—') + '<br>訓 ' + esc(c.kun || '—')
                : esc(c.pinyin || '')}</div>
              <div>${esc(c.meaning || '')}</div>
              <div>${[code === 'ja' ? (c.jlpt ? 'JLPT ' + c.jlpt : '') : (c.level || ''),
                      c.strokes != null ? c.strokes + ' strokes' : '',
                      code === 'ja' && c.grade != null ? 'grade ' + c.grade : '',
                      displayRank(c.freq) != null ? 'freq #' + displayRank(c.freq).toLocaleString() : '']
                    .filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>`
              : '<p class="small muted">Character detail not in the loaded dataset.</p>'}
            <div class="btn-row">${ttsBtn(ch, code, 'character ' + ch)}
              <a class="btn secondary small" href="${detailHref}">Character page →</a></div>
            ${others.length ? `<h4>Other words with ${esc(ch)} <span class="small muted">(${esc(pool.scopeLabel)})</span></h4>
              <div class="similar-grid compact">${others.map(o => wordLinkCardHtml(o, code)).join('')}</div>` : ''}
          </article>`;
        }).join('')}</div>
      </section>`;
    }
  }
  const starterExample = v.example && v.example.target
    ? { id:'starter-' + v.id, target:v.example.target, en:v.example.en || '' } : null;
  setApp(`
    <p><button type="button" class="btn secondary small" id="wordBack">← Back</button>
       <a href="#/vocab">Vocabulary list</a></p>
    <div id="wordPrevNext"></div>
    <div class="card" id="wordDetailCard">
      <div class="headword" style="font-size:2.6rem" lang="${code}">${esc(v.headword)}</div>
      ${v.reading && v.reading !== v.headword ? `<div class="reading" style="font-size:1.2rem" lang="${code}">${esc(v.reading)}</div>` : ''}
      ${v.transcription ? `<div class="reading">${esc(v.transcription)}</div>` : ''}
      ${engPronHtml(v, code, true)}
      <p style="font-size:1.2rem">${esc(v.gloss)}</p>
      <div><span class="chip ${v.imported ? '' : 'gold'}">${v.imported ? 'imported dataset' : 'starter pack'}</span>${vocabMetaChips(v)}</div>
      ${metaRows.length ? `<table><tbody>${metaRows.map(r => `<tr><th scope="row">${esc(r[0])}</th><td lang="${code}">${esc(r[1])}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="btn-row">
        ${ttsBtn(v.headword, code)}
        <button class="btn" id="saveWord">${srs.cards[v.id] ? 'In your deck ✓ (save again)' : 'Add to flashcards'}</button>
        <a class="btn gold" href="#/typing?mode=word&word=${encodeURIComponent(v.id)}">⌨️ Practice typing this word</a>
        <button class="btn ${st.fav ? '' : 'secondary'}" id="markFav" aria-pressed="${!!st.fav}">${st.fav ? '★ Favourite' : '☆ Favourite'}</button>
        <button class="btn secondary" id="markLearned" aria-pressed="${!!st.learned}">${st.learned ? 'Learned ✓' : 'Mark learned'}</button>
        <button class="btn secondary" id="markDifficult" aria-pressed="${!!st.difficult}">${st.difficult ? 'Difficult ✓' : 'Mark difficult'}</button>
      </div>
      <p class="small muted">Tap any word in the example sentences below to explore it — word to word, like a web.</p>
      <div id="wordPopover" aria-live="polite"></div>
    </div>

    <section class="card" style="margin-top:1rem" id="similarSection">
      <h2 style="margin-top:0">🔗 Similar words</h2>
      <p class="small muted">Computed on your device ${esc(pool.scopeLabel)} — not the whole dictionary,
        so it stays fast. Tap any word to open its page.</p>
      ${similarGroupHtml(code === 'ja' ? 'Words sharing a kanji' : code === 'zh' ? 'Words sharing a hanzi' : 'Words sharing a character', similar.sharedChar, code)}
      ${similarGroupHtml('Same reading (homophones)', similar.homophones, code)}
      ${similarGroupHtml('Word family & similar meanings', similar.family, code)}
      ${!similar.sharedChar.total && !similar.homophones.total && !similar.family.total
        ? '<p class="muted">No similar words found in the loaded list. Try browsing <a href="#/vocab">vocabulary</a> at another level.</p>' : ''}
    </section>

    ${charHtml}

    <section class="card" style="margin-top:1rem" id="wordExamples">
      <h2 style="margin-top:0">💬 Example sentences</h2>
      ${starterExample ? `<h3>Starter pack example</h3>
        ${sentenceHtml(starterExample, code, pool, grammarPoints, { sourceLabel:'Sachin Language World starter pack' })}` : ''}
      <h3>Sentences using ${esc(v.headword)} <span class="chip">${found.total.toLocaleString()} found in Tatoeba${found.total > found.examples.length ? ' · showing ' + found.examples.length + ' shortest' : ''}</span></h3>
      ${found.examples.length
        ? found.examples.map(ex => sentenceHtml(ex, code, pool, grammarPoints,
            { sourceLabel:'Tatoeba #' + ex.id + ' · ' + (ex.license || '') })).join('')
        : '<p class="muted">No Tatoeba sentence in the loaded set contains this exact word yet. ' +
          'Try the <a href="#/reading">sentence reader</a> or <a href="#/chat">chat practice</a> to meet it in context.</p>'}
      <p class="small muted">“Grammar spotted” is a conservative pattern-matching heuristic over the
        ${esc(activeLang().name)} grammar pack — a study pointer, not a full parse.</p>
    </section>

    <section class="card" style="margin-top:1rem">
      <label class="field"><span>Your personal note</span>
        <textarea id="wordNote" style="min-height:4.5rem" placeholder="A memory hook, a confusion to watch, where you saw it…">${esc(st.note || '')}</textarea></label>
      <button class="btn secondary small" id="saveNote">Save note</button>
      <span class="small muted" id="noteSaved" role="status"></span>
    </section>
    ${provenanceHtml(v.provenance, v)}
  `);
  const ctx = { code, pool, index:pool.index, popover:'#wordPopover', scopeLabel:pool.scopeLabel };
  bindTappable(document.getElementById('wordExamples'), ctx);
  const update = patch => {
    vocabState[v.id] = Object.assign({}, vocabState[v.id], patch, { lang:code });
    saveVocab();
  };
  document.getElementById('wordBack').addEventListener('click', () => {
    if (window.history.length > 1) window.history.back();
    else location.hash = '#/vocab';
  });
  $('#saveWord').addEventListener('click', e => {
    saveWordToDeck(v); e.target.textContent = 'In your deck ✓';
    logActivity('vocabulary', 'Saved ' + v.headword);
  });
  $('#markFav').addEventListener('click', e => {
    const now = !(vocabState[v.id] || {}).fav;
    update({ fav:now }); e.target.textContent = now ? '★ Favourite' : '☆ Favourite';
    e.target.classList.toggle('secondary', !now); e.target.setAttribute('aria-pressed', String(now));
  });
  $('#markLearned').addEventListener('click', e => {
    const now = !(vocabState[v.id] || {}).learned;
    const patch = { learned:now };
    if (now && !(vocabState[v.id] || {}).xpLearned){ patch.xpLearned = true; awardXP(2, 'Word marked learned'); }
    update(patch); e.target.textContent = now ? 'Learned ✓' : 'Mark learned';
    e.target.setAttribute('aria-pressed', String(now));
    if (now) logActivity('vocabulary', 'Marked learned: ' + v.headword);
  });
  /* Previous / next in the list you came from (or this level by frequency). */
  (async () => {
    let ids = (window.__vocabOrder && window.__vocabOrder.lang === code) ? window.__vocabOrder.ids : null;
    if (!ids || !ids.includes(v.id)){
      const ds = await loadImportedLevel(code, poolLevel);
      ids = ds ? ds.entries.slice().sort((a, b) => rankSortValue(a.rank) - rankSortValue(b.rank)).map(x => x.id) : [];
    }
    const i = ids.indexOf(v.id); const box = document.getElementById('wordPrevNext');
    if (!box || i < 0) return;
    const prev = ids[i - 1], next = ids[i + 1];
    box.innerHTML = `<div class="btn-row" style="justify-content:space-between">
      ${prev ? `<a class="btn secondary small" href="#/vocab/${encodeURIComponent(prev)}">← Previous word</a>` : '<span></span>'}
      <span class="small muted">${(i + 1).toLocaleString()} of ${ids.length.toLocaleString()}</span>
      ${next ? `<a class="btn secondary small" href="#/vocab/${encodeURIComponent(next)}">Next word →</a>` : '<span></span>'}</div>`;
  })();
  $('#markDifficult').addEventListener('click', e => {
    const now = !(vocabState[v.id] || {}).difficult;
    update({ difficult:now }); e.target.textContent = now ? 'Difficult ✓' : 'Mark difficult';
    e.target.setAttribute('aria-pressed', String(now));
  });
  $('#saveNote').addEventListener('click', () => {
    update({ note:$('#wordNote').value });
    $('#noteSaved').textContent = 'Note saved on this device ✓';
  });
}
async function fillCharWords(kind, ch){
  const box = document.getElementById('charWords');
  if (!box) return;
  const code = kind === 'kanji' ? 'ja' : 'zh';
  const pool = await loadWordPool(code, profile.levels[code] || LANGS[code].levels[0]);
  const live = document.getElementById('charWords');
  if (!live) return;
  const others = wordsWithChar(pool.index, ch, null, 12);
  const total = (pool.index.byChar.get(ch) || []).length;
  live.innerHTML = others.length ? `<section class="card" style="margin-top:1rem">
      <h2 style="margin-top:0">Words with ${esc(ch)} <span class="chip">${total.toLocaleString()} in the loaded list · showing ${others.length}</span></h2>
      <p class="small muted">From the ${esc(pool.level)} word list + starter pack. Tap a word to explore it.</p>
      <div class="similar-grid">${others.map(o => wordLinkCardHtml(o, code)).join('')}</div>
    </section>` : '';
}

/* ---------------- Typing practice (#/typing) ----------------
   Modes: type the word / type the sentence / dictation (synthetic speech).
   IME-safe: Enter during composition never submits. EU answers are
   accent-insensitive by default (toggleable); ja accepts the kana reading,
   zh accepts pinyin, as alternative answers. */
const typingSession = { mode:'word', level:null, lang:null, pool:null, examples:[],
  item:null, seedWord:null, score:0, attempted:0, streak:0, bestStreak:0,
  answered:false, firstTry:true, recent:[], accentInsensitive:true,
  showReadingHint:true, showTranslationHint:false, grammarPoints:[] };
function sentenceLengthOk(text, code, level){
  const idx = Math.max(0, levelIndex(code, level));
  if (code === 'ja' || code === 'zh') return text.length <= 14 + idx * 7;
  return text.split(/\s+/).filter(Boolean).length <= 7 + idx * 3;
}
function typingWordItem(v){
  const code = profile.active;
  const answers = [v.headword];
  if (v.reading && v.reading !== v.headword) answers.push(v.reading);
  if (code === 'zh' && v.transcription) answers.push(v.transcription);
  if (v.meta && v.meta.traditional) answers.push(v.meta.traditional);
  return { kind:'word', id:v.id, word:v, target:v.headword, answers,
    en:v.gloss || '', reading:v.reading || '', transcription:v.transcription || '',
    level:v.level || '', pos:v.pos || '' };
}
function typingSentenceItem(ex){
  return { kind:'sentence', id:'ex-' + ex.id, target:ex.target, answers:[ex.target],
    en:ex.en || '', reading:'', transcription:'', level:'', pos:'' };
}
function nextTypingItem(){
  const s = typingSession;
  if (s.seedWord && s.mode === 'word'){
    const item = typingWordItem(s.seedWord);
    s.seedWord = null;
    return item;
  }
  const recent = new Set(s.recent);
  if (s.mode === 'word'){
    const pool = s.pool ? s.pool.entries.filter(v => v.headword && v.gloss &&
      (profile.active === 'ja' || profile.active === 'zh' ? v.headword.length <= 8 : v.headword.length <= 24)) : [];
    const ranked = pool.slice().sort((a, b) =>
      ((a.imported ? 1 : 0) - (b.imported ? 1 : 0)) || rankSortValue(a.rank) - rankSortValue(b.rank)).slice(0, 900);
    const fresh = ranked.filter(v => !recent.has(v.id));
    const pick = (fresh.length ? fresh : ranked)[Math.floor(Math.random() * (fresh.length ? fresh.length : ranked.length))];
    return pick ? typingWordItem(pick) : null;
  }
  const starterSentences = (s.pool ? s.pool.entries : [])
    .filter(v => v.example && v.example.target)
    .map(v => ({ id:'starter-' + v.id, target:v.example.target, en:v.example.en || '' }));
  const all = starterSentences.concat(s.examples);
  const levelOk = all.filter(ex => sentenceLengthOk(ex.target, profile.active, s.level || activeLevel()));
  const source = levelOk.length >= 10 ? levelOk : all;
  const fresh = source.filter(ex => !recent.has('ex-' + ex.id));
  const list = fresh.length ? fresh : source;
  const pick = list[Math.floor(Math.random() * list.length)];
  return pick ? typingSentenceItem(pick) : null;
}
function typingFeedbackHtml(typed, item, correct, viaAlternative){
  const code = profile.active;
  const opts = { accentInsensitive: typingSession.accentInsensitive };
  const typedNorm = normaliseAnswer(typed, code, opts);
  const targetNorm = normaliseAnswer(item.target, code, opts);
  const chars = [...targetNorm].map((ch, i) =>
    `<span class="type-char ${typedNorm[i] === ch ? 'ok' : 'bad'}">${esc(ch)}</span>`).join('');
  return `<div class="typing-feedback ${correct ? 'correct' : 'wrong'}" role="status">
    <p><strong>${correct ? 'Correct ✓' : 'Not quite — compare character by character:'}</strong>
    ${viaAlternative ? '<span class="small muted">(accepted via the reading — now try to remember the written form too)</span>' : ''}</p>
    <p class="type-diff" lang="${code}" aria-label="Correct answer: ${esc(item.target)}">${chars}</p>
    <p><span class="target-text" lang="${code}">${esc(item.target)}</span>
      ${item.reading && item.reading !== item.target ? `<span class="reading" lang="${code}"> ${esc(item.reading)}</span>` : ''}
      ${item.en ? `<span class="muted"> — ${esc(item.en)}</span>` : ''}</p>
    ${item.word ? `<div class="btn-row">
      <a class="btn secondary small" href="#/vocab/${encodeURIComponent(item.word.id)}">Open word page</a>
      <button type="button" class="btn secondary small" id="typingSaveWord">${srs.cards[item.word.id] ? 'In deck ✓' : 'Save to flashcards'}</button>
      ${ttsBtn(item.target, code)}</div>` : ttsBtn(item.target, code, 'sentence')}
  </div>`;
}
async function viewTyping(){
  const query = window.__routeQuery || new URLSearchParams();
  const modeParam = query.get('mode');
  if (['word','sentence','dictation'].includes(modeParam)) typingSession.mode = modeParam;
  if (typingSession.lang !== profile.active){
    typingSession.lang = profile.active;
    typingSession.level = null;
    typingSession.score = 0; typingSession.attempted = 0;
    typingSession.streak = 0; typingSession.bestStreak = 0; typingSession.recent = [];
    typingSession.accentInsensitive = !['ja','zh'].includes(profile.active);
  }
  if (!typingSession.level || normLevel(typingSession.level) !== normLevel(activeLevel()))
    typingSession.level = activeLevel();
  setApp(loadingHtml(activeLang().name + ' typing practice'));
  const [pool, examplesPack, grammar, seedWord] = await Promise.all([
    loadWordPool(profile.active, typingSession.level),
    loadExamples(profile.active),
    mergedGrammar(profile.active),
    query.get('word') ? findVocabById(query.get('word')) : Promise.resolve(null)
  ]);
  typingSession.pool = pool;
  typingSession.examples = examplesPack ? examplesPack.entries : [];
  typingSession.grammarPoints = grammar ? grammar.points : [];
  if (seedWord) typingSession.seedWord = seedWord;
  typingSession.item = nextTypingItem();
  typingSession.answered = false; typingSession.firstTry = true;
  renderTyping();
}
function renderTyping(){
  const s = typingSession;
  const code = profile.active;
  const item = s.item;
  const modeBtn = (mode, label) =>
    `<button type="button" class="btn ${s.mode === mode ? '' : 'secondary'} small" data-typing-mode="${mode}"
      aria-pressed="${s.mode === mode}">${label}</button>`;
  const header = `
    <h1>⌨️ Typing practice — ${esc(activeLang().name)}</h1>
    <p class="muted">Type in ${esc(activeLang().name)} and get instant feedback.
    ${code === 'ja' ? 'Kanji or kana reading both count.' :
      code === 'zh' ? 'Characters or pinyin both count.' :
      'Accents are optional while the toggle below is on.'}
    IME composition is respected — Enter only submits when you are not composing.</p>
    <div class="dataset-line">
      ${levelSelectorHtml({ id:'typingLevel', value:s.level,
          counts:(manifestCache && manifestCache.packs[code]) ? manifestCache.packs[code].levelCounts : {},
          unit:'words', label:'Level' })}
      <span class="chip" role="status">${esc(s.pool ? s.pool.scopeLabel : '')}</span>
      <span class="chip gold">Score ${s.score}/${s.attempted}</span>
      <span class="chip">🔥 streak ${s.streak}${s.bestStreak > s.streak ? ' · best ' + s.bestStreak : ''}</span>
    </div>
    <div class="btn-row" role="group" aria-label="Typing mode">
      ${modeBtn('word', 'Type the word')}${modeBtn('sentence', 'Type the sentence')}${modeBtn('dictation', '🎧 Dictation')}
    </div>`;
  if (!item){
    setApp(header + `<div class="empty">No typing material could be loaded for this level yet.
      Try <a href="#/vocab">vocabulary</a> or another level.</div>`);
    bindTypingChrome();
    return;
  }
  let promptHtml = '';
  if (s.mode === 'word'){
    promptHtml = `<p class="small muted">Type this word in ${esc(activeLang().name)}${item.level ? ' · ' + esc(item.level) : ''}${item.pos ? ' · ' + esc(item.pos) : ''}</p>
      <p class="typing-prompt">${esc(item.en)}</p>
      ${s.showReadingHint && (item.reading || item.transcription)
        ? `<p class="reading" lang="${code}">Hint: ${esc(item.reading || item.transcription)}</p>` : ''}`;
  } else if (s.mode === 'sentence'){
    promptHtml = `<p class="small muted">Type this sentence in ${esc(activeLang().name)}</p>
      <p class="typing-prompt">${esc(item.en || 'Translate the sentence you hear / read')}</p>
      ${grammarChipsHtml(item.target, s.grammarPoints, code)}`;
  } else {
    promptHtml = `<p class="small muted">Listen (synthetic speech), then type what you hear.</p>
      <div class="btn-row">
        <button type="button" class="btn gold" id="dictationPlay">▶ Play (synthetic speech)</button>
        <button type="button" class="btn secondary" id="dictationSlow">🐢 Slow replay</button>
      </div>
      ${s.showTranslationHint && item.en ? `<p class="muted">Meaning: ${esc(item.en)}</p>` : ''}`;
  }
  setApp(header + `
    <section class="card typing-card">
      ${promptHtml}
      <form id="typingForm" autocomplete="off">
        <label class="field"><span>Your answer</span>
          <input type="text" id="typingInput" lang="${code}" autocomplete="off" autocapitalize="off"
            spellcheck="false" placeholder="${code === 'ja' ? 'ここに入力…' : code === 'zh' ? '在这里输入…' : 'Type here…'}"
            aria-describedby="typingFeedback"></label>
        <div class="btn-row">
          <button type="submit" class="btn gold" id="typingCheck">Check</button>
          <button type="button" class="btn secondary" id="typingReveal">Reveal answer</button>
          <button type="button" class="btn secondary" id="typingSkip">Skip</button>
        </div>
      </form>
      <div class="typing-toggles">
        ${code !== 'ja' && code !== 'zh' ? `<label><input type="checkbox" id="accentToggle" ${s.accentInsensitive ? 'checked' : ''}>
          Accent-insensitive (é = e)</label>` : ''}
        ${s.mode === 'word' ? `<label><input type="checkbox" id="readingHintToggle" ${s.showReadingHint ? 'checked' : ''}>
          Show reading hint</label>` : ''}
        ${s.mode === 'dictation' ? `<label><input type="checkbox" id="translationHintToggle" ${s.showTranslationHint ? 'checked' : ''}>
          Show meaning hint</label>` : ''}
      </div>
      <div id="typingFeedback" aria-live="polite"></div>
      <div id="typingPopover" aria-live="polite"></div>
    </section>
    <p class="small muted">Correct answers earn XP (word +5, sentence/dictation +8, streak bonus every 5).
      Words come from your level list; sentences from Tatoeba + the starter pack, length-filtered for ${esc(s.level)}.</p>
  `);
  bindTypingChrome();
  const input = document.getElementById('typingInput');
  if (input) input.focus();
  if (s.mode === 'dictation'){
    const play = document.getElementById('dictationPlay');
    const slow = document.getElementById('dictationSlow');
    if (play) play.addEventListener('click', () => speak(item.target, code));
    if (slow) slow.addEventListener('click', () => speak(item.target, code, 0.6));
  }
  let composing = false;
  if (input){
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (composing || e.isComposing)) e.preventDefault();
    });
  }
  const finishItem = (correct, typed, revealed) => {
    const feedback = document.getElementById('typingFeedback');
    const viaAlternative = correct &&
      normaliseAnswer(typed, code, { accentInsensitive:s.accentInsensitive }) !==
      normaliseAnswer(item.target, code, { accentInsensitive:s.accentInsensitive });
    if (feedback) feedback.innerHTML = typingFeedbackHtml(typed || '', item, correct, viaAlternative) +
      `<div class="btn-row"><button type="button" class="btn gold" id="typingNext">Next →</button></div>`;
    const saveBtn = document.getElementById('typingSaveWord');
    if (saveBtn && item.word) saveBtn.addEventListener('click', () => {
      saveWordToDeck(item.word); saveBtn.textContent = 'Saved ✓';
    });
    const next = document.getElementById('typingNext');
    if (next){
      next.focus();
      next.addEventListener('click', () => {
        s.recent.push(item.id); if (s.recent.length > 30) s.recent.shift();
        s.item = nextTypingItem(); s.answered = false; s.firstTry = true;
        renderTyping();
      });
    }
    if (revealed && feedback)
      feedback.insertAdjacentHTML('afterbegin', '<p class="small muted">Answer revealed — no XP this time, but seeing it counts as study.</p>');
  };
  const form = document.getElementById('typingForm');
  if (form) form.addEventListener('submit', e => {
    e.preventDefault();
    if (composing || s.answered) return;
    const typed = input.value;
    if (!typed.trim()) return;
    const correct = answerMatches(typed, item.answers, code, { accentInsensitive:s.accentInsensitive });
    if (s.firstTry){
      s.attempted++;
      if (correct){
        s.score++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak);
        awardXP(s.mode === 'word' ? 5 : 8, 'Typing correct');
        if (s.streak > 0 && s.streak % 5 === 0) awardXP(5, s.streak + '-answer typing streak');
        noteChallengeProgress('typing', 1);
        logActivity('typing', 'Typed correctly: ' + item.target);
      } else {
        s.streak = 0;
        recordMistake('typing', s.mode, item.en || item.target, typed, item.target);
      }
    }
    if (correct || !s.firstTry){
      s.answered = true;
      finishItem(correct, typed, false);
    } else {
      /* First miss: show the comparison, allow one retry for learning. */
      s.firstTry = false;
      const feedback = document.getElementById('typingFeedback');
      if (feedback) feedback.innerHTML = typingFeedbackHtml(typed, item, false, false) +
        '<p class="small muted">Try once more, or press Next in the feedback after revealing.</p>' +
        '<div class="btn-row"><button type="button" class="btn secondary" id="typingGiveUp">Show me &amp; move on</button></div>';
      const saveBtn = document.getElementById('typingSaveWord');
      if (saveBtn && item.word) saveBtn.addEventListener('click', () => {
        saveWordToDeck(item.word); saveBtn.textContent = 'Saved ✓';
      });
      const giveUp = document.getElementById('typingGiveUp');
      if (giveUp) giveUp.addEventListener('click', () => { s.answered = true; finishItem(false, typed, true); });
      if (input){ input.select(); input.focus(); }
    }
  });
  const reveal = document.getElementById('typingReveal');
  if (reveal) reveal.addEventListener('click', () => {
    if (s.answered) return;
    if (s.firstTry){ s.attempted++; s.streak = 0; }
    s.answered = true;
    finishItem(false, input ? input.value : '', true);
  });
  const skip = document.getElementById('typingSkip');
  if (skip) skip.addEventListener('click', () => {
    s.recent.push(item.id);
    s.item = nextTypingItem(); s.answered = false; s.firstTry = true;
    renderTyping();
  });
}
function bindTypingChrome(){
  $$('[data-typing-mode]').forEach(b => b.addEventListener('click', () => {
    typingSession.mode = b.getAttribute('data-typing-mode');
    typingSession.item = nextTypingItem();
    typingSession.answered = false; typingSession.firstTry = true;
    renderTyping();
  }));
  bindLevelSelector(document.getElementById('typingLevel'), async v => {
    typingSession.level = v;
    setApp(loadingHtml(v + ' typing practice'));
    typingSession.pool = await loadWordPool(profile.active, v);
    const examplesPack = await loadExamples(profile.active);
    typingSession.examples = examplesPack ? examplesPack.entries : [];
    typingSession.item = nextTypingItem();
    typingSession.answered = false; typingSession.firstTry = true;
    renderTyping();
  });
  const accent = document.getElementById('accentToggle');
  if (accent) accent.addEventListener('change', () => { typingSession.accentInsensitive = accent.checked; });
  const readingHint = document.getElementById('readingHintToggle');
  if (readingHint) readingHint.addEventListener('change', () => {
    typingSession.showReadingHint = readingHint.checked; renderTyping();
  });
  const translationHint = document.getElementById('translationHintToggle');
  if (translationHint) translationHint.addEventListener('change', () => {
    typingSession.showTranslationHint = translationHint.checked; renderTyping();
  });
}

/* ---------------- Chat practice (#/chat): scripted practice partner ----------------
   CLEARLY a rule-based practice bot, not AI: hand-authored topic scripts per
   language (original templates), suggested reply chips, free typing checked
   with simple keyword/structure patterns, gentle correction hints. Topic
   vocabulary is pulled from the loaded level word list and grammar focus
   points from the grammar pack, so the chat is built from the same data as
   the rest of the app. Real AI conversation = tutor prompt builder handoff. */
const CHAT_TOPICS = [
  { id:'greetings', title:'Greetings & introductions', icon:'👋', gloss:['hello','name','meet','live','country'] },
  { id:'shopping',  title:'Shopping',                 icon:'🛒', gloss:['buy','shop','price','money','bag','pay'] },
  { id:'travel',    title:'Travel',                   icon:'🧳', gloss:['travel','train','station','hotel','ticket','trip'] },
  { id:'food',      title:'Food & drink',             icon:'🍜', gloss:['eat','food','drink','water','tea','delicious','restaurant'] },
  { id:'hobbies',   title:'Hobbies & free time',      icon:'🎵', gloss:['music','movie','film','sport','book','play','like'] },
  { id:'family',    title:'Family',                   icon:'🏠', gloss:['family','mother','father','sister','brother','home'] },
  { id:'work',      title:'Work & study',             icon:'💼', gloss:['work','job','office','study','school','busy'] },
  { id:'weather',   title:'Weather',                  icon:'🌦️', gloss:['weather','rain','sun','hot','cold','tomorrow'] }
];
/* Turn format: [bot, english, [chips], [[expected alternatives]...], hint] */
const CHAT_SCRIPTS = {
ja: {
  greetings:{ grammar:'は', turns:[
    ['こんにちは！お名前は何ですか。','Hello! What is your name?',['私はサチンです。','私の名前はサチンです。','はじめまして、サチンです。'],[['私は','私の名前は','はじめまして']],'Start with 私は…です (I am …).'],
    ['どこから来ましたか。','Where are you from?',['インドから来ました。','日本に住んでいます。','東京から来ました。'],[['から来ました','に住んでいます']],'Use …から来ました (I came from …).'],
    ['今、どこに住んでいますか。','Where do you live now?',['日本に住んでいます。','静岡に住んでいます。','インドに住んでいます。'],[['に住んでいます','に住んでる']],'Use place + に住んでいます.'],
    ['日本語を勉強していますか。','Are you studying Japanese?',['はい、毎日勉強しています。','はい、少し話せます。','まだ初心者です。'],[['勉強しています','話せます','初心者']],'勉強しています = I am studying.']]},
  shopping:{ grammar:'を', turns:[
    ['いらっしゃいませ。何を探していますか。','Welcome. What are you looking for?',['りんごを探しています。','パンをください。','水はありますか。'],[['を探しています','をください','はありますか']],'…をください = please give me …'],
    ['いくつ必要ですか。','How many do you need?',['2つください。','1つで大丈夫です。','3つお願いします。'],[['つください','つで大丈夫','つお願いします']],'Count small things with つ: 1つ、2つ、3つ.'],
    ['袋は要りますか。','Do you need a bag?',['はい、お願いします。','いいえ、大丈夫です。','袋をください。'],[['お願いします','大丈夫です','をください']],'大丈夫です politely means “I am fine / no thanks”.'],
    ['全部で500円です。','That is 500 yen in total.',['カードで払えますか。','現金で払います。','ありがとうございます。'],[['払えますか','払います','ありがとう']],'カードで払えますか = Can I pay by card?']]},
  travel:{ grammar:'へ', turns:[
    ['どこへ行きたいですか。','Where do you want to go?',['駅へ行きたいです。','東京へ行きます。','海へ行きたいです。'],[['へ行きたい','へ行きます']],'Place + へ行きたいです = I want to go to …'],
    ['電車とバス、どちらがいいですか。','Train or bus — which is better?',['電車がいいです。','バスの方が安いです。','歩いて行きます。'],[['がいいです','方が安い','歩いて']],'…の方が安い = … is cheaper.'],
    ['何時に出発しますか。','What time do you leave?',['9時に出発します。','明日の朝、出発します。','もうすぐ出発します。'],[['時に出発','出発します']],'Time + に出発します.'],
    ['ホテルは予約しましたか。','Have you booked a hotel?',['はい、予約しました。','まだ予約していません。','駅の近くのホテルです。'],[['予約しました','予約していません','ホテルです']],'まだ…ていません = not yet …']]},
  food:{ grammar:'たい', turns:[
    ['何を食べたいですか。','What do you want to eat?',['寿司を食べたいです。','ラーメンが食べたいです。','サラダをください。'],[['を食べたい','が食べたい','をください']],'Verb stem + たいです = I want to …'],
    ['辛いものは大丈夫ですか。','Are you okay with spicy food?',['はい、大丈夫です。','少し辛いのは大丈夫です。','辛いのは苦手です。'],[['大丈夫','苦手']],'苦手です = I am not good with / I dislike it.'],
    ['飲み物は何にしますか。','What would you like to drink?',['お茶にします。','水をください。','コーヒーをお願いします。'],[['にします','をください','をお願いします']],'…にします = I will go with …'],
    ['味はどうですか。','How does it taste?',['とても美味しいです。','少し塩辛いです。','ちょうどいい味です。'],[['美味しい','塩辛い','ちょうどいい']],'美味しいです = it is delicious.']]},
  hobbies:{ grammar:'好き', turns:[
    ['趣味は何ですか。','What is your hobby?',['音楽を聞くことです。','映画を見ることです。','スポーツが好きです。'],[['ことです','が好きです']],'Verb dictionary form + ことです names an activity.'],
    ['週末は何をしますか。','What do you do on weekends?',['家で休みます。','友達と遊びます。','山へ行きます。'],[['休みます','遊びます','へ行きます']],'Person + と = together with …'],
    ['どんな音楽が好きですか。','What kind of music do you like?',['ポップスが好きです。','クラシックをよく聞きます。','日本の歌が好きです。'],[['が好きです','よく聞きます']],'Noun + が好きです = I like …'],
    ['一緒に映画を見ませんか。','Shall we watch a film together?',['いいですね。行きましょう。','すみません、今日は忙しいです。','何の映画ですか。'],[['行きましょう','忙しい','何の映画']],'…ませんか is a friendly invitation.']]},
  family:{ grammar:'がいます', turns:[
    ['家族は何人ですか。','How many people are in your family?',['4人家族です。','両親と妹がいます。','一人暮らしです。'],[['人家族','がいます','一人暮らし']],'…人家族です = a family of … people.'],
    ['お母さんは何をしていますか。','What does your mother do?',['先生をしています。','家にいます。','会社で働いています。'],[['をしています','にいます','で働いています']],'Job + をしています = works as …'],
    ['家族とよく話しますか。','Do you talk with your family often?',['はい、毎日電話します。','週末に話します。','あまり話しません。'],[['電話します','に話します','話しません']],'あまり + negative = not very often.'],
    ['家族はどこに住んでいますか。','Where does your family live?',['インドに住んでいます。','近くに住んでいます。','田舎に住んでいます。'],[['に住んでいます']],'Place + に住んでいます.']]},
  work:{ grammar:'仕事', turns:[
    ['仕事は何ですか。','What is your job?',['エンジニアです。','会社員です。','学生です。'],[['エンジニア','会社員','学生','先生']],'Job + です is enough: エンジニアです.'],
    ['仕事は忙しいですか。','Is work busy?',['はい、とても忙しいです。','少し忙しいです。','今日は暇です。'],[['忙しい','暇です']],'忙しい = busy; 暇 = free / not busy.'],
    ['何時から何時まで働きますか。','From what time to what time do you work?',['9時から6時まで働きます。','朝早く働きます。','夜に働きます。'],[['まで働きます','働きます']],'…から…まで = from … to …'],
    ['仕事は楽しいですか。','Is your work enjoyable?',['はい、楽しいです。','大変ですが、面白いです。','もっと勉強したいです。'],[['楽しい','面白い','勉強したい']],'大変ですが = it is tough, but …']]},
  weather:{ grammar:'天気', turns:[
    ['今日の天気はどうですか。','How is the weather today?',['晴れています。','雨が降っています。','曇っています。'],[['晴れ','雨が降って','曇って']],'雨が降っています = it is raining.'],
    ['暑いですか、寒いですか。','Is it hot or cold?',['少し暑いです。','とても寒いです。','ちょうどいいです。'],[['暑い','寒い','ちょうどいい']],'暑い = hot (weather); 熱い = hot (thing).'],
    ['明日は雨だと思いますか。','Do you think it will rain tomorrow?',['はい、雨だと思います。','いいえ、晴れると思います。','分かりません。'],[['と思います','分かりません']],'Plain form + と思います = I think …'],
    ['雨の日は何をしますか。','What do you do on rainy days?',['家で本を読みます。','映画を見ます。','傘を持って出かけます。'],[['読みます','見ます','出かけます']],'家で = at home (place of action).']]}
},
zh: {
  greetings:{ grammar:'是', turns:[
    ['你好！你叫什么名字？','Hello! What is your name?',['我叫萨钦。','我是萨钦。','你好，我叫萨钦。'],[['我叫','我是']],'我叫… = My name is …'],
    ['你是哪国人？','Which country are you from?',['我是印度人。','我来自印度。','我住在日本。'],[['印度人','来自','住在']],'我来自… = I come from …'],
    ['你现在住在哪里？','Where do you live now?',['我住在日本。','我住在静冈。','我住在印度。'],[['住在']],'我住在 + place.'],
    ['你在学中文吗？','Are you learning Chinese?',['是的，我每天学中文。','我会说一点中文。','我是初学者。'],[['学中文','会说','初学者']],'会说一点 = can speak a little.']]},
  shopping:{ grammar:'要', turns:[
    ['你好，你想买什么？','Hello, what would you like to buy?',['我想买苹果。','请给我面包。','有水吗？'],[['想买','请给我','有水吗']],'我想买… = I want to buy …'],
    ['你要几个？','How many do you want?',['我要两个。','一个就够了。','请给我三个。'],[['两个','一个','三个']],'Use 个 as the general measure word.'],
    ['这个多少钱？','How much is this?',['太贵了，便宜一点吧。','好的，我买了。','一共多少钱？'],[['太贵','便宜','多少钱','我买了']],'太贵了 = too expensive; 便宜一点 = a bit cheaper.'],
    ['你用现金还是刷卡？','Cash or card?',['我刷卡。','我用现金。','可以用手机支付吗？'],[['刷卡','现金','手机支付']],'刷卡 = pay by card.']]},
  travel:{ grammar:'去', turns:[
    ['你想去哪里？','Where do you want to go?',['我想去车站。','我去东京。','我想去海边。'],[['想去','我去']],'我想去 + place.'],
    ['你坐火车还是坐公共汽车？','Train or bus?',['我坐火车。','公共汽车比较便宜。','我走路去。'],[['坐火车','公共汽车','走路']],'比较便宜 = comparatively cheap.'],
    ['你几点出发？','What time do you leave?',['我九点出发。','我明天早上出发。','我马上出发。'],[['点出发','出发']],'Time + 出发.'],
    ['你订酒店了吗？','Have you booked a hotel?',['订了。','还没订。','酒店在车站附近。'],[['订了','还没','附近']],'还没… = not yet …']]},
  food:{ grammar:'想吃', turns:[
    ['你想吃什么？','What do you want to eat?',['我想吃寿司。','我想吃拉面。','请给我沙拉。'],[['想吃','请给我']],'我想吃… = I want to eat …'],
    ['你能吃辣吗？','Can you eat spicy food?',['能，我喜欢辣的。','一点辣可以。','我不能吃辣。'],[['能','可以','不能吃辣']],'一点辣可以 = a little spice is fine.'],
    ['你喝什么？','What would you like to drink?',['我喝茶。','请给我水。','我要咖啡。'],[['喝茶','给我水','要咖啡']],'我要… = I want …'],
    ['味道怎么样？','How does it taste?',['非常好吃。','有点咸。','味道正好。'],[['好吃','有点咸','正好']],'好吃 = delicious (food).']]},
  hobbies:{ grammar:'喜欢', turns:[
    ['你的爱好是什么？','What is your hobby?',['我喜欢听音乐。','我喜欢看电影。','我喜欢运动。'],[['喜欢']],'我喜欢 + verb/noun.'],
    ['周末你做什么？','What do you do on weekends?',['我在家休息。','我和朋友玩。','我去爬山。'],[['休息','和朋友','爬山']],'和朋友 = with friends.'],
    ['你喜欢什么音乐？','What music do you like?',['我喜欢流行音乐。','我经常听古典音乐。','我喜欢日本歌。'],[['喜欢','经常听']],'经常 = often.'],
    ['我们一起看电影，好吗？','Shall we watch a film together?',['好啊，我们去吧。','对不起，今天我很忙。','什么电影？'],[['好啊','很忙','什么电影']],'…好吗？ asks “is that okay?”']]},
  family:{ grammar:'有', turns:[
    ['你家有几口人？','How many people are in your family?',['我家有四口人。','我有父母和妹妹。','我一个人住。'],[['口人','有父母','一个人住']],'口 is the measure word for family members.'],
    ['你妈妈做什么工作？','What does your mother do?',['她是老师。','她在家。','她在公司工作。'],[['是老师','在家','工作']],'她是 + job.'],
    ['你经常和家人聊天吗？','Do you often chat with your family?',['是的，我每天打电话。','我周末和他们聊天。','不太经常。'],[['打电话','聊天','不太经常']],'不太经常 = not very often.'],
    ['你的家人住在哪里？','Where does your family live?',['他们住在印度。','他们住在附近。','他们住在乡下。'],[['住在']],'他们住在 + place.']]},
  work:{ grammar:'工作', turns:[
    ['你做什么工作？','What is your job?',['我是工程师。','我在公司工作。','我是学生。'],[['工程师','工作','学生','老师']],'我是 + job.'],
    ['工作忙吗？','Is work busy?',['很忙。','有点忙。','今天不忙。'],[['很忙','有点忙','不忙']],'有点忙 = a little busy.'],
    ['你几点上班，几点下班？','When do you start and finish work?',['我九点上班，六点下班。','我早上很早工作。','我晚上工作。'],[['上班','下班','工作']],'上班 = start work; 下班 = finish work.'],
    ['你喜欢你的工作吗？','Do you like your job?',['喜欢，很有意思。','有点累，但是有意思。','我想学更多。'],[['喜欢','有意思','学更多']],'有意思 = interesting.']]},
  weather:{ grammar:'天气', turns:[
    ['今天天气怎么样？','How is the weather today?',['今天晴天。','今天下雨。','今天多云。'],[['晴天','下雨','多云']],'下雨 = it rains / raining.'],
    ['热还是冷？','Hot or cold?',['有点热。','很冷。','不冷不热，正好。'],[['有点热','很冷','正好']],'不冷不热 = neither cold nor hot.'],
    ['你觉得明天会下雨吗？','Do you think it will rain tomorrow?',['我觉得会下雨。','我觉得不会。','我不知道。'],[['觉得会','觉得不会','不知道']],'我觉得… = I think …'],
    ['下雨天你做什么？','What do you do on rainy days?',['我在家看书。','我看电影。','我带伞出门。'],[['看书','看电影','带伞']],'带伞 = take an umbrella.']]}
},
de: {
  greetings:{ grammar:'heißen', turns:[
    ['Hallo! Wie heißt du?','Hello! What is your name?',['Ich heiße Sachin.','Mein Name ist Sachin.','Hallo, ich bin Sachin.'],[['ich heiße','mein name ist','ich bin']],'Ich heiße … = My name is …'],
    ['Woher kommst du?','Where are you from?',['Ich komme aus Indien.','Ich wohne in Japan.','Ich komme aus Tokio.'],[['ich komme aus','ich wohne in']],'Ich komme aus + country/city.'],
    ['Wo wohnst du jetzt?','Where do you live now?',['Ich wohne in Japan.','Ich wohne in Shizuoka.','Ich wohne in Indien.'],[['ich wohne in']],'Ich wohne in + place.'],
    ['Lernst du Deutsch?','Are you learning German?',['Ja, ich lerne jeden Tag Deutsch.','Ja, ich spreche ein bisschen Deutsch.','Ich bin Anfänger.'],[['ich lerne','ich spreche','anfänger']],'ein bisschen = a little.']]},
  shopping:{ grammar:'möchten', turns:[
    ['Guten Tag! Was suchen Sie?','Hello! What are you looking for?',['Ich suche Äpfel.','Ich möchte Brot, bitte.','Haben Sie Wasser?'],[['ich suche','ich möchte','haben sie']],'Ich möchte … = I would like …'],
    ['Wie viele brauchen Sie?','How many do you need?',['Zwei, bitte.','Eins reicht, danke.','Drei, bitte.'],[['zwei','eins','drei']],'Numbers: eins, zwei, drei.'],
    ['Brauchen Sie eine Tüte?','Do you need a bag?',['Ja, bitte.','Nein, danke.','Eine Tüte, bitte.'],[['ja','nein','tüte']],'Nein, danke = No, thank you.'],
    ['Das macht fünf Euro.','That is five euros.',['Kann ich mit Karte zahlen?','Ich zahle bar.','Vielen Dank!'],[['mit karte','ich zahle bar','vielen dank']],'mit Karte zahlen = pay by card.']]},
  travel:{ grammar:'fahren', turns:[
    ['Wohin möchtest du fahren?','Where do you want to travel?',['Ich möchte zum Bahnhof fahren.','Ich fahre nach Tokio.','Ich möchte ans Meer fahren.'],[['ich möchte','ich fahre nach','fahren']],'nach + city; zum Bahnhof = to the station.'],
    ['Zug oder Bus — was ist besser?','Train or bus — which is better?',['Der Zug ist besser.','Der Bus ist billiger.','Ich gehe zu Fuß.'],[['der zug','der bus','zu fuß']],'billiger = cheaper.'],
    ['Wann fährst du ab?','When do you leave?',['Ich fahre um neun Uhr ab.','Ich fahre morgen früh ab.','Ich fahre gleich ab.'],[['ich fahre','uhr ab','morgen']],'um neun Uhr = at nine o’clock.'],
    ['Hast du ein Hotel gebucht?','Have you booked a hotel?',['Ja, ich habe ein Hotel gebucht.','Nein, noch nicht.','Das Hotel ist nahe am Bahnhof.'],[['gebucht','noch nicht','nahe']],'noch nicht = not yet.']]},
  food:{ grammar:'essen', turns:[
    ['Was möchtest du essen?','What would you like to eat?',['Ich möchte Sushi essen.','Ich möchte Ramen, bitte.','Einen Salat, bitte.'],[['ich möchte','bitte']],'Ich möchte … essen.'],
    ['Magst du scharfes Essen?','Do you like spicy food?',['Ja, ich mag scharfes Essen.','Ein bisschen scharf ist okay.','Nein, scharf mag ich nicht.'],[['ich mag','scharf','okay']],'Ich mag … = I like …'],
    ['Was möchtest du trinken?','What would you like to drink?',['Ich möchte Tee.','Wasser, bitte.','Einen Kaffee, bitte.'],[['tee','wasser','kaffee']],'Einen Kaffee, bitte = A coffee, please.'],
    ['Wie schmeckt es?','How does it taste?',['Es schmeckt sehr gut.','Es ist ein bisschen salzig.','Es schmeckt genau richtig.'],[['schmeckt','salzig','richtig']],'Es schmeckt gut = It tastes good.']]},
  hobbies:{ grammar:'gern', turns:[
    ['Was ist dein Hobby?','What is your hobby?',['Ich höre gern Musik.','Ich sehe gern Filme.','Ich mache gern Sport.'],[['gern']],'Verb + gern = like doing …'],
    ['Was machst du am Wochenende?','What do you do on weekends?',['Ich ruhe mich zu Hause aus.','Ich treffe Freunde.','Ich gehe in die Berge.'],[['zu hause','freunde','berge']],'am Wochenende = on the weekend.'],
    ['Welche Musik magst du?','What music do you like?',['Ich mag Popmusik.','Ich höre oft klassische Musik.','Ich mag japanische Lieder.'],[['ich mag','ich höre']],'Ich mag … = I like …'],
    ['Möchtest du mit mir einen Film sehen?','Would you like to watch a film with me?',['Ja, gern! Gehen wir.','Tut mir leid, heute bin ich beschäftigt.','Welcher Film?'],[['gern','beschäftigt','welcher film']],'Tut mir leid = I am sorry.']]},
  family:{ grammar:'Familie', turns:[
    ['Wie viele Personen sind in deiner Familie?','How many people are in your family?',['Wir sind vier Personen.','Ich habe Eltern und eine Schwester.','Ich wohne allein.'],[['vier','eltern','allein']],'Wir sind vier = There are four of us.'],
    ['Was macht deine Mutter beruflich?','What does your mother do for work?',['Sie ist Lehrerin.','Sie ist zu Hause.','Sie arbeitet in einer Firma.'],[['sie ist','zu hause','arbeitet']],'Sie ist + job (no article).'],
    ['Sprichst du oft mit deiner Familie?','Do you often talk with your family?',['Ja, ich telefoniere jeden Tag.','Am Wochenende spreche ich mit ihnen.','Nicht so oft.'],[['telefoniere','spreche','nicht so oft']],'jeden Tag = every day.'],
    ['Wo wohnt deine Familie?','Where does your family live?',['Sie wohnt in Indien.','Sie wohnt in der Nähe.','Sie wohnt auf dem Land.'],[['wohnt in','in der nähe','auf dem land']],'in der Nähe = nearby.']]},
  work:{ grammar:'Arbeit', turns:[
    ['Was ist dein Beruf?','What is your job?',['Ich bin Ingenieur.','Ich arbeite in einer Firma.','Ich bin Student.'],[['ich bin','ich arbeite']],'Ich bin + job.'],
    ['Ist die Arbeit stressig?','Is work stressful?',['Ja, sehr stressig.','Ein bisschen stressig.','Heute ist es ruhig.'],[['stressig','ruhig']],'Ein bisschen = a little.'],
    ['Von wann bis wann arbeitest du?','From when to when do you work?',['Ich arbeite von neun bis sechs.','Ich arbeite früh am Morgen.','Ich arbeite abends.'],[['ich arbeite']],'von … bis … = from … to …'],
    ['Magst du deine Arbeit?','Do you like your job?',['Ja, sie macht Spaß.','Sie ist anstrengend, aber interessant.','Ich möchte mehr lernen.'],[['spass','interessant','mehr lernen']],'Spaß machen = to be fun.']]},
  weather:{ grammar:'Wetter', turns:[
    ['Wie ist das Wetter heute?','How is the weather today?',['Es ist sonnig.','Es regnet.','Es ist bewölkt.'],[['sonnig','es regnet','bewölkt']],'Es regnet = It is raining.'],
    ['Ist es heiß oder kalt?','Is it hot or cold?',['Es ist ein bisschen heiß.','Es ist sehr kalt.','Es ist genau richtig.'],[['heiss','kalt','richtig']],'heiß = hot; kalt = cold.'],
    ['Glaubst du, morgen regnet es?','Do you think it will rain tomorrow?',['Ja, ich glaube, es regnet.','Nein, ich glaube, es wird sonnig.','Ich weiß es nicht.'],[['ich glaube','ich weiss']],'Ich glaube … = I think …'],
    ['Was machst du an Regentagen?','What do you do on rainy days?',['Ich lese zu Hause ein Buch.','Ich sehe einen Film.','Ich nehme einen Regenschirm mit.'],[['ich lese','ich sehe','regenschirm']],'zu Hause = at home.']]}
},
es: {
  greetings:{ grammar:'llamarse', turns:[
    ['¡Hola! ¿Cómo te llamas?','Hello! What is your name?',['Me llamo Sachin.','Soy Sachin.','Hola, me llamo Sachin.'],[['me llamo','soy']],'Me llamo … = My name is …'],
    ['¿De dónde eres?','Where are you from?',['Soy de la India.','Vivo en Japón.','Soy de Tokio.'],[['soy de','vivo en']],'Soy de + place.'],
    ['¿Dónde vives ahora?','Where do you live now?',['Vivo en Japón.','Vivo en Shizuoka.','Vivo en la India.'],[['vivo en']],'Vivo en + place.'],
    ['¿Estudias español?','Are you studying Spanish?',['Sí, estudio español cada día.','Sí, hablo un poco de español.','Soy principiante.'],[['estudio','hablo un poco','principiante']],'un poco = a little.']]},
  shopping:{ grammar:'querer', turns:[
    ['¡Buenas! ¿Qué buscas?','Hello! What are you looking for?',['Busco manzanas.','Quiero pan, por favor.','¿Tienen agua?'],[['busco','quiero','tienen']],'Quiero … = I want …'],
    ['¿Cuántos necesitas?','How many do you need?',['Dos, por favor.','Uno es suficiente, gracias.','Tres, por favor.'],[['dos','uno','tres']],'Numbers: uno, dos, tres.'],
    ['¿Necesitas una bolsa?','Do you need a bag?',['Sí, por favor.','No, gracias.','Una bolsa, por favor.'],[['sí','no','bolsa']],'No, gracias = No, thank you.'],
    ['Son cinco euros.','That is five euros.',['¿Puedo pagar con tarjeta?','Pago en efectivo.','¡Muchas gracias!'],[['con tarjeta','en efectivo','muchas gracias']],'pagar con tarjeta = pay by card.']]},
  travel:{ grammar:'ir', turns:[
    ['¿Adónde quieres viajar?','Where do you want to travel?',['Quiero ir a la estación.','Viajo a Tokio.','Quiero ir al mar.'],[['quiero ir','viajo a']],'Quiero ir a + place.'],
    ['¿Tren o autobús? ¿Qué es mejor?','Train or bus? Which is better?',['El tren es mejor.','El autobús es más barato.','Voy a pie.'],[['el tren','el autobús','a pie']],'más barato = cheaper.'],
    ['¿A qué hora sales?','What time do you leave?',['Salgo a las nueve.','Salgo mañana por la mañana.','Salgo ahora mismo.'],[['salgo']],'a las nueve = at nine.'],
    ['¿Has reservado un hotel?','Have you booked a hotel?',['Sí, he reservado un hotel.','No, todavía no.','El hotel está cerca de la estación.'],[['reservado','todavía no','cerca']],'todavía no = not yet.']]},
  food:{ grammar:'comer', turns:[
    ['¿Qué quieres comer?','What do you want to eat?',['Quiero comer sushi.','Quiero ramen, por favor.','Una ensalada, por favor.'],[['quiero','por favor']],'Quiero comer …'],
    ['¿Te gusta la comida picante?','Do you like spicy food?',['Sí, me gusta la comida picante.','Un poco picante está bien.','No, no me gusta lo picante.'],[['me gusta','picante','está bien']],'Me gusta … = I like …'],
    ['¿Qué quieres beber?','What do you want to drink?',['Quiero té.','Agua, por favor.','Un café, por favor.'],[['té','agua','café']],'Un café, por favor = A coffee, please.'],
    ['¿Cómo está la comida?','How is the food?',['Está muy rica.','Está un poco salada.','Está perfecta.'],[['rica','salada','perfecta']],'Está rica = It is delicious.']]},
  hobbies:{ grammar:'gustar', turns:[
    ['¿Cuál es tu afición?','What is your hobby?',['Me gusta escuchar música.','Me gusta ver películas.','Me gusta hacer deporte.'],[['me gusta']],'Me gusta + infinitive.'],
    ['¿Qué haces el fin de semana?','What do you do on weekends?',['Descanso en casa.','Quedo con amigos.','Voy a la montaña.'],[['en casa','con amigos','montaña']],'el fin de semana = the weekend.'],
    ['¿Qué música te gusta?','What music do you like?',['Me gusta la música pop.','Escucho música clásica a menudo.','Me gustan las canciones japonesas.'],[['me gusta','me gustan','escucho']],'Me gustan for plural things.'],
    ['¿Quieres ver una película conmigo?','Do you want to watch a film with me?',['¡Sí, vamos!','Lo siento, hoy estoy ocupado.','¿Qué película?'],[['vamos','ocupado','qué película']],'Lo siento = I am sorry.']]},
  family:{ grammar:'familia', turns:[
    ['¿Cuántas personas hay en tu familia?','How many people are in your family?',['Somos cuatro.','Tengo padres y una hermana.','Vivo solo.'],[['somos cuatro','tengo','vivo solo']],'Somos cuatro = There are four of us.'],
    ['¿A qué se dedica tu madre?','What does your mother do?',['Es profesora.','Está en casa.','Trabaja en una empresa.'],[['es profesora','en casa','trabaja']],'Es + job.'],
    ['¿Hablas mucho con tu familia?','Do you talk much with your family?',['Sí, llamo cada día.','Hablo con ellos el fin de semana.','No muy a menudo.'],[['llamo','hablo','no muy a menudo']],'cada día = every day.'],
    ['¿Dónde vive tu familia?','Where does your family live?',['Vive en la India.','Vive cerca.','Vive en el campo.'],[['vive en','vive cerca','en el campo']],'en el campo = in the countryside.']]},
  work:{ grammar:'trabajo', turns:[
    ['¿Cuál es tu trabajo?','What is your job?',['Soy ingeniero.','Trabajo en una empresa.','Soy estudiante.'],[['soy','trabajo en']],'Soy + job.'],
    ['¿El trabajo es estresante?','Is work stressful?',['Sí, muy estresante.','Un poco estresante.','Hoy está tranquilo.'],[['estresante','tranquilo']],'Un poco = a little.'],
    ['¿De qué hora a qué hora trabajas?','From what time to what time do you work?',['Trabajo de nueve a seis.','Trabajo temprano por la mañana.','Trabajo por la noche.'],[['trabajo']],'de … a … = from … to …'],
    ['¿Te gusta tu trabajo?','Do you like your job?',['Sí, es divertido.','Es duro, pero interesante.','Quiero aprender más.'],[['divertido','interesante','aprender más']],'Es divertido = It is fun.']]},
  weather:{ grammar:'tiempo', turns:[
    ['¿Qué tiempo hace hoy?','How is the weather today?',['Hace sol.','Está lloviendo.','Está nublado.'],[['hace sol','lloviendo','nublado']],'Hace sol = It is sunny.'],
    ['¿Hace calor o frío?','Is it hot or cold?',['Hace un poco de calor.','Hace mucho frío.','Está perfecto.'],[['calor','frío','perfecto']],'Hace calor/frío = It is hot/cold.'],
    ['¿Crees que mañana lloverá?','Do you think it will rain tomorrow?',['Sí, creo que lloverá.','No, creo que hará sol.','No lo sé.'],[['creo que','no lo sé']],'Creo que … = I think …'],
    ['¿Qué haces los días de lluvia?','What do you do on rainy days?',['Leo un libro en casa.','Veo una película.','Llevo un paraguas.'],[['leo','veo','paraguas']],'en casa = at home.']]}
},
fr: {
  greetings:{ grammar:"s'appeler", turns:[
    ["Bonjour ! Comment t'appelles-tu ?",'Hello! What is your name?',["Je m'appelle Sachin.",'Je suis Sachin.',"Bonjour, je m'appelle Sachin."],[["je m'appelle",'je suis']],"Je m'appelle … = My name is …"],
    ["D'où viens-tu ?",'Where are you from?',["Je viens d'Inde.",'Je vis au Japon.',"Je viens de Tokyo."],[["je viens d",'je vis au','je viens de']],'Je viens de + place.'],
    ['Où vis-tu maintenant ?','Where do you live now?',['Je vis au Japon.','Je vis à Shizuoka.',"Je vis en Inde."],[['je vis']],'Je vis à/en/au + place.'],
    ['Tu apprends le français ?','Are you learning French?',["Oui, j'apprends le français chaque jour.",'Oui, je parle un peu français.','Je suis débutant.'],[["j'apprends",'je parle un peu','débutant']],'un peu = a little.']]},
  shopping:{ grammar:'vouloir', turns:[
    ['Bonjour ! Que cherchez-vous ?','Hello! What are you looking for?',['Je cherche des pommes.','Je voudrais du pain, merci.','Vous avez de l’eau ?'],[['je cherche','je voudrais','vous avez']],'Je voudrais … = I would like …'],
    ['Combien en voulez-vous ?','How many do you want?',['Deux, merci.','Un suffit, merci.','Trois, merci.'],[['deux','un suffit','trois']],'Numbers: un, deux, trois.'],
    ['Vous voulez un sac ?','Would you like a bag?',['Oui, merci.','Non, merci.','Un sac, merci.'],[['oui','non','sac']],'Non, merci = No, thank you.'],
    ['Cela fait cinq euros.','That is five euros.',['Je peux payer par carte ?','Je paie en espèces.','Merci beaucoup !'],[['par carte','en espèces','merci beaucoup']],'payer par carte = pay by card.']]},
  travel:{ grammar:'aller', turns:[
    ['Où veux-tu voyager ?','Where do you want to travel?',['Je veux aller à la gare.','Je vais à Tokyo.','Je veux aller à la mer.'],[['je veux aller','je vais à']],'Je veux aller à + place.'],
    ['Train ou bus — qu’est-ce qui est mieux ?','Train or bus — which is better?',['Le train est mieux.','Le bus est moins cher.','Je vais à pied.'],[['le train','le bus','à pied']],'moins cher = cheaper.'],
    ['À quelle heure pars-tu ?','What time do you leave?',['Je pars à neuf heures.','Je pars demain matin.','Je pars tout de suite.'],[['je pars']],'à neuf heures = at nine o’clock.'],
    ['Tu as réservé un hôtel ?','Have you booked a hotel?',["Oui, j'ai réservé un hôtel.",'Non, pas encore.','L’hôtel est près de la gare.'],[['réservé','pas encore','près']],'pas encore = not yet.']]},
  food:{ grammar:'manger', turns:[
    ['Que veux-tu manger ?','What do you want to eat?',['Je veux manger des sushis.','Je voudrais des ramen, merci.','Une salade, merci.'],[['je veux manger','je voudrais','salade']],'Je veux manger …'],
    ['Tu aimes la nourriture épicée ?','Do you like spicy food?',["Oui, j'aime la nourriture épicée.",'Un peu épicé, ça va.','Non, je n’aime pas le piquant.'],[["j'aime",'épicé','piquant']],"J'aime … = I like …"],
    ['Que veux-tu boire ?','What do you want to drink?',['Je voudrais du thé.','De l’eau, merci.','Un café, merci.'],[['thé','eau','café']],'Un café, merci = A coffee, please.'],
    ['Comment trouves-tu le repas ?','How do you find the meal?',['C’est très délicieux.','C’est un peu salé.','C’est parfait.'],[['délicieux','salé','parfait']],'C’est délicieux = It is delicious.']]},
  hobbies:{ grammar:'aimer', turns:[
    ['Quel est ton passe-temps ?','What is your hobby?',["J'aime écouter de la musique.",'J’aime regarder des films.','J’aime faire du sport.'],[["j'aime",'j’aime']],"J'aime + infinitive."],
    ['Que fais-tu le week-end ?','What do you do on weekends?',['Je me repose à la maison.','Je vois des amis.','Je vais à la montagne.'],[['à la maison','des amis','montagne']],'le week-end = the weekend.'],
    ['Quelle musique aimes-tu ?','What music do you like?',["J'aime la pop.",'J’écoute souvent de la musique classique.','J’aime les chansons japonaises.'],[["j'aime",'j’écoute','j’aime']],'souvent = often.'],
    ['Tu veux regarder un film avec moi ?','Do you want to watch a film with me?',['Oui, allons-y !','Désolé, aujourd’hui je suis occupé.','Quel film ?'],[['allons-y','occupé','quel film']],'Désolé = Sorry.']]},
  family:{ grammar:'famille', turns:[
    ['Combien de personnes dans ta famille ?','How many people in your family?',['Nous sommes quatre.','J’ai des parents et une sœur.','Je vis seul.'],[['nous sommes quatre','parents','je vis seul']],'Nous sommes quatre = There are four of us.'],
    ['Que fait ta mère comme travail ?','What does your mother do for work?',['Elle est professeure.','Elle est à la maison.','Elle travaille dans une entreprise.'],[['elle est','à la maison','elle travaille']],'Elle est + job.'],
    ['Tu parles souvent avec ta famille ?','Do you often talk with your family?',['Oui, j’appelle chaque jour.','Je parle avec eux le week-end.','Pas très souvent.'],[['chaque jour','je parle','pas très souvent']],'chaque jour = every day.'],
    ['Où vit ta famille ?','Where does your family live?',['Elle vit en Inde.','Elle vit près d’ici.','Elle vit à la campagne.'],[['elle vit']],'à la campagne = in the countryside.']]},
  work:{ grammar:'travail', turns:[
    ['Quel est ton travail ?','What is your job?',['Je suis ingénieur.','Je travaille dans une entreprise.','Je suis étudiant.'],[['je suis','je travaille']],'Je suis + job.'],
    ['Le travail est stressant ?','Is work stressful?',['Oui, très stressant.','Un peu stressant.','Aujourd’hui, c’est calme.'],[['stressant','calme']],'Un peu = a little.'],
    ['De quelle heure à quelle heure travailles-tu ?','From what time to what time do you work?',['Je travaille de neuf heures à dix-huit heures.','Je travaille tôt le matin.','Je travaille le soir.'],[['je travaille']],'de … à … = from … to …'],
    ['Tu aimes ton travail ?','Do you like your job?',['Oui, il est amusant.','Il est dur, mais intéressant.','Je veux apprendre plus.'],[['amusant','intéressant','apprendre plus']],'Il est amusant = It is fun.']]},
  weather:{ grammar:'temps', turns:[
    ['Quel temps fait-il aujourd’hui ?','How is the weather today?',['Il fait soleil.','Il pleut.','Il est nuageux.'],[['il fait soleil','il pleut','nuageux']],'Il pleut = It is raining.'],
    ['Il fait chaud ou froid ?','Is it hot or cold?',['Il fait un peu chaud.','Il fait très froid.','Il fait parfait.'],[['chaud','froid','parfait']],'Il fait chaud/froid.'],
    ['Tu penses qu’il pleuvra demain ?','Do you think it will rain tomorrow?',['Oui, je pense qu’il pleuvra.','Non, je pense qu’il fera soleil.','Je ne sais pas.'],[['je pense','je ne sais pas']],'Je pense que … = I think …'],
    ['Que fais-tu les jours de pluie ?','What do you do on rainy days?',['Je lis un livre à la maison.','Je regarde un film.','Je prends un parapluie.'],[['je lis','je regarde','parapluie']],'à la maison = at home.']]}
},
it: {
  greetings:{ grammar:'chiamarsi', turns:[
    ['Ciao! Come ti chiami?','Hello! What is your name?',['Mi chiamo Sachin.','Sono Sachin.','Ciao, mi chiamo Sachin.'],[['mi chiamo','sono']],'Mi chiamo … = My name is …'],
    ['Di dove sei?','Where are you from?',["Sono dell'India.",'Vivo in Giappone.','Sono di Tokyo.'],[['sono','vivo in']],'Sono di + place.'],
    ['Dove vivi adesso?','Where do you live now?',['Vivo in Giappone.','Vivo a Shizuoka.','Vivo in India.'],[['vivo']],'Vivo a/in + place.'],
    ["Studi l'italiano?",'Are you studying Italian?',["Sì, studio italiano ogni giorno.",'Sì, parlo un po’ di italiano.','Sono principiante.'],[['studio','parlo un po','principiante']],'un po’ = a little.']]},
  shopping:{ grammar:'volere', turns:[
    ['Buongiorno! Cosa cerca?','Hello! What are you looking for?',['Cerco delle mele.','Vorrei del pane, grazie.','Avete acqua?'],[['cerco','vorrei','avete']],'Vorrei … = I would like …'],
    ['Quanti ne vuole?','How many do you want?',['Due, grazie.','Uno basta, grazie.','Tre, grazie.'],[['due','uno basta','tre']],'Numbers: uno, due, tre.'],
    ['Vuole una borsa?','Would you like a bag?',['Sì, grazie.','No, grazie.','Una borsa, grazie.'],[['sì','no','borsa']],'No, grazie = No, thank you.'],
    ['Sono cinque euro.','That is five euros.',['Posso pagare con carta?','Pago in contanti.','Grazie mille!'],[['con carta','in contanti','grazie mille']],'pagare con carta = pay by card.']]},
  travel:{ grammar:'andare', turns:[
    ['Dove vuoi viaggiare?','Where do you want to travel?',['Voglio andare alla stazione.','Vado a Tokyo.','Voglio andare al mare.'],[['voglio andare','vado a']],'Voglio andare a + place.'],
    ['Treno o autobus — cosa è meglio?','Train or bus — which is better?',['Il treno è meglio.','L’autobus è più economico.','Vado a piedi.'],[['il treno','autobus','a piedi']],'più economico = cheaper.'],
    ['A che ora parti?','What time do you leave?',['Parto alle nove.','Parto domani mattina.','Parto subito.'],[['parto']],'alle nove = at nine.'],
    ['Hai prenotato un hotel?','Have you booked a hotel?',['Sì, ho prenotato un hotel.','No, non ancora.','L’hotel è vicino alla stazione.'],[['prenotato','non ancora','vicino']],'non ancora = not yet.']]},
  food:{ grammar:'mangiare', turns:[
    ['Cosa vuoi mangiare?','What do you want to eat?',['Voglio mangiare sushi.','Vorrei il ramen, grazie.','Un’insalata, grazie.'],[['voglio mangiare','vorrei','insalata']],'Voglio mangiare …'],
    ['Ti piace il cibo piccante?','Do you like spicy food?',['Sì, mi piace il cibo piccante.','Un po’ piccante va bene.','No, non mi piace il piccante.'],[['mi piace','piccante','va bene']],'Mi piace … = I like …'],
    ['Cosa vuoi bere?','What do you want to drink?',['Vorrei del tè.','Acqua, grazie.','Un caffè, grazie.'],[['tè','acqua','caffè']],'Un caffè, grazie = A coffee, please.'],
    ['Com’è il cibo?','How is the food?',['È molto buono.','È un po’ salato.','È perfetto.'],[['molto buono','salato','perfetto']],'È buono = It is delicious.']]},
  hobbies:{ grammar:'piacere', turns:[
    ['Qual è il tuo hobby?','What is your hobby?',['Mi piace ascoltare musica.','Mi piace guardare film.','Mi piace fare sport.'],[['mi piace']],'Mi piace + infinitive.'],
    ['Cosa fai nel fine settimana?','What do you do on weekends?',['Mi riposo a casa.','Vedo gli amici.','Vado in montagna.'],[['a casa','amici','montagna']],'nel fine settimana = on the weekend.'],
    ['Che musica ti piace?','What music do you like?',['Mi piace la musica pop.','Ascolto spesso musica classica.','Mi piacciono le canzoni giapponesi.'],[['mi piace','mi piacciono','ascolto']],'Mi piacciono for plural things.'],
    ['Vuoi guardare un film con me?','Do you want to watch a film with me?',['Sì, andiamo!','Mi dispiace, oggi sono occupato.','Che film?'],[['andiamo','occupato','che film']],'Mi dispiace = I am sorry.']]},
  family:{ grammar:'famiglia', turns:[
    ['Quante persone ci sono nella tua famiglia?','How many people are in your family?',['Siamo quattro.','Ho genitori e una sorella.','Vivo da solo.'],[['siamo quattro','genitori','da solo']],'Siamo quattro = There are four of us.'],
    ['Che lavoro fa tua madre?','What does your mother do?',['È insegnante.','È a casa.','Lavora in un’azienda.'],[['insegnante','a casa','lavora']],'È + job.'],
    ['Parli spesso con la tua famiglia?','Do you often talk with your family?',['Sì, chiamo ogni giorno.','Parlo con loro nel fine settimana.','Non molto spesso.'],[['ogni giorno','parlo','non molto spesso']],'ogni giorno = every day.'],
    ['Dove vive la tua famiglia?','Where does your family live?',['Vive in India.','Vive vicino.','Vive in campagna.'],[['vive']],'in campagna = in the countryside.']]},
  work:{ grammar:'lavoro', turns:[
    ['Qual è il tuo lavoro?','What is your job?',['Sono ingegnere.','Lavoro in un’azienda.','Sono studente.'],[['sono','lavoro in']],'Sono + job.'],
    ['Il lavoro è stressante?','Is work stressful?',['Sì, molto stressante.','Un po’ stressante.','Oggi è tranquillo.'],[['stressante','tranquillo']],'Un po’ = a little.'],
    ['Da che ora a che ora lavori?','From what time to what time do you work?',['Lavoro dalle nove alle sei.','Lavoro presto la mattina.','Lavoro la sera.'],[['lavoro']],'dalle … alle … = from … to …'],
    ['Ti piace il tuo lavoro?','Do you like your job?',['Sì, è divertente.','È duro, ma interessante.','Voglio imparare di più.'],[['divertente','interessante','imparare di più']],'È divertente = It is fun.']]},
  weather:{ grammar:'tempo', turns:[
    ['Che tempo fa oggi?','How is the weather today?',["C'è il sole.",'Piove.','È nuvoloso.'],[['sole','piove','nuvoloso']],'Piove = It is raining.'],
    ['Fa caldo o freddo?','Is it hot or cold?',['Fa un po’ caldo.','Fa molto freddo.','È perfetto.'],[['caldo','freddo','perfetto']],'Fa caldo/freddo.'],
    ['Pensi che domani pioverà?','Do you think it will rain tomorrow?',['Sì, penso che pioverà.','No, penso che ci sarà il sole.','Non lo so.'],[['penso che','non lo so']],'Penso che … = I think …'],
    ['Cosa fai nei giorni di pioggia?','What do you do on rainy days?',['Leggo un libro a casa.','Guardo un film.','Porto un ombrello.'],[['leggo','guardo','ombrello']],'a casa = at home.']]}
}
};
const CHAT_PHRASES = {
  ja:{ praise:['いいですね！','よくできました！','その調子です！'],
       partial:'いい答えです！小さなヒント：', unknown:'なるほど！続けましょう。',
       final:'お疲れさまでした！よく話せましたね。🎉',
       advanced:['どうしてそう思いますか。もう少し詳しく教えてください。','Why do you think so? Tell me a little more.',
         ['そう思います。','例えば、週末にそうします。','理由は簡単です。'],[['思います','例えば','理由']],'理由は…です = The reason is …'] },
  zh:{ praise:['太好了！','说得很好！','继续加油！'],
       partial:'很好的回答！小提示：', unknown:'原来如此！我们继续吧。',
       final:'太棒了！你聊得很好。🎉',
       advanced:['你为什么这样想？请多说一点。','Why do you think so? Tell me a little more.',
         ['我觉得这样很好。','比如说，周末我这样做。','因为很简单。'],[['觉得','比如','因为']],'因为… = because …'] },
  de:{ praise:['Sehr gut!','Genau richtig!','Weiter so!'],
       partial:'Gute Antwort! Kleiner Tipp: ', unknown:'Verstehe! Machen wir weiter.',
       final:'Geschafft! Du hast toll gesprochen. 🎉',
       advanced:['Warum denkst du das? Erzähl mir ein bisschen mehr.','Why do you think so? Tell me a little more.',
         ['Ich denke, das ist gut so.','Zum Beispiel mache ich das am Wochenende.','Der Grund ist einfach.'],[['ich denke','zum beispiel','grund']],'Der Grund ist … = The reason is …'] },
  es:{ praise:['¡Muy bien!','¡Exacto!','¡Sigue así!'],
       partial:'¡Buena respuesta! Un consejo: ', unknown:'¡Entiendo! Sigamos.',
       final:'¡Terminado! Has hablado muy bien. 🎉',
       advanced:['¿Por qué piensas eso? Cuéntame un poco más.','Why do you think so? Tell me a little more.',
         ['Creo que está bien así.','Por ejemplo, lo hago el fin de semana.','La razón es sencilla.'],[['creo que','por ejemplo','razón']],'La razón es … = The reason is …'] },
  fr:{ praise:['Très bien !','Exactement !','Continue comme ça !'],
       partial:'Bonne réponse ! Petit conseil : ', unknown:'Je comprends ! Continuons.',
       final:'Terminé ! Tu as très bien parlé. 🎉',
       advanced:['Pourquoi penses-tu cela ? Dis-m’en un peu plus.','Why do you think so? Tell me a little more.',
         ['Je pense que c’est bien comme ça.','Par exemple, je fais cela le week-end.','La raison est simple.'],[['je pense','par exemple','raison']],'La raison est … = The reason is …'] },
  it:{ praise:['Molto bene!','Esatto!','Continua così!'],
       partial:'Buona risposta! Un piccolo consiglio: ', unknown:'Capisco! Continuiamo.',
       final:'Finito! Hai parlato molto bene. 🎉',
       advanced:['Perché pensi questo? Raccontami un po’ di più.','Why do you think so? Tell me a little more.',
         ['Penso che vada bene così.','Per esempio, lo faccio nel fine settimana.','La ragione è semplice.'],[['penso che','per esempio','ragione']],'La ragione è … = The reason is …'] }
};

function evaluateChatReply(turn, text, code){
  /* Simple pattern checking: exact chip = great; all expected keyword
     groups present = great; some = good (with hint); otherwise the bot
     responds generically and continues. Never harsh, never a fake score. */
  const typed = normaliseAnswer(text, code, { accentInsensitive:true });
  if (!typed) return { status:'empty', matched:0, groups:0 };
  const chips = turn[2] || [];
  if (chips.some(c => normaliseAnswer(c, code, { accentInsensitive:true }) === typed))
    return { status:'great', matched:1, groups:1 };
  const groups = turn[3] || [];
  let matched = 0;
  groups.forEach(group => {
    if (group.some(alt => typed.includes(normaliseAnswer(alt, code, { accentInsensitive:true })))) matched++;
  });
  if (groups.length && matched === groups.length) return { status:'great', matched, groups:groups.length };
  if (matched > 0) return { status:'good', matched, groups:groups.length };
  return { status:'unknown', matched:0, groups:groups.length };
}
function selectChatTurns(code, topicId, level){
  const script = (CHAT_SCRIPTS[code] || {})[topicId];
  if (!script) return [];
  const turns = script.turns.slice();
  const idx = levelIndex(code, level);
  const total = LANGS[code].levels.length;
  if (idx >= Math.ceil(total / 2)) turns.push(CHAT_PHRASES[code].advanced);
  return turns;
}
const chatSession = { topic:null, lang:null, level:null, turns:[], index:0,
  messages:[], score:0, xp:0, pool:null, grammarPoints:[], showTranslation:null, done:false };
function chatTopicVocab(topic, pool){
  if (!pool) return [];
  const keys = topic.gloss || [];
  return pool.entries
    .filter(v => v.gloss && keys.some(k => glossKeywords(v.gloss).includes(k) ||
      v.gloss.toLowerCase().includes(k)))
    .sort((a, b) => ((a.imported ? 1 : 0) - (b.imported ? 1 : 0)) ||
      rankSortValue(a.rank) - rankSortValue(b.rank))
    .slice(0, 8);
}
function chatGrammarFocus(code, topicId, points){
  const script = (CHAT_SCRIPTS[code] || {})[topicId] || {};
  const needle = String(script.grammar || '').toLowerCase();
  const myIdx = levelIndex(code, activeLevel());
  const atOrBelow = (points || []).filter(p => levelIndex(code, p.level) <= myIdx);
  let hits = atOrBelow.filter(p => needle &&
    (String(p.title || '').toLowerCase().includes(needle) ||
     String(p.form || '').toLowerCase().includes(needle)));
  if (!hits.length) hits = atOrBelow.filter(p => normLevel(p.level) === normLevel(activeLevel()));
  return hits.slice(0, 2);
}
async function viewChat(){
  const query = window.__routeQuery || new URLSearchParams();
  if (chatSession.lang !== profile.active){
    chatSession.lang = profile.active; chatSession.topic = null;
    chatSession.messages = []; chatSession.done = false;
  }
  chatSession.level = activeLevel();
  if (chatSession.showTranslation === null)
    chatSession.showTranslation = levelIndex(profile.active, activeLevel()) <= 1;
  setApp(loadingHtml(activeLang().name + ' chat practice'));
  const [pool, grammar] = await Promise.all([
    loadWordPool(profile.active, activeLevel()), mergedGrammar(profile.active)]);
  chatSession.pool = pool;
  chatSession.grammarPoints = grammar ? grammar.points : [];
  const topicParam = query.get('topic');
  if (topicParam && CHAT_TOPICS.some(t => t.id === topicParam) && chatSession.topic !== topicParam)
    startChatTopic(topicParam);
  renderChat();
}
function startChatTopic(topicId){
  const code = profile.active;
  chatSession.topic = topicId;
  chatSession.turns = selectChatTurns(code, topicId, activeLevel());
  chatSession.index = 0; chatSession.score = 0; chatSession.xp = 0; chatSession.done = false;
  chatSession.messages = [];
  if (chatSession.turns.length)
    chatSession.messages.push({ from:'bot', text:chatSession.turns[0][0], en:chatSession.turns[0][1] });
}
function renderChat(){
  const code = profile.active;
  const s = chatSession;
  const header = `
    <h1>💬 Chat practice — ${esc(activeLang().name)}</h1>
    <div class="notice"><strong>Practice bot — scripted patterns, not AI.</strong>
      This partner follows hand-written topic scripts and simple keyword checking on your device.
      It cannot understand everything you write, and it never pretends to. Tap any word in a message
      for its meaning, or use the reply chips when typing feels hard.</div>
    <div class="dataset-line">
      ${levelSelectorHtml({ id:'chatLevel', value:activeLevel(),
          counts:(manifestCache && manifestCache.packs[code]) ? manifestCache.packs[code].levelCounts : {},
          unit:'words', label:'Level' })}
      <span class="chip" role="status">${esc(s.pool ? s.pool.scopeLabel : '')}</span>
      ${s.topic ? `<span class="chip gold">Session XP ${s.xp} · replies ${Math.min(s.index, s.turns.length)}/${s.turns.length}</span>` : ''}
    </div>`;
  const handoff = `<section class="card" style="margin-top:1rem">
      <h2 style="margin-top:0">Want real AI conversation?</h2>
      <p class="muted">This practice bot is scripted. For a real conversation partner, build a personalised
      prompt from your level and mistakes and paste it into your own AI assistant — no API key needed here.</p>
      <a class="btn gold" href="#/tutor">Open the tutor prompt builder</a>
    </section>`;
  if (!s.topic){
    setApp(header + `
      <h2>Choose a topic</h2>
      <div class="grid grid-3">${CHAT_TOPICS.map(t => `
        <button type="button" class="card card-link chat-topic" data-chat-topic="${t.id}">
          <h3>${t.icon} ${esc(t.title)}</h3>
          <p class="muted">${esc(activeLang().name)} · ${esc(activeLevel())} patterns · reply chips + free typing</p>
        </button>`).join('')}
      </div>
      ${handoff}`);
    bindChatChrome();
    return;
  }
  const topic = CHAT_TOPICS.find(t => t.id === s.topic);
  const turn = s.turns[s.index];
  const vocab = chatTopicVocab(topic, s.pool);
  const focus = chatGrammarFocus(code, s.topic, s.grammarPoints);
  setApp(header + `
    <div class="btn-row">
      <button type="button" class="btn secondary small" id="chatBack">← All topics</button>
      <button type="button" class="btn secondary small" id="chatRestart">↻ Restart ${esc(topic.title)}</button>
      <label class="small"><input type="checkbox" id="chatTranslation" ${s.showTranslation ? 'checked' : ''}>
        Show English translations</label>
    </div>
    <h2>${topic.icon} ${esc(topic.title)} <span class="chip">${esc(activeLevel())}</span></h2>
    ${focus.length ? `<p class="small muted">Grammar focus from your ${esc(activeLevel())} grammar pack:
      ${focus.map(g => `<a class="chip grammar-chip" href="#/grammar/${encodeURIComponent(g.id)}">🧩 ${esc(g.title)}</a>`).join('')}</p>` : ''}
    ${vocab.length ? `<details class="card" style="margin-bottom:1rem"><summary><strong>Words for this topic</strong>
        <span class="small muted">(from your ${esc(activeLevel())} word list — tap to explore)</span></summary>
      <div class="similar-grid" style="margin-top:.7rem">${vocab.map(v => wordLinkCardHtml(v, code)).join('')}</div></details>` : ''}
    <section class="card chat-card">
      <div class="chat-log" id="chatLog" aria-live="polite" aria-label="Chat messages">
        ${s.messages.map(msg => {
          if (msg.from === 'user')
            return `<div class="chat-msg user"><div class="chat-bubble" lang="${code}">${renderTappableText(msg.text, code, s.pool ? s.pool.index : null)}</div></div>`;
          if (msg.from === 'feedback')
            return `<div class="chat-msg bot"><div class="chat-bubble feedback" lang="${code}">${renderTappableText(msg.text, code, s.pool ? s.pool.index : null)}</div></div>`;
          return `<div class="chat-msg bot"><div class="chat-bubble" lang="${code}">${renderTappableText(msg.text, code, s.pool ? s.pool.index : null)}</div>
            ${s.showTranslation && msg.en ? `<div class="chat-en">${esc(msg.en)}</div>` : ''}
            <div>${ttsBtn(msg.text, code, 'bot message')}</div></div>`;
        }).join('')}
      </div>
      <div id="chatPopover" aria-live="polite"></div>
      ${s.done ? `<div class="center" style="margin-top:1rem">
          <h3>🎉 Topic complete — ${s.xp} XP earned</h3>
          <p class="muted">Nice talking. Try another topic, restart for fluency, or type your own longer answers next time.</p>
          <div class="btn-row" style="justify-content:center">
            <button type="button" class="btn gold" id="chatAgain">Chat again</button>
            <button type="button" class="btn secondary" id="chatTopics">Choose another topic</button>
          </div></div>`
        : turn ? `
          <div class="chat-chips" role="group" aria-label="Suggested replies">
            ${(turn[2] || []).map(chip => `<button type="button" class="chip-btn" data-chat-chip="${esc(chip)}" lang="${code}">${esc(chip)}</button>`).join('')}
          </div>
          <form id="chatForm" autocomplete="off">
            <label class="field"><span>Or type your own reply in ${esc(activeLang().name)}</span>
              <input type="text" id="chatInput" lang="${code}" autocomplete="off" autocapitalize="off"
                spellcheck="false" placeholder="${code === 'ja' ? 'ここに入力…' : code === 'zh' ? '在这里输入…' : 'Type your reply…'}"></label>
            <button type="submit" class="btn gold">Send reply</button>
            <span class="small muted">Pattern hint: ${esc(turn[4] || '')}</span>
          </form>` : ''}
    </section>
    ${handoff}
  `);
  bindChatChrome();
  const log = document.getElementById('chatLog');
  if (log) log.scrollTop = log.scrollHeight;
  bindTappable(log, { code, pool:s.pool, index:s.pool ? s.pool.index : null,
    popover:'#chatPopover', scopeLabel:s.pool ? s.pool.scopeLabel : '' });
  const sendReply = text => {
    const clean = String(text || '').trim();
    if (!clean || s.done) return;
    const currentTurn = s.turns[s.index];
    if (!currentTurn) return;
    const result = evaluateChatReply(currentTurn, clean, code);
    s.messages.push({ from:'user', text:clean });
    const phrases = CHAT_PHRASES[code];
    let feedback;
    if (result.status === 'great')
      feedback = phrases.praise[s.index % phrases.praise.length];
    else if (result.status === 'good')
      feedback = phrases.partial + (currentTurn[4] || '');
    else
      feedback = phrases.unknown + ' ' + (currentTurn[4] || '');
    s.messages.push({ from:'feedback', text:feedback });
    const xp = result.status === 'great' ? 10 : result.status === 'good' ? 7 : 4;
    s.xp += xp; s.score++;
    awardXP(xp, 'Chat reply');
    noteChallengeProgress('chat', 1);
    logActivity('chat', 'Chat reply (' + topic.title + ')');
    s.index++;
    if (s.index >= s.turns.length){
      s.done = true;
      s.messages.push({ from:'bot', text:phrases.final, en:'Topic complete. Well done!' });
      logActivity('chat', 'Completed chat topic: ' + topic.title, 100);
    } else {
      const next = s.turns[s.index];
      s.messages.push({ from:'bot', text:next[0], en:next[1] });
    }
    renderChat();
    const input = document.getElementById('chatInput');
    if (input) input.focus();
  };
  $$('[data-chat-chip]').forEach(b => b.addEventListener('click', () =>
    sendReply(b.getAttribute('data-chat-chip'))));
  const form = document.getElementById('chatForm');
  const input = document.getElementById('chatInput');
  let composing = false;
  if (input){
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (composing || e.isComposing)) e.preventDefault();
    });
  }
  if (form) form.addEventListener('submit', e => {
    e.preventDefault();
    if (composing) return;
    sendReply(input.value);
  });
  const again = document.getElementById('chatAgain');
  if (again) again.addEventListener('click', () => { startChatTopic(s.topic); renderChat(); });
  const topicsBtn = document.getElementById('chatTopics');
  if (topicsBtn) topicsBtn.addEventListener('click', () => { s.topic = null; renderChat(); });
}
function bindChatChrome(){
  $$('[data-chat-topic]').forEach(b => b.addEventListener('click', () => {
    startChatTopic(b.getAttribute('data-chat-topic'));
    renderChat();
  }));
  bindLevelSelector(document.getElementById('chatLevel'), async v => {
    chatSession.level = v;
    setApp(loadingHtml(v + ' chat practice'));
    chatSession.pool = await loadWordPool(profile.active, v);
    if (chatSession.topic) startChatTopic(chatSession.topic);
    renderChat();
  });
  const back = document.getElementById('chatBack');
  if (back) back.addEventListener('click', () => { chatSession.topic = null; renderChat(); });
  const restart = document.getElementById('chatRestart');
  if (restart) restart.addEventListener('click', () => { startChatTopic(chatSession.topic); renderChat(); });
  const translation = document.getElementById('chatTranslation');
  if (translation) translation.addEventListener('change', () => {
    chatSession.showTranslation = translation.checked; renderChat();
  });
}

/* ---------------- Reading room: graded passages + sentence reader ---------------- */
const readingFilters = { q:'', length:'all', mode:'random', lang:null, ids:null, showTranslation:true };
function sentenceLengthBand(text, code){
  if (code === 'ja' || code === 'zh')
    return text.length <= 12 ? 'short' : text.length <= 24 ? 'medium' : 'long';
  const words = text.split(/\s+/).filter(Boolean).length;
  return words <= 6 ? 'short' : words <= 12 ? 'medium' : 'long';
}
async function viewReading(){
  const code = profile.active;
  if (readingFilters.lang !== code)
    Object.assign(readingFilters, { q:'', length:'all', mode:'random', ids:null, lang:code });
  setApp(loadingHtml(activeLang().name + ' reading'));
  const [pack, examplesPack, pool, grammar] = await Promise.all([
    loadPack(code), loadExamples(code),
    loadWordPool(code, activeLevel()), mergedGrammar(code)]);
  if (!pack){ setApp(`<h1>Reading</h1>${packErrorHtml(code)}`); return; }
  const examples = examplesPack ? examplesPack.entries : [];
  const grammarPoints = grammar ? grammar.points : [];
  const filtered = () => {
    const q = readingFilters.q.trim().toLowerCase();
    return examples.filter(ex => {
      if (readingFilters.length !== 'all' &&
          sentenceLengthBand(ex.target, code) !== readingFilters.length) return false;
      if (q && !(ex.target.toLowerCase().includes(q) || (ex.en || '').toLowerCase().includes(q)))
        return false;
      return true;
    });
  };
  const pickRandom = () => {
    const list = filtered();
    /* Prefer level-appropriate lengths, then fill from the rest. */
    const levelOk = list.filter(ex => sentenceLengthOk(ex.target, code, activeLevel()));
    const source = levelOk.length >= 10 ? levelOk : list;
    readingFilters.ids = sample(source, Math.min(10, source.length)).map(ex => String(ex.id));
  };
  if (!readingFilters.ids) pickRandom();
  setApp(`
    <h1>${esc(activeLang().name)} reading room</h1>
    <p class="muted">Graded starter passages plus a Tatoeba sentence reader. Every word is tappable —
      tap an unknown word, save it to flashcards in one tap, then mark the sentence read for XP.</p>
    <div class="dataset-line">
      <span class="chip gold" id="readingProgressChip">${sentencesReadCount(code).toLocaleString()} sentences read in ${esc(activeLang().name)}</span>
      <span class="chip">${examples.length.toLocaleString()} Tatoeba sentences loaded</span>
      <span class="chip">${esc(pool.scopeLabel)}</span>
    </div>
    <h2>📰 Sentence reader</h2>
    <form class="filters" id="readingFilters" role="search">
      <label>Search sentences<input type="search" name="q" value="${esc(readingFilters.q)}"
        placeholder="word or English meaning…" autocomplete="off"></label>
      <label>Length<select name="length">
        ${[['all','All lengths'],['short','Short'],['medium','Medium'],['long','Long']]
          .map(o => `<option value="${o[0]}"${readingFilters.length === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></label>
      <label>Show<select name="mode">
        <option value="random"${readingFilters.mode === 'random' ? ' selected' : ''}>Random set of 10</option>
        <option value="browse"${readingFilters.mode === 'browse' ? ' selected' : ''}>Browse (shortest first)</option>
      </select></label>
    </form>
    <div class="btn-row">
      <button type="button" class="btn gold small" id="readingRandom">🎲 New random set of 10</button>
      <label class="small"><input type="checkbox" id="readingTranslation" ${readingFilters.showTranslation ? 'checked' : ''}>
        Show translations</label>
      <span class="small muted" id="readingCount" role="status"></span>
    </div>
    <div id="sentenceReader"></div>
    <div id="readingPopover" aria-live="polite"></div>
    <h2>Graded starter readings</h2>
    <div class="list">${pack.readings.length ? pack.readings.map(r => `
      <a class="card card-link" href="#/reading/${encodeURIComponent(r.id)}">
        <strong>${esc(r.title)}</strong>
        <span class="chip">${esc(r.level || '')}</span>${r.topic ? `<span class="chip">${esc(r.topic)}</span>` : ''}
        <span class="chip">${r.minutes || 3} min</span>
        ${(drafts['reading-done:' + r.id] || {}).completed ? '<span class="chip gold">completed ✓</span>' : ''}
      </a>`).join('') : '<div class="empty">No readings in this pack yet.</div>'}
    </div>`);
  const renderSentences = () => {
    const box = document.getElementById('sentenceReader');
    if (!box) return;
    const list = filtered();
    let shown;
    if (readingFilters.mode === 'browse')
      shown = list.slice().sort((a, b) => a.target.length - b.target.length).slice(0, 10);
    else {
      const byId = new Map(examples.map(ex => [String(ex.id), ex]));
      shown = (readingFilters.ids || []).map(id => byId.get(id)).filter(Boolean);
      if (!shown.length && list.length){ pickRandom(); return renderSentences(); }
    }
    const countEl = document.getElementById('readingCount');
    if (countEl) countEl.textContent = list.length.toLocaleString() + ' sentences match' +
      (shown.length ? ' · showing ' + shown.length : '');
    box.innerHTML = shown.length ? shown.map(ex => {
      const html = sentenceHtml(ex, code, pool, grammarPoints,
        { markRead:true, sourceLabel:'Tatoeba #' + ex.id + ' · ' + (ex.license || '') });
      return readingFilters.showTranslation ? html
        : html.replace(/<p class="muted sentence-en">.*?<\/p>/, '');
    }).join('')
      : '<div class="empty">No sentences match. Clear the search or choose another length.</div>';
    bindTappable(box, { code, pool, index:pool.index, popover:'#readingPopover',
      scopeLabel:pool.scopeLabel });
    bindMarkRead(box, code, () => {
      const chip = document.getElementById('readingProgressChip');
      if (chip) chip.textContent = sentencesReadCount(code).toLocaleString() +
        ' sentences read in ' + activeLang().name;
    });
  };
  const form = document.getElementById('readingFilters');
  form.addEventListener('input', () => {
    const fd = new FormData(form);
    readingFilters.q = fd.get('q') || '';
    readingFilters.length = fd.get('length');
    readingFilters.mode = fd.get('mode');
    if (readingFilters.mode === 'random') pickRandom();
    renderSentences();
  });
  form.addEventListener('submit', e => e.preventDefault());
  document.getElementById('readingRandom').addEventListener('click', () => {
    readingFilters.mode = 'random';
    const modeSel = form.querySelector('[name="mode"]');
    if (modeSel) modeSel.value = 'random';
    pickRandom(); renderSentences();
  });
  document.getElementById('readingTranslation').addEventListener('change', e => {
    readingFilters.showTranslation = e.target.checked; renderSentences();
  });
  renderSentences();
}
async function viewReadingDetail(id){
  const code = profile.active;
  setApp(loadingHtml('reading passage'));
  const [pack, pool, grammar] = await Promise.all([
    loadPack(code), loadWordPool(code, activeLevel()), mergedGrammar(code)]);
  if (!pack){ setApp(packErrorHtml(code)); return; }
  const r = pack.readings.find(x => x.id === id);
  if (!r){ setApp('<div class="empty"><h1>Reading not found</h1><p><a class="btn" href="#/reading">All readings</a></p></div>'); return; }
  const grammarPoints = grammar ? grammar.points : [];
  const doneKey = 'reading-done:' + r.id;
  let showTranslation = false;
  const renderPassage = () => {
    const box = document.getElementById('passageBox');
    if (!box) return;
    box.innerHTML = (r.paragraphs || []).map(p => `
      <p class="passage" lang="${code}">${renderTappableText(p.target, code, pool.index)}</p>
      ${grammarChipsHtml(p.target, grammarPoints, code)}
      ${showTranslation && p.en ? `<p class="translation">${esc(p.en)}</p>` : ''}`).join('');
    bindTappable(box, { code, pool, index:pool.index, popover:'#miniDict',
      glossary:r.glossary || {}, scopeLabel:pool.scopeLabel });
  };
  setApp(`
    <p><a href="#/reading">← Reading</a></p>
    <div class="card">
      <h1 style="font-size:2rem">${esc(r.title)}</h1>
      <div><span class="chip gold">${esc(r.level || '')}</span>${r.topic ? `<span class="chip">${esc(r.topic)}</span>` : ''}
      <span class="chip">${r.minutes || 3} min</span></div>
      <div class="btn-row">
        <button class="btn secondary small" id="toggleTranslation" aria-pressed="false">Show translation</button>
        ${ttsBtn((r.paragraphs || []).map(p => p.target).join(' '), code, 'whole passage')}
        <button class="btn secondary small" id="markRead">${(drafts[doneKey] || {}).completed ? 'Completed ✓' : 'Mark complete'}</button>
      </div>
      <p class="small muted">Tap or click any word for its meaning, full word page and one-tap save to flashcards.
        Words are matched against ${esc(pool.scopeLabel)}.</p>
      <div id="passageBox"></div>
      <div id="miniDict" aria-live="polite"></div>
    </div>
    ${(r.questions || []).length ? `<section class="card" style="margin-top:1rem">
      <h2 style="margin-top:0">Comprehension</h2>
      <div id="readingQuiz">${r.questions.map((q, qi) => `
        <fieldset style="border:0;padding:0;margin:0 0 1rem"><legend><strong>${qi + 1}. ${esc(q.q)}</strong></legend>
        ${q.options.map((o, oi) => `<button class="option" data-rq="${qi}" data-ro="${oi}">${esc(o)}</button>`).join('')}
        <div class="explain" id="rqExplain-${qi}"></div></fieldset>`).join('')}
      </div>
      <p id="readingScore" role="status"></p>
    </section>` : ''}
    ${provenanceHtml(r.provenance)}
  `);
  renderPassage();
  $('#toggleTranslation').addEventListener('click', e => {
    showTranslation = !showTranslation;
    e.target.textContent = showTranslation ? 'Hide translation' : 'Show translation';
    e.target.setAttribute('aria-pressed', String(showTranslation));
    renderPassage();
  });
  $('#markRead').addEventListener('click', e => {
    const first = !(drafts[doneKey] || {}).completed;
    drafts[doneKey] = { completed:true, lang:code, title:r.title, updated:Date.now() };
    saveDrafts(); e.target.textContent = 'Completed ✓';
    if (first){
      awardXP(10, 'Reading passage completed');
      noteChallengeProgress('reading', 1);
      logActivity('reading', 'Completed reading: ' + r.title);
    }
  });
  if ((r.questions || []).length){
    const answered = {};
    $$('[data-rq]').forEach(btn => btn.addEventListener('click', () => {
      const qi = parseInt(btn.getAttribute('data-rq'), 10);
      const oi = parseInt(btn.getAttribute('data-ro'), 10);
      if (answered[qi] !== undefined) return;
      answered[qi] = oi;
      const q = r.questions[qi];
      $$(`[data-rq="${qi}"]`).forEach((b, i) => {
        b.disabled = true;
        if (i === q.answer) b.classList.add('correct');
        else if (i === oi) b.classList.add('wrong');
      });
      $('#rqExplain-' + qi).textContent = q.explanation || '';
      if (oi !== q.answer) recordMistake('reading', r.topic || r.title, q.q, q.options[oi], q.options[q.answer]);
      if (Object.keys(answered).length === r.questions.length){
        const score = Math.round(r.questions.filter((qq, i) => answered[i] === qq.answer).length / r.questions.length * 100);
        $('#readingScore').innerHTML = `<strong>Score: ${score}%</strong> — ${score >= 80 ? 'excellent comprehension.' : 're-read with the translation on, then try again another day.'}`;
        logActivity('reading', r.title + ' comprehension', score);
      }
    }));
  }
}

/* ---------------- Boot ---------------- */
initChrome();
syncHeader();
window.addEventListener('hashchange', render);
render();
