import { h, $, api, post, logout, rs, rsExact, num, monthName, toast, act, dialog, field, formData, copy, icon, btn, round, avatar, menu, empty, themePicker, dayChart } from '/ui.js';

const root = $('#app');
let data, month = '';

async function load() {
  data = await api(`/api/admin${month ? `?month=${month}` : ''}`);
  month = data.month;
  draw();
}
const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(15); d.setMonth(d.getMonth() - i); return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }).slice(0, 7); });
const statusOf = (s) => (!s.active ? ['off', 'Paused by you'] : s.connected ? ['on', 'WhatsApp connected'] : ['', 'WhatsApp not connected']);

// ------------------------------------------------------------- the page
function draw() {
  const paying = data.shops.filter((s) => s.monthly_price > 0 && s.active);
  const sum = (f) => paying.reduce((t, s) => t + f(s.report), 0);
  const bill = sum((r) => r.bill), cost = sum((r) => r.cost.running), keep = bill - cost;
  const warnings = [
    !data.ai_key && 'There is no Claude API key yet, so the bots can\'t think. Add ANTHROPIC_API_KEY (README, step 1).',
    !data.alerts && data.shops.some((s) => s.connected) && 'Owners don\'t get WhatsApp alerts yet (README, step 6). They only see alerts while their dashboard is open.',
  ].filter(Boolean);
  root.replaceChildren(
    h('header', { class: 'adminbar' }, h('div', {}, h('img', { src: '/icon.svg', alt: '' }), h('h2', { class: 'grow cut' }, data.brand),
      h('select', { class: 'monthpick', 'aria-label': 'Month', onchange: act(async (e) => { month = e.target.value; await load(); }) }, months.map((m) => h('option', { value: m, selected: m === month }, monthName(m)))),
      btn('Costs and margin', 'calculator', ratesBox), btn('Add shop', 'plus', addShop, 'main'), menu(['sun', 'Light or dark', themeBox], ['log-out', 'Log out', logout]))),
    h('main', { class: 'page' },
      warnings.map((w) => h('p', { class: 'note amber' }, icon('circle-alert'), w)),
      h('section', { class: 'card stack' },
        h('div', {}, h('p', { class: 'soft' }, `You keep in ${monthName(month)}`), h('div', { class: 'big' }, rs(keep)),
          h('p', { class: 'soft' }, paying.length ? `From ${rs(bill)} billed to ${paying.length} ${paying.length === 1 ? 'shop' : 'shops'}. This is your profit and the pay for your time.` : 'No paying shops yet. Set a price for a shop and it shows up here.')),
        bill > 0 && keep > 0 ? [h('div', { class: 'split', role: 'img', 'aria-label': `${rs(keep)} for you, ${rs(cost)} running costs` }, h('i', { style: `flex:${keep}` }), h('i', { style: `flex:${cost}` })),
          h('div', { class: 'key num' }, h('div', {}, h('i', { style: 'background:var(--chart)' }), `You keep ${rs(keep)}`), h('div', {}, h('i', { style: 'background:var(--chart-2)' }), `Running costs ${rs(cost)}`))] : null,
        data.demo_usd > 0 ? h('p', { class: 'small soft' }, `Demo chats cost you ${rsExact(data.demo_usd * data.rates.usd_lkr)} in the last 30 days.`) : null),
      data.shops.length ? h('section', { class: 'card shops' },
        h('div', { class: 'shoprow head' }, h('span', {}, 'Shop'), h('span', {}, 'Messages used'), h('span', { class: 'n' }, 'Costs you'), h('span', { class: 'n' }, 'Bill'), h('span', { class: 'n' }, 'You keep'), h('span')),
        [...data.shops].sort((a, b) => (b.monthly_price > 0) - (a.monthly_price > 0)).map(shopRow))
        : empty('store', 'No shops yet', 'Add your first one, or ', h('button', { type: 'button', style: 'color:var(--brand-ink);text-decoration:underline', onclick: act(async () => { await post('/api/admin/demo-shops'); await load(); }) }, 'add two demo shops'), ' to show people.')));
}
function shopRow(s) {
  const r = s.report, share = r.limit ? (r.messages / r.limit) * 100 : 0, [cls, text] = statusOf(s);
  const n = (label, value) => h('span', { class: 'n' }, h('span', { class: 'label' }, label), value);
  return h('button', { class: 'shoprow', onclick: () => openShop(s) },
    h('span', { class: 'row' }, avatar(s.name, 's shop'), h('span', { class: 'grow' }, h('b', { class: 'cut', style: 'display:block;font-weight:600' }, s.name), h('span', { class: `status ${cls}` }, h('i'), text))),
    h('span', {}, h('span', { class: 'small soft num' }, `${num(r.messages)} of ${num(r.limit)}`), h('span', { class: `meter ${share > 100 ? 'over' : ''}`, style: 'display:block;margin-top:5px;height:7px' }, h('i', { style: `width:${Math.min(100, share)}%` }))),
    n('Costs you', rs(r.cost.running)), n('Bill', s.monthly_price ? rs(r.bill) : 'No price'), n('You keep', s.monthly_price ? h('b', { style: 'font-weight:650' }, rs(r.you_keep)) : '–'), h('span', { class: 'go soft' }, icon('chevron-right')));
}

// ------------------------------------------------------------- one shop, in a panel from the side
function openShop(s, tab = 'month') {
  const body = h('div', { class: 'drawerbody' }), tabs = h('div', { class: 'tabs', role: 'tablist' });
  const TABS = { month: ['This month', monthTab], deal: ['Price', dealTab], connect: ['WhatsApp', connectTab], access: ['Login', accessTab] };
  const show = (id) => {
    tabs.replaceChildren(...Object.entries(TABS).map(([k, [name]]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === id), onclick: () => show(k) }, name)));
    body.replaceChildren(...[TABS[id][1](s, { save, close: () => d.close(), again })].flat().filter(Boolean));
  };
  // After a change: load fresh numbers and stay on the same tab.
  const again = async (id) => { await load(); s = data.shops.find((x) => x.id === s.id); show(id); };
  const save = (id) => act(async (e) => { await post(`/api/admin/shops/${s.id}`, formData(e.target)); await again(id); toast('Saved'); });
  const [cls, text] = statusOf(s);
  const d = dialog('drawer', h('div', { class: 'drawerhead' },
    h('div', { class: 'row' }, avatar(s.name, 'shop'), h('div', { class: 'grow' }, h('h2', { class: 'cut' }, s.name), h('p', { class: `row status small soft ${cls}` }, h('i'), text)), round('Close', 'x', () => d.close())),
    h('div', { class: 'row wrap' }, h('a', { class: 'btn slim tonal', href: `/shop?shop=${s.id}` }, icon('external-link'), 'Open dashboard'), btn('Copy demo link', 'copy', act(() => copy(location.origin + s.demo)), 'slim')),
    tabs), body);
  show(tab);
}
const line = (label, value) => h('tr', {}, h('td', {}, label), h('td', {}, value));

function monthTab(s) {
  const r = s.report;
  const bill = [`Hello! Here is the bill for your WhatsApp assistant, ${monthName(r.month)}.`, '', `Customers helped: ${num(r.people)}`, `Messages sent: ${num(r.messages)} (${num(r.limit)} included)`, '',
    `Monthly price: ${rs(r.monthly_price)}`, r.extra_charge ? `Extra messages: ${num(r.extra_messages)} x Rs ${r.extra_price} = ${rs(r.extra_charge)}` : null, `Total: ${rs(r.bill)}`, '', 'Thank you!'].filter((x) => x !== null).join('\n');
  const low = s.monthly_price && r.suggestion && r.suggestion.price > s.monthly_price;
  return [
    r.messages ? h('div', { class: 'stack' }, h('h2', {}, 'Messages sent each day'), dayChart(r.days)) : h('p', { class: 'soft' }, `No WhatsApp messages in ${monthName(r.month)} yet.`),
    h('div', { class: 'stack' }, h('h2', {}, 'What it really cost you'), h('table', { class: 'money' },
      line(['AI', h('div', { class: 'small soft num' }, `${num(r.tokens_in)} tokens in, ${num(r.tokens_out)} out`)], rsExact(r.cost.ai)),
      line(['WhatsApp', h('div', { class: 'small soft num' }, `${num(r.messages)} sent${s.meta_paid_by === 'shop' ? ', paid by the shop' : r.meta_reports ? `, ${num(r.paid_by_meta)} charged by Meta` : ''}`)], rsExact(r.cost.whatsapp)),
      line('Share of the server', rsExact(r.cost.server)),
      h('tr', { class: 'total' }, h('td', {}, 'Running cost'), h('td', {}, rsExact(r.cost.running))))),
    r.suggestion ? h('p', { class: `note ${low ? 'amber' : ''}` }, icon(low ? 'circle-alert' : 'info'), h('span', {}, `At this speed a full month is about ${num(r.suggestion.messages)} messages. The right price is ${rs(r.suggestion.price)}${s.monthly_price ? `, and you charge ${rs(s.monthly_price)}` : ''}.`))
      : h('p', { class: 'hint' }, 'After 7 days of real chats, the right price for this shop shows here.'),
    s.monthly_price ? h('div', { class: 'stack' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h2', {}, 'Bill to send'), r.month === months[0] ? h('p', { class: 'small soft' }, 'This month isn\'t over yet') : null), btn('Copy', 'copy', act(() => copy(bill)), 'slim')), h('pre', {}, bill)) : null,
  ];
}
function dealTab(s, { save }) {
  const r = s.report, out = h('div', { class: 'stack' });
  const form = h('form', { class: 'stack', onsubmit: save('deal') },
    h('div', { class: 'fields' },
      field('Messages included', h('input', { name: 'message_limit', type: 'number', min: 0, value: s.message_limit }), 'Per month. A photo counts as one.'),
      field('Your support hours', h('input', { name: 'support_hours', type: 'number', min: 0, step: 0.25, value: s.support_hours }), 'Per month, for this shop')),
    field('Who pays WhatsApp\'s fees?', h('select', { name: 'meta_paid_by' }, h('option', { value: 'me', selected: s.meta_paid_by === 'me' }, 'Me, inside my price'), h('option', { value: 'shop', selected: s.meta_paid_by === 'shop' }, 'The shop, with their own card'))),
    field('When the messages run out', h('select', { name: 'over_limit' }, h('option', { value: 'charge', selected: s.over_limit === 'charge' }, 'Keep going and charge extra'), h('option', { value: 'stop', selected: s.over_limit === 'stop' }, 'Pause the bot'))),
    h('div', { class: 'row' }, btn('Work out the price', 'calculator', act(async () => {
      const f = formData(form);
      // Use this shop's real cost per message once there's enough data; before that, a careful guess.
      const real = r.messages >= 100;
      const perMessage = real ? r.cost.ai / data.rates.usd_lkr / r.messages : 0.0007;
      const p = await post('/api/admin/price', { messages: f.message_limit, support_hours: f.support_hours, meta_paid_by: f.meta_paid_by, ai_usd_per_message: perMessage });
      form.elements.monthly_price.value = p.price; form.elements.extra_price.value = p.extra_price;
      out.replaceChildren(h('table', { class: 'money' }, line('AI tokens', rs(p.ai)), line('WhatsApp fees', rs(p.whatsapp)), line('Share of the server', rs(p.server)), line('Your time', rs(p.my_time)), h('tr', { class: 'total' }, h('td', {}, 'Price with buffer and margin'), h('td', {}, rs(p.price)))),
        h('p', { class: 'hint' }, real ? `The AI cost is this shop's real average from ${num(r.messages)} messages.` : 'The AI cost is a careful guess until this shop has sent 100 messages.'));
    }), 'tonal')), out,
    h('div', { class: 'fields' }, field('Monthly price (Rs)', h('input', { name: 'monthly_price', type: 'number', min: 0, value: s.monthly_price })), field('Each extra message (Rs)', h('input', { name: 'extra_price', type: 'number', min: 0, step: 0.5, value: s.extra_price }))),
    h('div', { class: 'row' }, h('button', { class: 'btn main' }, 'Save price')));
  return form;
}
function connectTab(s, { save, again }) {
  const pin = h('input', { inputmode: 'numeric', maxlength: 6, autocomplete: 'off', placeholder: '6 digits' });
  const result = h('div', { class: 'stack' });
  const address = (title, url) => h('div', { class: 'stack' }, h('h2', {}, title), h('div', { class: 'row' }, h('code', { class: 'grow' }, url), btn('Copy', 'copy', act(() => copy(url)), 'slim')));
  return [h('form', { class: 'stack', onsubmit: save('connect') },
    h('p', { class: 'soft' }, 'README step 4 shows where each one is on Meta\'s page. Keys are stored encrypted and never shown again.'),
    field('Phone Number ID', h('input', { name: 'phone_number_id', inputmode: 'numeric', value: s.phone_number_id || '' }), 'A long number, not the phone number'),
    field('WhatsApp Business Account ID', h('input', { name: 'waba_id', inputmode: 'numeric', value: s.waba_id || '' }), 'On the same page at Meta'),
    field('Access token', h('input', { name: 'wa_token', type: 'password', autocomplete: 'off', placeholder: s.has_token ? 'Saved. Type here only to change it.' : '' })),
    field('App secret', h('input', { name: 'app_secret', type: 'password', autocomplete: 'off', placeholder: s.has_secret ? 'Saved. Type here only to change it.' : '' })),
    field('Owner\'s own phone, for alerts', h('input', { name: 'owner_phone', type: 'tel', value: s.owner_phone || '' })),
    h('div', { class: 'row wrap' }, h('button', { class: 'btn main' }, 'Save connection'), btn('Test the saved keys', 'plug', act(async () => { const c = await post(`/api/admin/shops/${s.id}/check`); toast(`It works: ${c.name || ''} ${c.phone || ''}`); })))),
  h('div', { class: 'stack' }, h('h2', {}, 'Switch the number on'),
    h('p', { class: 'soft' }, 'Do this once, after saving. Make up a 6-digit PIN and write it down for the owner: Meta asks for it if the number ever moves. If the number already has a PIN, use that one.'),
    h('div', { class: 'row' }, h('label', { class: 'grow' }, h('span', { class: 'sr' }, 'PIN'), pin), btn('Switch on', 'plug', act(async () => {
      const r = await post(`/api/admin/shops/${s.id}/switch-on`, { pin: pin.value });
      result.replaceChildren(...r.steps.map((x) => h('p', { class: `note ${x.ok ? '' : 'rose'}` }, icon(x.ok ? 'check' : 'circle-alert'), h('span', {}, x.ok ? x.what : `${x.what}: not yet. ${x.problem}`))),
        r.steps.every((x) => x.ok) ? h('p', {}, `Done. Send "hi" to ${r.phone || 'the number'} from your own phone.`) : null);
    }), 'main')), result),
  address('Webhook address for Meta', data.webhook), address('Privacy page for Meta', location.origin + s.privacy)];
}
function accessTab(s, { close, again }) {
  return [
    h('div', { class: 'stack' }, h('h2', {}, 'Owner login'), h('p', {}, 'Login name: ', h('code', {}, s.slug)), h('div', { class: 'row' }, btn('Make a new password', 'key-round', act(async () => { const x = await post(`/api/admin/shops/${s.id}/password`); loginBox(s.slug, x.password); })))),
    h('div', { class: 'stack' }, h('h2', {}, 'Demo chat'), h('p', { class: 'soft' }, 'Anyone with this link can try the bot. No WhatsApp needed.'), h('div', { class: 'row wrap' }, h('a', { class: 'btn', href: s.demo, target: '_blank' }, icon('external-link'), 'Open demo'), btn('Copy link', 'copy', act(() => copy(location.origin + s.demo))))),
    h('div', { class: 'stack' }, h('h2', {}, s.active ? 'Pause or delete' : 'This shop is paused'), h('p', { class: 'soft' }, s.active ? 'Pausing stops the bot but keeps everything, for example when a shop hasn\'t paid.' : 'The bot isn\'t answering anyone.'),
      h('div', { class: 'row wrap' }, btn(s.active ? 'Pause shop' : 'Start again', s.active ? 'pause' : 'play', act(async () => { await post(`/api/admin/shops/${s.id}`, { active: !s.active }); await again('access'); }), s.active ? '' : 'main'), btn('Delete shop', 'trash-2', () => deleteBox(s, close), 'danger'))),
  ];
}

// ------------------------------------------------------------- pop-ups
const boxHead = (title, d) => h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), round('Close', 'x', () => d().close()));
function addShop() {
  const d = dialog('', h('form', { onsubmit: act(async (e) => {
    const r = await post('/api/admin/shops', formData(e.target));
    d.close(); await load();
    loginBox(r.slug, r.password);
  }) }, boxHead('Add a shop', () => d), field('Shop name', h('input', { name: 'name', required: true, maxlength: 100, autofocus: true }), 'The bot introduces itself with this name'), h('button', { class: 'btn main' }, 'Add shop')));
}
function loginBox(slug, password) {
  const text = `Your shop dashboard: ${location.origin}/login\nLogin name: ${slug}\nPassword: ${password}`;
  const d = dialog('', h('div', { class: 'inside' }, boxHead('Login for the shop owner', () => d), h('p', { class: 'soft' }, 'Copy it now. For safety the password is never shown again.'), h('pre', {}, text), btn('Copy', 'copy', act(() => copy(text)), 'main')));
}
function deleteBox(s, closeParent) {
  const d = dialog('', h('form', { onsubmit: act(async (e) => { await api(`/api/admin/shops/${s.id}`, { method: 'DELETE', body: formData(e.target) }); d.close(); closeParent(); await load(); toast('Shop deleted'); }) },
    boxHead(`Delete ${s.name}?`, () => d), h('p', { class: 'soft' }, 'All its chats, orders, products and usage are gone for good.'), field('Type the shop\'s name to delete it', h('input', { name: 'name', autocomplete: 'off', required: true })), h('button', { class: 'btn danger' }, 'Delete for good')));
}
function themeBox() {
  const d = dialog('', h('div', { class: 'inside' }, boxHead('Light or dark', () => d), themePicker()));
}
const RATES = [
  ['Your side', [['hourly_rate', 'One hour of your time (Rs)', ''], ['margin', 'Profit margin', '0.30 means 30% of the price'], ['buffer', 'Safety buffer', '0.15 adds 15% to running costs'], ['min_price', 'Lowest monthly price (Rs)', ''], ['round_to', 'Round up to (Rs)', '']]],
  ['Costs', [['usd_lkr', 'Rupees for 1 dollar', 'Check it every month'], ['server', 'Server per month ($)', 'For the whole server'], ['server_shops', 'Shops you plan for', 'Splits the server cost in your prices'], ['wa_free', 'Free WhatsApp messages', 'Per shop, per month'], ['wa_message', 'WhatsApp message after that ($)', '']]],
  ['AI, $ per 1 million tokens', [['ai_input', 'Input', ''], ['ai_output', 'Output', ''], ['ai_cache_read', 'Cached input', ''], ['ai_cache_write', 'Saving to the cache', '']]],
  ['Voice messages', [['voice_hour', 'One hour of recordings ($)', 'Only used if you add a voice key']]],
];
function ratesBox() {
  const d = dialog('drawer', h('form', { onsubmit: act(async (e) => { await post('/api/admin/rates', formData(e.target)); d.close(); await load(); toast('Saved'); }) },
    boxHead('Costs and margin', () => d), h('p', { class: 'soft' }, `Every price is worked out from these numbers. AI model: ${data.ai_model}. New token prices only count from now on.`),
    RATES.map(([title, list]) => [h('h2', { style: 'font-size:1.07rem' }, title), h('div', { class: 'fields' }, list.map(([k, label, hint]) => field(label, h('input', { name: k, type: 'number', step: 'any', min: 0, required: true, value: data.rates[k] }), hint)))]),
    h('button', { class: 'btn main' }, 'Save')));
}

await load();
