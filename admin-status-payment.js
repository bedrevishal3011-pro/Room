/* Room Status & Payment ON/OFF tab extensions – reuses AdminApp.sb & state */
'use strict';

(function () {
  function renderStatusManagement(list, getStatus, statusBadge) {
    const app = window.AdminApp;
    if (!app) return;

    const query = (document.getElementById('statusSearch')?.value || '').trim().toLowerCase();
    const filter = document.getElementById('statusFilter')?.value || 'all';

    const rooms = (app.A.rooms || []).filter(room => {
      const ct = app.A.contacts[room.id] || {};
      const hay = `${room.city || ''} ${room.area || ''} ${ct.owner_name || ''} ${ct.phone || ''}`.toLowerCase();
      const status = getStatus(room);
      return (!query || hay.includes(query)) && (filter === 'all' || status === filter);
    });

    if (!rooms.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'या फिल्टरमध्ये रूम नाही.';
      list.append(empty);
      return;
    }

    const labelMap = {
      available: 'उपलब्ध करा',
      rented: 'भाड्याने गेली करा',
      inactive: 'निष्क्रिय करा'
    };

    rooms.forEach((room, idx) => {
      const status = getStatus(room);
      const item = document.createElement('div');
      item.className = 'item';
      item.style.setProperty('--i', Math.min(idx, 10));

      const top = document.createElement('div');
      top.className = 'top';
      const left = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `${room.area}, ${room.city}`;
      const meta = document.createElement('div');
      meta.className = 'mut';
      const ct = app.A.contacts[room.id];
      meta.textContent = ct ? `${ct.owner_name} • ${ct.phone}` : 'संपर्क माहिती नाही';
      const badgeWrap = document.createElement('div');
      badgeWrap.append(statusBadge(status));
      left.append(title, meta, badgeWrap);

      const price = document.createElement('div');
      price.className = 'price-pill';
      price.textContent = `₹${Number(room.rent).toLocaleString('en-IN')}/महिना`;
      top.append(left, price);

      const actions = document.createElement('div');
      actions.className = 'status-actions';
      ['available', 'rented', 'inactive'].forEach(value => {
        if (value === status) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = value === 'available' ? '' : 'ghost';
        button.textContent = labelMap[value];
        button.addEventListener('click', async () => {
          button.disabled = true;
          const { error } = await app.sb
            .from('rooms')
            .update({ status: value })
            .eq('id', room.id);
          if (error) {
            button.disabled = false;
            app.note('Status बदलता आला नाही: ' + error.message, 'err');
          } else {
            app.note('Room status अपडेट झाला!', 'ok');
            await app.loadAll();
          }
        });
        actions.append(button);
      });

      item.append(top, actions);
      list.append(item);
    });
  }

  function renderPaymentSettings(list) {
    const app = window.AdminApp;
    if (!app) return;

    const item = document.createElement('div');
    item.className = 'item';

    const heading = document.createElement('strong');
    heading.textContent = 'Online Payment नियंत्रण';
    const description = document.createElement('p');
    description.className = 'mut';
    description.textContent = 'Payment ON/OFF सेटिंग थेट Supabase मध्ये जतन होते आणि Edge Function व RLS दोन्हीत लागू होते.';
    item.append(heading, description);

    const row = document.createElement('div');
    row.className = 'payment-toggle-row';
    const stateWrap = document.createElement('div');
    const stateHeading = document.createElement('strong');
    stateHeading.textContent = 'Online Payment (Razorpay)';
    const state = document.createElement('div');
    state.className = 'mut';
    stateWrap.append(stateHeading, state);

    const label = document.createElement('label');
    label.className = 'payment-toggle';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(app.A.settings?.payment_enabled);
    input.setAttribute('aria-label', 'Online Payment ON/OFF');
    const slider = document.createElement('span');
    label.append(input, slider);

    const updateStateText = () => {
      state.textContent = input.checked
        ? 'ON — संपर्क पाहण्यासाठी Razorpay पेमेंट आवश्यक आहे.'
        : 'OFF — login केलेल्या विद्यार्थ्यांसाठी संपर्क मोफत दिसतो.';
    };
    updateStateText();

    input.addEventListener('change', async () => {
      const intendedValue = input.checked;
      input.disabled = true;
      const { error } = await app.sb
        .from('settings')
        .update({ payment_enabled: intendedValue })
        .eq('id', 1);

      input.disabled = false;
      if (error) {
        input.checked = !intendedValue;
        app.note('Payment setting बदलता आली नाही: ' + error.message, 'err');
      } else {
        app.A.settings.payment_enabled = intendedValue;
        app.stats();
        app.note(intendedValue ? 'Online Payment ON केले.' : 'Online Payment OFF केले.', 'ok');
      }
      updateStateText();
    });

    row.append(stateWrap, label);
    item.append(row);
    list.append(item);
  }

  window.AdminExtensions = { renderStatusManagement, renderPaymentSettings };

  document.getElementById('statusSearch')?.addEventListener('input', () => {
    if (window.AdminApp?.A.tab === 'status') window.AdminApp.render();
  });
  document.getElementById('statusFilter')?.addEventListener('change', () => {
    if (window.AdminApp?.A.tab === 'status') window.AdminApp.render();
  });
})();
