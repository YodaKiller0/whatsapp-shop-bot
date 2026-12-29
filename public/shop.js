import { h, $, api, post, logout, rs, num, when, clock, listTime, dayName, sameDay, monthName, toast, act, dialog, confirmBox, field, formData, icon, btn, round, avatar, rich, plain, menu, empty, themePicker, dayChart } from '/ui.js';

const shopParam = new URLSearchParams(location.search).get('shop'); // only used by the admin
const url = (path = '', extra = '') => `/api/shop${path}?${shopParam ? `shop=${shopParam}&` : ''}${extra}`;
let me, tab = 'chats', openChat = null, products = [];

const TABS = { chats: ['message-circle', 'Chats'], orders: ['receipt-text', 'Orders'], products: ['package', 'Products'], info: ['store', 'Shop'], month: ['chart-no-axes-column', 'This month'] };
const nav = h('nav', { class: 'nav', 'aria-label': 'Main' }), view = h('main', { class: 'view' });
const app = h('div', { class: 'app' }, nav, view);
$('#app').append(app);

// ------------------------------------------------------------- frame
async function refresh() {
  const before = me;
  me = await api(url());
  document.title = `${me.attention + me.new_orders ? `(${me.attention + me.new_orders}) ` : ''}${me.name}`;
  if (before && (me.attention > before.attention || me.new_orders > before.new_orders)) alertOwner(me.new_orders > before.new_orders ? 'New order' : 'A customer needs you');
  if (!before || JSON.stringify(before) !== JSON.stringify(me)) drawFrame();
}
function drawFrame() {
  nav.replaceChildren(...Object.entries(TABS).map(([id, [ic, name]]) => {
    const n = id === 'chats' ? me.attention : id === 'orders' ? me.new_orders : 0;
    return h('button', { 'aria-current': tab === id ? 'page' : null, onclick: () => show(id) },
      h('span', { class: 'spot' }, icon(ic), n ? h('span', { class: `badge ${id === 'chats' ? 'rose' : ''}` }, String(n)) : null), name);
  }), me.is_admin ? h('button', { class: 'end', onclick: () => { location.href = '/admin'; } }, h('span', { class: 'spot' }, icon('arrow-left')), 'Admin')
    : h('button', { class: 'end', onclick: act(logout) }, h('span', { class: 'spot' }, icon('log-out')), 'Log out'));
  drawBotCards();
}
const botOn = () => me.bot_on && me.active;
function botCard() {
  const on = botOn();
  return h('button', { type: 'button', class: 'botcard', role: 'switch', 'aria-checked': String(on), disabled: !me.active, onclick: act(async () => { await post(url('/bot'), { on: !me.bot_on }); await refresh(); }) },
    icon('bot'), h('span', { class: 'grow' }, h('b', {}, on ? 'Bot is on' : 'Bot is off'), h('span', { class: 'small' }, !me.active ? 'Paused. Please contact us.' : on ? 'Answering your customers' : 'You reply to everyone yourself')), h('span', { class: 'switch' }));
}
const drawBotCards = () => document.querySelectorAll('.botslot').forEach((s) => s.replaceChildren(botCard()));
const botSlot = () => h('div', { class: 'botslot' }, botCard());

function alertOwner(text) {
  toast(text);
  if (window.Notification?.permission === 'granted') new Notification(me.name, { body: text, icon: '/icon.svg' });
  try { // a short, soft sound
    const a = new AudioContext(), o = a.createOscillator(), g = a.createGain();
    o.frequency.setValueAtTime(660, a.currentTime); o.frequency.setValueAtTime(880, a.currentTime + 0.1);
    g.gain.value = 0.07; o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.22);
  } catch { /* sound is blocked until the page is clicked */ }
}
async function show(id) {
  tab = id; openChat = null;
  app.classList.remove('reading');
  drawFrame();
  view.scrollTop = 0;
  await SCREENS[id]().catch((e) => toast(e.message, true));
}

// ------------------------------------------------------------- chats: the list
let find = '', only = 'all', rows = [], listNow = '';
const items = h('div', { class: 'items' }), filters = h('div', { class: 'chips' }), chatBox = h('section', { class: 'chat' });
let chats;

async function chatsScreen() {
  listNow = '';
  chats = h('div', { class: 'chats' },
    h('section', { class: 'list' },
      h('div', { class: 'listhead' },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h1', { class: 'cut' }, me.name), h('p', { class: 'small soft cut' }, me.connected ? me.display_phone || 'WhatsApp connected' : 'WhatsApp not connected yet')),
          menu(['external-link', 'Try the bot', me.demo], me.is_admin && ['arrow-left', 'Back to admin', '/admin'], ['log-out', 'Log out', logout])),
        botSlot(),
        h('div', { class: 'search' }, icon('search'), h('input', { type: 'search', placeholder: 'Search chats', 'aria-label': 'Search chats', value: find, oninput: (e) => { find = e.target.value; drawList(); } })),
        filters),
      items),
    chatBox);
  view.replaceChildren(chats);
  noChat();
  await loadList();
}
const noChat = () => chatBox.replaceChildren(h('div'), h('div'), empty('message-square-text', 'Pick a chat to read it', 'The bot answers by itself. A chat turns red when a customer needs you.'), h('div'));

async function loadList() {
  rows = await api(url('/chats'));
  drawList();
}
function drawList() {
  const now = JSON.stringify([rows, openChat, find, only]);
  if (now === listNow) return;
  listNow = now;
  const needs = rows.filter((c) => c.needs_attention).length, demos = rows.some((c) => c.channel === 'demo') && rows.some((c) => c.channel !== 'demo');
  if (only === 'demo' && !demos) only = 'all';
  filters.replaceChildren(...[['all', 'All'], ['needs', needs ? `Needs you ${needs}` : 'Needs you'], demos && ['demo', 'Demo']].filter(Boolean).map(([id, name]) =>
    h('button', { class: 'chip', 'aria-pressed': String(only === id), onclick: () => { only = id; drawList(); } }, name)));
  const shown = rows.filter((c) => (only === 'all' || (only === 'needs' ? c.needs_attention : c.channel === 'demo')) && `${who(c)} ${c.phone || ''} ${c.last || ''}`.toLowerCase().includes(find.trim().toLowerCase()));
  items.replaceChildren(...(shown.length ? shown.map(chatItem) : [
    rows.length ? empty('search', only === 'needs' && !find ? 'Nobody is waiting for you' : 'No chats found', only === 'needs' && !find ? 'The bot has everything under control.' : 'Try a name, a number or a word from the chat.')
      : empty('message-circle', 'No chats yet', 'When a customer writes on WhatsApp, the chat shows up here. ', h('a', { href: me.demo, target: '_blank' }, 'Try the bot yourself'))]));
}
const who = (c) => c.customer_name || (c.phone ? `+${c.phone}` : 'Customer');
const kindName = (k) => ({ image: 'Photo', audio: 'Voice message', video: 'Video', document: 'File', sticker: 'Sticker' }[k] || 'Message');
function chatItem(c) {
  const fresh = c.last_sender === 'customer' && !c.needs_attention;
  return h('button', { class: `item ${c.needs_attention ? 'needs' : fresh ? 'new' : ''}`, 'aria-current': String(openChat === c.id), onclick: () => openIt(c.id).catch((e) => toast(e.message, true)) },
    avatar(who(c)),
    h('div', { class: 'grow' },
      h('div', { class: 'row' }, h('b', { class: 'grow cut' }, who(c)), h('span', { class: 'time' }, listTime(c.last_message_at))),
      h('div', { class: 'last' },
        c.needs_attention ? null : c.last_sender === 'bot' ? icon('bot') : c.last_sender === 'customer' ? null : icon('check-check'),
        c.last_kind === 'image' && !c.needs_attention ? icon('image') : c.last_kind === 'audio' && !c.needs_attention ? icon('mic') : null,
        h('span', { class: 'grow cut' }, c.needs_attention ? c.attention_reason || 'Needs you' : plain(c.last || '') || kindName(c.last_kind)),
        c.needs_attention || fresh ? h('span', { class: 'dot' }) : null)));
}

// ------------------------------------------------------------- chats: one conversation
let chatNow = '';
async function openIt(id) {
  openChat = id; chatNow = '';
  chats.classList.add('reading'); app.classList.add('reading');
  drawList();
  await loadChat();
}
function closeChat() {
  openChat = null;
  chats.classList.remove('reading'); app.classList.remove('reading');
  noChat(); drawList();
}
const TICK = { sent: ['check', ''], delivered: ['check-check', ''], read: ['check-check', 'read'] };
function bubble(m, before) {
  const mine = m.sender !== 'customer', first = !before || before.sender !== m.sender || !sameDay(before.created_at, m.created_at);
  const text = m.body || `${kindName(m.kind)}. Open WhatsApp to see it.`;
  return h('div', { class: `msg ${mine ? 'mine' : ''} ${first ? 'first' : ''} ${m.photo_key ? 'photo' : ''}` },
    m.photo_key ? h('img', { src: `/photo/${m.photo_key}`, alt: '' }) : null,
    m.kind === 'audio' && m.body ? h('span', { class: 'heard' }, icon('mic'), 'Voice message, typed out by a computer') : null, h('span', {}, rich(text)),
    h('span', { class: 'meta' }, mine ? h('span', {}, { bot: 'Bot', owner: 'You', owner_phone: 'You, from your phone' }[m.sender]) : null, h('span', {}, clock(m.created_at)),
      m.status === 'failed' ? h('span', { class: 'failed' }, 'Not sent') : TICK[m.status] && mine ? icon(...TICK[m.status]) : null));
}
async function loadChat() {
  const id = openChat;
  const c = await api(url(`/chats/${id}`));
  const now = JSON.stringify(c);
  if (openChat !== id || now === chatNow) return;
  chatNow = now;
  const old = chatBox.querySelector('.talk');
  const atEnd = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 80;
  const oldTop = old?.scrollTop, draft = chatBox.querySelector('.composer textarea')?.value || '', typing = document.activeElement?.closest?.('.composer');
  const again = async () => { chatNow = ''; await loadChat(); await refresh(); await loadList(); };
  const setBot = (on) => act(async () => { await post(url(`/chats/${c.id}/bot`), { on }); await again(); });

  const talk = h('div', { class: 'talk' }, c.messages.map((m, i, all) => {
    const before = all[i - 1];
    return [!before || !sameDay(before.created_at, m.created_at) ? h('div', { class: 'day' }, dayName(m.created_at)) : null,
      m.sender === 'alert' ? h('div', { class: 'sys' }, m.body.replace('Alert sent to the owner', 'Alert sent to your phone')) : bubble(m, before)];
  }));
  const box = h('textarea', { rows: 1, placeholder: 'Message', 'aria-label': 'Message', onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); box.form.requestSubmit(); } } });
  box.value = draft;
  const status = c.channel === 'demo' ? 'Demo chat' : c.held ? 'You took over. Bot is quiet.' : c.paused ? `Bot is back at ${when(c.human_until)}` : botOn() ? 'Bot is answering' : 'Bot is off';
  chatBox.replaceChildren(
    h('header', { class: 'chathead' },
      round('Back', 'arrow-left', closeChat, 'back'), avatar(who(c), 's'),
      h('div', { class: 'grow' }, h('h2', { class: 'cut' }, who(c)), h('p', { class: 'cut' }, status)),
      btn(c.paused ? 'Give to bot' : 'Take over', null, setBot(c.paused), 'tonal slim'),
      menu(c.phone && ['phone', `Call +${c.phone}`, `tel:+${c.phone}`], me.is_admin && ['route', 'What the AI did', () => traceBox(c)], ['trash-2', 'Delete chat', async () => {
        if (!(await confirmBox('Delete this chat?', 'The messages, name and number are wiped for good. Orders stay.', 'Delete chat'))) return;
        await api(url(`/chats/${c.id}`), { method: 'DELETE' });
        await show('chats');
      }, 'danger'])),
    c.needs_attention ? h('div', { class: 'strip' }, icon('circle-alert'), h('span', { class: 'grow' }, c.attention_reason || 'This customer needs you'), btn('Done', 'check', act(async () => { await post(url(`/chats/${c.id}/done`)); await again(); }), 'slim')) : h('div'),
    talk,
    c.can_reply ? h('form', { class: 'composer', onsubmit: act(async () => { if (!box.value.trim()) return; await post(url(`/chats/${c.id}/reply`), { text: box.value }); box.value = ''; await again(); }) }, box, h('button', { class: 'round send', 'aria-label': 'Send' }, icon('send-horizontal')))
      : h('div', { class: 'note amber locked' }, icon('clock'), h('span', {}, 'They last wrote more than 24 hours ago, so WhatsApp blocks replies.', c.phone ? [' ', h('a', { href: `tel:+${c.phone}` }, 'Call them')] : null)));
  talk.scrollTop = atEnd ? talk.scrollHeight : oldTop;
  if (typing) box.focus();
}

// ------------------------------------------------------------- what the AI did (only for the admin)
const OUTCOME = { answered: ['Answered', 'green'], handed: ['Passed to a person', 'amber'], blocked: ['Stopped by the price check', 'rose'], error: ['Technical problem', 'rose'], quiet: ['You were faster', ''] };
const TOOL = { search_products: 'Searched the products', send_photos: 'Sent photos', save_order: 'Saved an order', work_out_total: 'Worked out a total', ask_owner: 'Asked for a person' };
async function traceBox(c) {
  const list = await api(url(`/chats/${c.id}/traces`));
  const step = (s) => {
    const title = s.kind === 'voice' ? (s.failed ? 'Couldn\'t understand the voice message' : 'Typed out a voice message') : s.kind === 'check' ? 'Our check found a problem' : `${TOOL[s.name] || s.name}${s.failed ? ', but it was refused' : ''}`;
    return h('li', { class: s.failed || s.kind === 'check' ? 'bad' : '' }, h('b', {}, title), h('span', { class: 'small soft num' }, ` after ${(Number(s.at_ms) / 1000).toFixed(1)} s`),
      s.input ? h('p', { class: 'small' }, h('span', { class: 'soft' }, 'Asked: '), s.input) : null,
      s.result || s.problem ? h('p', { class: 'small' }, h('span', { class: 'soft' }, s.kind === 'check' ? 'Problem: ' : 'Got back: '), s.result || s.problem) : null,
      s.stopped ? h('p', { class: 'small' }, h('span', { class: 'soft' }, 'The customer never saw: '), s.stopped) : null);
  };
  const d = dialog('drawer', h('div', { class: 'drawerhead', style: 'padding-bottom:16px' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h2', {}, 'What the AI did'), h('p', { class: 'small soft' }, `${who(c)}. Newest first. Shop owners can't see this.`)), round('Close', 'x', () => d.close()))),
    h('div', { class: 'drawerbody' }, list.length ? list.map((t) => h('article', { class: 'trace stack' },
      h('div', { class: 'row' }, h('span', { class: 'grow small soft' }, when(t.created_at)), h('span', { class: `pill ${OUTCOME[t.outcome]?.[1] || ''}` }, OUTCOME[t.outcome]?.[0] || t.outcome)),
      h('p', {}, h('span', { class: 'soft' }, 'Customer: '), t.question || kindName(t.question_kind)),
      t.steps.length ? h('ol', {}, t.steps.map(step)) : h('p', { class: 'small soft' }, 'Answered straight from the instructions and the product list. No tools used.'),
      t.reply ? h('p', {}, h('span', { class: 'soft' }, 'Bot: '), rich(t.reply)) : null,
      h('p', { class: 'small soft num' }, `${(t.ms / 1000).toFixed(1)} seconds, ${num(t.tokens_in)} tokens in, ${num(t.tokens_out)} out, ${t.model}`)))
      : empty('route', 'Nothing yet', 'Every answer from now on shows up here with the steps behind it.')));
}

// ------------------------------------------------------------- orders
let orderFilter = 'new';
const ORDER = { new: ['New', 'amber'], confirmed: ['Confirmed', 'green'], done: ['Delivered', ''], cancelled: ['Cancelled', 'rose'] };
async function ordersScreen(first = true) {
  const orders = await api(url('/orders'));
  if (tab !== 'orders') return;
  const count = (s) => orders.filter((o) => o.status === s).length;
  if (first && !count('new')) orderFilter = 'all';
  const set = (o, status, text) => act(async () => { await post(url(`/orders/${o.id}`), { status }); toast(text); await refresh(); await ordersScreen(false); });
  const shown = orders.filter((o) => orderFilter === 'all' || o.status === orderFilter);
  view.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'pagehead' }, h('h1', { class: 'grow' }, 'Orders')),
    orders.length ? h('div', { class: 'chips' }, [...Object.entries(ORDER).map(([id, [name]]) => [id, name]), ['all', 'All']].map(([id, name]) =>
      h('button', { class: 'chip', 'aria-pressed': String(orderFilter === id), onclick: () => { orderFilter = id; ordersScreen(false).catch((e) => toast(e.message, true)); } }, id !== 'all' && count(id) ? `${name} ${count(id)}` : name))) : null,
    shown.length ? h('div', { class: 'orders' }, shown.map((o) => h('article', { class: 'card order' },
      h('div', { class: 'row' }, avatar(o.customer_name, 's'), h('div', { class: 'grow' }, h('h2', { class: 'cut' }, o.customer_name), h('p', { class: 'small soft' }, `Order ${o.id}, ${when(o.created_at)}`)),
        h('span', { class: `pill ${ORDER[o.status][1]}` }, ORDER[o.status][0])),
      h('div', { class: 'lines' }, o.items.map((i) => h('div', {}, h('span', {}, `${i.quantity} × ${i.name}`), h('span', {}, i.price == null ? 'Ask' : rs(i.price * i.quantity)))),
        h('div', { class: 'total' }, h('span', {}, 'Total before delivery'), h('span', {}, o.total == null ? 'You set it' : rs(o.total)))),
      h('div', { class: 'facts' }, h('div', {}, icon('phone'), h('a', { href: `tel:${o.phone.replace(/[^\d+]/g, '')}` }, o.phone)), h('div', {}, icon('map-pin'), h('span', {}, o.address)), o.note ? h('div', {}, icon('info'), h('span', {}, o.note)) : null, o.channel === 'demo' ? h('div', {}, icon('bot'), h('span', { class: 'soft' }, 'Made in the demo chat')) : null),
      h('div', { class: 'row wrap' },
        o.status === 'new' ? btn('Confirm', 'check', set(o, 'confirmed', 'Confirmed. Tell the customer in the chat.'), 'main') : null,
        o.status === 'confirmed' ? btn('Mark delivered', 'truck', set(o, 'done', 'Marked as delivered'), 'main') : null,
        o.chat_id ? btn('Chat', 'message-circle', act(async () => { await show('chats'); await openIt(o.chat_id); })) : null,
        ['new', 'confirmed'].includes(o.status) ? btn('Cancel', null, act(async (e) => { if (await confirmBox('Cancel this order?', `Order ${o.id} from ${o.customer_name}. The customer isn't told, so message them too.`, 'Cancel order')) await set(o, 'cancelled', 'Order cancelled')(e); }), 'danger') : null))))
      : empty('receipt-text', orders.length ? 'Nothing here' : 'No orders yet', orders.length ? 'No orders with this status right now.' : 'When a customer agrees to buy something, the bot writes the order here for you to confirm.')));
}

// ------------------------------------------------------------- products
async function productsScreen() {
  products = await api(url('/products'));
  if (tab !== 'products') return;
  const grid = h('div', { class: 'products' });
  const draw = (words = '') => {
    const shown = products.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(words.trim().toLowerCase()));
    grid.replaceChildren(...shown.map((p) => h('button', { class: `product ${p.in_stock ? '' : 'out'}`, onclick: () => editProduct(p) },
      p.photo_key ? h('img', { class: 'pic', src: `/photo/${p.photo_key}`, alt: '', loading: 'lazy' }) : h('span', { class: 'pic' }, icon('image')),
      p.in_stock ? null : h('span', { class: 'pill rose' }, 'Out of stock'),
      h('div', {}, h('b', {}, p.name), h('span', { class: 'price num' }, p.price == null ? 'Ask for price' : rs(p.price))))));
  };
  draw();
  view.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'pagehead' }, h('h1', { class: 'grow' }, 'Products'), h('div', { class: 'row' }, btn('Paste a list', 'clipboard-paste', pasteList), btn('Add product', 'plus', () => editProduct(), 'main'))),
    products.length ? h('div', { class: 'search' }, icon('search'), h('input', { type: 'search', placeholder: `Search ${num(products.length)} products`, 'aria-label': 'Search products', oninput: (e) => draw(e.target.value) })) : null,
    products.length ? grid : empty('package', 'No products yet', 'The bot can only sell what is on this list. If you have it in Excel, use "Paste a list".')));
}
function editProduct(p) {
  let photo = null;
  const pic = h('span', {}, p?.photo_key ? h('img', { src: `/photo/${p.photo_key}`, alt: '' }) : icon('image'));
  const d = dialog('', h('form', { onsubmit: act(async (e) => {
    const f = formData(e.target);
    const data = { ...f, in_stock: f.in_stock === 'on' };
    delete data.photo;
    const id = p ? (await post(url(`/products/${p.id}`), data), p.id) : (await post(url('/products'), data)).id;
    if (photo) await api(url(`/products/${id}/photo`), { method: 'PUT', raw: photo });
    d.close(); toast('Saved'); await productsScreen();
  }) },
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, p ? 'Edit product' : 'Add product'), round('Close', 'x', () => d.close())),
    h('label', { class: 'photopick' }, pic, h('span', {}, p?.photo_key ? 'Change photo' : 'Add a photo', h('br'), h('small', {}, 'The bot sends this to customers')),
      h('input', { class: 'sr', name: 'photo', type: 'file', accept: 'image/*', onchange: act(async (e) => { if (!e.target.files[0]) return; photo = await shrink(e.target.files[0]); pic.replaceChildren(h('img', { src: URL.createObjectURL(photo), alt: '' })); }) })),
    field('Name', h('input', { name: 'name', required: true, maxlength: 150, value: p?.name || '' })),
    h('div', { class: 'fields' },
      field('Price (Rs)', h('input', { name: 'price', type: 'number', min: 0, inputmode: 'numeric', value: p?.price ?? '' }), 'Empty means "ask the shop"'),
      field('Category', h('input', { name: 'category', maxlength: 60, value: p?.category || '' }))),
    field('Description', h('textarea', { name: 'description', maxlength: 600, value: p?.description || '' }), 'Sizes, colours, warranty. The bot only knows what you write here.'),
    h('label', { class: 'toggle' }, 'In stock', h('input', { class: 'sr', type: 'checkbox', name: 'in_stock', checked: p ? p.in_stock : true }), h('span', { class: 'switch' })),
    h('div', { class: 'row' }, h('button', { class: 'btn main grow' }, 'Save product'),
      p ? btn('Delete', null, act(async () => { if (!(await confirmBox('Delete this product?', p.name, 'Delete product'))) return; await api(url(`/products/${p.id}`), { method: 'DELETE' }); d.close(); await productsScreen(); }), 'danger') : null)));
}
// Phone photos are 4 MB or more. Shrink them in the browser first: quicker, and cheaper for customers to open.
async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('This file is not a photo we can open. Use JPG or PNG.'); });
  const k = Math.min(1, 1000 / Math.max(img.width, img.height));
  const c = h('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
}
function pasteList() {
  const box = h('textarea', { rows: 7, placeholder: 'USB-C cable 1m\t950\tCables\tBraided, 60W', 'aria-label': 'Product list' });
  const result = h('div', { class: 'stack' });
  const save = h('button', { class: 'btn main', disabled: true, onclick: act(async () => { const r = await post(url('/products/list'), { text: box.value, save: true }); d.close(); toast(`${r.products.length} products added`); await productsScreen(); }) }, 'Add them');
  const d = dialog('', h('div', { class: 'inside' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Paste a list'), round('Close', 'x', () => d.close())),
    h('p', { class: 'soft' }, 'Copy the rows from Excel or Google Sheets and paste them here. Columns in this order: name, price, category, description.'), box, result,
    h('div', { class: 'row' }, btn('Check the list', null, act(async () => {
      const r = await post(url('/products/list'), { text: box.value });
      save.disabled = !r.products.length || r.problems.length > 0;
      result.replaceChildren(...r.problems.slice(0, 8).map((p) => h('p', { class: 'note rose' }, p)),
        h('p', {}, r.products.length ? `Found ${r.products.length} products. The first ones:` : 'No products found.'),
        h('table', { class: 'money' }, r.products.slice(0, 5).map((p) => h('tr', {}, h('td', {}, p.name), h('td', {}, p.price == null ? 'No price' : rs(p.price))))));
    })), save)));
  box.addEventListener('input', () => { save.disabled = true; });
}

// ------------------------------------------------------------- shop
async function infoScreen() {
  const i = me.info;
  const area = (name, ic, label, hint) => field(label, h('textarea', { name, value: i[name] }), hint, ic);
  const bar = h('div', { class: 'savebar', hidden: true }, h('span', { class: 'soft' }, 'Not saved yet'), h('button', { class: 'btn main' }, 'Save'));
  view.replaceChildren(h('div', { class: 'page narrow' },
    h('div', { class: 'pagehead' }, avatar(me.name, 'shop'), h('div', { class: 'grow' }, h('h1', { class: 'cut' }, me.name), h('p', { class: 'soft' }, me.connected ? me.display_phone || 'WhatsApp connected' : 'WhatsApp not connected yet')),
      h('a', { class: 'btn', href: me.demo, target: '_blank' }, icon('external-link'), 'Try the bot')),
    botSlot(),
    h('form', { class: 'stack', oninput: () => { bar.hidden = false; }, onsubmit: act(async (e) => { await post(url('/info'), formData(e.target)); await refresh(); bar.hidden = true; toast('Saved. The bot knows it from now on.'); }) },
      h('section', { class: 'card stack' },
        h('div', {}, h('h2', {}, 'What the bot knows'), h('p', { class: 'soft' }, 'The bot only uses what is written here and in Products. If something is missing, it asks you instead of guessing.')),
        area('about', 'store', 'About the shop'), h('div', { class: 'fields' }, area('hours', 'clock', 'Opening hours', 'Also holidays and Poya days'), area('location', 'map-pin', 'Location and parking')),
        h('div', { class: 'fields' }, area('delivery', 'truck', 'Delivery', 'Areas, prices, how many days'), area('payment', 'wallet', 'Payment', 'Never write passwords or PINs here')),
        area('faq', 'circle-help', 'Questions customers always ask', 'One per line, with your answer. Warranty? 6 months for chargers.'),
        field('How should the bot talk?', h('input', { name: 'tone', maxlength: 300, value: i.tone }), null, 'message-circle'),
        field('After you reply in a chat, the bot waits', h('select', { name: 'pause_minutes' }, [...new Set([0, 2, 5, 10, 30, 60, 720, me.pause_minutes])].sort((a, b) => a - b).map((n) =>
          h('option', { value: String(n), selected: n === me.pause_minutes }, n === 0 ? 'Not at all, it answers the next message' : n === 720 ? '12 hours' : n === 60 ? '1 hour' : `${n} minutes`))), 'If a customer writes and you don\'t answer in this time, the bot does.', 'clock')),
      bar),
    h('section', { class: 'card stack' }, h('h2', {}, 'This device'),
      h('div', { class: 'row wrap' }, h('span', { class: 'grow' }, 'Colours'), themePicker()),
      window.Notification ? h('div', { class: 'row wrap' }, h('div', { class: 'grow' }, h('p', {}, 'Alerts'), h('p', { class: 'small soft' }, 'Keep this page open to hear when a customer needs you.')), btn('Turn on', 'bell', act(async () => { const ok = (await Notification.requestPermission()) === 'granted'; toast(ok ? 'Alerts are on' : 'Your browser is blocking alerts', !ok); }))) : null),
    h('form', { class: 'card stack', onsubmit: act(async (e) => { await post(url('/password'), formData(e.target)); toast('Password changed. Log in again.'); if (!me.is_admin) setTimeout(() => { location.href = '/login'; }, 1500); e.target.reset(); }) },
      h('h2', {}, 'Password'), h('div', { class: 'fields' }, me.is_admin ? null : field('Old password', h('input', { name: 'old', type: 'password', autocomplete: 'current-password', required: true })), field('New password', h('input', { name: 'new', type: 'password', autocomplete: 'new-password', minlength: 8, required: true }), '8 characters or more')),
      h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Change password'))),
    h('div', { class: 'row' }, btn('Log out', 'log-out', act(logout)))));
}

// ------------------------------------------------------------- this month
async function monthScreen() {
  const u = await api(url('/usage'));
  if (tab !== 'month') return;
  const over = u.messages > u.limit;
  view.replaceChildren(h('div', { class: 'page narrow' },
    h('div', { class: 'pagehead' }, h('h1', {}, monthName(u.month))),
    h('section', { class: 'card stack' },
      h('div', { class: 'pair' }, h('div', {}, h('div', { class: 'big' }, num(u.people)), h('p', { class: 'soft' }, u.people === 1 ? 'customer wrote to you' : 'customers wrote to you')), h('div', {}, h('div', { class: 'big' }, num(u.messages)), h('p', { class: 'soft' }, 'messages sent to them'))),
      u.messages ? h('div', { class: 'stack' }, h('h2', {}, 'Messages sent each day'), dayChart(u.days)) : null),
    h('section', { class: 'card stack' }, h('h2', {}, 'Your plan'),
      h('div', { class: `meter ${over ? 'over' : ''}`, role: 'img', 'aria-label': `${u.messages} of ${u.limit} messages used` }, h('i', { style: `width:${u.limit ? Math.min(100, (u.messages / u.limit) * 100) : 0}%` })),
      h('p', {}, over ? (u.over_limit === 'charge' ? `You are ${num(u.extra_messages)} messages over your plan of ${num(u.limit)}.` : 'Your plan is used up, so the bot is paused. Reply yourself, or call us to raise the limit.') : `${num(u.limit - u.messages)} of ${num(u.limit)} messages left.`)),
    u.monthly_price ? h('section', { class: 'card stack' }, h('h2', {}, 'Your bill so far'),
      h('table', { class: 'money' }, h('tr', {}, h('td', {}, 'Monthly price'), h('td', {}, rs(u.monthly_price))),
        u.over_limit === 'charge' ? h('tr', {}, h('td', {}, `Extra messages, ${num(u.extra_messages)} at Rs ${u.extra_price} each`), h('td', {}, rs(u.extra_charge))) : null,
        h('tr', { class: 'total' }, h('td', {}, 'Total'), h('td', {}, rs(u.bill))))) : null));
}

const SCREENS = { chats: chatsScreen, orders: ordersScreen, products: productsScreen, info: infoScreen, month: monthScreen };
await refresh();
await show('chats');
setInterval(async () => {
  try {
    const orders = me.new_orders;
    await refresh();
    if (tab === 'chats') { await loadList(); if (openChat && !chatBox.querySelector('.menu[open]')) await loadChat(); }
    if (tab === 'orders' && me.new_orders !== orders && !$('dialog')) await ordersScreen(false);
  } catch { /* offline for a moment: try again next time */ }
}, 5000);
