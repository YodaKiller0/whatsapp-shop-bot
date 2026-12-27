import { h, $, api, clock, toast, avatar, icon, round, rich, empty } from '/ui.js';

const slug = location.pathname.split('/')[2];
const key = new URLSearchParams(location.search).get('k') || '';
let visitor = makeVisitor(), last = 0, waiting = false, lastSender = null;

function makeVisitor(fresh = false) {
  let id = null;
  try { id = fresh ? null : sessionStorage.getItem('visitor'); } catch { /* private mode */ }
  id ||= Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  try { sessionStorage.setItem('visitor', id); } catch { /* private mode */ }
  return id;
}
const url = (extra = '') => `/api/demo/${encodeURIComponent(slug)}${extra}${extra.includes('?') ? '&' : '?'}k=${encodeURIComponent(key)}&visitor=${visitor}`;

let shop;
try { shop = await api(url()); } catch (e) {
  $('#app').append(empty('circle-alert', 'We can\'t open this demo', e.message));
  throw e;
}
document.title = shop.name;
const name = shop.name.replace(/\s*\(demo\)$/i, '');

const IDEAS = ['Hi, are you open today?', 'What do you have under Rs 5,000?', 'Can you show me a photo?', 'Deliver karanawada Galle walata?', 'විවෘත වෙලාව කීයද?', 'I want to talk to a person'];
const talk = h('div', { class: 'talk', 'aria-live': 'polite' });
const status = h('p', {}, 'AI assistant');
const typing = h('div', { class: 'msg first typing', 'aria-label': 'Typing' }, h('i'), h('i'), h('i'));
const box = h('textarea', { rows: 1, placeholder: 'Message', 'aria-label': 'Message', onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(box.value); } } });

function reset() {
  last = 0; waiting = false; lastSender = null;
  status.textContent = 'AI assistant';
  talk.replaceChildren(h('div', { class: 'day' }, 'Today'), h('div', { class: 'sys' }, `This is a demo. Write as if you were a customer of ${name}.`));
}
reset();

$('#app').append(h('div', { class: 'demo' },
  h('aside', {}, avatar(name, 'shop'), h('h1', {}, `Message ${name} like a customer would`),
    h('p', {}, 'Ask about prices, ask for a photo, or order something. Write in English, Sinhala, Tamil or Singlish.')),
  h('main', { class: 'chat' },
    h('header', { class: 'chathead' }, avatar(name, 's shop'), h('div', { class: 'grow' }, h('h2', { class: 'cut' }, name), status),
      round('Start again', 'rotate-ccw', () => { visitor = makeVisitor(true); reset(); })),
    talk,
    h('div', { class: 'chips' }, IDEAS.map((t) => h('button', { type: 'button', class: 'chip', onclick: () => send(t) }, t))),
    h('form', { class: 'composer', onsubmit: (e) => { e.preventDefault(); send(box.value); } }, box, h('button', { class: 'round send', 'aria-label': 'Send' }, icon('send-horizontal'))))));

async function send(text) {
  if (!text.trim()) return;
  box.value = '';
  try {
    await api(url('/messages'), { method: 'POST', body: { text } });
    waiting = true;
    await load();
  } catch (e) { box.value ||= text; toast(e.message, true); }
}

let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  const mine = visitor;
  try {
    const r = await api(url(`/messages?after=${last}`));
    if (mine !== visitor) return; // "Start again" was pressed while we waited
    waiting = r.waiting;
    for (const m of r.messages) {
      last = m.id;
      const me = m.sender === 'customer';
      talk.append(h('div', { class: `msg ${me ? 'mine' : ''} ${m.sender !== lastSender ? 'first' : ''} ${m.photo_key ? 'photo' : ''}` },
        m.photo_key ? h('img', { src: `/photo/${m.photo_key}`, alt: '' }) : null, h('span', {}, rich(m.body)),
        h('span', { class: 'meta' }, h('span', {}, clock(m.created_at)), me ? icon('check-check', 'read') : null)));
      lastSender = m.sender;
    }
    if (waiting) talk.append(typing); else typing.remove();
    status.textContent = waiting ? 'typing...' : r.handed ? 'The shop was told. A person takes over.' : 'AI assistant';
    if (r.messages.length || waiting) talk.scrollTop = talk.scrollHeight;
  } catch { /* try again on the next round */ } finally { loading = false; }
}

await load();
setInterval(() => { if (!document.hidden) load(); }, 1200);
