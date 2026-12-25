/* Sachin Language World — Interactive UI/UX layer (2026 redesign).
   Additive only: reuses existing data loaders, SM-2 SRS (la_srs),
   profile/activity/mistakes/vocab-state keys. New additive key: la_ix
   (XP, planner, mission ticks, interface mode). No data files changed. */
'use strict';
(function(){
const IXKEY='la_ix';
let ix=store.get(IXKEY,null);
if(!ix){ ix={planner:{},mission:{},mode:'complete',gamify:true,lastRoute:'#/play'}; store.set(IXKEY,ix); }
ix.planner=ix.planner||{}; ix.mission=ix.mission||{}; ix.awarded=ix.awarded||{};
ix.planDone=ix.planDone||{}; ix.postponed=ix.postponed||{};
const saveIx=()=>store.set(IXKEY,ix);
/* Single XP system: la_xp (awardXP) is the only total. Legacy la_ix.xp is
   merged once, then never used again. */
if(!ix.xpMerged){ if(ix.xp>0 && typeof awardXP==='function') awardXP(ix.xp,'Merged interactive XP'); ix.xp=0; ix.xpMerged=true; saveIx(); }
const gamify=()=>ix.gamify!==false;
const mode=()=>ix.mode||'complete';
const xpTotal=()=> (typeof xpState!=='undefined'&&xpState)?xpState.total:0;
function award(n,reason){ if(!gamify()||n<=0)return; if(typeof awardXP==='function')awardXP(n,reason||'Learning'); }
function awardOnce(key,n,reason){ if(ix.awarded[key])return false; ix.awarded[key]=Date.now(); saveIx(); award(n,reason); return true; }
let routeSeq=0;
const glossShort=g=>{const t=String(g||'').split(';')[0].trim();return t.length>42?t.slice(0,42)+'…':t;};
const normAns=v=>String(v||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/ß/g,'ss').replace(/^(der|die|das|den|dem|el|la|los|las|un|una|le|les|il|lo|gli)\s+/,'').replace(/[\s'’-]/g,'').trim();
const ACCENT={ja:'#e4572e',zh:'#c0392b',de:'#b8860b',es:'#d35400',fr:'#4667d5',it:'#1e8449'};
const MOTIVATION=['Small steps every day beat one big cram.','Your future self is already grateful.','One word at a time — that is how fluency is built.','Mistakes are proof you are learning, not failing.','Five focused minutes still count.'];
function learnedCount(lang){ return Object.values(vocabState).filter(v=>v&&v.learned&&(!lang||v.lang===lang||(!v.lang&&lang==='ja'))).length; }
function langActivity(lang){ return activity.filter(a=>!lang||a.language===lang); }
function todayActivity(){ const t=todayKey(); return activity.filter(a=>todayKey(a.date)===t); }
function weekActivity(){ const out=[]; for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const k=todayKey(d);out.push({k,n:activity.filter(a=>todayKey(a.date)===k).length,label:'SMTWTFS'[d.getDay()]});} return out; }
function badges(){
  const learned=learnedCount(profile.active), acts=langActivity(profile.active).length, streak=streakDays();
  const has=(t,n)=>langActivity(profile.active).filter(a=>a.type===t).length>=(n||1);
  const mockDone=langActivity(profile.active).some(a=>a.type==='exam'&&/mock/i.test(a.detail||''));
  return [
    ['🌱','First Lesson',acts>=1],['💯','First 100 Words',learned>=100],['📚','500 Words',learned>=500],
    ['🏆','1,000 Words',learned>=1000],['🧩','Grammar Explorer',has('grammar')],['📖','Reading Beginner',has('reading')],
    ['🎧','Listening Champion',has('listening',5)],['🔥','Seven-Day Learner',streak>=7],['📝','First Mock Exam',mockDone],
    ['🗣️','Speaker',has('speaking')],['✍️','Writer',has('writing')],['🎴','Reviewer',has('flashcards')]
  ];
}
function mission(){
  const due=dueCards(profile.active).length;
  return [
    {id:'words',icon:'Aa',label:'Learn 10 new words',href:'#/play',mins:5},
    {id:'review',icon:'▦',label:due?('Review '+Math.min(due,15)+' flashcards ('+due+' due)'):'Review flashcards',href:'#/cards',mins:5},
    {id:'grammar',icon:'🧩',label:'Complete one grammar lesson',href:'#/grammar-lab',mins:5},
    {id:'listen',icon:'🎧',label:'Practise listening for 5 minutes',href:'#/listen',mins:5},
    {id:'read',icon:'📖',label:'Complete one reading exercise',href:'#/read',mins:5}
  ];
}
function missionDone(){ const t=todayKey(); const manual=ix.mission[t]||[];
  const types={words:'vocabulary',review:'flashcards',grammar:'grammar',listen:'listening',read:'reading'};
  const auto=Object.keys(types).filter(id=>todayActivity().some(a=>a.type===types[id]&&a.language===profile.active));
  return Array.from(new Set([...manual,...auto])); }
function markMission(id){ const t=todayKey(); ix.mission[t]=Array.from(new Set([...(ix.mission[t]||[]),id])); saveIx(); }
function shell(title,sub,body){
  document.documentElement.style.setProperty('--ix-accent',ACCENT[profile.active]||'#4667d5');
  setApp(`<div class="ix">${body}</div>`);
}
function modeBar(){
  return `<div class="ix-modebar" role="group" aria-label="Interface mode">
    ${['simple','complete','advanced'].map(m=>`<button type="button" class="ix-chipbtn${mode()===m?' on':''}" data-ixmode="${m}">${m[0].toUpperCase()+m.slice(1)}</button>`).join('')}
    <button type="button" class="ix-chipbtn" id="ixGamify" aria-pressed="${gamify()}">${gamify()?'🎮 Gamification on':'Gamification off'}</button>
  </div>`;
}
function bindModeBar(){
  $$('[data-ixmode]').forEach(b=>b.onclick=()=>{ix.mode=b.dataset.ixmode;saveIx();render();});
  const g=$('#ixGamify'); if(g)g.onclick=()=>{ix.gamify=!gamify();saveIx();render();};
}
const poolCache={};
async function pool(){
  const code=profile.active, lvl=activeLevel(), key=code+'|'+lvl;
  if(poolCache[key])return poolCache[key];
  let entries=[];
  try{ const ds=await loadImportedLevel(code,lvl); if(ds&&ds.entries&&ds.entries.length>20) entries=ds.entries.filter(v=>v.headword&&v.gloss); }catch(e){}
  if(!entries.length){ const pack=await loadPack(code); entries=pack?pack.vocab.filter(v=>v.headword&&v.gloss):[]; }
  /* Attach real Tatoeba examples (lazy, one file per language). Index by
     headword; scan sentences once with substring/word lookups. */
  try{
    const exPack=await loadExamples(code);
    if(exPack&&exPack.entries&&entries.some(v=>!v.example)){
      const byHead=new Map(); entries.forEach(v=>{if(!byHead.has(v.headword))byHead.set(v.headword,v);});
      const cjk=(code==='ja'||code==='zh');
      for(const ex of exPack.entries){
        if(!ex.target)continue;
        const cand=new Set();
        if(cjk){ const t=ex.target; for(let i=0;i<t.length;i++)for(let l=1;l<=6&&i+l<=t.length;l++)cand.add(t.slice(i,i+l)); }
        else ex.target.toLowerCase().replace(/[^\p{L}\p{N}' -]/gu,' ').split(/[\s-]+/).forEach(w=>{if(w)cand.add(w);});
        for(const c of cand){ const v=byHead.get(c)||byHead.get(c[0].toUpperCase()+c.slice(1));
          if(v&&!v.example)v.example={target:ex.target,en:ex.en||'',source:'Tatoeba'}; }
      }
    }
  }catch(e){}
  poolCache[key]=entries; return entries;
}
function distractors(entries,correct,n){
  const out=[]; const seen=new Set([correct.gloss]);
  for(const v of shuffle(entries)){ if(out.length>=n)break; if(v.gloss&&!seen.has(v.gloss)){seen.add(v.gloss);out.push(v);} }
  return out;
}
/* Prominent Vocabulary List / Grammar List entry cards (ix5).
   Shown on Today (homepage) and at the top of Learn so the lists are
   reachable in one tap from the main website, labelled for the
   currently selected language + level. */
function frameworkRange(L){ return L.framework==='JLPT'?'JLPT N5–N1':L.framework==='HSK'?'HSK 1–9':'CEFR A1–C2'; }
function listCards(){
  const L=activeLang(), lvl=activeLevel(), range=frameworkRange(L);
  return `<section class="ix-listcards" aria-label="${esc(L.name)} vocabulary and grammar lists">
    <a class="ix-listcard" href="#/vocab">
      <span class="ix-listcard-icon" aria-hidden="true">📚</span>
      <span class="ix-listcard-body">
        <strong>${esc(L.name)} Vocabulary List</strong>
        <small>Browse &amp; search ${esc(L.name)} words (${esc(L.native)}) · ${range} · you are at ${esc(lvl)}. Pronunciation, meanings, examples, ★ favourites, ✓ learned.</small>
      </span>
      <span class="ix-listcard-cta">Open vocabulary list →</span>
    </a>
    <a class="ix-listcard" href="#/grammar">
      <span class="ix-listcard-icon" aria-hidden="true">📝</span>
      <span class="ix-listcard-body">
        <strong>${esc(L.name)} Grammar List</strong>
        <small>Browse &amp; search ${esc(L.name)} grammar patterns · ${range} · you are at ${esc(lvl)}. Explanations, formation, examples &amp; common mistakes.</small>
      </span>
      <span class="ix-listcard-cta">Open grammar list →</span>
    </a>
  </section>`;
}
/* ---------- TODAY ---------- */
async function viewToday(){
  const L=activeLang(), lvl=activeLevel(), due=dueCards(profile.active).length;
  const learned=learnedCount(profile.active), streak=streakDays(), today=todayActivity().filter(a=>a.language===profile.active).length;
  const goalMins=profile.minutes||20, doneMins=mission().filter(m=>missionDone().includes(m.id)).reduce((x,m)=>x+m.mins,0);
  const pct=Math.min(100,Math.round(doneMins/Math.max(1,goalMins)*100));
  const done=missionDone(), week=weekActivity(), maxW=Math.max(1,...week.map(w=>w.n));
  const last=[...activity].reverse().find(a=>a.language===profile.active)||null;
  const typeRoute={vocabulary:'#/play',flashcards:'#/cards',grammar:'#/grammar-lab',listening:'#/listen',reading:'#/read',speaking:'#/speak',exam:'#/exam-lab',writing:'#/writing-academy',typing:'#/typing'};
  const contHref=last?(typeRoute[last.type]||'#/learn'):'#/learn';
  const missionPct=Math.round(missionDone().length/mission().length*100);
  const simple=mode()==='simple';
  shell('Today','',`
  <section class="ix-hero">
    <div><p class="ix-eyebrow">${esc(L.name)} · ${esc(L.native)} · ${esc(lvl)}</p>
    <h1>Ready to learn something new today?</h1>
    <p class="ix-sub">${esc(MOTIVATION[new Date().getDate()%MOTIVATION.length])}</p>
    <div class="ix-search"><input id="ixSearch" type="search" placeholder="Search words, grammar, tools…" aria-label="Search" autocomplete="off">
    <div id="ixSuggest" class="ix-suggest" hidden></div></div></div>
    <div class="ix-goal"><span>Today's goal</span><strong>${doneMins} / ${goalMins} mission minutes</strong>
      <div class="ix-track"><span style="width:${pct}%"></span></div>
      <small>${gamify()?('⭐ '+xpTotal()+' XP · 🔥 '+streak+'-day streak · '):''}${learned} ${esc(L.name)} words learned · ${today} actions today</small>
      <label class="ix-levelpick">Level <select id="ixLevel">${L.levels.map(l=>`<option ${l===lvl?'selected':''}>${l}</option>`).join('')}</select></label></div>
  </section>
  ${listCards()}
  ${modeBar()}
  <section class="ix-grid2">
    <article class="ix-panel"><h2>▶ Continue learning</h2>
      <p>${last?('Last completed: <strong>'+esc(last.type)+'</strong> — '+esc(last.detail||'')+' ('+esc(todayKey(last.date))+')'):'Start your first lesson — it takes two minutes.'}</p>
      <p class="ix-muted">${esc(L.name)} · ${esc(lvl)} · ${due} flashcards due · mission ${missionDone().length}/${mission().length} (${missionPct}%)</p>
      <div class="ix-track ix-track-dark"><span style="width:${missionPct}%"></span></div>
      <a class="btn" href="${esc(contHref)}">Continue</a> <a class="btn secondary" href="#/planner">Study planner</a></article>
    <article class="ix-panel"><h2>🎯 Today's learning mission</h2>
      ${mission().map(m=>`<label class="ix-task"><input type="checkbox" data-mission="${m.id}" ${done.includes(m.id)?'checked':''}>
        <span>${m.icon} ${esc(m.label)} <small>${m.mins} min</small></span><a href="${m.href}">Start →</a></label>`).join('')}
    </article>
  </section>
  <section class="ix-quick">
    ${[['📚','Learn','Words, grammar, characters','#/learn'],['🎴','Review',due+' cards due now','#/cards'],['🗣️','Speak','Prompts & role-play','#/speak'],['⏱️','Test','Unofficial exam practice','#/exam-lab']]
      .map(q=>`<a class="ix-quickcard" href="${q[3]}"><span>${q[0]}</span><strong>${q[1]}</strong><small>${q[2]}</small></a>`).join('')}
  </section>
  ${(simple||!gamify())?`<section class="ix-grid2"><article class="ix-panel"><h2>📈 This week</h2><div class="ix-week">${week.map(w=>`<div><span style="height:${Math.max(6,Math.round(w.n/maxW*64))}px"></span><small>${w.label}<br>${w.n}</small></div>`).join('')}</div></article></section>`:`<section class="ix-grid2">
    <article class="ix-panel"><h2>📈 This week</h2><div class="ix-week">${week.map(w=>`<div><span style="height:${Math.max(6,Math.round(w.n/maxW*64))}px"></span><small>${w.label}<br>${w.n}</small></div>`).join('')}</div></article>
    <article class="ix-panel"><h2>🏅 Achievements</h2><div class="ix-badges">${badges().slice(0,8).map(b=>`<span class="${b[2]?'on':''}" title="${b[2]?'Earned':'Not yet'}">${b[0]} ${b[1]}</span>`).join('')}</div>
    <p><a href="#/progress">See all progress →</a></p></article>
  </section>`}
  ${mode()==='advanced'?`<section class="ix-panel"><h2>🔬 Advanced tools</h2><p>
    <a href="#/grammar-map">Grammar map</a> · <a href="#/labs">Morphology labs</a> · <a href="#/dictionary">Dictionary</a> ·
    <a href="#/quality">Data quality</a> · <a href="#/universe">All 12 systems</a> · <a href="#/dashboard-classic">Classic dashboard</a></p></section>`:''}
  `);
  bindModeBar();
  const lp=$('#ixLevel'); if(lp)lp.onchange=()=>{profile.levels[profile.active]=lp.value;saveProfile();syncHeader();render();};
  $$('[data-mission]').forEach(c=>c.onchange=()=>{ const t=todayKey();
    if(c.checked){markMission(c.dataset.mission);awardOnce('mission:'+t+':'+profile.active+':'+c.dataset.mission,5,'Mission task');}
    else {ix.mission[t]=(ix.mission[t]||[]).filter(x=>x!==c.dataset.mission);saveIx();} });
  const inp=$('#ixSearch'), sug=$('#ixSuggest');
  const tools=[['Vocabulary','#/vocab'],['Grammar','#/grammar'],['Flashcards','#/cards'],['Reading','#/read'],['Listening','#/listen'],['Speaking','#/speak'],['Exam practice','#/exam-lab'],['Study planner','#/planner'],['Progress','#/progress'],['Kanji','#/kanji'],['Dictionary','#/dictionary'],['Teacher','#/teacher']];
  let sugSeq=0;
  inp.addEventListener('input',async()=>{
    const raw=inp.value.trim(), q=raw.toLowerCase(), my=++sugSeq;
    if(!q){sug.hidden=true;return;}
    const hits=tools.filter(t=>t[0].toLowerCase().includes(q));
    sug.innerHTML=hits.map(t=>`<a href="${t[1]}">${t[0]}</a>`).join('')+
      `<a href="#/vocab?q=${encodeURIComponent(raw)}&level=all">Search “${esc(raw)}” in vocabulary →</a>
       <a href="#/grammar?q=${encodeURIComponent(raw)}">Search grammar →</a>`;
    sug.hidden=false;
    try{ const entries=await pool(); if(my!==sugSeq)return;
      const words=entries.filter(v=>(v._search||(v.headword+' '+v.gloss)).toLowerCase().includes(q)).slice(0,5);
      if(words.length)sug.innerHTML=words.map(v=>`<a href="#/vocab?q=${encodeURIComponent(v.headword)}&level=all"><strong>${esc(v.headword)}</strong> — ${esc(glossShort(v.gloss))}</a>`).join('')+sug.innerHTML;
    }catch(e){}
  });
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter'&&inp.value.trim()) location.hash='#/vocab?q='+encodeURIComponent(inp.value.trim())+'&level=all'; if(e.key==='Escape') sug.hidden=true; });
}
/* ---------- HUBS ---------- */
function hub(title,sub,cards){
  shell(title,sub,`<h1 class="ix-h1">${title}</h1><p class="ix-sub">${sub}</p>${modeBar()}
  <section class="ix-tools">${cards.map(c=>`<a class="ix-tool" href="${c[3]}"><span>${c[0]}</span><strong>${c[1]}</strong><small>${c[2]}</small></a>`).join('')}</section>`);
  bindModeBar();
}
function viewLearn(){ const L=activeLang(), lvl=activeLevel();
  const all=[
  ['Aa','Vocabulary games','7 interactive modes with real words','#/play'],
  ['🧩','Grammar lab','Explanations + interactive exercises','#/grammar-lab'],
  ['🈶','Characters','Kanji / hanzi / scripts','#/characters'],
  ['📖','Reading','Comfortable reader with translation','#/read'],
  ['🎧','Listening','Play, repeat, transcript','#/listen'],
  ['🧭','Curriculum','Level-by-level path','#/curriculum']];
  const cards=mode()==='simple'?all.slice(0,4):all;
  shell('Learn','',`<h1 class="ix-h1">📚 Learn</h1><p class="ix-sub">Build new knowledge, one clear lesson at a time. Showing <strong>${esc(L.name)}</strong> (${esc(L.native)}) · ${esc(lvl)} — switch language in the top bar and these lists follow.</p>${modeBar()}
  ${listCards()}
  <section class="ix-tools">${cards.map(c=>`<a class="ix-tool" href="${c[3]}"><span>${c[0]}</span><strong>${c[1]}</strong><small>${c[2]}</small></a>`).join('')}</section>`);
  bindModeBar(); }
function viewPractice(){ const all=[
  ['🎴','Flashcards','Flip, grade, spaced repetition','#/cards'],
  ['Aa','Vocabulary games','Guess, match, type, listen','#/play'],
  ['🗣️','Speaking','Prompts, role-play, recording','#/speak'],
  ['✍️','Writing academy','Guided writing practice','#/writing-academy'],
  ['⌨️','Typing','Type words fast and accurately','#/typing'],
  ['💬','Chat practice','Scripted conversation bot','#/chat'],
  ['🏋️','Drills','Mixed quick drills','#/drills'],
  ['⏱️','Exam practice','Timed unofficial tests','#/exam-lab']];
  hub('🎯 Practice','Turn knowledge into skill.',mode()==='simple'?all.slice(0,4):all); }
function viewExplore(){
  const cards=LANG_CODES.map(c=>{const L=LANGS[c];return [`<span style="color:${ACCENT[c]}">●</span>`,L.name+' · '+L.native,L.framework+' '+(L.framework==='JLPT'?'N5–N1':L.framework==='HSK'?'1–9':'A1–C2')+' — tap to switch & learn','#/'+'today'];});
  shell('Explore','',`<h1 class="ix-h1">🌍 Explore</h1><p class="ix-sub">Six languages, twelve systems, one world. Mandarin uses the full HSK 1–9 framework in this app (HSK 7–9 = advanced band); content is labelled by its source level.</p>${modeBar()}
  <section class="ix-tools">${LANG_CODES.map(c=>{const L=LANGS[c];return `<button type="button" class="ix-tool" data-lang="${c}"><span style="color:${ACCENT[c]}">●</span><strong>${esc(L.name)} · ${esc(L.native)}</strong><small>${esc(L.framework)} ${L.framework==='JLPT'?'N5–N1':L.framework==='HSK'?'1–9':'A1–C2'} · ${esc(L.blurb)}</small></button>`;}).join('')}</section>
  <section class="ix-panel"><h2>All systems</h2><p><a href="#/universe">◎ Universe — all 12 systems</a> · <a href="#/dictionary">Dictionary</a> · <a href="#/grammar-map">Grammar map</a> · <a href="#/labs">Morphology labs</a> · <a href="#/culture">Culture & phrases</a> · <a href="#/teacher">Personal teacher</a> · <a href="#/sources">Sources & licences</a></p></section>`);
  bindModeBar();
  $$('[data-lang]').forEach(b=>b.onclick=()=>{profile.active=b.dataset.lang;if(!profile.targets.includes(profile.active))profile.targets.push(profile.active);saveProfile();syncHeader();location.hash='#/today';render();});
}
function viewProgressHub(){
  const week=weekActivity(), maxW=Math.max(1,...week.map(w=>w.n));
  const weak=weakAreas(5);
  shell('Progress','',`<h1 class="ix-h1">📈 Progress</h1><p class="ix-sub">Real activity only — nothing here is invented.</p>${modeBar()}
  <section class="ix-stats">
    ${gamify()?`<div><strong>${xpTotal()}</strong><span>XP (single total)</span></div><div><strong>🔥 ${streakDays()}</strong><span>day streak</span></div>`:''}
    <div><strong>${learnedCount(profile.active)}</strong><span>${esc(activeLang().name)} words learned</span></div>
    <div><strong>${learnedCount()}</strong><span>words learned (all languages)</span></div>
    <div><strong>${dueCards(profile.active).length}</strong><span>cards due</span></div>
    <div><strong>${accuracyPct(profile.active)==null?'—':accuracyPct(profile.active)+'%'}</strong><span>${esc(activeLang().name)} accuracy</span></div>
    <div><strong>${accuracyPct()==null?'—':accuracyPct()+'%'}</strong><span>accuracy (all languages)</span></div>
    <div><strong>${langActivity(profile.active).length} / ${activity.length}</strong><span>actions (this language / all)</span></div>
  </section>
  <section class="ix-grid2">
    <article class="ix-panel"><h2>This week</h2><div class="ix-week">${week.map(w=>`<div><span style="height:${Math.max(6,Math.round(w.n/maxW*64))}px"></span><small>${w.label}<br>${w.n}</small></div>`).join('')}</div>
    <h3>Weekly challenge</h3><p>${gamify()?('Complete 5 lessons this week: <strong>'+Math.min(5,langActivity(profile.active).filter(a=>Date.now()-new Date(a.date)<7*864e5&&['vocabulary','grammar','reading','listening','exam','flashcards'].includes(a.type)).length)+' / 5</strong>'):'Gamification is off — progress above is plain activity.'}</p></article>
    <article class="ix-panel">${gamify()?`<h2>🏅 Achievements & milestones</h2><div class="ix-badges">${badges().map(b=>`<span class="${b[2]?'on':''}">${b[0]} ${b[1]}</span>`).join('')}</div>`:''}
    ${weak.length?('<h3>Weak areas</h3><ul>'+weak.map(w=>'<li>'+esc(w[0])+' ('+w[1]+' mistakes)</li>').join('')+'</ul>'):''}
    <p><a href="#/progress-classic">Detailed analytics, export & import →</a> · <a href="#/planner">Study planner</a></p></article>
  </section>`);
  bindModeBar();
}
/* ---------- VOCABULARY GAMES ---------- */
const MODES=[['cards','🃏 Visual cards'],['guess','❓ Guess meaning'],['blank','✏️ Fill blank'],['match','🧲 Match pairs'],['typing','⌨️ Typing'],['listening','🎧 Listening'],['daily','🌟 Daily challenge']];
async function viewPlay(param){
  const seq=++routeSeq; ix.lastRoute='#/play'; saveIx();
  const modeId=MODES.some(m=>m[0]===param)?param:'guess';
  shell('Play','',`<h1 class="ix-h1">Aa Vocabulary games</h1><p class="ix-sub">${esc(activeLang().name)} · ${esc(activeLevel())} · real records from the library, loaded on demand.</p>
  <div class="ix-modebar">${MODES.map(m=>`<a class="ix-chipbtn${m[0]===modeId?' on':''}" href="#/play/${m[0]}">${m[1]}</a>`).join('')}</div>
  <div id="ixStage"><div class="loading">Loading ${esc(activeLevel())} words…</div></div>`);
  const entries=await pool(); if(seq!==routeSeq)return;
  const stage=$('#ixStage'); if(!stage)return;
  if(entries.length<8){stage.innerHTML='<div class="notice error">Not enough words loaded for this level. Try another level or language.</div>';return;}
  const L=activeLang();
  let finished=false; const finish=(score,total,label)=>{ if(finished)return; finished=true; logActivity('vocabulary',label,total?Math.round(score/total*100):null); award(score*2,label); markMission('words');
    stage.innerHTML=`<article class="ix-panel ix-center"><h2>🎉 ${esc(label)} complete</h2><p class="ix-big">${score} / ${total}</p>
    <p><button class="btn" id="ixAgain">Play again</button> <a class="btn secondary" href="#/cards">Review flashcards</a> <a class="btn secondary" href="#/today">Today</a></p></article>`; const ab=$('#ixAgain'); if(ab)ab.onclick=()=>viewPlay(modeId); };
  const againBtn=()=>{const b=$('#ixAgain');if(b)b.onclick=()=>viewPlay(modeId);};
  if(modeId==='cards'||modeId==='daily'){
    const set=sample(entries,modeId==='daily'?10:12); let i=0,known=0;
    const draw=()=>{ if(i>=set.length)return finish(known,set.length,modeId==='daily'?'Daily vocabulary challenge':'Visual cards');
      const v=set[i];
      stage.innerHTML=`<article class="ix-panel ix-center"><small>${i+1} / ${set.length} · ${esc(v.level||activeLevel())} ${esc(v.pos||'')}</small>
      <p class="ix-word" lang="${profile.active}">${esc(v.headword)}</p>
      <p class="ix-muted">${esc([v.reading,v.transcription].filter(Boolean).join(' · '))}</p>
      <div id="ixReveal" hidden><p class="ix-meaning">${esc(v.gloss)}</p>
      ${v.example&&v.example.target?`<p>${esc(v.example.target)}<br><small>${esc(v.example.en||'')}</small></p>`:''}</div>
      <p><button class="btn secondary" id="ixSpeak">▶ Listen (synthetic)</button>
      <button class="btn" id="ixShow">Show meaning</button></p>
      <p id="ixGrade" hidden><button class="btn" data-g="1">I know this</button>
      <button class="btn secondary" data-g="0">Need more practice</button></p></article>`;
      $('#ixSpeak').onclick=()=>speak(v.headword,profile.active);
      $('#ixShow').onclick=()=>{$('#ixReveal').hidden=false;$('#ixGrade').hidden=false;$('#ixShow').hidden=true;};
      $$('[data-g]').forEach(b=>b.onclick=()=>{ $$('[data-g]').forEach(x=>x.disabled=true); const ok=b.dataset.g==='1'; if(ok)known++;
        const card=vocabCard(v,profile.active); sm2Grade(card,ok?'good':'again'); saveSrs();
        if(ok){vocabState[v.id]=Object.assign({},vocabState[v.id],{learned:true,lang:profile.active});saveVocab();}
        i++; draw(); });
    }; draw(); return;
  }
  if(modeId==='match'){
    const set=sample(entries,6); let sel=null,matched=0,tries=0;
    const rights=shuffle(set);
    stage.innerHTML=`<article class="ix-panel"><p>Tap a word, then its meaning. Matched <strong id="ixM">0</strong> / 6</p>
    <div class="ix-match"><div>${set.map((v,i)=>`<button class="ix-opt" data-l="${i}">${esc(v.headword)}</button>`).join('')}</div>
    <div>${rights.map(v=>`<button class="ix-opt" data-r="${esc(v.id)}" title="${esc(v.gloss)}">${esc(glossShort(v.gloss))}</button>`).join('')}</div></div>
    <p id="ixMsg" aria-live="polite"></p></article>`;
    $$('[data-l]').forEach(b=>b.onclick=()=>{sel=set[+b.dataset.l];$$('[data-l]').forEach(x=>x.classList.remove('sel'));b.classList.add('sel');});
    $$('[data-r]').forEach(b=>b.onclick=()=>{ if(!sel){$('#ixMsg').textContent='Choose a word first.';return;} tries++;
      if(b.dataset.r===sel.id){b.classList.add('correct');b.disabled=true;$$('[data-l]').forEach(x=>{if(set[+x.dataset.l].id===sel.id)x.disabled=true;});matched++;$('#ixM').textContent=matched;$('#ixMsg').textContent='✓ Correct';
        vocabState[sel.id]=Object.assign({},vocabState[sel.id],{learned:true,lang:profile.active});saveVocab();sel=null;
        if(matched===6)setTimeout(()=>finish(6,Math.max(6,tries),'Match pairs'),600);
      } else {b.classList.add('wrong');$('#ixMsg').textContent='✗ Not that one — try again.';recordMistake('vocabulary','match',sel.headword,b.textContent,sel.gloss);} });
    return;
  }
  /* guess / blank / typing / listening share a 10-question loop */
  const exEntries=entries.filter(v=>v.example&&v.example.target&&v.example.target.includes(v.headword));
  const set=sample((modeId==='blank'||modeId==='listening')&&exEntries.length>=10?exEntries:entries,10); let i=0,score=0;
  const draw=()=>{ if(i>=set.length)return finish(score,set.length,MODES.find(m=>m[0]===modeId)[1]);
    const v=set[i]; const opts=shuffle([v,...distractors(entries,v,3)]);
    let prompt='';
    if(modeId==='guess') prompt=`<p class="ix-word" lang="${profile.active}">${esc(v.headword)}</p><p class="ix-muted">${esc([v.reading,v.transcription].filter(Boolean).join(' · '))}</p><p>What does it mean?</p>`;
    if(modeId==='listening') prompt=`<p class="ix-word">🎧</p><p><button class="btn" id="ixPlay">▶ Play sentence (synthetic speech)</button></p><p>Which word is in the sentence, and what does it mean?</p>`;
    if(modeId==='blank'){ const ex=v.example&&v.example.target?v.example.target:''; 
      prompt=ex&&ex.includes(v.headword)?`<p class="ix-sentence">${esc(ex.replace(v.headword,'＿＿＿'))}</p><p class="ix-muted">${esc(v.example.en||'')}</p><p>Which word completes the sentence?</p>`
        :`<p class="ix-sentence">“${esc(v.gloss)}”</p><p>Which word means this?</p>`; }
    if(modeId==='typing') prompt=`<p class="ix-meaning">${esc(v.gloss)}</p><p class="ix-muted">${esc(v.pos||'')} · ${esc(v.level||'')}</p>
      <p><input id="ixType" class="ix-input" placeholder="Type the ${esc(L.name)} word" autocomplete="off" aria-label="Type the word">
      <button class="btn" id="ixCheck">Check</button> <button class="btn secondary" id="ixHint">Hint</button></p>
      <p class="ix-muted">Accents and articles are optional${profile.active==='zh'?' · pinyin without tone marks is accepted':''}.</p>`;
    stage.innerHTML=`<article class="ix-panel ix-center"><small>Question ${i+1} / ${set.length} · Score ${score}</small>${prompt}
    ${modeId==='typing'?'':`<div class="ix-opts">${opts.map(o=>`<button class="ix-opt" data-id="${esc(o.id)}">${esc(modeId==='blank'?o.headword:glossShort(o.gloss))}</button>`).join('')}</div>`}
    <div id="ixFeed" aria-live="polite"></div></article>`;
    const feed=(ok,chosen)=>{ if(ok)score++; else recordMistake('vocabulary',modeId,v.headword,chosen,v.gloss);
      $('#ixFeed').innerHTML=`<p class="${ok?'ix-ok':'ix-bad'}">${ok?'✓ Correct!':'✗ Correct answer: <strong>'+esc(modeId==='blank'||modeId==='typing'?v.headword:v.gloss)+'</strong>'}</p>
      <p>${esc(v.headword)} ${esc(v.reading||'')} — ${esc(v.gloss)}${v.example&&v.example.target?'<br>'+esc(v.example.target)+' <small>'+esc(v.example.en||'')+'</small>':''}</p>
      <button class="btn" id="ixNext">${i+1>=set.length?'See result':'Next →'}</button>`;
      $('#ixNext').onclick=()=>{i++;draw();}; $('#ixNext').focus(); };
    if(modeId==='listening'){ const p=$('#ixPlay'); const txt=(v.example&&v.example.target)||v.headword; p.onclick=()=>speak(txt,profile.active); }
    if(modeId==='typing'){ let answered=false; const check=()=>{if(answered)return;answered=true;const val=$('#ixType').value.trim();
        const ok=[v.headword,v.reading,v.transcription].filter(Boolean).some(x=>normAns(val)===normAns(x));
        feed(ok,val);};
      $('#ixCheck').onclick=check; $('#ixHint').onclick=()=>{$('#ixFeed').innerHTML='<p>Starts with <strong>'+esc(v.headword.slice(0,1))+'</strong>'+(v.reading?' · reading hint: '+esc(v.reading.slice(0,2))+'…':'')+'</p>';};
      $('#ixType').addEventListener('keydown',e=>{if(e.key==='Enter')check();}); $('#ixType').focus(); }
    else $$('.ix-opt').forEach(b=>b.onclick=()=>{ $$('.ix-opt').forEach(x=>x.disabled=true);
      const ok=b.dataset.id===v.id; b.classList.add(ok?'correct':'wrong'); feed(ok,b.textContent); });
  }; draw();
}
/* ---------- FLASHCARDS ---------- */
async function viewCards(){
  const seq=++routeSeq; ix.lastRoute='#/cards'; saveIx();
  shell('Cards','',`<h1 class="ix-h1">🎴 Flashcards</h1><p class="ix-sub">Your existing spaced-repetition schedule — preserved exactly.</p><div id="ixStage"><div class="loading">Preparing your deck…</div></div>`);
  let deck=dueCards(profile.active);
  if(!deck.length){ const stage0=$('#ixStage');
    stage0.innerHTML=`<article class="ix-panel ix-center"><h2>No cards due 🎉</h2>
    <p>Nothing is scheduled right now. Start new ${esc(activeLevel())} cards only if you want to — opening this page creates nothing.</p>
    <p><button class="btn" id="ixNewCards">Start ${Math.min(20,profile.newPerDay||10)} new cards</button> <a class="btn secondary" href="#/today">Today</a></p></article>`;
    $('#ixNewCards').onclick=async()=>{ const entries=await pool(); if(seq!==routeSeq)return;
      deck=sample(entries.filter(v=>!srs.cards[v.id]),Math.min(20,profile.newPerDay||10)).map(v=>vocabCard(v,profile.active)); saveSrs(); startDeck(); };
    return; }
  deck=deck.slice(0,Math.max(10,profile.maxReviews||50));
  startDeck();
  function startDeck(){
  const stage=$('#ixStage'); if(!stage)return;
  let i=0,flipped=false; const graded=new Set(); const stats={known:0,practice:0,difficult:0,again:0,skipped:0};
  const draw=()=>{ if(i>=deck.length){ logActivity('flashcards','review session',graded.size?Math.round(stats.known/graded.size*100):null); award(stats.known*2,'Flashcard review'); markMission('review');
      stage.innerHTML=`<article class="ix-panel ix-center"><h2>🎉 Review complete</h2>
      <div class="ix-stats"><div><strong>${stats.known}</strong><span>known</span></div><div><strong>${stats.practice}</strong><span>more practice</span></div>
      <div><strong>${stats.difficult}</strong><span>difficult</span></div><div><strong>${stats.again}</strong><span>review again soon</span></div>
      <div><strong>${stats.skipped}</strong><span>skipped (not graded)</span></div></div>
      <p class="ix-muted">Next reviews are scheduled by the same SM-2 algorithm as before.</p>
      <p><a class="btn" href="#/today">Today</a> <a class="btn secondary" href="#/flashcards">Classic flashcards & export</a></p></article>`; return; }
    const c=deck[i];
    stage.innerHTML=`<article class="ix-panel ix-center"><small>Card ${i+1} / ${deck.length}</small>
    <div class="ix-flip" id="ixFlip" tabindex="0" role="button" aria-label="Flip card">
      <div class="ix-flip-in"><div class="ix-face"><p class="ix-word">${esc(c.front)}</p><small>Tap to reveal</small></div>
      <div class="ix-face ix-back"><p class="ix-meaning">${esc(c.back)}</p>${c.extra?`<p>${esc(c.extra)}</p>`:''}</div></div></div>
    <p><button class="btn secondary" id="ixPrev" ${i===0?'disabled':''}>← Previous</button>
    <button class="btn secondary" id="ixSpeak">▶ Listen</button>
    <button class="btn secondary" id="ixNextCard">Next →</button></p>
    <p class="ix-muted" id="ixFlipHint">${graded.has(c.id)?'Already graded this session — view only.':'Flip the card first, then grade honestly.'}</p>
    <div class="ix-grades">
      <button class="btn" data-grade="easy" data-k="known" disabled>✓ I know this</button>
      <button class="btn secondary" data-grade="good" disabled data-k="practice">Need more practice</button>
      <button class="btn secondary" data-grade="hard" disabled data-k="difficult">Difficult</button>
      <button class="btn secondary" data-grade="again" disabled data-k="again">Review again</button>
    </div></article>`;
    flipped=false;
    const flip=$('#ixFlip'); const doFlip=()=>{flip.classList.toggle('flipped');flipped=flip.classList.contains('flipped');
      if(flipped&&!graded.has(c.id))$$('[data-grade]').forEach(b=>b.disabled=false);};
    flip.onclick=doFlip; flip.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();doFlip();}};
    $('#ixSpeak').onclick=()=>speak(c.front,profile.active);
    $('#ixPrev').onclick=()=>{if(i>0){i--;draw();}};
    $('#ixNextCard').onclick=()=>{if(!graded.has(c.id))stats.skipped++;i++;draw();};
    $$('[data-grade]').forEach(b=>b.onclick=()=>{ if(!flipped||graded.has(c.id))return; graded.add(c.id);
      $$('[data-grade]').forEach(x=>x.disabled=true);
      sm2Grade(c,b.dataset.grade); saveSrs(); stats[b.dataset.k]++; i++; draw(); });
  }; draw();
  }
}
/* ---------- GRAMMAR LAB ---------- */
async function viewGrammarLab(){
  const seq=++routeSeq; ix.lastRoute='#/grammar-lab'; saveIx();
  shell('Grammar','',`<h1 class="ix-h1">🧩 Grammar lab</h1><p class="ix-sub">${esc(activeLang().name)} · ${esc(activeLevel())}</p><div id="ixStage"><div class="loading">Loading grammar…</div></div>`);
  const {points}=await mergedGrammar(profile.active); if(seq!==routeSeq)return;
  const stage=$('#ixStage'); if(!stage)return;
  let levelFilter=activeLevel(), topicFilter='';
  let list=[], idx=0, score=0, done=0; const answeredPts=new Set();
  const applyFilter=()=>{ list=points.filter(p=>(levelFilter==='all'||normLevel(p.level)===normLevel(levelFilter))&&(!topicFilter||p.category===topicFilter));
    if(!list.length)list=points; idx=Math.min(idx,list.length-1); };
  applyFilter();
  if(!list.length){stage.innerHTML='<div class="notice error">No grammar points loaded.</div>';return;}
  const draw=()=>{ const p=list[idx%list.length];
    const ex=p.exercise||(Array.isArray(p.exercises)?p.exercises[0]:null);
    const related=list.filter(x=>x!==p&&(x.category===p.category)).slice(0,3);
    const topics=[...new Set(points.map(x=>x.category).filter(Boolean))].sort();
    stage.innerHTML=`<article class="ix-panel">
    <div class="ix-modebar"><label>Level <select id="ixGLevel"><option value="all">All levels</option>${activeLang().levels.map(l=>`<option ${l===levelFilter?'selected':''}>${l}</option>`).join('')}</select></label>
    <label>Topic <select id="ixGTopic"><option value="">All topics</option>${topics.map(t=>`<option ${t===topicFilter?'selected':''}>${esc(t)}</option>`).join('')}</select></label>
    <span class="ix-muted">${idx+1} / ${list.length} in this filter</span></div>
    <small>${esc(p.level||'')} · ${esc(p.category||'grammar')} · Score ${score}/${done}</small>
    <h2>${esc(p.title)}</h2>
    <p><strong>Structure:</strong> <code>${esc(p.form||p.pattern||'')}</code></p>
    <p>${esc(p.explanation||p.meaning||'')}</p><p><strong>When to use it:</strong> ${esc(p.usage||p.when||('Use this '+(p.category||'pattern')+' pattern at '+ (p.level||activeLevel()) +' level when the structure above fits your sentence.'))}</p>
    ${(p.examples||[]).slice(0,4).map(e=>`<div class="ix-example"><span lang="${profile.active}">${esc(e.target||e.sentence||'')}</span>
      <button class="btn secondary small" data-say="${esc(e.target||e.sentence||'')}">▶</button><br><small>${esc(e.en||e.translation||'')} ${esc(e.note||'')}</small></div>`).join('')}
    ${(p.commonErrors||p.common_mistakes||[]).length?`<h3>⚠️ Common mistakes</h3><ul>${(p.commonErrors||p.common_mistakes).map(e=>`<li>${esc(typeof e==='string'?e:(e.error||e.text||''))}</li>`).join('')}</ul>`:''}
    ${related.length?`<p class="ix-muted">Related: ${related.map(r=>`<button type="button" class="ix-chipbtn" data-related="${esc(r.id||r.title)}">${esc(r.title)}</button>`).join(' ')}</p>`:''}
    ${ex&&ex.options?`<h3>✏️ Try it</h3><p>${esc(ex.question||ex.prompt||'')}</p>
      <div class="ix-opts">${ex.options.map((o,i)=>`<button class="ix-opt" data-i="${i}">${esc(o)}</button>`).join('')}</div>
      <div id="ixFeed" aria-live="polite"></div>`:'<p class="ix-muted">No exercise attached to this point yet — read the examples aloud, then continue.</p>'}
    <p><button class="btn" id="ixNextG">Next grammar point →</button> <a class="btn secondary" href="#/grammar">All grammar</a></p></article>`;
    $$('[data-say]').forEach(b=>b.onclick=()=>speak(b.dataset.say,profile.active));
    const gl=$('#ixGLevel'), gt=$('#ixGTopic');
    if(gl)gl.onchange=()=>{levelFilter=gl.value;idx=0;applyFilter();draw();};
    if(gt)gt.onchange=()=>{topicFilter=gt.value;idx=0;applyFilter();draw();};
    $$('[data-related]').forEach(b=>b.onclick=()=>{const j=list.findIndex(x=>(x.id||x.title)===b.dataset.related);
      if(j>=0){idx=j;draw();window.scrollTo(0,0);}else{levelFilter='all';topicFilter='';applyFilter();
      idx=Math.max(0,list.findIndex(x=>(x.id||x.title)===b.dataset.related));draw();}});
    if(ex&&ex.options)$$('.ix-opt').forEach(b=>b.onclick=()=>{ if(answeredPts.has(p.id||p.title))return; answeredPts.add(p.id||p.title);
      $$('.ix-opt').forEach(x=>x.disabled=true); done++;
      const ok=+b.dataset.i===ex.answer; if(ok){score++;award(3,'Grammar exercise');} else recordMistake('grammar',p.title,ex.question,b.textContent,ex.options[ex.answer]);
      b.classList.add(ok?'correct':'wrong');
      $('#ixFeed').innerHTML=`<p class="${ok?'ix-ok':'ix-bad'}">${ok?'✓ Correct!':'✗ Not quite.'} ${esc((ex.explanations&&ex.explanations[+b.dataset.i])||ex.explanation||'')}</p>`;
      logActivity('grammar',p.title,ok?100:0); markMission('grammar'); });
    $('#ixNextG').onclick=()=>{idx=(idx+1)%list.length;draw();window.scrollTo(0,0);};
  }; draw();
}
/* ---------- SPEAKING / LISTENING / READING ---------- */
async function viewSpeak(){
  const seq=++routeSeq; ix.lastRoute='#/speak'; saveIx();
  const pack=await loadPack(profile.active); if(seq!==routeSeq)return;
  const items=(pack&&pack.speaking)||[];
  const cats=[['Daily conversation','Talk about your day: what you did, what you ate, how you feel.'],
    ['Role-play','You are at a station/shop/restaurant. Ask for help politely.'],
    ['Business','Introduce your project in 60 seconds: goal, progress, next step.'],
    ['Travel','Ask directions, buy a ticket, and check the time.'],
    ['Q & A','Answer: Why are you learning this language? What is your goal?']];
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  shell('Speak','',`<h1 class="ix-h1">🗣️ Speaking</h1><p class="ix-sub">${esc(activeLang().name)} · speak aloud — ${SR?'speech recognition is available in this browser.':'speech recognition is not available in this browser, so use self-check + recording playback.'}</p>
  <section class="ix-tools">${cats.map((c,i)=>`<button type="button" class="ix-tool" data-prompt="${i}"><strong>${c[0]}</strong><small>${c[1]}</small></button>`).join('')}
  ${items.map((s,i)=>`<button type="button" class="ix-tool" data-scenario="${i}"><strong>${esc(s.title)}</strong><small>${esc(s.scenario||'')} · ${esc(s.level||'')}</small></button>`).join('')}</section>
  <section class="ix-panel" id="ixSpeakStage"><h2>Choose a prompt above</h2><p class="ix-muted">Then speak for 30–60 seconds.</p></section>`);
  const stage=$('#ixSpeakStage');
  const open=(title,prompts,checklist)=>{
    stage.innerHTML=`<h2>${esc(title)}</h2><ol>${prompts.map(p=>`<li>${esc(p)}</li>`).join('')}</ol>
    ${checklist&&checklist.length?`<h3>Self-check</h3>${checklist.map(c=>`<label class="ix-task"><input type="checkbox"> <span>${esc(c)}</span></label>`).join('')}`:''}
    <p><button class="btn" id="ixRec">🎙️ ${SR?'Start speech recognition':'Record my voice'}</button>
    <button class="btn secondary" id="ixDone">✓ I practised this</button></p>
    <p id="ixTranscript" aria-live="polite"></p><audio id="ixAudio" controls hidden></audio>`;
    let logged=false;
    $('#ixDone').onclick=()=>{ if(logged)return; logged=true; $('#ixDone').disabled=true;
      logActivity('speaking',title+' (self-reported practice)',null);
      awardOnce('speak:'+todayKey()+':'+profile.active+':'+title,10,'Speaking practice');
      $('#ixTranscript').textContent='✓ Logged as self-reported practice (not a measured score). Well done.';};
    $('#ixRec').onclick=async()=>{
      if(SR){ const r=new SR(); r.lang=activeLang().tts; r.interimResults=true;
        r.onresult=e=>{ $('#ixTranscript').textContent='You said: '+Array.from(e.results).map(x=>x[0].transcript).join(' '); };
        r.onerror=e=>{ $('#ixTranscript').textContent='Recognition stopped ('+e.error+'). Check microphone permission, or practise aloud without it.'; };
        try{r.start();$('#ixTranscript').textContent='Listening… speak now.';}catch(e){$('#ixTranscript').textContent='Could not start recognition.';}
        return; }
      if(window.__ixRec&&window.__ixRec.state!=='inactive'){window.__ixRec.stop();return;}
      try{ const stream=await navigator.mediaDevices.getUserMedia({audio:true});
        const rec=new MediaRecorder(stream); window.__ixRec=rec; const chunks=[];
        rec.ondataavailable=e=>chunks.push(e.data);
        rec.onstop=()=>{ $('#ixRec').textContent='🎙️ Record my voice'; const a=$('#ixAudio'); a.src=URL.createObjectURL(new Blob(chunks,{type:rec.mimeType})); a.hidden=false; stream.getTracks().forEach(t=>t.stop()); };
        rec.start(); $('#ixRec').textContent='⏹ Stop recording'; $('#ixTranscript').textContent='Recording… tap Stop when finished (max 60s).';
        setTimeout(()=>{if(rec.state!=='inactive')rec.stop();},60000);
      }catch(e){ $('#ixTranscript').textContent='Microphone unavailable or permission denied — practise aloud instead.'; }
    };
  };
  $$('[data-prompt]').forEach(b=>b.onclick=()=>open(cats[+b.dataset.prompt][0],[cats[+b.dataset.prompt][1]],['Spoke without reading','Used complete sentences','Kept going after mistakes']));
  $$('[data-scenario]').forEach(b=>b.onclick=()=>{const s=items[+b.dataset.scenario];open(s.title,s.prompts||[s.scenario],s.checklist||[]);});
}
async function viewListen(){
  const seq=++routeSeq; ix.lastRoute='#/listen'; saveIx();
  shell('Listen','',`<h1 class="ix-h1">🎧 Listening</h1><p class="ix-sub">Synthetic speech (browser voice), clearly labelled — not native recordings.</p><div id="ixStage"><div class="loading">Loading sentences…</div></div>`);
  const entries=await pool(); if(seq!==routeSeq)return; const stage=$('#ixStage'); if(!stage)return;
  const withEx=entries.filter(v=>v.example&&v.example.target);
  const set=sample(withEx.length>=5?withEx:entries,8); let i=0,score=0,rate=0.92;
  const draw=()=>{ if(i>=set.length){logActivity('listening','listening session',Math.round(score/set.length*100));award(score*2,'Listening');markMission('listen');
      stage.innerHTML=`<article class="ix-panel ix-center"><h2>🎉 Listening complete</h2><p class="ix-big">${score} / ${set.length}</p><p><a class="btn" href="#/today">Today</a> <a class="btn secondary" href="#/listening">Listening lab (full)</a></p></article>`;return;}
    const v=set[i]; const text=(v.example&&v.example.target)||v.headword;
    const opts=shuffle([v,...distractors(entries,v,3)]);
    stage.innerHTML=`<article class="ix-panel ix-center"><small>${i+1} / ${set.length}</small>
    <p><button class="btn" id="ixPlay">▶ Play</button> <button class="btn secondary" id="ixRepeat">↻ Repeat</button>
    <label>Speed <select id="ixRate">${[[0.7,'Slow'],[0.92,'Normal'],[1.1,'Fast']].map(r=>`<option value="${r[0]}" ${rate===r[0]?'selected':''}>${r[1]}</option>`).join('')}</select></label></p>
    <p>What does it mean?</p>
    <div class="ix-opts">${opts.map(o=>`<button class="ix-opt" data-id="${esc(o.id)}" title="${esc(o.gloss)}">${esc(glossShort(o.gloss))}</button>`).join('')}</div>
    <p><button class="btn secondary" id="ixTranscriptBtn">Show transcript</button></p>
    <div id="ixFeed" aria-live="polite"></div></article>`;
    const play=()=>speak(text,profile.active,rate);
    $('#ixPlay').onclick=play; $('#ixRepeat').onclick=play; /* no autoplay: learner presses Play */
    $('#ixRate').onchange=e=>rate=parseFloat(e.target.value);
    let assisted=false;
    $('#ixTranscriptBtn').onclick=()=>{assisted=true;$('#ixFeed').innerHTML=`<p lang="${profile.active}">${esc(text)}</p><p class="ix-muted">${esc((v.example&&v.example.en)||v.gloss)} (transcript shown — this one counts as assisted practice)</p>`;};
    $$('.ix-opt').forEach(b=>b.onclick=()=>{$$('.ix-opt').forEach(x=>x.disabled=true);const ok=b.dataset.id===v.id;
      if(ok&&!assisted)score++; else if(!ok)recordMistake('listening','meaning',text,b.textContent,v.gloss);
      b.classList.add(ok?'correct':'wrong');
      $('#ixFeed').innerHTML=`<p class="${ok?'ix-ok':'ix-bad'}">${ok?'✓ Correct':'✗ It means: '+esc(v.gloss)}</p>
      <p lang="${profile.active}">${esc(text)}</p><p class="ix-muted">${esc((v.example&&v.example.en)||'')}</p>
      <button class="btn" id="ixNext">${i+1>=set.length?'See result':'Next →'}</button>`;
      $('#ixNext').onclick=()=>{i++;draw();};});
  }; draw();
}
async function viewRead(){
  const seq=++routeSeq; ix.lastRoute='#/read'; saveIx();
  const pack=await loadPack(profile.active); if(seq!==routeSeq)return;
  const readings=(pack&&pack.readings)||[];
  shell('Read','',`<h1 class="ix-h1">📖 Reading</h1><p class="ix-sub">${esc(activeLang().name)} · tap a text. Adjust size, reveal translation when ready.</p>
  <section class="ix-tools">${readings.map((r,i)=>`<button type="button" class="ix-tool" data-read="${i}"><strong>${esc(r.title)}</strong><small>${esc(r.level||'')} · ${esc(r.topic||'')} · ${r.minutes||3} min</small></button>`).join('')||'<p>No starter readings for this language yet.</p>'}</section>
  <section class="ix-panel" id="ixReadStage"><p class="ix-muted">Full library: <a href="#/library">Reading library</a> · <a href="#/reading">Classic reading</a></p></section>`);
  const stage=$('#ixReadStage'); let size=19;
  $$('[data-read]').forEach(b=>b.onclick=()=>{ const r=readings[+b.dataset.read]; let sent=0;
    const paras=r.paragraphs||[]; const answeredQ={}; let logged=false;
    const draw=()=>{ stage.innerHTML=`<h2>${esc(r.title)}</h2>
      <p><button class="btn secondary small" id="ixPrevSent" ${sent===0?'disabled':''}>← Sentence</button>
      <button class="btn secondary small" id="ixNextSent" ${sent>=paras.length-1?'disabled':''}>Sentence →</button>
      <span class="ix-muted">${paras.length?('Paragraph '+(sent+1)+' / '+paras.length):''}</span></p>
      <p><button class="btn secondary small" id="ixMinus">A−</button> <button class="btn secondary small" id="ixPlus">A+</button>
      <button class="btn secondary small" id="ixSay">▶ Listen</button>
      <button class="btn secondary small" id="ixTrans">Show translation</button></p>
      <div id="ixText" style="font-size:${size}px;line-height:1.9">${paras.map((p,pi)=>`<p lang="${profile.active}" class="${pi===sent?'ix-current':''}">${esc(p.target)}</p>
        <p class="ix-trans" hidden>${esc(p.en||'')}</p>`).join('')}</div>
      ${r.glossary?`<h3>Vocabulary</h3><p>${Object.entries(r.glossary).map(([k,v])=>`<button class="ix-chipbtn" data-save="${esc(k)}" title="Save word">${esc(k)} = ${esc(v)} ＋</button>`).join(' ')}</p>`:''}
      ${(r.questions||[]).map((q,qi)=>`<div class="ix-q"><p><strong>${esc(q.q)}</strong></p>
        <div class="ix-opts">${q.options.map((o,oi)=>`<button class="ix-opt" data-q="${qi}" data-o="${oi}">${esc(o)}</button>`).join('')}</div>
        <p id="ixQ${qi}" aria-live="polite"></p></div>`).join('')}
      <p><button class="btn" id="ixReadDone">✓ Finished reading</button></p>`;
      const ps=$('#ixPrevSent'),ns=$('#ixNextSent');
      if(ps)ps.onclick=()=>{sent=Math.max(0,sent-1);draw();};
      if(ns)ns.onclick=()=>{sent=Math.min(paras.length-1,sent+1);draw();};
      $('#ixMinus').onclick=()=>{size=Math.max(15,size-2);draw();};
      $('#ixPlus').onclick=()=>{size=Math.min(28,size+2);draw();};
      $('#ixSay').onclick=()=>speak(paras.map(p=>p.target).join(' '),profile.active,0.9);
      $('#ixTrans').onclick=e=>{const show=e.target.textContent.includes('Show');$$('.ix-trans').forEach(t=>t.hidden=!show);e.target.textContent=show?'Hide translation':'Show translation';};
      $$('[data-save]').forEach(x=>x.onclick=()=>{const id='saved-'+profile.active+'-'+x.dataset.save;
        vocabState[id]=Object.assign({},vocabState[id],{saved:true,lang:profile.active});saveVocab();
        ensureCard(id,profile.active,'vocab',x.dataset.save,(r.glossary||{})[x.dataset.save]||'',r.title);saveSrs();
        x.textContent='✓ '+x.dataset.save+' saved + flashcard';x.disabled=true;});
      $$('[data-q]').forEach(x=>x.onclick=()=>{const qi=+x.dataset.q; if(answeredQ[qi]!==undefined)return;
        const q=r.questions[qi];const ok=+x.dataset.o===q.answer; answeredQ[qi]=ok;
        $$(`[data-q="${qi}"]`).forEach(y=>y.disabled=true);
        x.classList.add(ok?'correct':'wrong');$('#ixQ'+qi).textContent=(ok?'✓ ':'✗ ')+(q.explanation||'');
        if(!ok)recordMistake('reading',r.title,q.q,x.textContent,q.options[q.answer]);});
      $('#ixReadDone').onclick=()=>{ if(logged)return; logged=true; $('#ixReadDone').disabled=true;
        const qs=r.questions||[]; const answered=Object.keys(answeredQ).length;
        const score=qs.length&&answered?Math.round(Object.values(answeredQ).filter(Boolean).length/qs.length*100):null;
        logActivity('reading',r.title+(qs.length?(' ('+answered+'/'+qs.length+' questions answered)'):' (self-reported completion)'),score);
        awardOnce('read:'+todayKey()+':'+profile.active+':'+r.title,10,'Reading');markMission('read');
        $('#ixReadDone').textContent='✓ Logged'+(score!=null?(' — score '+score+'% from your answers'):' — well done');};
    }; draw(); if(stage.scrollIntoView)stage.scrollIntoView({behavior:'smooth'});
  });
}
/* ---------- EXAM ---------- */
async function viewExamLab(){
  const seq=++routeSeq; ix.lastRoute='#/exam-lab'; saveIx();
  shell('Exam','',`<h1 class="ix-h1">⏱️ Exam practice</h1>
  <p class="ix-sub">${esc(activeLang().exam)} — unofficial practice material, not an official test.</p>
  <section class="ix-tools">
    <button type="button" class="ix-tool" data-exam="quick"><strong>⚡ Quick quiz</strong><small>10 questions, untimed</small></button>
    <button type="button" class="ix-tool" data-exam="timed"><strong>⏱️ Timed test</strong><small>20 questions, 10 minutes</small></button>
    <button type="button" class="ix-tool" data-exam="mock"><strong>📝 Mock examination</strong><small>30 questions, 20 minutes, mixed skills</small></button>
    <a class="ix-tool" href="#/exams"><strong>🏛️ Exam centre</strong><small>Full exam systems & levels</small></a>
  </section><div id="ixStage"></div>`);
  $$('[data-exam]').forEach(b=>b.onclick=async()=>{
    const kind=b.dataset.exam, total=kind==='quick'?10:kind==='timed'?20:30, mins=kind==='quick'?0:kind==='timed'?10:20;
    const stage=$('#ixStage'); stage.innerHTML='<div class="loading">Building your test from real records…</div>';
    const entries=await pool(); const {points}=await mergedGrammar(profile.active);
    if(seq!==routeSeq)return;
    const pack=await loadPack(profile.active); if(seq!==routeSeq)return;
    const qs=[];
    const nVocab=Math.ceil(total*0.5), nGram=Math.ceil(total*0.3);
    sample(entries,nVocab).forEach(v=>{const opts=shuffle([v,...distractors(entries,v,3)]);
      qs.push({q:'What does “'+v.headword+'” mean?',opts:opts.map(o=>glossShort(o.gloss)),answer:opts.findIndex(o=>o.id===v.id),why:v.headword+' = '+v.gloss,skill:'vocabulary'});});
    /* Grammar strictly at/below learner level — never above. */
    const lvlIdx=activeLang().levels.findIndex(l=>normLevel(l)===normLevel(activeLevel()));
    const gPool=points.filter(p=>p.exercise&&p.exercise.options&&
      activeLang().levels.findIndex(l=>normLevel(l)===normLevel(p.level))<=lvlIdx);
    sample(gPool.length?gPool:points.filter(p=>p.exercise&&p.exercise.options&&normLevel(p.level)===normLevel(activeLevel())),nGram).forEach(p=>{
      qs.push({q:p.exercise.question,opts:p.exercise.options,answer:p.exercise.answer,why:(p.exercise.explanations||[])[p.exercise.answer]||p.title,skill:'grammar · '+(p.level||'')});});
    /* Listening section: synthetic sentence, hidden transcript. */
    const exEntries=entries.filter(v=>v.example&&v.example.target);
    sample(exEntries.length?exEntries:entries,Math.ceil(total*0.1)).forEach(v=>{const opts=shuffle([v,...distractors(entries,v,3)]);
      qs.push({q:'🎧 Listen (synthetic speech), then choose the meaning of the key word.',listen:(v.example&&v.example.target)||v.headword,
        opts:opts.map(o=>glossShort(o.gloss)),answer:opts.findIndex(o=>o.id===v.id),
        why:'Transcript: '+((v.example&&v.example.target)||v.headword)+' — '+v.headword+' = '+v.gloss,skill:'listening'});});
    /* Reading section from starter readings at/below level where possible. */
    const readings=((pack&&pack.readings)||[]).filter(r=>activeLang().levels.findIndex(l=>normLevel(l)===normLevel(r.level))<=lvlIdx);
    const rqs=[]; readings.forEach(r=>(r.questions||[]).forEach(q=>rqs.push({q:'📖 '+r.title+': '+q.q,opts:q.options,answer:q.answer,why:q.explanation||'',skill:'reading'})));
    sample(rqs,total-qs.length).forEach(q=>qs.push(q));
    if(qs.length<total)sample(entries,total-qs.length).forEach(v=>{const opts=shuffle([v,...distractors(entries,v,3)]);
      qs.push({q:'What does “'+v.headword+'” mean?',opts:opts.map(o=>glossShort(o.gloss)),answer:opts.findIndex(o=>o.id===v.id),why:v.headword+' = '+v.gloss,skill:'vocabulary'});});
    const test=shuffle(qs).slice(0,total); let i=0,score=0; const wrong=[];
    let left=mins*60, timer=null;
    let finished=false; const finish=()=>{ if(finished)return; finished=true; if(timer){clearInterval(timer);if(window.__slwIxTimer===timer)window.__slwIxTimer=null;}
      logActivity('exam',kind+' '+activeLevel(),Math.round(score/test.length*100)); award(score*3,'Exam practice');
      stage.innerHTML=`<article class="ix-panel ix-center"><h2>📝 Test complete (unofficial practice)</h2>
      <p class="ix-big">${score} / ${test.length} · ${Math.round(score/test.length*100)}%</p>
      ${wrong.length?`<h3>Mistake review</h3><ul style="text-align:left">${wrong.map(w=>`<li>${esc(w.q)}<br><small>Correct: ${esc(w.opts[w.answer])} — ${esc(w.why)}</small></li>`).join('')}</ul>`:'<p>Perfect score 🎉</p>'}
      <p><a class="btn" href="#/today">Today</a> <a class="btn secondary" href="#/exam-lab">Another test</a></p></article>`; };
    const draw=()=>{ if(i>=test.length)return finish(); const q=test[i];
      stage.innerHTML=`<article class="ix-panel"><small>Question ${i+1} / ${test.length} · ${esc(q.skill)} ${mins?'· ⏱️ <span id="ixClock"></span>':''}</small>
      <h2>${esc(q.q)}</h2>${q.listen?'<p><button class="btn" id="ixExamPlay">▶ Play (synthetic speech)</button></p>':''}<div class="ix-opts">${q.opts.map((o,oi)=>`<button class="ix-opt" data-o="${oi}">${esc(o)}</button>`).join('')}</div>
      <div id="ixFeed" aria-live="polite"></div></article>`;
      const ep=$('#ixExamPlay'); if(ep)ep.onclick=()=>speak(q.listen,profile.active);
      const clock=()=>{const c=$('#ixClock');if(c)c.textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0');};
      clock();
      $$('.ix-opt').forEach(x=>x.onclick=()=>{$$('.ix-opt').forEach(y=>y.disabled=true);const ok=+x.dataset.o===q.answer;
        if(ok)score++; else {wrong.push(q);recordMistake('exam',q.skill,q.q,x.textContent,q.opts[q.answer]);}
        x.classList.add(ok?'correct':'wrong');
        $('#ixFeed').innerHTML=`<p class="${ok?'ix-ok':'ix-bad'}">${ok?'✓ Correct':'✗ '+esc(q.why)}</p>
        <button class="btn" id="ixNext">${i+1>=test.length?'See result':'Next →'}</button>`;
        $('#ixNext').onclick=()=>{i++;draw();};});
    };
    if(mins){timer=setInterval(()=>{left--;const c=$('#ixClock');if(c)c.textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0');
      if(left<=0)finish();},1000); window.__slwIxTimer=timer;}
    draw();
  });
}
/* ---------- PLANNER ---------- */
function viewPlanner(){
  const code=profile.active, L=activeLang();
  const plan=Object.assign({level:activeLevel(),target:L.levels[Math.min(L.levels.length-1,L.levels.indexOf(activeLevel())+1)]||activeLevel(),minutes:profile.minutes||20,exam:'',goal:'general fluency'},ix.planner[code]||{});
  shell('Planner','',`<h1 class="ix-h1">🗓️ Study planner</h1><p class="ix-sub">A realistic plan for ${esc(L.name)} — saved per language on this device.</p>
  <section class="ix-panel"><form id="ixPlanForm" class="ix-form">
    <label>Current level <select name="level">${L.levels.map(l=>`<option ${l===plan.level?'selected':''}>${l}</option>`).join('')}</select></label>
    <label>Target level <select name="target">${L.levels.map(l=>`<option ${l===plan.target?'selected':''}>${l}</option>`).join('')}</select></label>
    <label>Minutes per day <select name="minutes">${[5,10,15,20,30,45,60].map(m=>`<option ${m==plan.minutes?'selected':''}>${m}</option>`).join('')}</select></label>
    <label>Exam date (optional) <input type="date" name="exam" value="${esc(plan.exam||'')}"></label>
    <label>Goal <input name="goal" value="${esc(plan.goal||'')}" placeholder="e.g. pass JLPT N2, work meetings"></label>
    <label>Daily goal (minutes) <input type="number" name="dailyGoal" min="1" max="240" value="${profile.minutes||20}"></label>
    <button class="btn" type="submit">Save my plan</button>
  </form><div id="ixPlanOut"></div></section>`);
  const renderPlan=()=>{ const m=+plan.minutes;
    const raw=[['Vocabulary',0.35,'#/play'],['Grammar',0.3,'#/grammar-lab'],['Reading / listening',0.2,'#/read'],['Flashcard review',0.15,'#/cards']];
    let assigned=0; const parts=raw.map((r,i)=>{const mins=i===raw.length-1?m-assigned:Math.max(1,Math.round(m*r[1]));assigned+=mins;return [r[0],mins,r[2]];});
    const t=todayKey(), doneToday=ix.planDone[t+':'+code]||[], postponed=ix.postponed[t+':'+code]||[];
    const days=plan.exam?Math.max(0,Math.ceil((new Date(plan.exam)-Date.now())/86400000)):null;
    $('#ixPlanOut').innerHTML=`<h2>Your ${m}-minute day: ${esc(plan.level)} → ${esc(plan.target)}</h2>
    ${days!=null?`<p>⏳ ${days} days to your exam date.</p>`:''}
    ${parts.map(p=>`<label class="ix-task"><input type="checkbox" data-plan="${p[0]}" ${doneToday.includes(p[0])?'checked':''} ${postponed.includes(p[0])?'disabled':''}>
      <span>${p[0]} — ${p[1]} min${postponed.includes(p[0])?' (postponed to tomorrow)':''}</span><a href="${p[2]}">Start →</a>
      <button type="button" class="ix-chipbtn" data-postpone="${p[0]}">Postpone</button></label>`).join('')}
    <p class="ix-muted">Total: ${parts.reduce((x,p)=>x+p[1],0)} minutes.</p>
    <p class="ix-muted">Goal: ${esc(plan.goal||'')} · Busy day? Do half. Missed day? Just continue — no punishment, ever.</p>`;
    $$('[data-plan]').forEach(c=>c.onchange=()=>{ const k=todayKey()+':'+code;
      ix.planDone[k]=Array.from(new Set([...(ix.planDone[k]||[]),c.dataset.plan]));
      if(!c.checked)ix.planDone[k]=ix.planDone[k].filter(x=>x!==c.dataset.plan);
      saveIx(); if(c.checked)awardOnce('plan:'+k+':'+c.dataset.plan,3,'Study plan'); });
    $$('[data-postpone]').forEach(b=>b.onclick=e=>{e.preventDefault();const k=todayKey()+':'+code;
      ix.postponed[k]=Array.from(new Set([...(ix.postponed[k]||[]),b.dataset.postpone]));saveIx();renderPlan();});
  };
  renderPlan();
  $('#ixPlanForm').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);
    plan.level=f.get('level');plan.target=f.get('target');plan.minutes=+f.get('minutes');plan.exam=f.get('exam');plan.goal=f.get('goal');
    ix.planner[code]=plan; plan.minutes=Math.max(1,+f.get('dailyGoal')||plan.minutes);
    profile.levels[code]=plan.level; profile.minutes=plan.minutes; saveProfile(); saveIx(); syncHeader(); renderPlan();
    logActivity('planner','plan saved '+plan.level+'→'+plan.target,null); };
}
window.SLWIX={route(route,param){
  const map={today:viewToday,learn:viewLearn,practice:viewPractice,explore:viewExplore,
    'progress-hub':viewProgressHub,planner:viewPlanner,cards:viewCards,'grammar-lab':viewGrammarLab,
    speak:viewSpeak,listen:viewListen,read:viewRead,'exam-lab':viewExamLab};
  const run=fn=>{ const seq=routeSeq+1;
    Promise.resolve().then(fn).catch(err=>{ if(seq===routeSeq||routeSeq<seq)
      setApp(`<div class="ix"><div class="notice error" role="alert"><strong>This page could not load.</strong>
      <p class="small">${esc(err&&err.message||err)}</p><p><a class="btn" href="#/today">Back to Today</a></p></div></div>`); });
    return true; };
  if(route==='play')return run(()=>viewPlay(param));
  if(map[route])return run(map[route]);
  return false;
}};
})();
/* app.js renders once before this file loads; re-render interactive routes. */
(function(){ const r=(location.hash||'#/').replace(/^#\/?/,'').split('?')[0].split('/').filter(Boolean)[0]||'';
  if(['','today','learn','practice','explore','progress-hub','progress','dashboard','planner','cards','grammar-lab','speak','listen','read','exam-lab','play'].includes(r)) render(); })();
