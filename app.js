/* Word Puzzle — v1.2 (gas and excavation decks, type-the-answer, daily reminder)
   Static app: no accounts, no keys. Progress lives in localStorage on this phone.
   Card decks come from data/*.js (window.DECKS). */
'use strict';

const APP_VERSION = '1.2';
const APP_URL = 'https://hoppb6-ai.github.io/word-puzzle/';
const STORE_KEY = 'wordpuzzle.v1';
const INTERVALS = [0, 1, 3, 7, 14, 30, 60]; // days per Leitner box
const MASTER_BOX = 4;                        // box 4 = holding at a 14-day gap
const STREAK_MIN = 5;                        // answers needed for a day to count
const TOPICS = [
  { id: 'words', name: 'Words & Phrases' },
  { id: 'gov', name: 'US Government' },
  { id: 'trades', name: 'Trades' },
  { id: 'history', name: 'History', trivia: true },
  { id: 'geo', name: 'Geography', trivia: true },
  { id: 'science', name: 'Science & Nature', trivia: true },
  { id: 'arts', name: 'Arts, Culture & Words', trivia: true },
  { id: 'life', name: 'Sports & Everyday Life', trivia: true },
];
const TRIVIA_TOPICS = TOPICS.filter(t => t.trivia).map(t => t.id);
const TRIVIA_FILES = TRIVIA_TOPICS.map(t => `data/trivia-${t}.js`);
const TAG_NAMES = { words: 'Words', gov: 'Government', trades: 'Trades', other: 'Other' };

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDays(day, n) { const [y, m, d] = day.split('-').map(Number); return today(new Date(y, m - 1, d + n)); }
function daysBetween(a, b) { const p = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }; return Math.round((p(b) - p(a)) / 864e5); }
function niceDate(day) { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2200); }

/* ---------- state ---------- */
function freshState() {
  return { v: 1, srs: {}, saved: [], log: {}, settings: { mixSize: 10, mixTopics: ['words', 'gov', 'trades'], typeMode: 'off',
    triviaSize: 10, triviaTopics: TRIVIA_TOPICS.slice(), triviaDecks: [], reminderTime: '19:00', reminderAdded: null },
    lastBackup: null, created: today() };
}
let state;
try { state = JSON.parse(localStorage.getItem(STORE_KEY)) || freshState(); } catch { state = freshState(); }
// Older saves had a typeBlanks on/off switch; it became typeMode ('off' | 'blanks' | 'all').
function mergeSettings(saved) {
  saved = saved || {};
  const out = Object.assign(freshState().settings, saved);
  if (!('typeMode' in saved)) out.typeMode = saved.typeBlanks ? 'blanks' : 'off';
  delete out.typeBlanks;
  return out;
}
state.settings = mergeSettings(state.settings);
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }

/* ---------- cards ---------- */
// Word decks: [term, meaning, example, hook]. Trivia decks: [question, answer, kind, fact].
// A trivia card keeps the answer in .term and the question in .def, so lookups and match rounds work the same.
const qhash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
function prepDeck(d) {
  if (d.trivia) return { ...d, cards: d.cards.map(([q, a, kind, fact]) => ({ id: `${d.id}:${qhash(q)}`, term: a, def: q, ex: '', hook: fact || '', kind, trivia: true, deck: d.id, topic: d.topic })) };
  return { ...d, cards: d.cards.map(([term, def, ex, hook]) => ({ id: `${d.id}:${slug(term)}`, term, def, ex: ex || '', hook: hook || '', deck: d.id, topic: d.topic })) };
}
let DECKS = [], ALL = [], WORDCARDS = [], TRIVIA = [], KIND = {};
function indexDecks() {
  DECKS = (window.DECKS || []).filter((d, i, a) => a.findIndex(x => x.id === d.id) === i).map(prepDeck);
  ALL = DECKS.flatMap(d => d.cards);
  WORDCARDS = ALL.filter(c => !c.trivia);
  TRIVIA = ALL.filter(c => c.trivia);
  KIND = {};
  for (const c of TRIVIA) (KIND[c.kind] || (KIND[c.kind] = [])).push(c);
}
indexDecks();
const MINE_DECK = { id: 'mine', topic: 'mine', name: 'My words' };
function mineCards() {
  return state.saved.map(w => ({ id: w.id, term: w.term, def: w.def, ex: w.ex || '', hook: w.hook || '', pos: w.pos || '', deck: 'mine', topic: 'mine', tag: w.tag }));
}
function deckById(id) { return id === 'mine' ? { ...MINE_DECK, cards: mineCards() } : DECKS.find(d => d.id === id); }
function allBuiltIn() { return ALL; }
function allCards() { return ALL.concat(mineCards()); }

/* Trivia decks are big, so they load after the first screen is up. */
let triviaReady = null;
function loadTrivia() {
  if (triviaReady) return triviaReady;
  triviaReady = Promise.all(TRIVIA_FILES.map(src => new Promise(res => {
    const s = document.createElement('script'); s.src = src; s.async = false;
    s.onload = () => res(true); s.onerror = () => res(false);
    document.body.appendChild(s);
  }))).then(r => { indexDecks(); if (!S) render(); return r.every(Boolean); });
  return triviaReady;
}
function triviaLoaded() { return TRIVIA.length > 0; }

/* ---------- spaced review (Leitner boxes) ---------- */
const srs = id => state.srs[id];
const isNew = id => !state.srs[id];
const isDue = id => { const s = state.srs[id]; return !!s && s.due <= today(); };
const isMastered = id => { const s = state.srs[id]; return !!s && s.box >= MASTER_BOX; };
function grade(card, correct) {
  const t = today();
  const s = state.srs[card.id] || { box: 0, due: t, seen: 0, right: 0, wrong: 0 };
  const counts = s.seen === 0 || s.due <= t; // only move up when it was new or due
  s.seen++;
  if (correct) {
    s.right++;
    if (counts) { s.box = Math.min(s.box + 1, INTERVALS.length - 1); s.due = addDays(t, INTERVALS[s.box]); }
  } else {
    s.wrong++; s.box = 0; s.due = t; // missed: back to the start, due again today
  }
  s.last = t;
  state.srs[card.id] = s;
  const l = state.log[t] || (state.log[t] = { n: 0, ok: 0 });
  l.n++; if (correct) l.ok++;
  save();
}
function statusTag(id) {
  const s = srs(id);
  if (!s) return '<span class="tag">New</span>';
  if (s.box >= MASTER_BOX) return '<span class="tag good">Mastered</span>';
  if (s.due <= today()) return '<span class="tag due">Due</span>';
  return `<span class="tag">Next ${esc(niceDate(s.due))}</span>`;
}

/* ---------- streak ---------- */
function streakInfo() {
  const t = today();
  const counted = d => (state.log[d]?.n || 0) >= STREAK_MIN;
  let cur = 0, d = counted(t) ? t : addDays(t, -1);
  while (counted(d)) { cur++; d = addDays(d, -1); }
  const days = Object.keys(state.log).filter(counted).sort();
  let best = 0, run = 0, prev = null;
  for (const x of days) { run = prev && daysBetween(prev, x) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = x; }
  return { cur, best, todayN: state.log[t]?.n || 0, todayDone: counted(t) };
}
function renderStreakChip() { const s = streakInfo(); $('#streakChip').textContent = `🔥 ${s.cur} day${s.cur === 1 ? '' : 's'}`; }

/* ---------- question building ---------- */
function hasBlank(card) {
  if (!card.ex) return false;
  const re = new RegExp(`\\b${card.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return re.test(card.ex);
}
function blankSentence(card) {
  const re = new RegExp(`\\b${card.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'ig');
  return esc(card.ex).replace(new RegExp(re.source, 'ig'), '<span class="blank">&nbsp;</span>');
}
/* Wrong numbers that look believable: nearby years, or numbers of the same size and format. */
function numberDistractors(answer, kind, n = 3) {
  const m = String(answer).match(/^(-?)([\d,]*\d(?:\.\d+)?)(.*)$/);
  if (!m) return null;
  const neg = m[1] === '-', raw = m[2], suffix = m[3], commas = raw.includes(','), dec = (raw.split('.')[1] || '').length;
  const val = (neg ? -1 : 1) * parseFloat(raw.replace(/,/g, ''));
  const bc = /\bBC\b/i.test(suffix);
  const fmt = v => {
    let s = Math.abs(v).toFixed(dec);
    if (commas || (Math.abs(v) >= 10000 && !(kind === 'year'))) { const [i, f] = s.split('.'); s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? '.' + f : ''); }
    return (v < 0 ? '-' : '') + s + suffix;
  };
  const cands = new Set();
  const nowYear = new Date().getFullYear();
  let guard = 0;
  while (cands.size < n && guard++ < 200) {
    let v;
    if (kind === 'year') {
      const span = bc ? 150 : val >= 1900 ? 12 : val >= 1700 ? 30 : val >= 1000 ? 60 : 150;
      v = val + (Math.floor(Math.random() * span) + 1) * (Math.random() < .5 ? -1 : 1);
      if (!bc && (v > nowYear || v < 1)) continue;
      if (bc && v < 1) continue;
    } else if (dec === 0 && Math.abs(val) <= 12) {
      v = val + (Math.floor(Math.random() * 4) + 1) * (Math.random() < .5 ? -1 : 1);
      if (val >= 0 && v < 0) continue;
    } else {
      const f = pick([0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1.1, 1.2, 1.25, 1.33, 1.5, 2]);
      v = val * f;
      if (dec === 0) {
        const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(val))) - 1));
        const step = /0$/.test(raw.replace(/,/g, '')) ? mag : 1; // keep round numbers round
        v = Math.round(v / step) * step;
      } else v = Number(v.toFixed(dec));
    }
    if (v === val) continue;
    if (val >= 1 && v < 1 && kind !== 'year') continue;            // no "0 years" or "1 years"
    if (v === 1 && /^ [a-z]+s$/i.test(suffix)) continue;
    if (/percent|%/i.test(suffix) && v > 100) continue;
    const s = fmt(v);
    if (s !== answer) cands.add(s);
  }
  return cands.size >= n ? [...cands] : null;
}
function triviaDistractors(card, n = 3) {
  if (card.kind === 'year' || card.kind === 'number') {
    const nums = numberDistractors(card.term, card.kind, n);
    if (nums) return nums;
  }
  const seen = new Set([card.term.toLowerCase()]);
  const out = [];
  const deckKind = (KIND[card.kind] || []).filter(c => c.deck === card.deck);
  const pools = [deckKind, KIND[card.kind] || [], deckById(card.deck)?.cards || []];
  for (const pool of pools) {
    for (const c of shuffle(pool)) {
      if (out.length >= n) return out;
      const k = c.term.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k); out.push(c.term);
    }
  }
  return out;
}
function distractors(card, field, n = 3) {
  const seen = new Set([card[field].toLowerCase(), card.term.toLowerCase()]);
  const out = [];
  const pools = [deckById(card.deck)?.cards || [], allCards().filter(c => c.topic === card.topic && !c.trivia), WORDCARDS.filter(c => c.topic === (card.tag || card.topic)), WORDCARDS];
  for (const pool of pools) {
    for (const c of shuffle(pool)) {
      if (out.length >= n) return out;
      const v = c[field]; const k = v.toLowerCase();
      if (seen.has(k) || seen.has(c.term.toLowerCase())) continue;
      seen.add(k); seen.add(c.term.toLowerCase()); out.push(v);
    }
  }
  return out;
}
function makeQuestion(card, forced) {
  if (card.trivia) {
    const wrong = triviaDistractors(card);
    if (forced !== 'ask' && Math.random() < 0.2 && wrong.length) { // true or false, now and then
      const truth = Math.random() < 0.5;
      return { type: 'tf', card, shown: truth ? card.term : wrong[0], answer: truth ? 'True' : 'False', choices: ['True', 'False'] };
    }
    return { type: 'ask', card, answer: card.term, choices: shuffle([card.term, ...wrong]) };
  }
  const types = ['meaning', 'term'];
  if (hasBlank(card)) types.push('blank', 'blank');
  const type = forced && (forced !== 'blank' || hasBlank(card)) ? forced : pick(types);
  if (type === 'meaning') return { type, card, answer: card.def, choices: shuffle([card.def, ...distractors(card, 'def')]) };
  return { type, card, answer: card.term, choices: shuffle([card.term, ...distractors(card, 'term')]) };
}
function uniqueTerms(cards) { const seen = new Set(); return cards.filter(c => { const k = c.term.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); }
function buildQuestions(cards, opts = {}) {
  const qs = [];
  let list = cards.slice();
  if (opts.match && list.length >= 8) { // drop a match round into the middle, all words or all trivia
    const words = list.filter(c => !c.trivia), triv = uniqueTerms(list.filter(c => c.trivia));
    const src = words.length >= 5 ? words : triv.length >= 5 ? triv : null;
    if (src) {
      const m = src.slice(-5);
      list = list.filter(c => !m.includes(c));
      const qsIndiv = list.map(c => makeQuestion(c));
      qsIndiv.splice(Math.floor(qsIndiv.length / 2), 0, { type: 'match', cards: m });
      return qsIndiv;
    }
  }
  for (const c of list) qs.push(makeQuestion(c, opts.type));
  return qs;
}
/* ---------- picking cards ---------- */
function pickForDeck(cards, n) {
  const due = shuffle(cards.filter(c => isDue(c.id)));
  const fresh = cards.filter(c => isNew(c.id));
  const rest = shuffle(cards.filter(c => !isDue(c.id) && !isNew(c.id)));
  return due.concat(fresh, rest).slice(0, n);
}
function dailyMixCards() {
  const n = state.settings.mixSize;
  const topics = state.settings.mixTopics;
  const mine = mineCards();
  const topicCards = allBuiltIn().filter(c => topics.includes(c.topic));
  const out = [];
  const add = arr => { for (const c of arr) { if (out.length >= n) break; if (!out.includes(c)) out.push(c); } };
  add(shuffle(mine.filter(c => isDue(c.id))));
  add(shuffle(topicCards.filter(c => isDue(c.id))));
  add(mine.filter(c => isNew(c.id)));
  // new topic cards, taken round-robin across decks in deck order
  const fresh = DECKS.filter(d => topics.includes(d.topic)).map(d => d.cards.filter(c => isNew(c.id)));
  const rr = [];
  for (let i = 0; rr.length < n * 2 && fresh.some(f => f.length > i); i++) for (const f of shuffle(fresh)) if (f[i]) rr.push(f[i]);
  add(rr);
  add(shuffle(mine.concat(topicCards)));
  return shuffle(out);
}
function dueCount() { return allCards().filter(c => isDue(c.id)).length; }

/* ---------- session (full-screen puzzles) ---------- */
let S = null;
function startSession(title, questions, opts = {}) {
  if (!questions.length) { toast('Nothing to practice here yet'); return; }
  S = { title, qs: questions, i: 0, right: 0, wrong: 0, requeued: new Set(), opts, missed: [] };
  $('#session').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  renderQ();
}
function endSession() {
  $('#session').classList.add('hidden'); $('#session').innerHTML = '';
  document.body.style.overflow = ''; S = null; render();
}
function sessionHead() {
  const pct = Math.round((S.i / S.qs.length) * 100);
  return `<div class="shead"><button class="x" data-act="close" aria-label="Close">✕</button>
    <div class="prog"><span style="width:${pct}%"></span></div><div class="count">${Math.min(S.i + 1, S.qs.length)}/${S.qs.length}</div></div>`;
}
function answerCard(card, correct) {
  grade(card, correct);
  if (correct) S.right++; else {
    S.wrong++; S.missed.push(card);
    const cur = S.qs[S.i];
    if (!S.requeued.has(card.id) && cur.type !== 'match') { S.requeued.add(card.id); S.qs.push(cur.type === 'flash' ? { type: 'flash', card } : makeQuestion(card)); return true; }
  }
  return false;
}
function renderQ() {
  const el = $('#session');
  if (S.i >= S.qs.length) return renderDone();
  const q = S.qs[S.i];
  if (q.type === 'match') return renderMatch(q);
  if (q.type === 'flash') return renderFlash(q);
  const c = q.card;
  let label, prompt, cls = '';
  const deckName = c.trivia ? (deckById(c.deck)?.name || 'Trivia') : '';
  if (q.type === 'ask') { label = deckName; prompt = esc(c.def); cls = 'long'; }
  else if (q.type === 'tf') { label = `True or false · ${deckName}`; prompt = `${esc(c.def)}<div class="tfans">${esc(q.shown)}</div>`; cls = 'long'; }
  else if (q.type === 'meaning') { label = 'Pick the meaning'; prompt = esc(c.term) + (c.pos ? ` <span class="muted small">(${esc(c.pos)})</span>` : ''); }
  else if (q.type === 'term') { label = 'Name the term'; prompt = esc(c.def); cls = 'long'; }
  else { label = 'Fill in the blank'; prompt = blankSentence(c); cls = 'long'; }
  const typed = isTyped(q);
  const ph = q.type === 'blank' ? 'Type the missing word' : q.type === 'term' ? 'Type the term' : 'Type the answer';
  el.innerHTML = `${sessionHead()}<div class="sbody">
    <div class="qtype">${label} · ${esc(S.title)}</div>
    <div class="prompt ${cls}">${prompt}</div>
    ${typed
      ? `<div class="choices"><input id="typed" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="${ph}">
         <div class="btns two"><button class="btn alt" data-act="showchoices">Show choices</button><button class="btn" data-act="checktyped">Check</button></div></div>`
      : `<div class="choices">${q.choices.map((ch, k) => `<button class="choice" data-k="${k}">${esc(ch)}</button>`).join('')}</div>`}
    <div id="fb"></div></div>`;
  if (typed) { const inp = $('#typed'); inp.focus(); inp.addEventListener('keydown', e => { if (e.key === 'Enter') checkTyped(); }); }
}
function typedLine(ok, q) {
  if (q.typedValue === undefined) return '';
  if (ok && norm(q.typedValue) === norm(q.answer)) return '';
  return `<div class="small" style="margin-bottom:4px">You typed: <strong>${esc(q.typedValue)}</strong>${ok ? ' (close enough)' : ''}</div>`;
}
function nextBtns(ok, q) {
  const next = `<button class="btn" data-act="next">${S.i + 1 >= S.qs.length ? 'Finish' : 'Next'}</button>`;
  if (ok || q.typedValue === undefined) return `<div style="margin-top:12px">${next}</div>`;
  return `<div class="btns two" style="margin-top:12px"><button class="btn alt" data-act="override">I had it right</button>${next}</div>`;
}
function showFeedback(ok, q) {
  const c = q.card;
  if (c.trivia) {
    $('#fb').innerHTML = `<div class="feedback ${ok ? 'good' : 'bad'}">${typedLine(ok, q)}
        <strong>${ok ? 'Right.' : 'Not quite.'}</strong> The answer is <strong>${esc(c.term)}</strong>.
        ${c.hook ? `<div class="small" style="margin-top:6px">💡 ${esc(c.hook)}</div>` : ''}
      </div>${nextBtns(ok, q)}`;
    $('#fb [data-act="next"]').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  const extra = q.type === 'meaning' ? '' : `<div class="small muted">${esc(c.def)}</div>`;
  $('#fb').innerHTML = `<div class="feedback ${ok ? 'good' : 'bad'}">${typedLine(ok, q)}
      <strong>${ok ? 'Right.' : 'Not quite.'}</strong> <strong>${esc(c.term)}</strong>${q.type === 'meaning' ? ': ' + esc(c.def) : ''}
      ${extra}${c.hook ? `<div class="small" style="margin-top:6px">💡 ${esc(c.hook)}</div>` : ''}
    </div>${nextBtns(ok, q)}`;
  $('#fb [data-act="next"]').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function choose(k) {
  const q = S.qs[S.i];
  if (q.done) return; q.done = true;
  const ok = q.choices[k] === q.answer;
  document.querySelectorAll('.choice').forEach((b, idx) => {
    b.disabled = true;
    if (q.choices[idx] === q.answer) b.classList.add('right'); else if (idx === k) b.classList.add('wrong');
  });
  answerCard(q.card, ok);
  showFeedback(ok, q);
}
/* ---------- typed answers ---------- */
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const dropArticle = s => s.replace(/^(the|a|an) /, '');
const NAME_KINDS = /^(person|leader|writer|inventor|artist|explorer|president|scientist|musician|thinker|astronaut|mathematician|composer|actor|commander|chemist|firstlady|architect|director|astronomer|aviator|vp|pope|hero|figure|character)$/;
function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// Forgiving check: case, accents, punctuation, a leading "the", small typos on longer words.
// Numbers and years must be exact. For people, the last name alone counts.
function answerMatches(typed, card, answer) {
  const t = dropArticle(norm(typed)); if (!t) return false;
  const alts = new Set([answer, answer.replace(/\s*\([^)]*\)\s*/g, ' ')].map(a => dropArticle(norm(a))).filter(Boolean));
  if (card.trivia && NAME_KINDS.test(card.kind || '')) for (const a of [...alts]) { const w = a.split(' '); if (w.length > 1 && w[w.length - 1].length >= 4) alts.add(w[w.length - 1]); }
  for (const a of alts) {
    if (t === a || t.replace(/ /g, '') === a.replace(/ /g, '')) return true;
    if (/\d/.test(a)) continue;
    const allowed = a.length >= 9 ? 2 : a.length >= 5 ? 1 : 0;
    if (allowed && editDistance(t, a) <= allowed) return true;
  }
  return false;
}
function canType(q) {
  if (q.type === 'blank' || q.type === 'term') return true;
  if (q.type !== 'ask') return false;
  const a = q.answer;
  return a.length <= 28 && a.trim().split(/\s+/).length <= 4; // long answers stay multiple choice
}
function isTyped(q) {
  if (q.forceChoices || !canType(q)) return false;
  const m = state.settings.typeMode;
  return m === 'all' || (m === 'blanks' && q.type === 'blank');
}
function checkTyped() {
  const q = S.qs[S.i]; if (q.done) return;
  const v = $('#typed').value; if (!v.trim()) return;
  q.done = true; q.typedValue = v.trim(); $('#typed').disabled = true;
  document.querySelectorAll('[data-act="checktyped"],[data-act="showchoices"]').forEach(b => b.remove());
  const ok = answerMatches(v, q.card, q.answer);
  const t = today();
  q.snap = { srs: state.srs[q.card.id] ? { ...state.srs[q.card.id] } : null, log: state.log[t] ? { ...state.log[t] } : null, day: t };
  q.requeuedNow = answerCard(q.card, ok);
  showFeedback(ok, q);
}
// "I had it right": undo the miss and grade it as right instead.
function overrideTyped() {
  const q = S.qs[S.i]; if (!q.snap || q.overridden) return;
  q.overridden = true;
  const id = q.card.id;
  if (q.snap.srs) state.srs[id] = q.snap.srs; else delete state.srs[id];
  if (q.snap.log) state.log[q.snap.day] = q.snap.log; else delete state.log[q.snap.day];
  S.wrong--; S.missed.pop();
  if (q.requeuedNow) { S.qs.pop(); S.requeued.delete(id); }
  grade(q.card, true); S.right++;
  showFeedback(true, q);
}
function renderFlash(q) {
  const c = q.card;
  if (c.trivia) {
    $('#session').innerHTML = `${sessionHead()}<div class="sbody">
    <div class="qtype">Learn · ${esc(S.title)}</div>
    <div class="flash"><div class="qtext">${esc(c.def)}</div>
      <div class="back ${q.shown ? '' : 'hidden'}"><div class="term">${esc(c.term)}</div>
        ${c.hook ? `<div class="small">💡 ${esc(c.hook)}</div>` : ''}</div></div>
    ${q.shown
      ? `<div class="btns two"><button class="btn alt" data-act="flash" data-ok="0">Missed it</button><button class="btn" data-act="flash" data-ok="1">Knew it</button></div>`
      : `<button class="btn" data-act="reveal">Show answer</button>`}
    </div>`;
    return;
  }
  $('#session').innerHTML = `${sessionHead()}<div class="sbody">
    <div class="qtype">Learn · ${esc(S.title)}</div>
    <div class="flash"><div class="term">${esc(c.term)}</div>
      <div class="back ${q.shown ? '' : 'hidden'}">
        <div class="def">${esc(c.def)}${c.ex ? `<div class="ex">${esc(c.ex)}</div>` : ''}</div>
        ${c.hook ? `<div class="small">💡 ${esc(c.hook)}</div>` : ''}
      </div></div>
    ${q.shown
      ? `<div class="btns two"><button class="btn alt" data-act="flash" data-ok="0">Missed it</button><button class="btn" data-act="flash" data-ok="1">Knew it</button></div>`
      : `<button class="btn" data-act="reveal">Show meaning</button>`}
    </div>`;
}
function renderMatch(q) {
  if (!q.state) {
    q.state = { left: shuffle(q.cards), right: shuffle(q.cards), sel: null, done: new Set(), missed: new Set() };
  }
  const st = q.state;
  $('#session').innerHTML = `${sessionHead()}<div class="sbody">
    <div class="qtype">${q.cards[0].trivia ? 'Match each answer to its question' : 'Match the term to its meaning'} · ${esc(S.title)}</div>
    <div class="match"><div class="col">${st.left.map(c => `<button class="mitem term ${st.done.has(c.id) ? 'done' : ''} ${st.sel === c.id ? 'sel' : ''}" data-ml="${esc(c.id)}" ${st.done.has(c.id) ? 'disabled' : ''}>${esc(c.term)}</button>`).join('')}</div>
    <div class="col">${st.right.map(c => `<button class="mitem ${st.done.has(c.id) ? 'done' : ''}" data-mr="${esc(c.id)}" ${st.done.has(c.id) ? 'disabled' : ''}>${esc(c.def)}</button>`).join('')}</div></div>
    <p class="small muted">${q.cards[0].trivia ? 'Tap an answer, then its question.' : 'Tap a term, then its meaning.'}</p>
    ${st.done.size === q.cards.length ? `<button class="btn" data-act="next">${S.i + 1 >= S.qs.length ? 'Finish' : 'Next'}</button>` : ''}
    </div>`;
}
function matchTap(side, id, btn) {
  const q = S.qs[S.i], st = q.state;
  if (side === 'l') { st.sel = id; renderMatch(q); return; }
  if (!st.sel) { toast('Tap a term first'); return; }
  const card = q.cards.find(c => c.id === st.sel);
  if (st.sel === id) {
    st.done.add(id);
    if (!st.missed.has(id)) { grade(card, true); S.right++; }
    st.sel = null; renderMatch(q);
  } else {
    if (!st.missed.has(st.sel)) { st.missed.add(st.sel); grade(card, false); S.wrong++; S.missed.push(card); }
    btn.classList.add('shake'); setTimeout(() => btn.classList.remove('shake'), 350);
  }
}
function renderDone() {
  const total = S.right + S.wrong;
  const st = streakInfo();
  const missed = [...new Map(S.missed.map(c => [c.id, c])).values()];
  $('#session').innerHTML = `<div class="sbody" style="justify-content:center">
    <div class="card" style="text-align:center"><div class="qtype">${esc(S.title)} done</div>
      <div class="big-num">${S.right}/${total}</div><div class="muted">answers right</div>
      <p>${st.todayDone ? `🔥 Streak: ${st.cur} day${st.cur === 1 ? '' : 's'}` : `${STREAK_MIN - st.todayN} more answer${STREAK_MIN - st.todayN === 1 ? '' : 's'} today to keep your streak`}</p></div>
    ${missed.length ? `<div class="card"><h2>Coming back sooner</h2>${missed.map(c => c.trivia ? `<div class="def">${esc(c.def)} <strong>${esc(c.term)}</strong></div>` : `<div class="def"><strong>${esc(c.term)}</strong>: ${esc(c.def)}</div>`).join('')}</div>` : ''}
    <button class="btn" data-act="close">Done</button></div>`;
}
$('#session').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !S) return;
  const act = b.dataset.act;
  if (act === 'close') {
    if (S.i < S.qs.length && S.right + S.wrong > 0 && !confirm('Stop here? Answers so far are saved.')) return;
    return endSession();
  }
  if (act === 'next') { S.i++; return renderQ(); }
  if (act === 'checktyped') return checkTyped();
  if (act === 'override') return overrideTyped();
  if (act === 'showchoices') { S.qs[S.i].forceChoices = true; return renderQ(); }
  if (act === 'reveal') { S.qs[S.i].shown = true; return renderFlash(S.qs[S.i]); }
  if (act === 'flash') { const ok = b.dataset.ok === '1'; answerCard(S.qs[S.i].card, ok); S.i++; return renderQ(); }
  if (b.dataset.k !== undefined) return choose(Number(b.dataset.k));
  if (b.dataset.ml) return matchTap('l', b.dataset.ml, b);
  if (b.dataset.mr) return matchTap('r', b.dataset.mr, b);
});

/* ---------- session launchers ---------- */
async function waitTrivia() {
  if (triviaLoaded()) return;
  toast('Loading trivia…');
  await Promise.race([loadTrivia(), new Promise(r => setTimeout(r, 8000))]);
}
async function runDaily() {
  await waitTrivia(); // due trivia cards count in the mix too
  startSession('Daily mix', buildQuestions(dailyMixCards(), { match: true }));
}
async function runReview() {
  await waitTrivia();
  const due = shuffle(allCards().filter(c => isDue(c.id))).slice(0, 20);
  startSession('Review', buildQuestions(due, { match: due.length >= 10 }));
}

/* Trivia round: due trivia first (up to half), then new questions spread evenly across the chosen categories. */
function triviaPool() {
  const s = state.settings;
  const decks = DECKS.filter(d => d.trivia && (!s.triviaDecks.length || s.triviaDecks.includes(d.id)));
  return decks.length ? decks : DECKS.filter(d => d.trivia);
}
function triviaRoundCards(decks, n) {
  const cards = decks.flatMap(d => d.cards);
  const out = [];
  const add = arr => { for (const c of arr) { if (out.length >= n) break; if (!out.includes(c)) out.push(c); } };
  add(shuffle(cards.filter(c => isDue(c.id))).slice(0, Math.ceil(n / 2)));
  const fresh = shuffle(decks).map(d => shuffle(d.cards.filter(c => isNew(c.id))));
  const rr = [];
  for (let i = 0; rr.length < n * 2 && fresh.some(f => f.length > i); i++) for (const f of shuffle(fresh)) if (f[i]) rr.push(f[i]);
  add(rr);
  add(shuffle(cards.filter(c => !isMastered(c.id))));
  add(shuffle(cards));
  return shuffle(out);
}
async function runTrivia(opts = {}) {
  await waitTrivia();
  if (!triviaLoaded()) return toast('Trivia didn’t load. Check your connection and try again.');
  const decks = opts.deck ? DECKS.filter(d => d.id === opts.deck) : opts.topic ? DECKS.filter(d => d.trivia && d.topic === opts.topic) : triviaPool();
  const n = state.settings.triviaSize;
  const title = opts.deck ? decks[0].name : opts.topic ? TOPICS.find(t => t.id === opts.topic).name : 'Trivia';
  startSession(title, buildQuestions(triviaRoundCards(decks, n), { match: n >= 15 }));
}
function runDeck(deckId, mode) {
  const d = deckById(deckId); if (!d) return;
  const name = d.name;
  if (mode === 'learn') {
    const cards = pickForDeck(d.cards, 10);
    return startSession(name, cards.map(c => ({ type: 'flash', card: c })));
  }
  if (mode === 'match') {
    if (d.cards.length < 4) return toast('Need at least 4 words to match');
    const cards = d.trivia ? uniqueTerms(pickForDeck(d.cards, 14)).slice(0, 10) : pickForDeck(d.cards, 10);
    const rounds = [];
    for (let i = 0; i + 4 <= cards.length; i += 5) rounds.push({ type: 'match', cards: cards.slice(i, i + 5) });
    return startSession(name, rounds);
  }
  if (mode === 'blank') {
    const cards = pickForDeck(d.cards.filter(hasBlank), 10);
    return startSession(name, buildQuestions(cards, { type: 'blank' }));
  }
  if (d.trivia) return runTrivia({ deck: d.id });
  startSession(name, buildQuestions(pickForDeck(d.cards, 10)));
}

/* ---------- views ---------- */
let tab = 'today';
const TITLES = { today: 'Today', lookup: 'Look up', topics: 'Topics', mine: 'My words', progress: 'Progress' };
function render() {
  $('#viewTitle').textContent = TITLES[tab];
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  renderStreakChip();
  ({ today: viewToday, lookup: viewLookup, topics: viewTopics, mine: viewMine, progress: viewProgress })[tab]();
}
$('#tabbar').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.tab; render(); window.scrollTo(0, 0); });

function wordOfDay() {
  const pool = DECKS.filter(d => d.topic === 'words' && d.id !== 'roots').flatMap(d => d.cards);
  const t = today(); let h = 0; for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return pool[h % pool.length];
}
function backupNag() {
  const t = today();
  if (!state.lastBackup) return daysBetween(state.created, t) >= 7 && Object.keys(state.srs).length > 0;
  return daysBetween(state.lastBackup.slice(0, 10), t) >= 7;
}
function viewToday() {
  const st = streakInfo();
  const due = dueCount();
  const w = wordOfDay();
  const mixN = Math.min(state.settings.mixSize, allCards().length);
  $('#view').innerHTML = `
    ${streakNudgeHtml(st)}
    ${backupNag() ? `<div class="card banner"><div class="spread"><div><strong>Back up your progress</strong><div class="small muted">${state.lastBackup ? `Last backup ${esc(niceDate(state.lastBackup.slice(0, 10)))}` : 'No backup yet'}. It all lives on this phone.</div></div>
      <button class="btn small" data-go="backup">Back up</button></div></div>` : ''}
    <div class="card">
      <div class="spread"><div><h2>Daily mix</h2><div class="muted small">${mixN} questions: your saved words first, then due cards, then new ones</div></div></div>
      <button class="btn" style="margin-top:12px" data-run="daily">Start daily mix</button>
      <p class="small muted" style="margin:10px 0 0">${st.todayDone ? `✓ Today counts toward your streak (${st.todayN} answered)` : `${st.todayN}/${STREAK_MIN} answers today to keep your streak`}</p>
    </div>
    <div class="card">
      <div class="spread"><div><h2>Review due</h2><div class="muted small">${due ? `${due} card${due === 1 ? '' : 's'} ready to review` : 'Nothing due right now'}</div></div>
      <button class="btn small ${due ? '' : 'alt'}" data-run="review" ${due ? '' : 'disabled'}>Review</button></div>
    </div>
    ${triviaCardHtml()}
    ${w ? `<div class="card"><div class="qtype">Word of the day</div><h2>${esc(w.term)}</h2>
      <div class="def">${esc(w.def)}${w.ex ? `<div class="ex">${esc(w.ex)}</div>` : ''}</div>${w.hook ? `<div class="small">💡 ${esc(w.hook)}</div>` : ''}
      <div class="row" style="margin-top:8px">${statusTag(w.id)}</div></div>` : ''}
    <div class="card"><h2>Look something up</h2><div class="row"><input id="quickq" placeholder="A word or phrase" enterkeyhint="search"><button class="btn small" data-go="lookup">Go</button></div></div>`;
  const q = $('#quickq');
  q.addEventListener('keydown', e => { if (e.key === 'Enter') goLookup(q.value); });
}
function triviaCardHtml() {
  if (!triviaLoaded()) return `<div class="card"><h2>Trivia</h2><div class="muted small">Loading questions…</div></div>`;
  const s = state.settings;
  const st = deckStats(TRIVIA);
  const decks = DECKS.filter(d => d.trivia);
  const picked = s.triviaDecks.length ? `${s.triviaDecks.length} of ${decks.length} categories` : `All ${decks.length} categories`;
  return `<div class="card">
    <div class="spread"><div><h2>Trivia</h2><div class="muted small">${TRIVIA.length.toLocaleString()} questions · ${st.seen.toLocaleString()} answered · ${st.mastered.toLocaleString()} mastered</div></div></div>
    <button class="btn" style="margin-top:12px" data-run="trivia">Play ${s.triviaSize} random questions</button>
    <div class="spread" style="margin-top:10px"><span class="small muted">${esc(picked)}</span><button class="btn small alt" data-go="pickcats">Choose categories</button></div>
    <div class="seg" style="margin-top:10px">${TOPICS.filter(t => t.trivia).map(t => `<button data-ttopic="${t.id}">${esc(t.name)}</button>`).join('')}</div>
  </div>`;
}
function openCategorySheet() {
  const sheet = $('#sheet');
  const s = state.settings;
  let sel = new Set(s.triviaDecks.length ? s.triviaDecks : DECKS.filter(d => d.trivia).map(d => d.id));
  const draw = () => {
    sheet.innerHTML = `<div class="panel">
      <div class="spread"><h2 style="margin:0">Trivia categories</h2><button class="x btn small alt" data-close>✕</button></div>
      <p class="small muted">Random rounds pull from the categories you tick.</p>
      <div class="row"><button class="btn small alt" data-all="1">All</button><button class="btn small alt" data-all="0">None</button></div>
      ${TOPICS.filter(t => t.trivia).map(t => {
        const ds = DECKS.filter(d => d.trivia && d.topic === t.id);
        const on = ds.every(d => sel.has(d.id));
        return `<div class="pick-topic"><div class="pick-row" style="border-top:0"><strong>${esc(t.name)}</strong><input type="checkbox" data-pt="${t.id}" ${on ? 'checked' : ''}></div>
          ${ds.map(d => `<label class="pick-row"><span>${esc(d.name)} <span class="small muted">${d.cards.length}</span></span><input type="checkbox" data-pd="${d.id}" ${sel.has(d.id) ? 'checked' : ''}></label>`).join('')}</div>`;
      }).join('')}
      <div class="btns two" style="margin-top:16px"><button class="btn alt" data-close>Cancel</button><button class="btn" data-ok>Save</button></div>
    </div>`;
  };
  draw();
  sheet.classList.remove('hidden');
  sheet.onclick = e => {
    if (e.target === sheet || e.target.closest('[data-close]')) { sheet.classList.add('hidden'); return; }
    const all = e.target.closest('[data-all]');
    if (all) { sel = new Set(all.dataset.all === '1' ? DECKS.filter(d => d.trivia).map(d => d.id) : []); draw(); return; }
    if (e.target.closest('[data-ok]')) {
      const total = DECKS.filter(d => d.trivia).length;
      if (!sel.size) { toast('Pick at least one category'); return; }
      s.triviaDecks = sel.size === total ? [] : [...sel]; save();
      sheet.classList.add('hidden'); render(); return;
    }
  };
  sheet.onchange = e => {
    const t = e.target;
    if (t.dataset.pt) { for (const d of DECKS.filter(d => d.trivia && d.topic === t.dataset.pt)) t.checked ? sel.add(d.id) : sel.delete(d.id); draw(); }
    else if (t.dataset.pd) { t.checked ? sel.add(t.dataset.pd) : sel.delete(t.dataset.pd); draw(); }
  };
}
function goLookup(q) { tab = 'lookup'; render(); if (q && q.trim()) { $('#lq').value = q.trim(); doLookup(q.trim()); } }

/* ----- Look up ----- */
let lastLookup = null;
function viewLookup() {
  $('#view').innerHTML = `
    <div class="card"><div class="row"><input id="lq" placeholder="Word or phrase, e.g. pernicious, stare decisis" enterkeyhint="search" autocapitalize="off">
      <button class="btn small" id="lgo">Look up</button></div>
      <p class="small muted" style="margin:8px 0 0">Checks your topics first, then a free online dictionary. Phrases also check Wikipedia.</p></div>
    <div id="lres"></div>`;
  const inp = $('#lq');
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') doLookup(inp.value); });
  $('#lgo').onclick = () => doLookup(inp.value);
  if (lastLookup) { inp.value = lastLookup.q; $('#lres').innerHTML = lastLookup.html; }
}
function localMatches(q) {
  const k = q.toLowerCase();
  const all = allCards();
  const exact = all.filter(c => c.term.toLowerCase() === k);
  const part = all.filter(c => c.term.toLowerCase() !== k && (c.term.toLowerCase().includes(k) || (k.length > 3 && c.def.toLowerCase().includes(k))));
  return exact.concat(part).slice(0, 5);
}
const pending = {}; // results waiting to be saved, keyed by index
async function doLookup(raw) {
  const q = (raw || '').trim(); if (!q) return;
  $('#lq').blur();
  const res = $('#lres');
  res.innerHTML = '<div class="card muted">Looking up…</div>';
  let html = '';
  Object.keys(pending).forEach(k => delete pending[k]);
  let n = 0;
  const local = localMatches(q);
  if (local.length) {
    html += `<div class="card"><div class="qtype">In your topics</div>${local.map(c => `<div class="def"><strong>${esc(c.term)}</strong> <span class="tag">${esc(c.deck === 'mine' ? 'My words' : deckById(c.deck).name)}</span><div>${esc(c.def)}</div>${c.ex ? `<div class="ex">${esc(c.ex)}</div>` : ''}</div>`).join('')}</div>`;
  }
  let dictOK = false;
  try {
    const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(q.toLowerCase())}`);
    if (r.ok) {
      const data = await r.json();
      if (Array.isArray(data) && data.length) {
        dictOK = true;
        for (const entry of data.slice(0, 2)) {
          const phon = entry.phonetic || (entry.phonetics || []).find(p => p.text)?.text || '';
          const audio = (entry.phonetics || []).find(p => p.audio)?.audio || '';
          html += `<div class="card"><div class="spread"><h2>${esc(entry.word)}</h2>${audio ? `<button class="btn small alt" data-audio="${esc(audio)}">▶︎ Say it</button>` : ''}</div>
            ${phon ? `<div class="muted">${esc(phon)}</div>` : ''}`;
          for (const m of entry.meanings || []) {
            html += `<div class="pos">${esc(m.partOfSpeech || '')}</div>`;
            for (const d of (m.definitions || []).slice(0, 3)) {
              const id = n++;
              pending[id] = { term: entry.word, def: d.definition, ex: d.example || '', pos: m.partOfSpeech || '', source: 'dictionary' };
              html += `<div class="def">${esc(d.definition)}${d.example ? `<div class="ex">“${esc(d.example)}”</div>` : ''}
                <div style="margin-top:6px"><button class="btn small alt" data-save="${id}">☆ Save this meaning</button></div></div>`;
            }
            const syn = [...new Set([...(m.synonyms || []), ...(m.definitions || []).flatMap(d => d.synonyms || [])])].slice(0, 6);
            if (syn.length) html += `<div class="small muted">Similar: ${syn.map(esc).join(', ')}</div>`;
          }
          if (entry.origin) html += `<h3>Origin</h3><div class="small">${esc(entry.origin)}</div>`;
          const src = (entry.sourceUrls || [])[0];
          if (src && /^https:\/\//.test(src)) html += `<p class="small muted" style="margin-bottom:0">Full entry and word history: <a href="${esc(src)}" target="_blank" rel="noopener">${esc(src.replace(/^https:\/\//, ''))}</a></p>`;
          html += `</div>`;
        }
      }
    }
  } catch (e) { /* offline or blocked */ }
  if (!dictOK) {
    try {
      const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/ /g, '_'))}`);
      if (r.ok) {
        const w = await r.json();
        if (w.type === 'standard' && w.extract) {
          const id = n++;
          const first = w.extract.split(/(?<=\.)\s/)[0];
          pending[id] = { term: w.title, def: first, ex: '', pos: '', source: 'wikipedia' };
          html += `<div class="card"><div class="qtype">From Wikipedia</div><h2>${esc(w.title)}</h2>${w.description ? `<div class="muted small">${esc(w.description)}</div>` : ''}
            <div class="def">${esc(w.extract)}<div style="margin-top:6px"><button class="btn small alt" data-save="${id}">☆ Save to my words</button></div></div>
            ${w.content_urls?.mobile?.page ? `<a class="small" href="${esc(w.content_urls.mobile.page)}" target="_blank" rel="noopener">Read more on Wikipedia</a>` : ''}</div>`;
        }
      }
    } catch (e) { /* ignore */ }
  }
  if (!html) {
    html = `<div class="card"><strong>No definition found for “${esc(q)}”.</strong>
      <p class="small muted">Check the spelling, try the base form (run instead of running), or you may be offline. You can still save it with your own definition.</p></div>`;
  }
  const id = n++;
  pending[id] = { term: q, def: '', ex: '', pos: '', source: 'own' };
  html += `<button class="btn alt" data-save="${id}">✎ Save “${esc(q)}” with my own definition</button>`;
  lastLookup = { q, html };
  res.innerHTML = html;
}
$('#view').addEventListener('click', e => {
  const b = e.target.closest('button, [data-run], [data-go], [data-deck]'); if (!b) return;
  if (b.dataset.tplay) e.preventDefault(); // play button inside a collapsible header
  if (b.dataset.audio) { try { new Audio(b.dataset.audio).play(); } catch { } return; }
  if (b.dataset.save !== undefined) { const p = pending[b.dataset.save]; if (p) openSaveSheet(p); return; }
  if (b.dataset.run === 'daily') return runDaily();
  if (b.dataset.run === 'review') return runReview();
  if (b.dataset.run === 'trivia') return runTrivia();
  if (b.dataset.ttopic) return runTrivia({ topic: b.dataset.ttopic });
  if (b.dataset.tplay) return runTrivia({ topic: b.dataset.tplay });
  if (b.dataset.go === 'pickcats') return openCategorySheet();
  if (b.dataset.deck) return runDeck(b.dataset.deck, b.dataset.mode);
  if (b.dataset.go === 'lookup') return goLookup($('#quickq')?.value || '');
  if (b.dataset.go === 'backup') { tab = 'progress'; render(); setTimeout(() => $('#backupCard')?.scrollIntoView({ behavior: 'smooth' }), 50); return; }
  if (b.dataset.edit) return openSaveSheet(state.saved.find(w => w.id === b.dataset.edit), true);
});

/* ----- Save / edit sheet ----- */
function openSaveSheet(p, editing = false) {
  if (!p) return;
  const sheet = $('#sheet');
  const tag = p.tag || (tab === 'topics' ? 'words' : 'words');
  sheet.innerHTML = `<div class="panel">
    <div class="spread"><h2 style="margin:0">${editing ? 'Edit word' : 'Save to my words'}</h2><button class="x btn small alt" data-close>✕</button></div>
    <label>Word or phrase</label><input id="sv-term" value="${esc(p.term)}">
    <label>Meaning</label><textarea id="sv-def">${esc(p.def)}</textarea>
    <label>Example sentence <span class="small">(use the word in it to get fill-in-the-blank puzzles)</span></label><textarea id="sv-ex">${esc(p.ex || '')}</textarea>
    <label>Memory hook <span class="small">(your own way to remember it)</span></label><input id="sv-hook" value="${esc(p.hook || '')}" placeholder="e.g. sounds like…, think of…">
    <label>Topic</label><div class="seg" id="sv-tag">${Object.entries(TAG_NAMES).map(([k, v]) => `<button data-tag="${k}" class="${k === tag ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="btns two" style="margin-top:16px">${editing ? '<button class="btn warn" data-del>Delete</button>' : '<button class="btn alt" data-close>Cancel</button>'}<button class="btn" data-ok>Save</button></div>
  </div>`;
  sheet.classList.remove('hidden');
  sheet.onclick = e => {
    if (e.target === sheet || e.target.closest('[data-close]')) { sheet.classList.add('hidden'); return; }
    const tb = e.target.closest('[data-tag]');
    if (tb) { sheet.querySelectorAll('[data-tag]').forEach(x => x.classList.toggle('on', x === tb)); return; }
    if (e.target.closest('[data-del]')) {
      if (!confirm(`Delete “${p.term}” from your words?`)) return;
      state.saved = state.saved.filter(w => w.id !== p.id); delete state.srs[p.id]; save();
      sheet.classList.add('hidden'); render(); return;
    }
    if (e.target.closest('[data-ok]')) {
      const term = $('#sv-term').value.trim(), def = $('#sv-def').value.trim();
      if (!term || !def) { toast('Add the word and its meaning'); return; }
      const rec = { term, def, ex: $('#sv-ex').value.trim(), hook: $('#sv-hook').value.trim(),
        tag: sheet.querySelector('[data-tag].on')?.dataset.tag || 'words', pos: p.pos || '' };
      if (editing) Object.assign(state.saved.find(w => w.id === p.id), rec);
      else {
        let id = 'mine:' + slug(term), k = 2; while (state.saved.some(w => w.id === id)) id = `mine:${slug(term)}-${k++}`;
        state.saved.unshift({ id, ...rec, added: today(), source: p.source || 'own' });
      }
      save(); sheet.classList.add('hidden'); toast(editing ? 'Saved' : `Saved “${term}”`); if (tab !== 'lookup') render();
    }
  };
}

/* ----- Topics ----- */
function deckStats(cards) {
  let seen = 0, mastered = 0, due = 0;
  for (const c of cards) { const s = srs(c.id); if (!s) continue; seen++; if (s.box >= MASTER_BOX) mastered++; if (s.due <= today()) due++; }
  return { total: cards.length, seen, mastered, due };
}
function progressBar(st) {
  const m = st.total ? (st.mastered / st.total) * 100 : 0, s = st.total ? ((st.seen - st.mastered) / st.total) * 100 : 0;
  return `<div class="bar"><span class="m" style="width:${m}%"></span><span class="s" style="width:${s}%"></span></div>`;
}
function deckRow(d) {
  const st = deckStats(d.cards);
  const blanks = !d.trivia && d.cards.some(hasBlank);
  return `<div class="deck"><div class="spread"><div class="name">${esc(d.name)}</div><div class="small muted">${st.total} cards</div></div>
    ${d.blurb ? `<div class="small muted">${esc(d.blurb)}</div>` : ''}
    ${progressBar(st)}
    <div class="small muted" style="margin-top:4px">${st.seen} started · ${st.mastered} mastered${st.due ? ` · <span style="color:var(--accent-2)">${st.due} due</span>` : ''}</div>
    <div class="btns" style="grid-template-columns:repeat(${blanks ? 4 : 3},1fr)">
      <button class="btn small alt" data-deck="${d.id}" data-mode="learn">Learn</button>
      <button class="btn small" data-deck="${d.id}" data-mode="quiz">Quiz</button>
      <button class="btn small alt" data-deck="${d.id}" data-mode="match">Match</button>
      ${blanks ? `<button class="btn small alt" data-deck="${d.id}" data-mode="blank">Blanks</button>` : ''}
    </div></div>`;
}
const openGroups = new Set();
function viewTopics() {
  let html = '';
  for (const t of TOPICS.filter(t => !t.trivia)) {
    html += `<div class="topic-head">${esc(t.name)}</div><div class="card">${DECKS.filter(x => x.topic === t.id).map(deckRow).join('')}</div>`;
  }
  html += `<div class="topic-head">General knowledge & trivia</div>`;
  if (!triviaLoaded()) html += `<div class="card muted">Loading trivia…</div>`;
  else for (const t of TOPICS.filter(t => t.trivia)) {
    const ds = DECKS.filter(x => x.topic === t.id);
    const st = deckStats(ds.flatMap(d => d.cards));
    html += `<details class="tgroup" data-group="${t.id}" ${openGroups.has(t.id) ? 'open' : ''}><summary><div class="card">
      <div class="spread"><div><div class="name"><span class="caret">▸</span> ${esc(t.name)}</div>
        <div class="small muted">${ds.length} categories · ${st.total.toLocaleString()} questions · ${st.mastered} mastered</div></div>
        <button class="btn small" data-tplay="${t.id}">Play</button></div>${progressBar(st)}</div></summary>
      <div class="card">${ds.map(deckRow).join('')}</div></details>`;
  }
  html += `<p class="small muted">Learn shows flashcards. Quiz mixes question types. Trivia rounds bring back questions you missed until they stick. Codes and standards cards cover what each code is for, not the code text itself, so check the current edition your job uses.</p>`;
  $('#view').innerHTML = html;
  document.querySelectorAll('details.tgroup').forEach(el => el.addEventListener('toggle', () => { el.open ? openGroups.add(el.dataset.group) : openGroups.delete(el.dataset.group); }));
}

/* ----- My words ----- */
function viewMine() {
  const words = state.saved;
  const st = deckStats(mineCards());
  $('#view').innerHTML = `
    <div class="card"><div class="spread"><div><h2>${words.length} saved word${words.length === 1 ? '' : 's'}</h2>
      <div class="small muted">${st.mastered} mastered · ${st.due} due</div></div></div>
      ${words.length >= 1 ? `<div class="btns">
        <button class="btn small alt" data-deck="mine" data-mode="learn">Learn</button>
        <button class="btn small" data-deck="mine" data-mode="quiz">Quiz</button>
        <button class="btn small alt" data-deck="mine" data-mode="match">Match</button></div>` : ''}
    </div>
    ${words.length ? `<input id="mfilter" placeholder="Filter my words" style="margin-bottom:10px">` : `<div class="card muted">Words you save from Look up land here, and they go first in your daily mix.</div>`}
    <div id="mlist"></div>
    <button class="btn alt" id="addown" style="margin-top:6px">＋ Add a word by hand</button>`;
  const list = $('#mlist');
  const draw = f => {
    const k = (f || '').toLowerCase();
    list.innerHTML = words.filter(w => !k || w.term.toLowerCase().includes(k) || w.def.toLowerCase().includes(k)).map(w => `
      <div class="card"><div class="spread"><h2 style="margin:0">${esc(w.term)}</h2><button class="btn small alt" data-edit="${esc(w.id)}">Edit</button></div>
        <div class="row wrap" style="margin:4px 0">${statusTag(w.id)} <span class="tag">${esc(TAG_NAMES[w.tag] || 'Other')}</span>${w.pos ? ` <span class="tag">${esc(w.pos)}</span>` : ''}</div>
        <div>${esc(w.def)}</div>${w.ex ? `<div class="small muted"><em>${esc(w.ex)}</em></div>` : ''}${w.hook ? `<div class="small">💡 ${esc(w.hook)}</div>` : ''}
      </div>`).join('');
  };
  draw('');
  $('#mfilter')?.addEventListener('input', e => draw(e.target.value));
  $('#addown').onclick = () => openSaveSheet({ term: '', def: '', ex: '', source: 'own' });
}

/* ----- Progress, settings, backup ----- */
function viewProgress() {
  const st = streakInfo();
  const days = Object.values(state.log);
  const answered = days.reduce((a, d) => a + d.n, 0), right = days.reduce((a, d) => a + d.ok, 0);
  const rows = TOPICS.map(t => ({ name: t.name, st: deckStats(allBuiltIn().filter(c => c.topic === t.id)) }));
  rows.push({ name: 'My words', st: deckStats(mineCards()) });
  // last 14 days
  const strip = Array.from({ length: 14 }, (_, i) => addDays(today(), i - 13)).map(d => {
    const n = state.log[d]?.n || 0;
    return `<div title="${d}: ${n}" style="flex:1;height:26px;border-radius:5px;background:${n >= STREAK_MIN ? 'var(--good)' : n ? 'var(--accent-2)' : 'var(--soft)'};opacity:${n >= STREAK_MIN ? 1 : n ? .6 : 1}"></div>`;
  }).join('');
  const s = state.settings;
  $('#view').innerHTML = `
    <div class="stat-grid">
      <div class="card"><div class="big-num">${st.cur}</div><div class="small muted">day streak</div></div>
      <div class="card"><div class="big-num">${st.best}</div><div class="small muted">best streak</div></div>
      <div class="card"><div class="big-num">${answered ? Math.round((right / answered) * 100) : 0}%</div><div class="small muted">right, ${answered} answered</div></div>
    </div>
    <div class="card" style="margin-top:12px"><div class="small muted">Last 14 days (green = counted toward the streak, ${STREAK_MIN}+ answers)</div><div class="row" style="gap:4px;margin-top:8px">${strip}</div></div>
    <div class="card"><h2>Mastered by topic</h2>
      ${rows.map(r => `<div style="margin-top:12px"><div class="spread"><strong>${esc(r.name)}</strong><span class="small muted">${r.st.mastered}/${r.st.total} mastered</span></div>${progressBar(r.st)}
        <div class="small muted">${r.st.seen} started${r.st.due ? ` · ${r.st.due} due` : ''}</div></div>`).join('')}
      <p class="small muted" style="margin-bottom:0">A card counts as mastered once you've got it right enough times in a row that it's spaced two weeks out. Miss it and it starts over.</p>
    </div>
    <div class="card"><h2>Settings</h2>
      <div class="toggle"><span>Daily mix size</span><div class="seg" id="mixsize">${[5, 10, 15, 20].map(n => `<button data-n="${n}" class="${s.mixSize === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="toggle" style="display:block"><div>Topics in the daily mix</div><div class="seg" id="mixtopics" style="margin-top:8px">${TOPICS.map(t => `<button data-t="${t.id}" class="${s.mixTopics.includes(t.id) ? 'on' : ''}">${esc(t.name)}</button>`).join('')}</div></div>
      <div class="toggle"><span>Trivia round size</span><div class="seg" id="trivsize">${[10, 20, 30].map(n => `<button data-n="${n}" class="${s.triviaSize === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="toggle" style="display:block"><div>Type the answer</div><div class="seg" id="typemode" style="margin-top:8px">${[['off', 'Off'], ['blanks', 'Blanks only'], ['all', 'Every question']].map(([v, n]) => `<button data-m="${v}" class="${s.typeMode === v ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="small muted" style="margin-top:6px">Typing beats picking for making it stick. Small typos and a missing "the" are forgiven, and you can tap "I had it right" if it marks you wrong. Pick-the-meaning, true or false and long answers stay multiple choice.</div></div>
    </div>
    <div class="card" id="reminderCard"><h2>Daily reminder</h2>
      <p class="small muted" style="margin-top:0">Home screen web apps can't send notifications on their own, so this puts a repeating reminder in your calendar with a link back here.${s.reminderAdded ? ` You added one on ${esc(niceDate(s.reminderAdded))}.` : ''}</p>
      <div class="toggle"><span>Remind me at</span><input type="time" id="remtime" value="${esc(s.reminderTime)}" style="width:auto"></div>
      <div class="btns two" style="margin-top:10px"><button class="btn" id="icsbtn">Add to iPhone Calendar</button><a class="btn alt" id="gcalbtn" href="${esc(gcalLink())}" target="_blank" rel="noopener">Google Calendar</a></div>
      <p class="small muted" style="margin-bottom:0">To change the time later, edit or delete the "Word Puzzle" event in your calendar and add a new one.</p>
    </div>
    <div class="card" id="backupCard"><h2>Backup</h2>
      <p class="small muted" style="margin-top:0">Your progress and saved words live only on this phone. A backup file lets you restore them if Safari data gets cleared or you switch phones. ${state.lastBackup ? `Last backup: ${esc(niceDate(state.lastBackup.slice(0, 10)))}.` : 'No backup yet.'}</p>
      <div class="btns two"><button class="btn" id="exportbtn">Save backup file</button><button class="btn alt" id="importbtn">Restore from file</button></div>
      <input type="file" id="importfile" accept="application/json,.json" class="hidden">
    </div>
    <div class="card"><div class="spread"><span class="small muted">Word Puzzle v${APP_VERSION} · ${allBuiltIn().length} built-in cards</span><button class="btn small warn" id="resetbtn">Reset all</button></div></div>`;
  $('#mixsize').onclick = e => { const b = e.target.closest('[data-n]'); if (!b) return; s.mixSize = Number(b.dataset.n); save(); render(); };
  $('#mixtopics').onclick = e => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    const t = b.dataset.t; s.mixTopics = s.mixTopics.includes(t) ? s.mixTopics.filter(x => x !== t) : s.mixTopics.concat(t);
    if (!s.mixTopics.length) s.mixTopics = [t];
    save(); render();
  };
  $('#typemode').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; s.typeMode = b.dataset.m; save(); render(); };
  $('#remtime').onchange = e => { if (/^\d{2}:\d{2}$/.test(e.target.value)) { s.reminderTime = e.target.value; save(); $('#gcalbtn').href = gcalLink(); } };
  $('#icsbtn').onclick = downloadReminder;
  $('#gcalbtn').addEventListener('click', () => { s.reminderAdded = today(); save(); });
  $('#trivsize').onclick = e => { const b = e.target.closest('[data-n]'); if (!b) return; s.triviaSize = Number(b.dataset.n); save(); render(); };
  $('#exportbtn').onclick = exportBackup;
  $('#importbtn').onclick = () => $('#importfile').click();
  $('#importfile').onchange = e => importBackup(e.target.files[0]);
  $('#resetbtn').onclick = () => {
    if (!confirm('Erase all progress and saved words on this phone?')) return;
    if (!confirm('Last check: this can’t be undone unless you have a backup file. Erase everything?')) return;
    state = freshState(); save(); render();
  };
}
/* ---------- daily reminder (a calendar event, since iPhone web apps can't notify on their own) ---------- */
function reminderStart() {
  const [h, m] = state.settings.reminderTime.split(':').map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0);
  if (d < new Date()) d.setDate(d.getDate() + 1);
  const p = n => String(n).padStart(2, '0');
  const stamp = x => `${x.getFullYear()}${p(x.getMonth() + 1)}${p(x.getDate())}T${p(x.getHours())}${p(x.getMinutes())}00`;
  const end = new Date(d.getTime() + 10 * 60000);
  return { start: stamp(d), end: stamp(end) };
}
const REM_TEXT = 'Keep your streak going: 5 answers counts the day. ';
function reminderIcs() {
  const { start, end } = reminderStart();
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Word Puzzle//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:word-puzzle-daily-${Date.now()}@hoppb6-ai.github.io`, `DTSTAMP:${now}`,
    `DTSTART:${start}`, `DTEND:${end}`, 'RRULE:FREQ=DAILY', 'SUMMARY:Word Puzzle', `URL:${APP_URL}`,
    `DESCRIPTION:${REM_TEXT}${APP_URL}`, 'TRANSP:TRANSPARENT',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Word Puzzle', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n';
}
function gcalLink() {
  const { start, end } = reminderStart();
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { }
  const q = new URLSearchParams({ action: 'TEMPLATE', text: 'Word Puzzle', dates: `${start}/${end}`, recur: 'RRULE:FREQ=DAILY', details: REM_TEXT + APP_URL });
  if (tz) q.set('ctz', tz);
  return `https://calendar.google.com/calendar/render?${q}`;
}
function downloadReminder() {
  const blob = new Blob([reminderIcs()], { type: 'text/calendar' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'word-puzzle-reminder.ics';
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  state.settings.reminderAdded = today(); save();
  toast('Tap Add All when your calendar opens');
}
// Evening nudge on the Today screen when the streak isn't kept yet.
function streakNudgeHtml(st) {
  if (st.todayDone) return '';
  const [h, m] = state.settings.reminderTime.split(':').map(Number);
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < h * 60 + m) return '';
  const left = STREAK_MIN - st.todayN;
  const head = st.cur ? `Keep your ${st.cur}-day streak` : 'Start a streak tonight';
  return `<div class="card banner"><div class="spread"><div><strong>🔥 ${head}</strong><div class="small muted">${left} more answer${left === 1 ? '' : 's'} today and it counts.</div></div>
    <button class="btn small" data-run="daily">Go</button></div></div>`;
}

async function exportBackup() {
  state.lastBackup = new Date().toISOString(); save();
  const blob = new Blob([JSON.stringify({ app: 'word-puzzle', exported: state.lastBackup, state }, null, 1)], { type: 'application/json' });
  const name = `word-puzzle-backup-${today()}.json`;
  try {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); render(); return; }
  } catch (e) { if (e && e.name === 'AbortError') { render(); return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  render();
}
function importBackup(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      const st = data.state || data;
      if (!st || typeof st.srs !== 'object' || !Array.isArray(st.saved)) throw new Error('bad');
      if (!confirm(`Replace what's on this phone with the backup from ${data.exported ? niceDate(data.exported.slice(0, 10)) : 'that file'}? (${st.saved.length} saved words)`)) return;
      state = Object.assign(freshState(), st); state.settings = mergeSettings(st.settings);
      save(); toast('Backup restored'); render();
    } catch { toast('That file isn’t a Word Puzzle backup'); }
  };
  r.readAsText(file);
}

/* ---------- start ---------- */
render();
setTimeout(loadTrivia, 0);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
