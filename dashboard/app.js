// Token Launch Radar page. Reads window.RADAR (data.js, written by main.ts) and renders one of three
// views from the URL hash, so each view has an address and the browser's back button works:
//   #/                       the board, every row, sortable by any column
//   #/?cat=Lending&wl=1&…    the board with filters applied (category, chain, watchlist, min TVL, search)
//   #/p/<slug>               one protocol's detail: value build-up and farm plan
'use strict';

(function () {
  const data = window.RADAR;
  const view = document.getElementById('view');
  const meta = document.getElementById('meta');

  if (!data || !Array.isArray(data.rows)) {
    meta.textContent = 'No data: run main.ts first, then open out/dashboard/index.html.';
    return;
  }

  const bySlug = new Map(data.rows.map((r) => [r.slug, r]));
  const categories = [...new Set(data.rows.map((r) => r.category || 'Uncategorised'))].sort();
  const chains = [...new Set(data.rows.flatMap((r) => r.chains))].sort();

  meta.textContent =
    `${data.rows.length} protocols that record no token, ranked by implied value · ` +
    `snapshot ${data.as_of} · ${data.excluded.length} wrapped/staked/bridged products left off · ` +
    `${data.trading.length} with a token already trading`;

  function usd(n) {
    if (n === null || n === undefined) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n.toFixed(0);
  }
  function pct(n) {
    if (n === null || n === undefined) return '—';
    return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  function el(tag, attrs, html) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  // ---- routing -------------------------------------------------------------------------------------
  function parseHash() {
    const h = location.hash.replace(/^#/, '') || '/';
    const [path, query] = h.split('?');
    const params = new URLSearchParams(query || '');
    if (path.startsWith('/p/')) return { name: 'detail', slug: decodeURIComponent(path.slice(3)) };
    return { name: 'board', params };
  }
  function setParams(params) {
    const q = params.toString();
    location.hash = '#/' + (q ? '?' + q : '');
  }

  // ---- board ---------------------------------------------------------------------------------------
  const COLUMNS = [
    { key: 'rank', label: '#', num: true },
    { key: 'name', label: 'Protocol' },
    { key: 'category', label: 'Category' },
    { key: 'tvl_usd', label: 'TVL', num: true, fmt: usd },
    { key: 'change_7d', label: '7d', num: true, fmt: pct },
    { key: 'days_tracked', label: 'Days, no token', num: true },
    { key: 'multiple', label: 'Multiple', num: true, fmt: (m) => m.toFixed(2) + '×' },
    { key: 'implied_value_usd', label: 'Implied value', num: true, fmt: usd },
  ];

  function filterRows(params) {
    const cat = params.get('cat');
    const chain = params.get('chain');
    const wl = params.get('wl');
    const min = Number(params.get('min') || 0);
    const q = (params.get('q') || '').toLowerCase();
    return data.rows.filter(
      (r) =>
        (!cat || (r.category || 'Uncategorised') === cat) &&
        (!chain || r.chains.includes(chain)) &&
        (wl !== '1' || r.on_watchlist) &&
        (wl !== '0' || !r.on_watchlist) &&
        r.tvl_usd >= min &&
        (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)),
    );
  }

  function sortRows(rows, params) {
    const key = params.get('sort') || 'rank';
    const dir = params.get('dir') === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
      const x = a[key], y = b[key];
      if (x === y) return a.rank - b.rank;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (x < y ? -1 : 1) * dir;
    });
  }

  function select(name, label, values, current) {
    const opts = ['<option value="">All</option>']
      .concat(values.map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(v)}</option>`))
      .join('');
    return `<label>${label}<select name="${name}">${opts}</select></label>`;
  }

  function renderBoard(params) {
    const rows = sortRows(filterRows(params), params);
    const total = rows.reduce((s, r) => s + r.implied_value_usd, 0);
    const active = ['cat', 'chain', 'wl', 'min', 'q'].filter((k) => params.get(k));
    view.innerHTML = '';

    const form = el('form', { class: 'filters', role: 'search' });
    form.innerHTML =
      `<label>Search<input name="q" value="${esc(params.get('q') || '')}" placeholder="name or slug"></label>` +
      select('cat', 'Category', categories, params.get('cat')) +
      select('chain', 'Chain', chains, params.get('chain')) +
      `<label>List<select name="wl"><option value="">All rows</option>` +
      `<option value="1"${params.get('wl') === '1' ? ' selected' : ''}>House watchlist</option>` +
      `<option value="0"${params.get('wl') === '0' ? ' selected' : ''}>Below or off the list</option></select></label>` +
      `<label>Min TVL<select name="min">` +
      [0, 1e7, 5e7, 1e8, 5e8].map((v) => `<option value="${v}"${String(v) === (params.get('min') || '0') ? ' selected' : ''}>${v ? usd(v) : 'Any'}</option>`).join('') +
      `</select></label>` +
      (active.length ? `<a class="clear" href="#/">Clear filters</a>` : '');
    form.addEventListener('change', () => {
      const next = new URLSearchParams(params);
      for (const [k, v] of new FormData(form)) {
        if (v && v !== '0') next.set(k, v);
        else next.delete(k);
      }
      setParams(next);
    });
    form.addEventListener('submit', (e) => e.preventDefault());
    view.appendChild(form);

    view.appendChild(
      el('p', { class: 'summary' },
        `<strong>${rows.length}</strong> of ${data.rows.length} protocols` +
        (active.length ? ' match the filters' : '') +
        ` · combined implied value <strong>${usd(total)}</strong>`),
    );

    const sortKey = params.get('sort') || 'rank';
    const sortDir = params.get('dir') === 'desc' ? 'desc' : 'asc';
    const head = COLUMNS.map((c) => {
      const on = c.key === sortKey;
      const next = on && sortDir === 'asc' ? 'desc' : 'asc';
      const p = new URLSearchParams(params);
      p.set('sort', c.key);
      p.set('dir', next);
      return `<th class="${c.num ? 'num' : ''}${on ? ' sorted ' + sortDir : ''}" aria-sort="${on ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}"><a href="#/?${p}">${c.label}</a></th>`;
    }).join('');
    const body = rows
      .map((r) => {
        const cells = COLUMNS.map((c) => {
          const v = r[c.key];
          if (c.key === 'name') {
            return `<td><a href="#/p/${encodeURIComponent(r.slug)}">${esc(r.name)}</a>${r.on_watchlist ? ' <span class="tag">watchlist</span>' : ''}</td>`;
          }
          const text = c.fmt ? c.fmt(v) : v === null || v === undefined ? '—' : esc(v);
          return `<td class="${c.num ? 'num' : ''}">${text}</td>`;
        }).join('');
        return `<tr>${cells}</tr>`;
      })
      .join('');
    const table = el('table', { class: 'board' }, `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`);
    view.appendChild(table);
    if (!active.length) view.appendChild(renderLeftOff());
  }

  // What the board leaves out, and why: the split between tokens still to come and those already out.
  const REASONS = {
    category: 'House rule: bridge, liquid staking/restaking, restaked BTC or exchange category',
    'name:version-suffix': 'House rule: a versioned deployment (V2, 2.0…) of a protocol already counted',
    'name:wrapped-staked-word': 'House rule: "wrapped", "staked" or "staking" in the name',
    'name:exchange-prefix': "House rule: an exchange's product (Binance…, OKX…)",
    'wrapper-category': 'Ours: a wrapped-BTC or stablecoin-wrapper category',
    'name:wrapped-ticker': 'Ours: a traded ticker with a receipt affix (stHYPE, avETH)',
    'sibling-of-traded': 'Ours: a product line of a brand whose token already trades',
    'chain-native': "Ours: a chain's own module where the chain's coin trades (XRPL DEX, Stellar DEX)",
  };
  function reasonKey(reason) {
    if (reason.startsWith('category:')) return 'category';
    if (reason.startsWith('wrapper-category:')) return 'wrapper-category';
    if (reason.startsWith('name:wrapped-ticker:')) return 'name:wrapped-ticker';
    if (reason.startsWith('sibling-of-traded:')) return 'sibling-of-traded';
    if (reason.startsWith('chain-native:')) return 'chain-native';
    return reason;
  }
  function renderLeftOff() {
    const counts = new Map();
    for (const e of data.excluded) {
      const k = reasonKey(e.reason);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const reasonRows = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `<tr><td>${esc(REASONS[k] || k)}</td><td class="num">${n}</td></tr>`)
      .join('');
    const ours = data.excluded
      .filter((e) => !e.reason.startsWith('category:') && !e.reason.startsWith('name:version') && !e.reason.startsWith('name:wrapped-staked') && !e.reason.startsWith('name:exchange'))
      .map((e) => `<li>${esc(e.name)} <span class="why">${esc(e.reason)}</span></li>`)
      .join('');
    const traded = data.trading.filter((t) => t.mcap_usd).sort((a, b) => b.mcap_usd - a.mcap_usd);
    const tradedRows = traded
      .slice(0, 8)
      .map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(t.symbol || '')}</td><td class="num">${usd(t.mcap_usd)}</td><td class="num">${usd(t.tvl_usd)}</td></tr>`)
      .join('');
    return el('section', { class: 'leftoff' },
      `<h2>Left off the board</h2>` +
      `<div class="cols"><div>` +
      `<h3>${data.excluded.length} wrapped, staked, bridged or duplicate products</h3>` +
      `<table><tbody>${reasonRows}</tbody></table>` +
      `<ul class="ours">${ours}</ul>` +
      `</div><div>` +
      `<h3>${data.trading.length} protocols whose token already trades</h3>` +
      `<p class="note">They price the multiples: ${traded.length} carry a market cap. The largest:</p>` +
      `<table><thead><tr><th>Protocol</th><th>Ticker</th><th class="num">Market cap</th><th class="num">TVL</th></tr></thead><tbody>${tradedRows}</tbody></table>` +
      `</div></div>`,
    );
  }

  // ---- detail --------------------------------------------------------------------------------------
  function renderDetail(slug) {
    const r = bySlug.get(slug);
    view.innerHTML = '';
    if (!r) {
      view.appendChild(el('p', {}, `No board row for <code>${esc(slug)}</code>. <a href="#/">Back to the board</a>`));
      return;
    }
    const steps = r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('');
    const family = r.family.length
      ? `<p>Product family on this board: ${r.family.map((n) => esc(n)).join(', ')}.</p>`
      : '';
    view.appendChild(
      el('article', { class: 'detail' },
        `<p><a href="#/">← Board</a></p>` +
        `<h1>${esc(r.name)} <span class="rank">#${r.rank}</span></h1>` +
        `<p class="sub">${esc(r.category || 'Uncategorised')} · ${r.chains.map(esc).join(', ')}` +
        `${r.on_watchlist ? ' · <span class="tag">house watchlist</span>' : ''}</p>` +
        `<div class="cards">` +
        `<div class="card big"><span>Implied value</span><strong>${usd(r.implied_value_usd)}</strong></div>` +
        `<div class="card"><span>TVL</span><strong>${usd(r.tvl_usd)}</strong></div>` +
        `<div class="card"><span>7-day change</span><strong>${pct(r.change_7d)}</strong></div>` +
        `<div class="card"><span>Tracked with no token</span><strong>${r.days_tracked === null ? '—' : r.days_tracked + ' days'}</strong></div>` +
        `</div>` +
        `<h2>How the value is built</h2>` +
        `<table class="calc"><tbody>` +
        `<tr><td>TVL</td><td class="num">${usd(r.tvl_usd)}</td><td>DefiLlama, ${esc(data.as_of)}</td></tr>` +
        `<tr><td>× multiple</td><td class="num">${r.multiple.toFixed(3)}×</td><td>${esc(r.multiple_basis)}</td></tr>` +
        `<tr><td>× momentum</td><td class="num">${r.momentum.toFixed(3)}</td><td>one week's TVL change carried forward, bounded to ±25%</td></tr>` +
        `<tr><td>× maturity</td><td class="num">${r.maturity.toFixed(3)}</td><td>0.5 at listing rising to 1 after a year; unknown listing day takes 0.75</td></tr>` +
        `<tr class="total"><td>= implied value</td><td class="num">${usd(r.implied_value_usd)}</td><td>rank ${r.rank} of ${data.rows.length}</td></tr>` +
        `</tbody></table>` +
        `<h2>Farm plan</h2><ol class="steps">${steps}</ol>` +
        family,
      ),
    );
  }

  function render() {
    const route = parseHash();
    if (route.name === 'detail') renderDetail(route.slug);
    else renderBoard(route.params);
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', render);
  render();
})();
