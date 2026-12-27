// Small helpers shared by every page.
import { ICONS } from '/icons.js';

/** Makes an HTML element. Text is always added as TEXT, never as HTML, so a customer
 *  can't put code in a WhatsApp message and have it run in the owner's browser ("XSS"). */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter((c) => c != null && c !== false));
  return el;
}
export const $ = (sel) => document.querySelector(sel);

export function icon(name, extra = '') {
  const el = h('span', { class: `icon ${extra}`, 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`; // safe: only our own fixed drawings
  return el;
}
/** A button with an icon and words, or only an icon (then "label" is read out loud by screen readers). */
export const btn = (label, iconName, onclick, cls = '') => h('button', { type: 'button', class: `btn ${cls}`, onclick, title: null }, iconName ? icon(iconName) : null, h('span', {}, label));
export const round = (label, iconName, onclick, cls = '') => h('button', { type: 'button', class: `round ${cls}`, 'aria-label': label, title: label, onclick }, icon(iconName));

/** A coloured circle with the first letter. The same name always gets the same colour. */
export function avatar(name, cls = '') {
  const first = Array.from((name || '').replace(/[^\p{L}\p{N}]/gu, ''))[0];
  let hue = 0;
  for (const c of name || '') hue = (hue * 31 + c.codePointAt(0)) % 360;
  return h('span', { class: `avatar ${cls}`, style: `--hue:${hue}`, 'aria-hidden': 'true' }, first ? first.toUpperCase() : icon('user'));
}

/** WhatsApp shows *this* in bold, so we do too. */
export const rich = (text) => text.split(/(\*[^*\n]+\*)/).map((t) => (/^\*[^*\n]+\*$/.test(t) ? h('b', {}, t.slice(1, -1)) : t));
export const plain = (text) => text.replace(/\*([^*\n]+)\*/g, '$1');

export async function api(path, { method = 'GET', body, raw } = {}) {
  const res = await fetch(path, {
    method,
    headers: { 'X-App': '1', ...(raw ? { 'Content-Type': raw.type } : body ? { 'Content-Type': 'application/json' } : {}) },
    body: raw || (body ? JSON.stringify(body) : undefined),
  }).catch(() => { throw new Error('No connection. Check your internet.'); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.endsWith('/login')) { location.href = '/login'; throw new Error('Please log in.'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
export const post = (path, body = {}) => api(path, { method: 'POST', body });
export const logout = async () => { await post('/api/logout'); location.href = '/login'; };

// ---------------------------------------------------------------- numbers and dates
export const rs = (n) => `Rs ${Math.round(Number(n) || 0).toLocaleString('en-LK')}`;
export const rsExact = (n) => `Rs ${(Number(n) || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const num = (n) => Number(n || 0).toLocaleString('en-LK');

const TZ = 'Asia/Colombo';
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
export const clock = (d) => new Date(d).toLocaleTimeString('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
/** "Today", "Yesterday" or "24 December" */
export function dayName(d, short = false) {
  const k = dayKey(d);
  if (k === dayKey(Date.now())) return 'Today';
  if (k === dayKey(Date.now() - 864e5)) return 'Yesterday';
  return new Date(d).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: short ? 'short' : 'long' });
}
export const sameDay = (a, b) => dayKey(a) === dayKey(b);
/** For lists: the time if it was today, otherwise the day. */
export const listTime = (d) => (dayName(d) === 'Today' ? clock(d) : dayName(d, true));
export const when = (d) => (dayName(d) === 'Today' ? clock(d) : `${dayName(d, true)}, ${clock(d)}`);
export const monthName = (m) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

// ---------------------------------------------------------------- messages to the user
let timer;
export function toast(text, bad = false) {
  $('#toast')?.remove();
  const el = h('div', { id: 'toast', role: bad ? 'alert' : 'status', class: bad ? 'bad' : '' }, text);
  ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(el); // inside an open pop-up, or it hides behind it
  clearTimeout(timer);
  timer = setTimeout(() => el.remove(), bad ? 6000 : 2500);
}
/** Wraps a click: blocks double clicks, and shows errors instead of hiding them. */
export const act = (fn) => async (e) => {
  e?.preventDefault?.();
  const button = e?.submitter || e?.currentTarget;
  if (button?.disabled) return;
  if (button && 'disabled' in button) button.disabled = true;
  try { await fn(e); } catch (err) { toast(err.message, true); } finally { if (button && 'disabled' in button) button.disabled = false; }
};
export function dialog(cls, ...content) {
  const d = h('dialog', { class: cls, onclose: () => d.remove(), onclick: (e) => { if (e.target === d) d.close(); } }, ...content);
  document.body.append(d);
  d.showModal();
  return d;
}
export const confirmBox = (title, text, yes) => new Promise((done) => {
  const d = dialog('', h('div', { class: 'inside' }, h('h2', {}, title), h('p', { class: 'soft' }, text),
    h('div', { class: 'row' }, btn(yes, null, () => { done(true); d.close(); }, 'danger'), btn('Cancel', null, () => d.close()))));
  d.addEventListener('close', () => done(false));
});
/** The three-dots menu. items: [icon, text, what to do, 'danger'?] */
export const menu = (...items) => h('details', { class: 'menu' }, h('summary', { class: 'round', 'aria-label': 'More', title: 'More' }, icon('ellipsis-vertical')),
  h('div', {}, items.filter(Boolean).map(([ic, text, go, cls]) => (typeof go === 'string' ? h('a', { href: go, target: go.startsWith('/demo') ? '_blank' : null }, icon(ic), text) : h('button', { type: 'button', class: cls || '', onclick: act(go) }, icon(ic), text)))));
document.addEventListener('click', (e) => document.querySelectorAll('details.menu[open]').forEach((m) => { if (!m.contains(e.target) || e.target.closest('.menu > div')) m.open = false; }));

export const field = (label, input, hint, ic) => h('label', {}, h('span', { class: 'row' }, ic ? icon(ic) : null, label), input, hint ? h('small', {}, hint) : null);
export const copy = async (text) => { await navigator.clipboard.writeText(text); toast('Copied'); };
export const formData = (form) => Object.fromEntries(new FormData(form));
export const empty = (ic, title, ...text) => h('div', { class: 'empty' }, icon(ic), h('b', {}, title), h('p', {}, ...text));

// ---------------------------------------------------------------- light or dark
export function themePicker() {
  let now = null;
  try { now = localStorage.getItem('theme'); } catch { /* private mode */ }
  const box = h('div', { class: 'segment', role: 'group', 'aria-label': 'Colours' });
  const draw = () => box.replaceChildren(...[[null, 'monitor', 'Auto'], ['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']].map(([id, ic, name]) =>
    h('button', { type: 'button', 'aria-pressed': String(now === id), onclick: () => {
      now = id;
      if (id) document.documentElement.dataset.theme = id; else delete document.documentElement.dataset.theme;
      try { if (id) localStorage.setItem('theme', id); else localStorage.removeItem('theme'); } catch { /* private mode */ }
      draw();
    } }, icon(ic), name)));
  draw();
  return box;
}

// ---------------------------------------------------------------- messages per day
/** days: [{day: '2026-12-01', n: 40}, ...]; n is null for days that haven't happened yet. */
export function dayChart(days) {
  const max = Math.max(1, ...days.map((d) => d.n || 0));
  const date = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  const bars = days.map((d) => h('span', {}, h('i', { style: `height:${d.n ? Math.max(2.5, (d.n / max) * 100) : 0}%` })));
  const tip = h('div', { class: 'tip', hidden: true });
  const hide = () => { tip.hidden = true; bars.forEach((b) => b.classList.remove('hot')); };
  const plot = h('div', { class: 'plot', onpointerleave: hide, onpointermove: (e) => {
    const box = plot.getBoundingClientRect();
    const i = Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * days.length)));
    hide();
    if (days[i].n == null) return;
    bars[i].classList.add('hot');
    tip.textContent = `${date(days[i].day)}: ${num(days[i].n)}`;
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(box.width - half, Math.max(half, ((i + 0.5) / days.length) * box.width))}px`;
  } }, bars);
  return h('figure', { class: 'days' }, tip, h('div', { class: 'top num' }, `${num(max)} on the busiest day`), plot,
    h('div', { class: 'axis' }, ...[0, Math.floor(days.length / 2), days.length - 1].map((i) => h('span', {}, date(days[i].day).replace(/^\w+,? /, '')))),
    h('details', { class: 'table' }, h('summary', {}, 'Show as a table'), h('div', {}, h('table', { class: 'money' }, days.filter((d) => d.n != null).map((d) => h('tr', {}, h('td', {}, date(d.day)), h('td', {}, num(d.n))))))));
}
