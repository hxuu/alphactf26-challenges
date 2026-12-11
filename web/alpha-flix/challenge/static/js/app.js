/* Alpha-flix — front-end SPA.
   Reads every asset path from the server manifest, renders whatever the
   catalog endpoint returns, and treats the server as the only authority on
   plan gating. */
(() => {
  'use strict';

  // ------------------------------------------------------------------ icons
  const I = {
    play: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.53.85l10.2-6.86a1 1 0 0 0 0-1.7L9.53 4.29A1 1 0 0 0 8 5.14Z"/></svg>',
    lock: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    lockLg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    off: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>',
    close: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    left: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
    search: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>',
    info: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.6v.2"/></svg>',
    spark: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/></svg>',
    shield: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.2-2.9 7.9-7 9-4.1-1.1-7-4.8-7-9V6l7-3Z"/></svg>',
    user: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
    out: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>',
    card: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M2.5 10h19"/></svg>',
  };

  const PLAN = {
    free: { label: 'Free', short: 'Free', desc: 'Account only — the catalog is browse-only until you add Plus.' },
    plus: { label: 'Plus', short: 'Plus', desc: 'Episode 1 is unlocked and Plus catalog search is active.' },
    premium: { label: 'Premium', short: 'Premium', desc: 'Every episode in the catalog, streamed on demand.' },
  };

  // ------------------------------------------------------------------ state
  const state = {
    assets: null,
    user: null,
    episodes: [],
    loading: true,
    search: { results: [], ran: false, error: '' },
    authTab: 'signin',
    menuOpen: false,
  };

  const view = document.getElementById('view');
  const navRight = document.getElementById('navRight');
  const modalRoot = document.getElementById('modalRoot');
  const toastRoot = document.getElementById('toastRoot');

  // -------------------------------------------------------------- utilities
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const planOf = () => (state.user ? state.user.plan : null);
  const isPlus = () => planOf() === 'plus';
  const isPremium = () => planOf() === 'premium';

  function clearFieldErrors(form) {
    form.querySelectorAll('.field-error[data-error-for]').forEach((el) => {
      el.textContent = '';
      el.hidden = true;
    });
    form.querySelectorAll('.form-row.is-invalid').forEach((row) => row.classList.remove('is-invalid'));
    form.querySelectorAll('[aria-invalid]').forEach((input) => input.removeAttribute('aria-invalid'));
  }

  /* Attach a server error to the field it is about, so a username rule can never
     read as a password rule. Returns the number of errors that found a home. */
  function showFieldErrors(form, err) {
    clearFieldErrors(form);
    const fields = (err.data && err.data.fields) || {};
    let placed = 0;
    for (const [name, message] of Object.entries(fields)) {
      const slot = form.querySelector(`.field-error[data-error-for="${name}"]`);
      if (!slot) continue;
      slot.textContent = message;
      slot.hidden = false;
      const input = form.elements[name];
      if (input) {
        input.setAttribute('aria-invalid', 'true');
        const row = input.closest('.form-row');
        if (row) row.classList.add('is-invalid');
      }
      placed += 1;
    }
    return placed;
  }

  async function api(path, options = {}) {
    const opts = { credentials: 'same-origin', ...options, headers: { ...(options.headers || {}) } };
    if (opts.body !== undefined && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, opts);
    const type = res.headers.get('content-type') || '';
    let data = null;
    if (type.includes('application/json')) {
      try { data = await res.json(); } catch { data = null; }
    }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function toast(message, kind = 'ok', ms = 4200) {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = `<span class="dot"></span><span>${esc(message)}</span>`;
    toastRoot.append(el);
    setTimeout(() => {
      el.classList.add('out');
      el.addEventListener('animationend', () => el.remove(), { once: true });
    }, ms);
  }

  function placeholderHTML(number) {
    return `<div class="placeholder"><span class="ph-label">Alpha-flix</span><span class="ph-num">E${String(number).padStart(2, '0')}</span></div>`;
  }

  function wireImages(root) {
    root.querySelectorAll('img[data-fallback]').forEach((img) => {
      img.addEventListener('error', () => {
        const host = img.closest('.card-art') || img.parentElement;
        const number = img.dataset.fallback;
        img.remove();
        host.insertAdjacentHTML('afterbegin', placeholderHTML(number));
      }, { once: true });
    });
  }

  // ------------------------------------------------------------------- nav
  function renderNav() {
    const user = state.user;
    const parts = [];

    if (user) {
      parts.push(`<span class="plan-pill" data-plan="${esc(user.plan)}">${esc(PLAN[user.plan]?.label || user.plan)}</span>`);
      parts.push(`
        <button class="avatar-btn" data-action="menu-toggle" aria-expanded="${state.menuOpen}" aria-haspopup="menu">
          <span class="avatar">${esc(user.username.slice(0, 1))}</span>
          <span class="avatar-name">${esc(user.username)}</span>
        </button>`);
    } else {
      parts.push(`<button class="btn btn-quiet" data-action="signin">Sign in</button>`);
      parts.push(`<button class="btn btn-primary btn-sm" data-action="register">Get started</button>`);
    }

    navRight.innerHTML = parts.join('');

    const existing = document.getElementById('userMenu');
    if (existing) existing.remove();
    if (user && state.menuOpen) {
      const menu = document.createElement('div');
      menu.id = 'userMenu';
      menu.className = 'menu';
      menu.setAttribute('role', 'menu');
      menu.innerHTML = `
        <div class="menu-head">
          <strong>${esc(user.username)}</strong>
          <span>${esc(user.email)}</span>
        </div>
        <button role="menuitem" data-action="go" data-route="account">${I.user} Account &amp; plan</button>
        <button role="menuitem" data-action="go" data-route="plans">${I.card} Plans</button>
        <button role="menuitem" data-action="signout">${I.out} Sign out</button>`;
      navRight.append(menu);
    }
  }

  // ------------------------------------------------------------------ hero
  function heroHTML() {
    const show = state.assets?.show || {};
    const art = show.backdrop || show.poster;
    const meta = (show.meta || []).map((m) => `<span class="mi">${esc(m)}</span>`).join('');

    const first = state.episodes.find((e) => !e.locked);
    let actions = '';

    if (!state.user) {
      actions = `
        <button class="btn btn-primary" data-action="register">${I.play} Get started free</button>
        <a class="btn btn-ghost" href="/plans">${I.info} See plans</a>`;
    } else if (planOf() === 'free') {
      actions = `
        <a class="btn btn-primary" href="/plans">${I.info} See plans</a>`;
    } else {
      actions = `
        <button class="btn btn-solid" data-action="play-episode" data-id="${esc(first ? first.id : '')}"${first ? '' : ' disabled'}>${I.play} Play Episode 1</button>
        <button class="btn btn-ghost" data-action="show-detail">${I.info} More info</button>`;
    }

    return `
      <section class="hero">
        ${art ? `<img class="hero-art" src="${esc(art)}" alt="" data-fallback="1" aria-hidden="true">` : ''}
        <span class="stamp hero-stamp">Season ${esc(show.season || 1)}</span>
        <div class="hero-inner">
          <span class="eyebrow">Alpha-flix Original</span>
          <h1 class="hero-title">${esc(show.title || 'La Casa de Papel')}</h1>
          <div class="hero-meta">
            <span class="tag hot">New season</span>
            ${meta}
          </div>
          <div class="tick" aria-hidden="true"></div>
          <p class="hero-synopsis">${esc(show.synopsis || '')}</p>
          <div class="hero-actions">${actions}</div>
        </div>
      </section>`;
  }

  // ----------------------------------------------------------------- cards
  function cardHTML(ep) {
    const art = ep.art
      ? `<img src="${esc(ep.art)}" alt="${esc(ep.title)} still" loading="lazy" data-fallback="${ep.number}">`
      : placeholderHTML(ep.number);
    const lockedLine = ep.locked
      ? `<span class="locked-line">${I.lock} Premium required</span>`
      : `<span class="play-hint">${I.play} Play episode</span>`;

    return `
      <button class="card${ep.locked ? ' is-locked' : ''}" data-action="open-episode" data-id="${esc(ep.id)}"
              data-number="${ep.number}" data-locked="${ep.locked ? '1' : '0'}"
              aria-label="${esc(ep.title)}${ep.locked ? ' — premium required' : ''}">
        <div class="card-art">
          ${art}
          <span class="card-shade"></span>
          <span class="card-num">S1 : E${String(ep.number).padStart(2, '0')}</span>
          ${ep.locked ? `<span class="card-lock" title="Premium required">${I.lock}</span>` : ''}
          <span class="card-hover">
            <span class="card-sub">${esc(ep.runtime)} min${ep.locked ? ' · Premium' : ''}</span>
            <span class="synopsis">${esc(ep.synopsis)}</span>
            ${lockedLine}
          </span>
        </div>
        <div class="card-body">
          <span class="card-title">${esc(ep.title)}</span>
          <span class="card-sub">${ep.locked ? 'Locked' : 'Ready to play'} · ${esc(ep.runtime)} min</span>
        </div>
      </button>`;
  }

  function seasonRowHTML() {
    const eps = state.episodes;
    const countLabel = eps.length ? `${eps.length} episodes` : '';
    const cards = state.loading
      ? Array.from({ length: 6 }, () => '<div class="sk sk-card"></div>').join('')
      : eps.map(cardHTML).join('');

    return `
      <section class="section" aria-labelledby="seasonTitle">
        <div class="section-head">
          <h2 id="seasonTitle">Season 1</h2>
          <span class="count">${esc(countLabel)}</span>
        </div>
        <div class="row-wrap">
          <button class="row-btn prev" data-action="row" data-dir="-1" aria-label="Scroll left">${I.left}</button>
          <div class="row" id="seasonRow">${cards}</div>
          <button class="row-btn next" data-action="row" data-dir="1" aria-label="Scroll right">${I.right}</button>
        </div>
      </section>`;
  }

  // ---------------------------------------------------------------- search
  /* Rendered for every signed-in plan: the server, not the UI, decides who may
     search. A free account sees the box and gets the 403 back. */
  function searchHTML() {
    const results = state.search.results;
    const list = results.length
      ? results.map((r) => `
          <div class="result">
            <span class="result-title">${esc(r.title)}</span>
            <span class="result-id mono" title="${esc(r.id)}">${esc(r.id)}</span>
          </div>`).join('')
      : '';

    const emptyNote = state.search.ran && !state.search.error && !results.length
      ? '<p class="hint">No titles matched that search.</p>'
      : '';
    const errorNote = state.search.error ? `<p class="hint">${esc(state.search.error)}</p>` : '';

    return `
      <section class="plus">
        <div class="plus-inner">
          <div class="plus-head">
            <h2>Catalog search</h2>
            <span class="pill-note">Plus only</span>
          </div>
          <p class="hint">Included with Plus. Search the catalog by episode title.</p>
          <form class="search-form" id="searchForm">
            <div class="field">
              ${I.search}
              <input type="search" name="title" id="searchInput" placeholder="Search episode titles…"
                     autocomplete="off" aria-label="Search episode titles">
            </div>
            <button class="btn btn-primary" type="submit">Search</button>
          </form>
          ${errorNote}
          ${emptyNote}
          <div class="results" id="searchResults">${list}</div>
        </div>
      </section>`;
  }

  // -------------------------------------------------------------- views
  function emptyCatalogHTML() {
    return `
      <section class="empty">
        <span class="empty-icon">${I.lockLg}</span>
        <h3>No titles in your catalog yet</h3>
        <p>Your plan doesn't include playback. Episode 1 comes with Plus, and the full season comes with Premium.</p>
        <div class="actions">
          <a class="btn btn-primary" href="/plans">${I.info} See plans</a>
        </div>
      </section>`;
  }

  function signedOutHTML() {
    return `
      <section class="empty">
        <span class="empty-icon">${I.user}</span>
        <h3>Sign in to start watching</h3>
        <p>Create a free account to browse La Casa de Papel Season 1. No card required.</p>
        <div class="actions">
          <button class="btn btn-primary" data-action="register">Create free account</button>
          <button class="btn btn-ghost" data-action="signin">I already have an account</button>
        </div>
      </section>`;
  }

  function browseView() {
    const show = state.assets?.show || {};
    let body = '';

    if (state.loading) {
      body = `<div class="shell"><div class="page">${seasonRowHTML()}</div></div>`;
    } else if (!state.user) {
      body = `<div class="shell"><div class="page">${signedOutHTML()}</div></div>`;
    } else if (planOf() === 'free') {
      body = `<div class="shell"><div class="page">${searchHTML()}${emptyCatalogHTML()}</div></div>`;
    } else {
      body = `
        <div class="shell">
          <div class="page">
            ${searchHTML()}
            ${seasonRowHTML()}
            ${isPremium() ? '' : premiumTeaseHTML()}
          </div>
        </div>`;
    }

    document.title = state.assets ? `${show.title || 'La Casa de Papel'} — Alpha-flix` : 'Alpha-flix';
    return heroHTML() + body;
  }

  function watchView(id) {
    const ep = state.episodes.find((e) => e.id === id);
    const title = ep ? ep.title : 'Direct link';
    return `
      <div class="shell">
        <div class="page">
          <div class="page-head">
            <span class="eyebrow">Episode link</span>
            <h1>${esc(title)}</h1>
            <p>Streaming <code class="mono">${esc(id)}</code></p>
          </div>
          <div class="player inline">
            <div class="player-stage" id="watchStage">
              <video controls playsinline preload="auto" poster="${episodePoster(ep?.number)}"
                     src="/api/episodes/${encodeURIComponent(id)}?v=${Date.now()}"></video>
            </div>
          </div>
          <p class="hint" id="watchNote">Streaming from <code class="mono">/api/episodes/&lt;id&gt;</code>. A black frame with no duration means the server refused the id.</p>
          <div class="flag-box" id="watchFlag" hidden></div>
        </div>
      </div>`;
  }

  function episodePoster(number) {
    const art = state.assets?.episodeArt?.urls || {};
    const url = number !== null && number !== undefined ? art[String(number)] : null;
    return url || state.assets?.show?.poster || '/assets/logo-alphaflix.png';
  }

  function wireInlinePlayer(episodeId) {
    const video = document.querySelector('.player.inline video');
    const stage = document.getElementById('watchStage');
    const note = document.getElementById('watchNote');
    if (!video || !stage) return;

    video.addEventListener('error', async () => {
      const reasons = {
        1: 'The load was aborted.',
        2: 'The connection dropped while streaming.',
        3: 'The browser could not decode the video.',
        4: 'The source could not be played.',
      };
      const code = video.error ? video.error.code : 0;
      let status = 'no response';
      try {
        const probe = await fetch(`/api/episodes/${encodeURIComponent(episodeId)}?probe=${Date.now()}`,
                                   { headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
        status = `HTTP ${probe.status}`;
      } catch (err) {
        status = 'network error';
      }
      video.remove();
      stage.insertAdjacentHTML('beforeend', `
        <div class="player-error">
          <span class="empty-icon">${I.lockLg}</span>
          <strong>Playback refused — ${esc(status)}</strong>
          <p>${esc(reasons[code] || 'The player could not open this stream.')} ${status === 'HTTP 403' ? 'This account needs a higher plan for that id.' : ''}</p>
          <button class="btn btn-ghost" type="button" id="watchRetry">Reload stream</button>
        </div>`);
      document.getElementById('watchRetry')?.addEventListener('click', () => {
        const fresh = document.createElement('video');
        fresh.controls = true;
        fresh.playsInline = true;
        fresh.preload = 'auto';
        fresh.src = `/api/episodes/${encodeURIComponent(episodeId)}?v=${Date.now()}`;
        stage.querySelector('.player-error')?.remove();
        stage.appendChild(fresh);
        fresh.play().catch(() => {});
      });
    }, { once: true });

    if (note) note.textContent = '';

    // The gated route hands the flag over in an X-Flag header; same-origin
    // fetch, so the page can show it without a proxy in the loop.
    const flagBox = document.getElementById('watchFlag');
    if (flagBox) {
      fetch(`/api/episodes/${encodeURIComponent(episodeId)}?probe=${Date.now()}`,
            { method: 'HEAD', cache: 'no-store' })
        .then((res) => {
          const flag = res.headers.get('X-Flag');
          if (!res.ok || !flag) return;
          flagBox.innerHTML = `
            <span class="eyebrow">Access granted — this plan opens the hidden episode</span>
            <code class="mono flag-code">${esc(flag)}</code>`;
          flagBox.hidden = false;
        })
        .catch(() => {});
    }
  }

  function premiumTeaseHTML() {
    return `
      <section class="callout">
        ${I.shield}
        <span>The rest of Season 1 is still locked. <strong>Plus unlocks Episode 1 only</strong> — upgrade to Premium for the full catalog.</span>
      </section>`;
  }

  function plansView() {
    const plan = planOf();
    const prices = {
      free: { amount: '$0', suffix: 'browse the catalog' },
      plus: { amount: '$4.99', suffix: 'per month' },
      premium: { amount: '$9.99', suffix: 'per month' },
    };

    const tier = (key, extras) => {
      const p = prices[key];
      const current = plan === key;
      return `
        <article class="plan${key === 'premium' ? ' featured' : ''}${current ? ' current' : ''}">
          ${key === 'premium' ? '<span class="plan-flag">Best value</span>' : ''}
          <div class="plan-name">
            <span>${esc(PLAN[key].label)}</span>
            ${current ? '<span class="tag">Current plan</span>' : ''}
          </div>
          <div class="plan-price">${esc(p.amount)}<small>— ${esc(p.suffix)}</small></div>
          <p class="plan-copy">${esc(PLAN[key].desc)}</p>
          <ul class="plan-list">
            ${extras.map(([ok, text]) =>
              `<li class="${ok ? '' : 'off'}">${ok ? I.check : I.off}<span>${text}</span></li>`).join('')}
          </ul>
          ${planActionHTML(key, current)}
        </article>`;
    };

    return `
      <div class="shell">
        <div class="page">
          <div class="page-head">
            <span class="eyebrow">Subscription plans</span>
            <h1>Pick a plan</h1>
            <p>Every plan starts with an account. Change or cancel any time — no card is stored in this demo.</p>
          </div>

          <div class="plans">
            ${tier('free', [
              [true, 'Full account and profile'],
              [true, 'Browse the catalog and plans'],
              [false, 'Any episode playback'],
            ])}
            ${tier('plus', [
              [true, 'Episode 1 unlocked'],
              [true, 'Plus catalog search'],
              [false, 'The rest of Season 1'],
            ])}
            ${tier('premium', [
              [true, 'Full catalog access'],
              [true, 'Every episode, on demand'],
              [true, 'Watch on any device'],
            ])}
          </div>

          <div class="callout">
            ${I.info}
            <span><strong>To move up to Premium, you must be on Plus first.</strong>
            The Premium checkout only opens for accounts with Plus active — that's how the funnel works here.</span>
          </div>
        </div>
      </div>`;
  }

  function planActionHTML(key, current) {
    if (!state.user) {
      return `<button class="btn btn-primary btn-block" data-action="register">Create free account</button>`;
    }
    if (key === 'free') {
      return current
        ? `<button class="btn btn-ghost btn-block" disabled>Your current plan</button>`
        : `<button class="btn btn-ghost btn-block" disabled>Included with every account</button>`;
    }
    if (current) return `<button class="btn btn-ghost btn-block" disabled>Your current plan</button>`;
    if (key === 'plus' && isPremium()) {
      return `<button class="btn btn-ghost btn-block" disabled>Included in Premium</button>`;
    }
    // Checkout only: no request is sent and no plan changes here.
    return `<button class="btn btn-primary btn-block" data-action="checkout" data-plan="${key}">${I.card} Choose ${esc(PLAN[key].label)}</button>`;
  }

  function accountView() {
    if (!state.user) {
      return `<div class="shell"><div class="page">${signedOutHTML()}</div></div>`;
    }
    const u = state.user;
    const plan = PLAN[u.plan] || PLAN.free;

    return `
      <div class="shell">
        <div class="page">
          <div class="page-head">
            <span class="eyebrow">Account</span>
            <h1>Signed in as ${esc(u.username)}</h1>
            <p>Manage your profile and your Alpha-flix plan.</p>
          </div>

          <div class="account-grid">
            <section class="panel">
              <div class="panel-head">
                <h2>Your plan</h2>
                <span class="plan-pill" data-plan="${esc(u.plan)}">${esc(plan.label)}</span>
              </div>
              <div class="plan-current">
                <span class="plan-badge">${u.plan === 'premium' ? I.spark : u.plan === 'plus' ? I.play : I.user}</span>
                <span class="plan-meta">
                  <strong>${esc(plan.label)}</strong>
                  <span>${esc(plan.desc)}</span>
                </span>
              </div>
              <div class="actions">
                ${planActionHTML('plus', u.plan === 'plus').replace('btn-block', '')}
                ${planActionHTML('premium', u.plan === 'premium').replace('btn-block', '')}
                <button class="btn btn-ghost" data-action="cancel-plan">Switch to Free</button>
              </div>
              <form class="form" id="watchForm">
                <div class="form-row">
                  <label for="watchId">Open an episode by ID</label>
                  <input type="text" id="watchId" name="episode" placeholder="32-character episode id"
                         autocomplete="off" spellcheck="false">
                </div>
                <div class="actions">
                  <button class="btn btn-ghost" type="submit">Open player</button>
                </div>
              </form>
              <div class="kv">
                <div><span>Account ID</span><strong>#${esc(u.id)}</strong></div>
                <div><span>Member since</span><strong>${esc((u.created_at || '').slice(0, 10))}</strong></div>
                <div><span>Plus catalog search</span><strong>${isPlus() ? 'Active' : 'Plus only'}</strong></div>
              </div>
            </section>

            <section class="panel">
              <div class="panel-head">
                <h2>Profile</h2>
              </div>
              <form class="form" id="profileForm">
                <div class="form-row">
                  <label for="acctUsername">Username</label>
                  <input type="text" id="acctUsername" name="username" value="${esc(u.username)}" autocomplete="username">
                  <p class="field-error" data-error-for="username" hidden></p>
                </div>
                <div class="form-row">
                  <label for="acctEmail">Email</label>
                  <input type="email" id="acctEmail" name="email" value="${esc(u.email)}" autocomplete="email">
                  <p class="field-error" data-error-for="email" hidden></p>
                </div>
                <div class="actions">
                  <button class="btn btn-solid" type="submit">Save profile</button>
                  <button class="btn btn-ghost" type="button" data-action="signout">Sign out</button>
                </div>
              </form>
            </section>
          </div>
        </div>
      </div>`;
  }

  // ---------------------------------------------------------------- render
  function pathOf() {
    return (location.pathname || '/').replace(/\/+$/, '') || '/';
  }

  function watchId() {
    const match = pathOf().match(/^\/watch\/([^/]+)$/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  function currentRoute() {
    const path = pathOf();
    if (path.startsWith('/watch/')) return 'watch';
    if (path === '/plans') return 'plans';
    if (path === '/account') return 'account';
    return 'browse';
  }

  /* Real navigation: history + a fresh load of the shell, so the URL in the
     address bar is the route the participant can edit by hand. */
  function navigate(path) {
    if (pathOf() === path) return;
    history.pushState({}, '', path);
    render();
  }

  function render() {
    if (location.hash.startsWith('#/')) {
      history.replaceState({}, '', '/' + location.hash.slice(2));
    }
    const route = currentRoute();
    view.innerHTML = route === 'plans' ? plansView()
      : route === 'account' ? accountView()
      : route === 'watch' ? watchView(watchId())
      : browseView();
    renderNav();
    wireImages(view);
    if (route === 'watch') wireInlinePlayer(watchId());

    document.querySelectorAll('.nav-links a').forEach((a) => {
      a.classList.toggle('is-active', a.dataset.route === route);
    });

    document.getElementById('nav').classList.toggle('is-scrolled', window.scrollY > 8);

    const form = view.querySelector('#searchForm');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        runSearch(new FormData(form).get('title') || '');
      });
    }
    const watch = view.querySelector('#watchForm');
    if (watch) {
      watch.addEventListener('submit', (e) => {
        e.preventDefault();
        const id = String(new FormData(watch).get('episode') || '').trim();
        if (id) navigate(`/watch/${encodeURIComponent(id)}`);
      });
    }
    const profile = view.querySelector('#profileForm');
    if (profile) {
      profile.addEventListener('submit', (e) => {
        e.preventDefault();
        saveProfile(new FormData(profile), profile);
      });
    }
    if (route !== 'browse') window.scrollTo({ top: 0, behavior: 'instant' in document.documentElement.style ? 'instant' : 'auto' });
  }

  // --------------------------------------------------------------- modals
  function closeModal() {
    modalRoot.innerHTML = '';
    document.body.classList.remove('has-modal');
  }

  function openModal(innerHTML, { wide = false } = {}) {
    closeModal();
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${innerHTML}</div>`;
    modalRoot.append(overlay);
    document.body.classList.add('has-modal');
    const focusable = overlay.querySelector('input, button, video');
    if (focusable) focusable.focus({ preventScroll: true });
    return overlay;
  }

  function authModal(tab = state.authTab) {
    state.authTab = tab;
    const isSignIn = tab === 'signin';
    const overlay = openModal(`
      <div class="modal-head">
        <div>
          <h2>${isSignIn ? 'Welcome back' : 'Create your account'}</h2>
          <p>${isSignIn ? 'Sign in to continue watching.' : 'Free to join. No card required.'}</p>
        </div>
        <button class="modal-close" data-action="close-modal" aria-label="Close">${I.close}</button>
      </div>
      <div class="tabs" role="tablist">
        <button role="tab" class="${isSignIn ? 'is-active' : ''}" data-action="auth-tab" data-tab="signin">Sign in</button>
        <button role="tab" class="${isSignIn ? '' : 'is-active'}" data-action="auth-tab" data-tab="register">Create account</button>
      </div>
      <form class="form" id="authForm" novalidate>
        ${isSignIn ? `
          <div class="form-row">
            <label for="authId">Username or email</label>
            <input type="text" id="authId" name="identifier" autocomplete="username" required>
          </div>` : `
          <div class="form-row">
            <label for="authUser">Username</label>
            <input type="text" id="authUser" name="username" autocomplete="username"
                   placeholder="3-32 characters" required>
            <p class="field-error" data-error-for="username" hidden></p>
          </div>
          <div class="form-row">
            <label for="authEmail">Email</label>
            <input type="email" id="authEmail" name="email" autocomplete="email" required>
            <p class="field-error" data-error-for="email" hidden></p>
          </div>`}
        <div class="form-row">
          <label for="authPass">Password</label>
          <input type="password" id="authPass" name="password" autocomplete="${isSignIn ? 'current-password' : 'new-password'}"
                 placeholder="${isSignIn ? 'Your password' : 'Any password'}">
          ${isSignIn ? '' : '<p class="hint field-note">Any password. No length or character rules.</p>'}
          <p class="field-error" data-error-for="password" hidden></p>
        </div>
        <p class="field-error" id="authError" hidden></p>
        <button class="btn btn-primary btn-block" type="submit">${isSignIn ? 'Sign in' : 'Create account'}</button>
      </form>
    `);

    overlay.querySelector('#authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      // `currentTarget` is null once the handler awaits, so keep the form here.
      const form = e.currentTarget;
      const data = new FormData(form);
      const errorEl = overlay.querySelector('#authError');
      errorEl.hidden = true;
      clearFieldErrors(form);
      try {
        const payload = isSignIn
          ? { username: data.get('identifier'), password: data.get('password') }
          : { username: data.get('username'), email: data.get('email'), password: data.get('password') };
        const res = await api(isSignIn ? '/api/login' : '/api/register', { method: 'POST', body: payload });
        setUser(res.user);
        closeModal();
        toast(isSignIn ? `Signed in as ${res.user.username}.` : 'Account created — welcome to Alpha-flix.', 'ok');
        await refreshCatalog();
        render();
      } catch (err) {
        const placed = showFieldErrors(form, err);
        errorEl.textContent = placed ? 'Please check the highlighted fields.' : err.message;
        errorEl.hidden = false;
      }
    });
  }

  function showDetailModal() {
    const show = state.assets?.show || {};
    openModal(`
      <div class="modal-head">
        <div>
          <span class="eyebrow">Alpha-flix Original</span>
          <h2 style="margin-top:6px">${esc(show.title)}</h2>
        </div>
        <button class="modal-close" data-action="close-modal" aria-label="Close">${I.close}</button>
      </div>
      <div class="hero-meta">
        <span class="tag hot">New season</span>
        ${(show.meta || []).map((m) => `<span class="mi">${esc(m)}</span>`).join('')}
      </div>
      <p>${esc(show.synopsis)}</p>
      <p class="hint">${esc(show.tagline)}</p>
      <div class="actions">
        <a class="btn btn-primary" href="/plans" data-action="close-modal">See plans</a>
        <button class="btn btn-ghost" data-action="close-modal">Close</button>
      </div>
    `);
  }

  function lockedModal(number) {
    openModal(`
      <div class="modal-head">
        <div>
          <span class="eyebrow">Episode ${esc(number)}</span>
          <h2 style="margin-top:6px">Premium required</h2>
        </div>
        <button class="modal-close" data-action="close-modal" aria-label="Close">${I.close}</button>
      </div>
      <p>This episode sits outside your current plan. Episode 1 comes with Plus, and the full season comes with Premium.</p>
      <div class="actions">
        <a class="btn btn-primary" href="/plans" data-action="close-modal">See plans</a>
        <button class="btn btn-ghost" data-action="close-modal">Close</button>
      </div>
    `);
  }

  function playerModal(ep) {
    const overlay = openModal(`
      <div class="player">
        <div class="player-stage" id="playerStage">
          ${ep.art ? `<img src="${esc(ep.art)}" alt="" data-fallback="${ep.number}" aria-hidden="true">` : ''}
          <video controls playsinline preload="auto" src="/api/episodes/${encodeURIComponent(ep.id)}?v=${Date.now()}"></video>
        </div>
        <div class="player-bar">
          <div>
            <h3>${esc(ep.title)}</h3>
            <p class="hint">Season 1 · ${esc(ep.runtime)} min</p>
          </div>
          <span class="spacer"></span>
          <button class="btn btn-ghost btn-sm" data-action="close-modal">Close</button>
        </div>
      </div>
    `, { wide: true });

    const video = overlay.querySelector('video');
    video.addEventListener('error', () => {
      const stage = overlay.querySelector('#playerStage');
      video.remove();
      stage.insertAdjacentHTML('beforeend', `
        <div class="player-error">
          <span class="empty-icon">${I.lockLg}</span>
          <strong>Playback unavailable</strong>
          <p>This demo build only ships media for one episode. The rest of the catalog is here to browse.</p>
        </div>`);
    }, { once: true });
  }

  // ---------------------------------------------------------------- actions
  /* No button grants a plan in this build: the UI never sends a `plan` field.
     The server still trusts one, which is the bug the participant has to find. */
  function checkoutModal(planKey) {
    const label = esc(PLAN[planKey] ? PLAN[planKey].label : planKey);
    openModal(`
      <div class="modal-head">
        <div>
          <span class="eyebrow">Checkout</span>
          <h2 style="margin-top:6px">${label}</h2>
        </div>
        <button class="modal-close" data-action="close-modal" aria-label="Close">${I.close}</button>
      </div>
      <p>Card payments are not connected on this training build, so this checkout cannot
      complete. Plans are assigned by the organizer — this instance is for the exercise,
      not for subscribing.</p>
      <div class="actions">
        <button class="btn btn-primary" data-action="close-modal">Back to plans</button>
      </div>
    `);
  }

  async function signOut() {
    try { await api('/api/logout', { method: 'POST' }); } catch { /* ignore */ }
    setUser(null);
    state.episodes = [];
    state.search = { results: [], ran: false, error: '' };
    state.menuOpen = false;
    toast('Signed out.', 'ok');
    render();
  }

  /* Cancel sends this endpoint a downgrade to Free. The handler trusts whatever
     plan the body names, which is the second half of the challenge. */
  async function cancelPlan() {
    if (!state.user) return authModal('register');
    try {
      const res = await api('/api/account/upgrade', { method: 'POST', body: { plan: 'free' } });
      setUser(res.user);
      toast('Plan cancelled — you are back on Free.', 'ok');
      await refreshCatalog();
      render();
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  /* The profile form posts the plan it believes the account has, so the request
     always carries a `plan` field — and the server takes that field at face value. */
  async function saveProfile(formData, form) {
    const payload = {
      username: String(formData.get('username') || '').trim(),
      email: String(formData.get('email') || '').trim(),
      plan: planOf(),
    };
    try {
      const res = await api('/api/account/update', { method: 'PATCH', body: payload });
      setUser(res.user);
      toast('Profile saved.', 'ok');
      render();
    } catch (err) {
      if (!(form && showFieldErrors(form, err))) toast(err.message, 'err');
    }
  }

  async function runSearch(term) {
    state.search.ran = true;
    state.search.error = '';
    state.search.results = [];
    const out = document.getElementById('searchResults');
    if (out) out.innerHTML = '<div class="sk" style="height:44px"></div>';
    try {
      const res = await api(`/api/episodes/search?title=${encodeURIComponent(term)}`);
      state.search.results = res.results || [];
    } catch (err) {
      state.search.error = err.message;
    }
    // Re-render only the results block so the input keeps focus.
    const host = document.getElementById('searchResults');
    if (!host) return;
    if (state.search.error) {
      host.innerHTML = `<p class="hint">${esc(state.search.error)}</p>`;
      return;
    }
    host.innerHTML = state.search.results.length
      ? state.search.results.map((r) => `
          <div class="result">
            <span class="result-title">${esc(r.title)}</span>
            <span class="result-id mono" title="${esc(r.id)}">${esc(r.id)}</span>
          </div>`).join('')
      : '<p class="hint">No titles matched that search.</p>';
  }

  // ----------------------------------------------------------------- state
  function setUser(user) {
    state.user = user;
  }

  async function refreshCatalog() {
    if (!state.user) {
      state.episodes = [];
      return;
    }
    try {
      const res = await api('/api/episodes');
      state.episodes = res.episodes || [];
    } catch (err) {
      state.episodes = [];
      if (err.status !== 401) toast(err.message, 'err');
    }
  }

  async function boot() {
    try {
      const [assets, me] = await Promise.all([api('/api/assets'), api('/api/me')]);
      state.assets = assets;
      setUser(me.authenticated ? me.user : null);
    } catch (err) {
      view.innerHTML = `<div class="shell"><div class="page"><div class="empty">
        <h3>Can't reach Alpha-flix</h3><p>${esc(err.message)}</p></div></div></div>`;
      return;
    }

    // Brand lockup comes from the manifest, so the logo is a drop-in file.
    const logo = document.getElementById('brandLogo');
    const fallback = document.getElementById('brandFallback');
    if (state.assets && state.assets.logo) {
      logo.addEventListener('error', () => {
        logo.hidden = true;
        fallback.hidden = false;
      }, { once: true });
      logo.addEventListener('load', () => { fallback.hidden = true; }, { once: true });
      logo.src = state.assets.logo;
      logo.hidden = false;
    }

    await refreshCatalog();
    state.loading = false;
    render();
  }

  // --------------------------------------------------------------- events
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) {
      if (state.menuOpen && !e.target.closest('#userMenu')) {
        state.menuOpen = false;
        renderNav();
      }
      return;
    }
    const action = el.dataset.action;

    switch (action) {
      case 'signin':
        authModal('signin');
        break;
      case 'register':
        authModal('register');
        break;
      case 'auth-tab':
        authModal(el.dataset.tab);
        break;
      case 'close-modal':
        if (el.tagName !== 'A') closeModal();
        break;
      case 'menu-toggle':
        state.menuOpen = !state.menuOpen;
        renderNav();
        break;
      case 'signout':
        state.menuOpen = false;
        await signOut();
        break;
      case 'go':
        state.menuOpen = false;
        navigate(`/${el.dataset.route}`);
        renderNav();
        break;
      case 'checkout':
        checkoutModal(el.dataset.plan);
        break;
      case 'cancel-plan':
        closeModal();
        await cancelPlan();
        break;
      case 'show-detail':
        showDetailModal();
        break;
      case 'open-episode': {
        const ep = state.episodes.find((x) => x.id === el.dataset.id);
        if (!ep) return;
        if (ep.locked) lockedModal(ep.number);
        else playerModal(ep);
        break;
      }
      case 'play-episode': {
        const ep = state.episodes.find((x) => x.id === el.dataset.id && !x.locked);
        if (ep) playerModal(ep);
        break;
      }
      case 'row': {
        const row = document.getElementById('seasonRow');
        if (row) row.scrollBy({ left: Number(el.dataset.dir) * row.clientWidth * 0.82, behavior: 'smooth' });
        break;
      }
      default:
        break;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (modalRoot.firstChild) closeModal();
      if (state.menuOpen) { state.menuOpen = false; renderNav(); }
    }
    if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      const input = document.getElementById('searchInput');
      if (input) { e.preventDefault(); input.focus(); }
    }
  });

  modalRoot.addEventListener('click', (e) => {
    if (e.target.classList.contains('overlay')) closeModal();
  });

  window.addEventListener('scroll', () => {
    document.getElementById('nav').classList.toggle('is-scrolled', window.scrollY > 8);
  }, { passive: true });

  window.addEventListener('popstate', () => {
    state.menuOpen = false;
    render();
  });

  window.addEventListener('hashchange', () => {
    state.menuOpen = false;
    render();
  });

  /* In-app links use history, so the shell is not reloaded on every click. */
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href]');
    if (!link || link.target || link.hasAttribute('download')) return;
    const href = link.getAttribute('href');
    if (!href.startsWith('/') || href.startsWith('/api/') || href.startsWith('/assets/')) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (link.dataset.action === 'close-modal') closeModal();
    navigate(href);
  });

  boot();
})();
