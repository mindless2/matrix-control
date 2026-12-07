(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };

  // ---------- constants ----------
  const SPARKS = {
    red: { hex: '#E11D2E', name: 'AUTOBOT RED' },
    blue: { hex: '#2563EB', name: 'AUTOBOT BLUE' },
    matrix: { hex: '#67E8F9', name: 'MATRIX GLOW' },
    energon: { hex: '#DB2777', name: 'ENERGON' },
  };
  // Operational modes -> WLED effect names (first one the lamp has wins)
  const FX_MAP = {
    solid:   { label: 'SOLID CORE',    short: 'SOLID',   anim: '',               names: ['Solid'] },
    pulse:   { label: 'MATRIX PULSE',  short: 'PULSE',   anim: 'fx-anim-pulse',  names: ['Heartbeat', 'Fade', 'Pulse'] },
    surge:   { label: 'ENERGON SURGE', short: 'SURGE',   anim: 'fx-anim-surge',  names: ['Chase', 'Meteor', 'Running', 'Sweep'] },
    scan:    { label: 'CYBER SCAN',    short: 'SCAN',    anim: 'fx-anim-scan',   names: ['Scan', 'Scan Dual'] },
    breathe: { label: 'SPARK BREATHE', short: 'BREATHE', anim: 'fx-anim-breathe', names: ['Breathe'] },
    cycle:   { label: 'ALLSPARK CYCLE', short: 'CYCLE',  anim: 'fx-anim-scan',   names: ['Colorloop', 'Rainbow'] },
  };
  const BTN_ON = ['bg-dark-surface-container-high', 'border-dark-primary', 'text-dark-primary'];
  const BTN_OFF = ['bg-dark-surface-container', 'border-dark-outline-variant', 'text-dark-on-surface'];
  const ANIMS = ['fx-anim-pulse', 'fx-anim-breathe', 'fx-anim-surge', 'fx-anim-scan'];

  // ---------- state ----------
  let devices = ls.get('mc_devices', []);
  let cur = ls.get('mc_cur', null);
  let st = null, fxNames = [], palNames = [], fxIds = {};
  let dragging = false, failCount = 0, timer = null, pending = null, polling = null, pendingAction = null;

  const base = (ip) => 'http://' + ip;
  const saveDevs = () => { ls.set('mc_devices', devices); ls.set('mc_cur', cur); };

  function j(url, opt, ms) {
    ms = ms || 4000;
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    const req = fetch(url, Object.assign({}, opt, { signal: c.signal })).then((r) => r.json());
    const to = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms + 300));
    return Promise.race([req, to]).finally(() => clearTimeout(t));
  }
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2200);
  }
  const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const pct = (v) => Math.round((v / 255) * 100);
  const val255 = (p) => Math.round((p / 100) * 255);

  // ---------- views ----------
  function go(v) {
    $('view-main').classList.toggle('hidden', v !== 'main');
    $('view-settings').classList.toggle('hidden', v !== 'settings');
    if (v === 'settings') refreshSettings();
    window.scrollTo(0, 0);
    history.replaceState(null, '', '#' + v);
  }
  window.go = go;

  // ---------- link status ----------
  function setLink(ok, label) {
    $('link-dot').className = 'w-2 h-2 rounded-full shrink-0 ' + (ok ? 'bg-dark-primary' : 'bg-dark-error');
    $('link-badge').textContent = label || (ok ? 'LINKED' : 'OFFLINE');
    $('telemetry-status').textContent = ok ? 'CONNECTED' : (label || 'OFFLINE');
  }
  function devName() { const d = devices.find((x) => x.ip === cur); return d ? (d.name || d.ip) : null; }
  function updateStrip() { $('strip-name').textContent = 'AUTOBOT // ' + (devName() ? devName().toUpperCase() : 'NO LINK'); }

  // ---------- render state ----------
  function setSpark(h) {
    document.documentElement.style.setProperty('--spark', h);
  }
  function applyState(s) {
    st = s;
    const on = !!s.on;
    const seg = (s.seg && s.seg[0]) || {};
    const col = seg.col && seg.col[0] ? hex(seg.col[0]) : '#67E8F9';
    setSpark(col);
    $('custom-color').value = col.toLowerCase();
    $('power-core-btn').classList.toggle('opacity-45', !on);
    $('power-core-btn').setAttribute('aria-pressed', String(on));
    $('power-toggle-pill').setAttribute('aria-pressed', String(on));
    $('power-status-text').textContent = on ? 'ONLINE' : 'STANDBY';
    $('power-watt-badge').textContent = (on ? pct(s.bri) : 0) + '% PWR';
    $('core-fx-ring').style.opacity = on ? '' : '0.15';
    if (!dragging) {
      $('energy-slider').value = pct(s.bri); $('energy-output-value').textContent = pct(s.bri) + '%';
      if (seg.sx != null) { $('fx-speed-slider').value = Math.max(5, pct(seg.sx)); $('fx-speed-value').textContent = pct(seg.sx) + '%'; }
      if (seg.ix != null) { $('fx-intensity-slider').value = pct(seg.ix); $('fx-intensity-value').textContent = pct(seg.ix) + '%'; }
    }
    // spark preset highlight
    let matched = null;
    for (const k in SPARKS) if (dist(rgb(SPARKS[k].hex), rgb(col)) < 24) matched = k;
    document.querySelectorAll('.spark-btn').forEach((b) => {
      const sel = b.dataset.spark === matched;
      BTN_ON.forEach((c) => b.classList.toggle(c, sel));
      BTN_OFF.forEach((c) => b.classList.toggle(c, !sel));
    });
    $('core-mode-tag').textContent = matched ? SPARKS[matched].name : 'CUSTOM SPARK';
    // effect highlight + animation
    let fxKey = null;
    for (const k in fxIds) if (fxIds[k] === seg.fx) fxKey = k;
    document.querySelectorAll('.fx-btn').forEach((b) => {
      const sel = b.dataset.fx === fxKey;
      BTN_ON.forEach((c) => b.classList.toggle(c, sel));
      BTN_OFF.forEach((c) => b.classList.toggle(c, !sel));
    });
    const effName = fxNames[seg.fx] || '--';
    $('fx-active-label').textContent = fxKey ? FX_MAP[fxKey].label : effName.toUpperCase();
    $('core-fx-badge').textContent = 'FX: ' + (fxKey ? FX_MAP[fxKey].short : effName.toUpperCase().slice(0, 10));
    const ring = $('core-fx-ring');
    ANIMS.forEach((a) => ring.classList.remove(a));
    const anim = fxKey ? FX_MAP[fxKey].anim : 'fx-anim-pulse';
    if (anim && on) ring.classList.add(anim);
    const dur = (4.2 - (pct(seg.sx != null ? seg.sx : 128) / 100) * 3.4).toFixed(2);
    ring.style.setProperty('--fx-duration', dur + 's');
    if (document.activeElement !== $('fx-select') && seg.fx != null) $('fx-select').value = seg.fx;
    if (document.activeElement !== $('pal-select') && seg.pal != null) $('pal-select').value = seg.pal;
  }

  // ---------- commands ----------
  function post(body) {
    if (!cur) { toast('NO LINK — OPEN COMMS SETTINGS'); return Promise.resolve(); }
    body.v = true;
    return j(base(cur) + '/json/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => { failCount = 0; setLink(true); applyState(r.state || r); })
      .catch(() => { setLink(false); toast('COMMAND FAILED'); });
  }
  function debounced(body) {
    pending = Object.assign(pending || {}, body);
    clearTimeout(timer);
    timer = setTimeout(() => { const b = pending; pending = null; post(b); }, 140);
  }
  const segPost = (o) => debounced({ seg: [Object.assign({ id: 0 }, o)] });

  function setColor(h) { const c = rgb(h); post({ on: true, seg: [{ id: 0, col: [c] }] }); }

  // ---------- load device ----------
  async function loadDevice(ip, quiet) {
    try {
      const [full, fxs, pals] = await Promise.all([
        j(base(ip) + '/json'), j(base(ip) + '/json/effects'), j(base(ip) + '/json/palettes'),
      ]);
      cur = ip; saveDevs();
      const d = devices.find((x) => x.ip === ip);
      if (d && full.info && full.info.name) { d.name = full.info.name; saveDevs(); }
      fxNames = fxs; palNames = pals;
      fxIds = {};
      for (const k in FX_MAP) {
        for (const n of FX_MAP[k].names) { const i = fxNames.indexOf(n); if (i >= 0) { fxIds[k] = i; break; } }
      }
      document.querySelectorAll('.fx-btn').forEach((b) => b.classList.toggle('opacity-40', fxIds[b.dataset.fx] === undefined));
      const fill = (el, names) => {
        el.innerHTML = names.map((n, i) => [n, i]).filter((x) => x[0] && !/^RSVD|^-$/.test(x[0]))
          .sort((a, b) => (a[1] === 0 ? -1 : b[1] === 0 ? 1 : a[0].localeCompare(b[0])))
          .map((x) => '<option value="' + x[1] + '">' + esc(x[0]) + '</option>').join('');
      };
      fill($('fx-select'), fxNames); fill($('pal-select'), palNames);
      failCount = 0; setLink(true); updateStrip();
      applyState(full.state);
      showTelemetry(full.info);
      loadPresets();
      startPolling();
      return true;
    } catch (e) {
      if (!quiet) toast('CANNOT REACH ' + ip);
      setLink(false); updateStrip();
      return false;
    }
  }
  function startPolling() {
    clearInterval(polling);
    polling = setInterval(async () => {
      if (!cur || document.hidden || dragging) return;
      try {
        const s = await j(base(cur) + '/json/state', {}, 3000);
        failCount = 0; setLink(true); applyState(s);
        if (!$('view-settings').classList.contains('hidden')) refreshSettings(true);
      } catch (e) { if (++failCount >= 2) setLink(false); }
    }, 4000);
  }
  async function loadPresets() {
    try {
      const p = await j(base(cur) + '/presets.json');
      const items = Object.entries(p).filter(([k, v]) => k !== '0' && v && v.n);
      $('preset-count').textContent = String(items.length);
      $('presets').innerHTML = items.length ? items.map(([k, v]) =>
        '<button type="button" data-ps="' + k + '" class="cybertron-chip flex items-center gap-gutter-sm px-gutter-md py-gutter-md bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface hover:border-matrix-gold transition-colors duration-state-change ease-state-change uppercase text-left"><span class="w-2.5 h-6 rounded-sm bg-matrix-gold shrink-0"></span><span class="font-headline text-label-sm truncate">' + esc(v.n) + '</span></button>'
      ).join('') : '<span class="font-mono text-mono-md text-dark-on-surface-variant col-span-2">NO SAVED CONFIGS ON THIS NODE</span>';
    } catch (e) { $('presets').innerHTML = '<span class="font-mono text-mono-md text-dark-on-surface-variant col-span-2">CONFIGS UNAVAILABLE</span>'; }
  }

  // ---------- settings ----------
  const fmtUp = (s) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm'; };
  function showTelemetry(info) {
    if (!info) return;
    $('tel-ver').textContent = 'WLED ' + info.ver;
    $('tel-rssi').textContent = info.wifi && info.wifi.rssi != null ? info.wifi.rssi + ' dBm' : '--';
    $('tel-leds').textContent = info.leds && info.leds.count != null ? String(info.leds.count) : '--';
    $('tel-up').textContent = info.uptime != null ? fmtUp(info.uptime) : '--';
  }
  async function refreshSettings(silent) {
    renderDevices();
    if (!silent) { $('wled-ip-input').value = cur || ''; $('scan-prefix').value = ls.get('mc_prefix', '') || (cur ? cur.split('.').slice(0, 3).join('.') : ''); }
    if (!cur) return;
    try { showTelemetry(await j(base(cur) + '/json/info', {}, 3000)); } catch (e) {}
  }
  function renderDevices() {
    $('device-list').innerHTML = devices.map((d) =>
      '<div class="w-full bg-dark-surface-container-lowest border ' + (d.ip === cur ? 'border-dark-primary' : 'border-dark-outline-variant') + ' rounded-sm px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">' +
      '<button type="button" data-dev="' + esc(d.ip) + '" class="flex items-center gap-gutter-sm min-w-0 flex-1 text-left"><span class="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">memory</span><span class="font-body text-body-md text-dark-on-surface truncate">' + esc(d.name || d.ip) + '</span></button>' +
      '<span class="font-mono text-mono-md text-dark-primary tabular-nums">' + esc(d.ip) + '</span>' +
      '<button type="button" data-rm="' + esc(d.ip) + '" aria-label="Remove" class="material-symbols-outlined text-title-md text-dark-on-surface-variant">close</button></div>'
    ).join('');
  }
  async function linkIp() {
    const ip = $('wled-ip-input').value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!ip) return;
    $('link-btn-label').textContent = '...';
    try {
      const info = await j(base(ip) + '/json/info', {}, 3000);
      if (!info || !info.ver) throw new Error('not wled');
      if (!devices.find((d) => d.ip === ip)) devices.push({ ip, name: info.name || ip });
      cur = ip; saveDevs();
      await loadDevice(ip, true);
      $('link-btn-label').textContent = 'LINKED'; $('link-msg').textContent = 'LINKED ' + ip;
      renderDevices();
    } catch (e) { $('link-btn-label').textContent = 'FAILED'; $('link-msg').textContent = 'NO WLED NODE AT ' + ip; }
    setTimeout(() => { $('link-btn-label').textContent = 'LINK'; }, 1400);
  }
  async function scan() {
    const p = $('scan-prefix').value.trim().replace(/\.$/, '');
    if (!/^\d+\.\d+\.\d+$/.test(p)) { $('link-msg').textContent = 'ENTER FIRST 3 PARTS, E.G. 192.168.1'; return; }
    ls.set('mc_prefix', p);
    $('scan-btn').disabled = true;
    const ips = Array.from({ length: 254 }, (_, i) => p + '.' + (i + 1));
    let done = 0, found = 0;
    const worker = async () => {
      while (ips.length) {
        const ip = ips.shift();
        try {
          const info = await j(base(ip) + '/json/info', {}, 1200);
          if (info && info.ver && !devices.find((d) => d.ip === ip)) { devices.push({ ip, name: info.name || ip }); found++; saveDevs(); renderDevices(); }
        } catch (e) {}
        done++; $('link-msg').textContent = 'SCANNING ' + done + '/254 — FOUND ' + found;
      }
    };
    await Promise.all(Array.from({ length: 24 }, worker));
    $('link-msg').textContent = 'SCAN COMPLETE — ' + found + ' NEW NODE(S)';
    $('scan-btn').disabled = false;
    if (!cur && devices.length) { await loadDevice(devices[0].ip, true); renderDevices(); }
  }
  async function runAction() {
    $('confirm-bar').classList.add('hidden');
    if (!cur) return;
    const act = pendingAction; pendingAction = null;
    try {
      if (act === 'reboot') {
        await j(base(cur) + '/json/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rb: true }) }, 4000).catch(() => {});
        $('system-action-status').textContent = 'REBOOTING...'; setLink(false, 'SYNCING');
        setTimeout(async () => { const ok = await loadDevice(cur, true); $('system-action-status').textContent = ok ? 'ONLINE' : 'NO RESPONSE'; }, 12000);
      } else if (act === 'reset') {
        const fd = new URLSearchParams(); fd.append('RESET', 'on');
        await fetch(base(cur) + '/settings/sec', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: fd.toString() }).catch(() => {});
        $('system-action-status').textContent = 'RESET SENT — JOIN WLED-AP'; setLink(false, 'AP MODE');
      }
    } catch (e) { $('system-action-status').textContent = 'FAILED'; }
  }

  // ---------- events ----------
  function bindSlider(id, valId, fn, min) {
    const el = $(id);
    el.addEventListener('input', () => { dragging = true; $(valId).textContent = el.value + '%'; fn(+el.value); });
    ['change', 'touchend', 'pointerup'].forEach((ev) => el.addEventListener(ev, () => { setTimeout(() => { dragging = false; }, 400); }));
  }
  bindSlider('energy-slider', 'energy-output-value', (p) => debounced({ bri: Math.max(1, val255(p)) }));
  bindSlider('fx-speed-slider', 'fx-speed-value', (p) => segPost({ sx: val255(p) }));
  bindSlider('fx-intensity-slider', 'fx-intensity-value', (p) => segPost({ ix: val255(p) }));

  const togglePower = () => post({ on: !(st && st.on) });
  $('power-core-btn').addEventListener('click', togglePower);
  $('power-toggle-pill').addEventListener('click', togglePower);
  document.querySelectorAll('.spark-btn').forEach((b) => b.addEventListener('click', () => setColor(SPARKS[b.dataset.spark].hex)));
  let colT; $('custom-color').addEventListener('input', (e) => { clearTimeout(colT); const h = e.target.value; colT = setTimeout(() => setColor(h), 150); });
  document.querySelectorAll('.fx-btn').forEach((b) => b.addEventListener('click', () => {
    const id = fxIds[b.dataset.fx];
    if (id === undefined) { toast('NOT AVAILABLE ON THIS NODE'); return; }
    post({ on: true, seg: [{ id: 0, fx: id }] });
  }));
  $('fx-select').addEventListener('change', (e) => post({ on: true, seg: [{ id: 0, fx: +e.target.value }] }));
  $('pal-select').addEventListener('change', (e) => post({ seg: [{ id: 0, pal: +e.target.value }] }));
  $('presets').addEventListener('click', (e) => { const b = e.target.closest('[data-ps]'); if (b) post({ on: true, ps: +b.dataset.ps }); });

  $('link-btn').addEventListener('click', linkIp);
  $('wled-ip-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') linkIp(); });
  $('scan-btn').addEventListener('click', scan);
  $('device-list').addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-rm]'); const sel = e.target.closest('[data-dev]');
    if (rm) {
      devices = devices.filter((d) => d.ip !== rm.dataset.rm);
      if (cur === rm.dataset.rm) { cur = devices[0] ? devices[0].ip : null; if (cur) await loadDevice(cur, true); else { clearInterval(polling); setLink(false); updateStrip(); } }
      saveDevs(); renderDevices();
    } else if (sel) { $('wled-ip-input').value = sel.dataset.dev; await loadDevice(sel.dataset.dev); renderDevices(); }
  });
  $('reboot-btn').addEventListener('click', () => { pendingAction = 'reboot'; $('confirm-prompt').textContent = 'CONFIRM CONTROLLER REBOOT?'; $('confirm-bar').classList.remove('hidden'); });
  $('reset-btn').addEventListener('click', () => { pendingAction = 'reset'; $('confirm-prompt').textContent = 'ERASE ALL WLED SETTINGS ON THIS NODE?'; $('confirm-bar').classList.remove('hidden'); });
  $('confirm-cancel-btn').addEventListener('click', () => { pendingAction = null; $('confirm-bar').classList.add('hidden'); });
  $('confirm-execute-btn').addEventListener('click', runAction);

  // ---------- boot ----------
  renderDevices(); updateStrip();
  if (cur) { loadDevice(cur, true).then((ok) => { if (!ok) toast('LAMP OFFLINE — CHECK WI-FI'); }); go('main'); }
  else go('settings');
})();
