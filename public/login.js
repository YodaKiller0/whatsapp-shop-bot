import { h, $, api, post, act, field, formData } from '/ui.js';

const { brand } = await api('/api/brand');
document.title = `Log in - ${brand}`;
$('#app').append(h('main', { class: 'login' },
  h('form', { onsubmit: act(async (e) => { location.href = (await post('/api/login', formData(e.target))).go; }) },
    h('img', { src: '/icon.svg', alt: '' }),
    h('div', {}, h('h1', {}, brand), h('p', { class: 'soft' }, 'Log in to see your chats and orders.')),
    field('Login name', h('input', { name: 'name', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, autofocus: true })),
    field('Password', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    h('button', { class: 'btn main' }, 'Log in'))));
