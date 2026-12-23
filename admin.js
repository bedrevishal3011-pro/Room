/* Admin panel core – shares single Supabase client (`sb`) with admin-status-payment.js */
'use strict';

const sb = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const el = (tag, cls = '', text = '') => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== null && text !== undefined && text !== '') node.textContent = String(text);
  return node;
};

const A = {
  user: null,
  rooms: [],
  contacts: {},
  reports: [],
  settings: { view_fee_paise: 4900, unlock_minutes: 30, payment_enabled: false },
  unlocks: [],
  tab: 'req',
  busy: false
};

window.AdminApp = { sb, A, loadAll, render, note, stats };

document.querySelectorAll('[data-brand]').forEach(node => {
  node.textContent = CONFIG.BRAND || node.textContent;
});

const show = name => ['loading', 'login', 'denied', 'app']
  .forEach(screen => $('s_' + screen)?.classList.toggle('hide', screen !== name));

let noteTimer;
function note(text, type = 'info') {
  const node = $('note');
  if (!node) return;
  node.textContent = text;
  node.dataset.type = type;
  node.classList.remove('hide');
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => node.classList.add('hide'), 3800);
}

const logout = () => sb.auth.signOut();
$('loginBtn')?.addEventListener('click', () =>
  sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } })
);
$('logoutBtn')?.addEventListener('click', logout);
$('logoutBtn2')?.addEventListener('click', logout);
sb.auth.onAuthStateChange(() => setTimeout(init, 0));

async function init() {
  if (A.busy) return;
  A.busy = true;
  try {
    const { data: { session } } = await sb.auth.getSession();
    A.user = session ? session.user : null;
    if (!A.user) { show('login'); return; }
    const { data, error } = await sb.from('admins')
      .select('user_id')
      .eq('user_id', A.user.id)
      .maybeSingle();
    if (error) console.warn('Admin check error:', error.message);
    if (!data) {
      $('deniedWho').textContent = A.user.email || 'या';
      show('denied');
      return;
    }
    $('who').textContent = A.user.email;
    show('app');
    await loadAll();
  } catch (err) {
    show('login');
    note('login तपासता आले नाही: ' + (err.message || err), 'err');
  } finally {
    A.busy = false;
  }
}

async function loadAll() {
  const [r, c, p, st, un] = await Promise.all([
    sb.from('rooms').select('*').order('created_at', { ascending: false }).limit(1000),
    sb.from('room_contacts').select('*'),
    sb.from('reports').select('id, reason, created_at, room_id, rooms(area, city, hidden, status)').order('created_at', { ascending: false }),
    sb.from('settings').select('*').eq('id', 1).maybeSingle(),
    sb.from('unlocks').select('amount_paise')
  ]);
  if (r.error) { note('डेटा लोड होत नाही: ' + r.error.message, 'err'); return; }
  A.rooms = r.data || [];
  A.reports = p.data || [];
  if (st.data) A.settings = { ...A.settings, ...st.data };
  A.unlocks = un.data || [];
  A.contacts = Object.fromEntries((c.data || []).map(x => [x.room_id, x]));
  render();
}

function getStatus(room) {
  if (room.status === 'rented' || room.status === 'inactive' || room.status === 'available') {
    return room.status;
  }
  if (room.hidden) return 'inactive';
  if (room.rented) return 'rented';
  return 'available';
}

function stats() {
  const n = fn => A.rooms.filter(fn).length;
  const host = $('stats');
  if (!host) return;
  host.textContent = '';
  const items = [
    ['एकूण रूम', A.rooms.length],
    ['उपलब्ध', n(r => getStatus(r) === 'available')],
    ['भाड्याने गेलेल्या', n(r => getStatus(r) === 'rented')],
    ['निष्क्रिय / लपवलेल्या', n(r => getStatus(r) === 'inactive')],
    ['Featured विनंत्या', n(r => r.featured_requested && !r.featured)],
    ['उघड्या तक्रारी', A.reports.length],
    ['पेमेंट मोड', A.settings.payment_enabled ? 'ON' : 'OFF'],
    ['एकूण कमाई', '₹' + (A.unlocks.reduce((t, x) => t + (Number(x.amount_paise) || 0), 0) / 100).toLocaleString('en-IN')]
  ];
  items.forEach(([label, value], idx) => {
    const card = el('div', 'stat');
    card.style.setProperty('--i', idx);
    card.append(el('b', '', String(value)), el('span', '', label));
    host.append(card);
  });
}

async function act(fn, okMsg) {
  const { error } = await fn();
  if (error) { note('अयशस्वी: ' + error.message, 'err'); return false; }
  if (okMsg) note(okMsg, 'ok');
  await loadAll();
  return true;
}

const upd = (id, patch) => sb.from('rooms').update(patch).eq('id', id);

function btn(parent, text, cls, fn) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', () => fn(b));
  parent.append(b);
  return b;
}

function delBtn(parent, room) {
  btn(parent, 'Delete', 'danger', async b => {
    if (!b.dataset.s) {
      b.dataset.s = '1';
      b.textContent = 'खात्री? पुन्हा दाबा';
      return;
    }
    if (Array.isArray(room.photos) && room.photos.length) {
      await sb.storage.from('room-photos').remove(room.photos);
    }
    await act(() => sb.from('rooms').delete().eq('id', room.id), 'रूम delete केली');
  });
}

function statusBadge(status) {
  const labels = { available: 'उपलब्ध', rented: 'भाड्याने गेलेली', inactive: 'निष्क्रिय' };
  return el('span', 'room-status-badge room-status-' + status, labels[status] || status);
}

function roomItem(room, mode, idx = 0) {
  const d = el('div', 'item');
  d.style.setProperty('--i', Math.min(idx, 10));
  const top = el('div', 'top');
  const left = el('div');
  const ct = A.contacts[room.id];
  const st = getStatus(room);

  left.append(
    el('strong', '', room.area + ', ' + room.city),
    el('div', 'mut', ct ? ct.owner_name + ' • ' + ct.phone : 'संपर्क माहिती नाही')
  );
  const tg = el('div');
  tg.append(statusBadge(st));
  [room.room_type, room.gender, (room.photos?.length || 0) + ' फोटो']
    .forEach(x => tg.append(el('span', 'tag', x)));
  if (room.featured) tg.append(el('span', 'tag feat', 'Featured'));
  left.append(tg);

  top.append(
    left,
    el('div', 'price-pill', '₹' + Number(room.rent).toLocaleString('en-IN') + '/महिना • ' +
      new Date(room.created_at).toLocaleDateString('en-IN'))
  );
  d.append(top);
  if (room.description) d.append(el('div', 'mut', room.description.slice(0, 160)));

  const acts = el('div', 'acts');
  if (mode === 'req') {
    btn(acts, 'Featured मंजूर करा', '', () =>
      act(() => upd(room.id, { featured: true, featured_requested: false }), 'Featured केली')
    );
    btn(acts, 'विनंती नाकारा', 'ghost', () =>
      act(() => upd(room.id, { featured_requested: false }), 'विनंती नाकारली')
    );
  } else {
    btn(acts, room.featured ? 'Featured काढा' : 'Featured करा', 'ghost', () =>
      act(() => upd(room.id, { featured: !room.featured, featured_requested: false }),
        room.featured ? 'Featured काढले' : 'Featured केले')
    );
    btn(acts, st === 'inactive' ? 'पुन्हा दाखवा' : 'लपवा', 'ghost', () =>
      act(() => upd(room.id, { status: st === 'inactive' ? 'available' : 'inactive' }),
        st === 'inactive' ? 'रूम पुन्हा उपलब्ध केली' : 'रूम लपवली')
    );
    delBtn(acts, room);
  }
  d.append(acts);
  return d;
}

function render() {
  stats();
  ['req', 'rooms', 'status', 'payment', 'rep', 'fee'].forEach(t => {
    $('t_' + t)?.classList.toggle('on', A.tab === t);
  });
  $('tools')?.classList.toggle('hide', A.tab !== 'rooms');
  $('status-tools')?.classList.toggle('hide', A.tab !== 'status');

  const list = $('list');
  if (!list) return;
  list.textContent = '';

  if (A.tab === 'req') {
    const rs = A.rooms.filter(r => r.featured_requested && !r.featured);
    rs.forEach((r, i) => list.append(roomItem(r, 'req', i)));
    if (!rs.length) list.append(el('div', 'empty', 'सध्या कोणतीही Featured विनंती नाही.'));
  } else if (A.tab === 'rooms') {
    const q = ($('aq')?.value || '').trim().toLowerCase();
    const f = $('af')?.value || 'all';
    const rs = A.rooms.filter(r => {
      const ct = A.contacts[r.id] || {};
      const st = getStatus(r);
      const hay = [r.city, r.area, ct.owner_name, ct.phone].join(' ').toLowerCase();
      return (!q || hay.includes(q)) && (
        f === 'all' ||
        (f === 'featured' && r.featured) ||
        (f === 'hidden' && st === 'inactive') ||
        (f === 'rented' && st === 'rented')
      );
    });
    rs.forEach((r, i) => list.append(roomItem(r, 'all', i)));
    if (!rs.length) list.append(el('div', 'empty', 'या शोधासाठी रूम नाही.'));
  } else if (A.tab === 'status') {
    window.AdminExtensions?.renderStatusManagement?.(list, getStatus, statusBadge);
  } else if (A.tab === 'payment') {
    window.AdminExtensions?.renderPaymentSettings?.(list);
  } else if (A.tab === 'fee') {
    feeForm(list);
  } else if (A.tab === 'rep') {
    A.reports.forEach((x, i) => {
      const d = el('div', 'item');
      d.style.setProperty('--i', Math.min(i, 10));
      const room = A.rooms.find(r => r.id === x.room_id);
      d.append(
        el('strong', '', x.rooms ? x.rooms.area + ', ' + x.rooms.city : 'रूम सापडली नाही'),
        el('div', '', x.reason),
        el('div', 'mut', new Date(x.created_at).toLocaleDateString('en-IN'))
      );
      const acts = el('div', 'acts');
      if (room) {
        const st = getStatus(room);
        btn(acts, st === 'inactive' ? 'पुन्हा दाखवा' : 'रूम लपवा', 'ghost', () =>
          act(() => upd(room.id, { status: st === 'inactive' ? 'available' : 'inactive' }), 'स्थिती बदलली')
        );
        delBtn(acts, room);
      }
      btn(acts, 'तक्रार बंद करा', '', () =>
        act(() => sb.from('reports').delete().eq('id', x.id), 'तक्रार बंद केली')
      );
      d.append(acts);
      list.append(d);
    });
    if (!A.reports.length) list.append(el('div', 'empty', 'कोणतीही उघडी तक्रार नाही.'));
  }
}

[['req', 't_req'], ['rooms', 't_rooms'], ['status', 't_status'], ['payment', 't_payment'], ['rep', 't_rep'], ['fee', 't_fee']]
  .forEach(([tab, id]) => {
    $(id)?.addEventListener('click', () => {
      A.tab = tab;
      render();
    });
  });

$('aq')?.addEventListener('input', render);
$('af')?.addEventListener('change', render);

function feeForm(list) {
  const s = A.settings || { view_fee_paise: 4900, unlock_minutes: 30 };
  const d = el('div', 'item');
  d.append(
    el('strong', '', 'संपर्क पाहण्याचं शुल्क'),
    el('p', 'mut', 'पेमेंट ON असताना पैसे भरल्यावर घरमालकाचा नंबर आणि पत्ता इतका वेळ दिसतो, नंतर लपतो. बदल फक्त नवीन पेमेंटसाठी लागू होतो.')
  );
  const f = el('input');
  const m = el('input');
  f.type = 'number'; m.type = 'number';
  f.min = 1; f.max = 5000;
  m.min = 5; m.max = 1440;
  f.value = (Number(s.view_fee_paise) || 4900) / 100;
  m.value = Number(s.unlock_minutes) || 30;
  const l1 = el('label', '', 'शुल्क (₹, प्रति रूम)');
  const l2 = el('label', '', 'माहिती दिसण्याचा वेळ (मिनिटे)');
  l1.append(f);
  l2.append(m);
  const acts = el('div', 'acts');
  btn(acts, 'जतन करा', '', () => {
    const fee = Number(f.value);
    const mins = Number(m.value);
    if (!(fee >= 1 && fee <= 5000) || !(mins >= 5 && mins <= 1440)) {
      note('शुल्क ₹1–5000 आणि वेळ 5–1440 मिनिटे असावी.', 'err');
      return;
    }
    act(() => sb.from('settings').update({
      view_fee_paise: Math.round(fee * 100),
      unlock_minutes: Math.round(mins)
    }).eq('id', 1), 'शुल्क जतन केलं');
  });
  d.append(l1, l2, acts);
  list.append(d);
}
