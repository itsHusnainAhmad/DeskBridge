// Everything on the page that is not the 3D scene. It also works where the scene does not.
const $ = (q, from = document) => from.querySelector(q), $$ = (q, from = document) => [...from.querySelectorAll(q)];

/* ---------- the film: the tall cut on narrow screens ---------- */
const player = document.getElementById('player'), upright = matchMedia('(max-width:760px)').matches;
player.src = upright ? 'film-vertical.mp4' : 'film.mp4';
if (upright) player.poster = 'img/poster-vertical.jpg';
const start = $('.start'), lid = $('.lid'), keys = $$('[data-at]');
player.onplay = () => { start.hidden = true; player.controls = true; };
player.onended = () => { start.hidden = false; player.controls = false; };
start.onclick = () => { player.play(); player.focus(); };
const mark = () => { let now = null; if (!player.paused || player.currentTime) for (const k of keys) if (player.currentTime >= +k.dataset.at) now = k; for (const k of keys) k.classList.toggle('now', k === now); };
player.ontimeupdate = mark;
for (const k of keys) k.onclick = () => {
  const go = () => { player.currentTime = +k.dataset.at + 0.05; };
  if (player.readyState) go(); else player.addEventListener('loadedmetadata', go, { once: true });
  player.play(); lid.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};
// The lid opens while the laptop scrolls into view.
if (!upright && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
  const open = () => { const r = lid.parentElement.getBoundingClientRect(), H = innerHeight; if (r.top > H * 1.3 || r.bottom < 0) return; const k = Math.min(1, Math.max(0, (H * 1.02 - r.top) / (H * 0.72))), e = 1 - (1 - k) ** 2; lid.style.transform = e < 1 ? `rotateX(${(-82 * (1 - e)).toFixed(2)}deg)` : 'none'; };
  addEventListener('scroll', open, { passive: true }); addEventListener('resize', open); open();
}

/* ---------- features: scrolling plays them, a click or a drag takes over ---------- */
const acts = $$('.acts article'), play = $('.play'), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const limit = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), soft = (x) => { x = limit(x); return x * x * (3 - 2 * x); };
let mine = -1; // the feature the visitor is handling right now

const pad = $('.pad'), screen = $('.pcs'), cur = $('.cur'), tip = $('.tip'); let at = [0.62, 0.62], drag = null;
const PATH = [[0.75, 0.8], [0.2, 0.3], [0.32, 0.52], [0.68, 0.24], [0.5, 0.94]];
const move = () => { cur.style.left = tip.style.left = `${at[0] * 100}%`; cur.style.top = tip.style.top = `${at[1] * 100}%`; tip.style.left = `${12 + at[0] * 76}%`; tip.style.top = `${38 + at[1] * 46}%`; }; move();
pad.onpointerdown = (e) => { mine = 0; pad.setPointerCapture(e.pointerId); drag = [e.clientX, e.clientY, ...at]; };
pad.onpointermove = (e) => { if (!drag) return; const k = (d, size) => (d / size) * 1.6; at = [limit(drag[2] + k(e.clientX - drag[0], screen.clientWidth), 0, 0.96), limit(drag[3] + k(e.clientY - drag[1], screen.clientHeight), 0, 0.94)]; move(); };
pad.onpointerup = pad.onpointercancel = () => { drag = null; };

const wave = $('.wave'), bars = [];
for (let i = 0; i < 34; i++) { const b = document.createElement('i'); b.style.setProperty('--h', (0.18 + 0.82 * Math.abs(Math.sin(i * 0.42) * Math.sin(i * 1.9 + 1))).toFixed(2)); b.style.animationDelay = `${-((i * 137) % 1100)}ms`; wave.append(b); bars.push(b); }
$('[data-mute]').onclick = (e) => { const on = wave.parentElement.classList.toggle('muted'); e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.textContent = on ? 'Turn sound on' : 'Mute sound'; };

const file = $('[data-file]'), got = $('[data-got]'), hint = $('small', file), phoneBox = got.parentElement; let sent = 0;
function carry(k) { // 0 is on the PC, 1 is on the phone
  sent = k; const from = file.parentElement, w = file.offsetWidth, h = file.offsetHeight;
  const x = phoneBox.offsetLeft + phoneBox.offsetWidth / 2 - (from.offsetLeft + from.clientLeft + file.offsetLeft + w / 2), y = phoneBox.offsetTop + phoneBox.offsetHeight / 2 - (from.offsetTop + from.clientTop + file.offsetTop + h / 2);
  file.style.transform = k ? `translate(${x * k}px,${y * k - Math.sin(k * Math.PI) * 50}px) scale(${1 - k * (1 - Math.min(1, (phoneBox.offsetWidth - 44) / w))})` : '';
  got.textContent = k >= 0.98 ? 'Saved in Downloads' : k > 0.3 ? 'Receiving' : 'Downloads'; hint.textContent = k > 0.02 ? '2.4 MB' : '2.4 MB, click to send';
}
file.onclick = () => { mine = 2; file.classList.add('fly'); carry(sent > 0.5 ? 0 : 1); setTimeout(() => file.classList.remove('fly'), 950); };

const talk = $('.talk'), lines = $$('span', talk), replies = ['Got it.', 'I can see it now.', 'Opening it.', 'Done, sending it back.']; let turn = 0;
const bubble = (who, text) => { const b = document.createElement('span'); b.className = who; b.textContent = text; talk.append(b); while (talk.children.length > 6) talk.firstChild.remove(); };
$('.write input').onfocus = () => { mine = 3; for (const l of lines) l.classList.remove('wait'); };
$('.write').onsubmit = (e) => { e.preventDefault(); const box = $('.write input'), text = box.value.trim(); if (!text) return; box.value = ''; bubble('me', text); setTimeout(() => bubble('them', replies[turn++ % replies.length]), 900); };

const mons = $$('[data-mon]'), onPhone = $('.onphone img'), away = $('[data-away]');
const pick = (m) => { if (m.getAttribute('aria-pressed') === 'true') return; for (const o of mons) o.setAttribute('aria-pressed', o === m); onPhone.src = `shots/${m.dataset.mon}.webp`; };
for (const m of mons) m.onclick = () => { mine = 4; pick(m); };
const leave = (on) => { if ((away.getAttribute('aria-checked') === 'true') === on) return; away.setAttribute('aria-checked', on); $('[data-state]').textContent = on ? 'The permanent password is enough. Nobody has to be there.' : 'Someone at the PC has to press Allow.'; };
away.onclick = () => { mine = 5; leave(away.getAttribute('aria-checked') !== 'true'); };

const SCENES = [
  (u) => { const x = limit(u) * (PATH.length - 1), i = Math.min(PATH.length - 2, Math.floor(x)), k = soft(x - i); at = [0, 1].map((n) => PATH[i][n] + (PATH[i + 1][n] - PATH[i][n]) * k); move(); },
  (u) => bars.forEach((b, i) => b.classList.toggle('lit', i / bars.length < 0.12 + u * 1.1)),
  (u) => carry(soft((u - 0.15) / 0.6)),
  (u) => lines.forEach((l, i) => l.classList.toggle('wait', u < i * 0.24)),
  (u) => pick(mons[u > 0.5 ? 1 : 0]),
  (u) => leave(u > 0.45),
];
const N = acts.length, WIPE = 0.8; let x = 0, goal = 0, running = false, front = -1;
function showAt() {
  const i = Math.min(N - 1, Math.floor(x)), u = x - i, wipe = i < N - 1 ? soft((u - WIPE) / (1 - WIPE)) : 0, lead = wipe > 0.5 ? i + 1 : i;
  acts.forEach((a, n) => { const d = $('.demo', a), open = n < i ? 0 : n === i ? 1 : n === i + 1 ? wipe : 0; d.style.visibility = open > 0.001 ? 'visible' : 'hidden'; d.style.zIndex = n; d.style.clipPath = `inset(${((1 - open) * 100).toFixed(2)}% 0 0 0 round 20px)`; });
  if (lead !== front) { front = lead; if (mine !== lead) mine = -1; acts.forEach((a, n) => { a.classList.toggle('on', n === lead); $('h3 button', a).setAttribute('aria-expanded', n === lead); }); }
  if (mine !== i) SCENES[i](u / (i < N - 1 ? WIPE : 0.7));
  if (wipe > 0 && mine !== i + 1) SCENES[i + 1](0);
}
function step() { const d = goal - x; x = calm || Math.abs(d) < 0.001 ? goal : x + d * 0.14; showAt(); if (x !== goal) requestAnimationFrame(step); else running = false; }
function follow() {
  const r = play.getBoundingClientRect(), H = innerHeight; if (r.top > H || r.bottom < 0) return;
  goal = limit(-r.top / (r.height - H)) * N; if (Math.abs(goal - x) > 1.5) x = goal - Math.sign(goal - x) * 0.6;
  if (!running) { running = true; requestAnimationFrame(step); }
}
addEventListener('scroll', follow, { passive: true }); addEventListener('resize', () => { follow(); showAt(); }); showAt(); follow();
acts.forEach((a, n) => { $('h3 button', a).onclick = () => scrollTo({ top: scrollY + play.getBoundingClientRect().top + ((n + 0.12) / N) * (play.offsetHeight - innerHeight), behavior: calm ? 'auto' : 'smooth' }); });

/* ---------- attacks and routes: the page says it, the scene shows it ---------- */
function choose(box, done) { const all = $$('button', box); for (const b of all) b.onclick = () => { for (const o of all) o.setAttribute('aria-pressed', o === b); done(b.dataset); }; return all; }
choose($('[data-attacks]'), (d) => { const out = $('[data-chapter=attack] .result'); out.textContent = ''; dispatchEvent(new CustomEvent('attack', { detail: d.kind })); setTimeout(() => { if ($(`[data-kind=${d.kind}]`).getAttribute('aria-pressed') === 'true') out.textContent = d.say; }, 550); });
choose($('[data-routes]'), (d) => { $('[data-goes]').textContent = d.say; $('dd[data-kept]').textContent = d.kept; dispatchEvent(new CustomEvent('route', { detail: d.route })); })[0].click();

/* ---------- questions ---------- */
const tabs = $$('[role=tab]'), panels = $$('[role=tabpanel]'), seek = $('.seek'), asks = $$('#faq details'); let topic = 0;
const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '');
// With a word typed, every topic is searched. Without one, the chosen topic is shown.
const asked = $('[data-asked]'), more = $('.more'), title = () => { const d = asks.find((d) => d.open); asked.textContent = d ? $('summary', d).textContent : 'Pick a question on the PC.'; };
for (const d of asks) d.ontoggle = title;
more.onclick = () => { const seen = asks.filter((d) => !d.hidden && !d.parentElement.hidden), at = seen.findIndex((d) => d.open); if (at + 1 < seen.length) seen[at + 1].open = true; else { topic = (topic + 1) % tabs.length; seek.value = ''; list(); } };
function list() {
  const words = plain(seek.value).split(/\s+/).filter(Boolean); let first = null;
  for (const d of asks) { d.hidden = !words.every((w) => plain(d.textContent).includes(w)); if (words.length && !d.hidden) first ||= d; }
  panels.forEach((p, i) => { p.hidden = words.length ? !$('details:not([hidden])', p) : i !== topic; });
  tabs.forEach((t, i) => { t.setAttribute('aria-selected', !words.length && i === topic); t.tabIndex = i === topic ? 0 : -1; });
  const show = words.length ? first : $('details', panels[topic]); if (show) show.open = true;
  $('.none').hidden = !words.length || !!first; if (words.length && !first) for (const d of asks) d.open = false;
  title();
}
tabs.forEach((t, i) => {
  t.onclick = () => { topic = i; seek.value = ''; list(); };
  t.onkeydown = (e) => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); n.click(); } };
});
seek.oninput = list;
list();
