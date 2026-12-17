/* Flip Frenzy — UI, animation and screen flow. */
(function () {
  'use strict';
  const D = window.FF_DATA;
  const E = window.FF_ENGINE;
  const { PATTERNS, PATTERN_BY_ID, COIN_TYPES, CHARM_BY_ID, VOUCHER_BY_ID, BOSSES } = D;

  /* ---------------- Persistent storage ---------------- */
  const LS_REC = 'flipfrenzy.records.v1';
  const LS_SET = 'flipfrenzy.settings.v1';
  function load(key, def) { try { const v = JSON.parse(localStorage.getItem(key)); return v ? Object.assign({}, def, v) : def; } catch (e) { return def; } }
  function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  let records = load(LS_REC, { bestHand: 0, bestAnte: 0, bestRound: 0, wins: 0, runs: 0 });
  let settings = load(LS_SET, { speed: 1, seenHelp: false });

  /* ---------------- State ---------------- */
  let run = null, round = null, shop = null;
  let busy = false;
  let lastCash = null;

  /* ---------------- Helpers ---------------- */
  const app = document.getElementById('app');
  const modal = document.getElementById('modal');
  const modalCard = document.getElementById('modalCard');
  const toastEl = document.getElementById('toast');
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const sleep = (ms) => new Promise(r => setTimeout(r, ms / settings.speed));
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function fmt(n) {
    if (!isFinite(n)) return '∞';
    if (Math.abs(n) >= 1e12) return n.toExponential(2).replace('e+', 'e');
    return Math.floor(n).toLocaleString('en-US');
  }
  function fmtMult(m) { return m >= 1e6 ? fmt(m) : String(Math.round(m * 100) / 100); }
  const faceGlyph = (f) => f === 'H' ? '★' : '☾';

  let toastTimer = null;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    toastEl.style.animation = 'none'; void toastEl.offsetWidth; toastEl.style.animation = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms || 1800);
  }

  function floater(target, text, cls) {
    if (!target) return;
    const r = target.getBoundingClientRect();
    const f = document.createElement('div');
    f.className = 'floater ' + (cls || 'info');
    f.textContent = text;
    f.style.left = (r.left + r.width / 2) + 'px';
    f.style.top = (r.top + 6) + 'px';
    f.style.animationDuration = (0.9 / Math.sqrt(settings.speed)) + 's';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 1000);
  }
  function retrigger(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  function countUp(el, from, to, ms, formatter) {
    formatter = formatter || fmt;
    return new Promise(res => {
      const dur = Math.max(120, ms / settings.speed);
      const t0 = performance.now();
      function step(t) {
        const k = Math.min(1, (t - t0) / dur);
        const e = 1 - Math.pow(1 - k, 3);
        el.textContent = formatter(from + (to - from) * e);
        if (k < 1) requestAnimationFrame(step); else res();
      }
      requestAnimationFrame(step);
    });
  }

  /* ---------------- Coin rendering ---------------- */
  function coinHTML(type, face, extra, idx, withTag) {
    const rot = face === 'T' ? 180 : 0;
    return `<div class="coin t-${type} ${extra || ''}" ${idx != null ? `data-i="${idx}"` : ''}>
      <div class="coin-body"><div class="coin-spin" style="transform:rotateX(${rot}deg)" data-rot="${rot}">
        <div class="face heads"></div><div class="face tails"></div></div></div>
      ${withTag === false ? '' : `<div class="coin-tag">${COIN_TYPES[type].name}</div>`}
    </div>`;
  }

  function animateFlip(coinEl, face, delay) {
    const spin = coinEl.querySelector('.coin-spin');
    const start = parseFloat(spin.dataset.rot) || 0;
    const turns = 4 + Math.floor(Math.random() * 3);
    const base = start - (((start % 360) + 360) % 360);
    const end = base + turns * 360 + (face === 'T' ? 180 : 0);
    const lift = -(70 + Math.random() * 60);
    const mid = start + (end - start) * 0.55;
    const dur = (820 + Math.random() * 220) / settings.speed;
    const final = face === 'T' ? 180 : 0;
    spin.style.transform = `rotateX(${final}deg)`;
    spin.dataset.rot = final;
    if (!spin.animate) return Promise.resolve();
    const a = spin.animate([
      { transform: `translateY(0px) rotateX(${start}deg) scale(1)` },
      { transform: `translateY(${lift}px) rotateX(${mid}deg) scale(1.28)`, offset: 0.45 },
      { transform: `translateY(0px) rotateX(${end}deg) scale(1)`, offset: 0.8, easing: 'ease-in' },
      { transform: `translateY(-12px) rotateX(${end}deg) scale(1)`, offset: 0.9 },
      { transform: `translateY(0px) rotateX(${end}deg) scale(1)` },
    ], { duration: dur, delay: (delay || 0) / settings.speed, easing: 'cubic-bezier(.25,.6,.45,1)', fill: 'backwards' });
    return a.finished.catch(() => {});
  }

  function charmHTML(inst, slot, extra) {
    const def = CHARM_BY_ID[inst.id];
    let badge = '';
    if (def.scaling) {
      const v = inst.state.v;
      badge = def.id === 'snowball' ? `+${v}` : def.id === 'rolling' ? `+${v}` : `x${v}`;
    }
    return `<div class="charm r-${def.rarity} ${extra || ''}" data-action="charm" data-slot="${slot}" title="${esc(def.name)}">
      <div class="ci">${def.icon}</div><div class="cn">${esc(def.name)}</div>${badge ? `<div class="cv">${badge}</div>` : ''}</div>`;
  }
  function charmRowHTML() {
    let h = '';
    run.charms.forEach((c, i) => { h += charmHTML(c, i); });
    for (let i = run.charms.length; i < run.charmSlots; i++) h += '<div class="charm empty"></div>';
    return h;
  }
  function charmDesc(inst) { const def = CHARM_BY_ID[inst.id]; return def.desc(inst, run); }

  /* ---------------- Screens ---------------- */
  function setScreen(html) {
    app.innerHTML = html;
    app.scrollTop = 0;
  }

  /* ----- Title ----- */
  function renderTitle() {
    run = null; round = null; shop = null; busy = false;
    setScreen(`<section class="screen title-screen">
      <div class="spacer"></div>
      <div class="title-coins">
        ${coinHTML('plain', 'H', 'spinY', null, false)}
        ${coinHTML('plain', 'T', 'spinY', null, false)}
      </div>
      <h1 class="logo">FLIP<br>FRENZY<small>A COIN-FLIP ROGUELIKE</small></h1>
      <p class="tagline">Flip five coins, chase patterns, stack Charms, and beat 8 Antes of ever-bigger Blinds.</p>
      <div class="title-buttons">
        <button class="btn primary big" data-action="newrun">▶ New Run</button>
        <button class="btn ghost" data-action="howto">How to Play</button>
      </div>
      <div class="records">
        <div class="rec"><b>${records.bestAnte || '–'}</b><span>Best Ante</span></div>
        <div class="rec"><b>${records.bestHand ? fmt(records.bestHand) : '–'}</b><span>Best Hand</span></div>
        <div class="rec"><b>${records.wins}</b><span>Wins</span></div>
      </div>
      <div class="spacer"></div>
    </section>`);
  }

  /* ----- Map ----- */
  function renderMap() {
    const ante = run.ante;
    let track = '';
    const from = Math.max(1, Math.min(ante - 3, ante <= 8 ? 1 : ante - 7));
    for (let a = from; a < from + 8; a++) {
      track += `<div class="a ${a < ante ? 'done' : a === ante ? 'cur' : ''}">${a > 8 ? '∞' : ''}${a}</div>`;
    }
    let cards = '';
    for (let i = 0; i < 3; i++) {
      const b = E.blindInfo(run, ante, i);
      const st = i < run.blindIdx ? 'done' : i === run.blindIdx ? 'cur' : '';
      cards += `<div class="blind-card k${i} ${st}">
        <div class="chip">${b.boss ? b.boss.icon : i === 0 ? 'S' : 'B'}</div>
        <div><div class="bt">${esc(b.name)}</div>
          <div class="bs">${b.boss ? 'Boss Blind' : esc(b.kind)} · Reward <span class="money">$${b.reward}</span></div>
          ${b.boss ? `<div class="rule">⚠ ${esc(b.boss.rule)}</div>` : ''}</div>
        <div class="tgt"><span class="muted" style="font-size:11px">TARGET</span><b>${fmt(b.target)}</b></div>
      </div>`;
    }
    const cur = E.blindInfo(run, ante, run.blindIdx);
    setScreen(`<section class="screen map-screen">
      <div class="screen-head"><h2>${run.endless ? 'Endless · ' : ''}Ante ${ante}${ante <= 8 ? ' / 8' : ''}</h2><span class="money" style="font-size:24px">$${run.money}</span></div>
      <div class="ante-track">${track}</div>
      <div class="blind-list">${cards}</div>
      <div class="panel">
        <div class="slots-label"><span>CHARMS</span><span>${run.charms.length}/${run.charmSlots}</span></div>
        <div class="charm-row">${charmRowHTML()}</div>
      </div>
      <div class="mini-stats">
        <div class="ms"><b>${run.purse.length}</b><span>Coins in purse</span></div>
        <div class="ms"><b>${fmt(run.stats.bestHand)}</b><span>Best hand</span></div>
        <div class="ms"><b>${run.stats.roundsWon}</b><span>Blinds beaten</span></div>
      </div>
      <div class="spacer"></div>
      <button class="btn primary big wide" data-action="play">Play ${esc(cur.name)} ▶</button>
      <div class="subactions">
        <button class="btn ghost small" data-action="purse">👛 Purse</button>
        <button class="btn ghost small" data-action="patterns">📜 Patterns</button>
        <button class="btn ghost small" data-action="menu">☰ Menu</button>
      </div>
    </section>`);
  }

  /* ----- Round ----- */
  function phase() {
    if (!round) return 'none';
    return round.tray.some(s => !s.face) ? 'flip' : 'play';
  }

  function renderRound() {
    const info = round.info;
    setScreen(`<section class="screen round-screen">
      <div class="hud panel">
        <div class="hud-blind"><div class="bname">${info.boss ? info.boss.icon + ' ' : ''}${esc(info.name)}</div>
          <div class="bsub">Ante ${run.ante} · ${esc(info.kind)} · reward $${info.reward}</div></div>
        <div class="hud-money"><span class="money" id="hudMoney">$${run.money}</span><span class="small">money</span></div>
        <div class="progress-wrap">
          <div class="progress-label"><span>Score <b id="roundScore">${fmt(round.score)}</b></span><span class="muted">Target <b style="color:#fff">${fmt(round.target)}</b></span></div>
          <div class="progress"><i id="progBar"></i></div>
        </div>
        <div class="counters">
          <div class="counter hands"><span>Hands</span><b id="handsLeft">${round.handsLeft}</b></div>
          <div class="counter reflips"><span>Reflips</span><b id="reflipsLeft">${round.reflipsLeft}</b></div>
          <div class="counter"><span>Purse</span><b id="drawLeft" style="font-size:15px">${round.draw.length}/${run.purse.length}</b></div>
        </div>
      </div>
      ${info.boss ? `<div class="boss-banner"><span class="bi">${info.boss.icon}</span><div><b>${esc(info.boss.name)}:</b> ${esc(info.boss.rule)}</div></div>` : ''}
      <div class="charm-row" id="charmRow">${charmRowHTML()}</div>
      <div class="scorebox panel">
        <div class="pat-name" id="patName"></div>
        <div class="cxm"><div class="box chips" id="chipsVal">0</div><div class="x">×</div><div class="box mult" id="multVal">0</div></div>
        <div class="hand-total" id="handTotal"></div>
      </div>
      <div class="log panel" id="log"></div>
      <div id="callArea"></div>
      <div class="tray" id="tray"></div>
      <div class="actions" id="actions"></div>
      <div class="subactions">
        <button class="btn ghost small" data-action="purse">👛 Purse</button>
        <button class="btn ghost small" data-action="patterns">📜 Patterns</button>
        <button class="btn ghost small" data-action="menu">☰ Menu</button>
      </div>
    </section>`);
    renderTray();
    updateHUD();
    refreshControls();
    logHint();
  }

  function logHint() {
    const log = $('#log'); if (!log) return;
    const p = phase();
    let msg;
    if (p === 'flip') msg = round.tray.every(s => !s.face)
      ? 'Tap FLIP to toss your coins. Feeling bold? Make a CALL first: guess all 5 faces for a big bonus (miss and your Mult is halved).'
      : 'New coins drawn. Tap FLIP to toss them.';
    else msg = 'Tap coins to select them. REFLIP re-tosses the selected coins (uses a Reflip). SCORE plays the selected coins, or all of them if none are selected.';
    log.innerHTML = `<div class="hint">${msg}</div>`;
  }

  function renderTray() {
    const tray = $('#tray'); if (!tray) return;
    tray.innerHTML = round.tray.map((s, i) => {
      const cls = [];
      if (!s.face) cls.push('unflipped');
      else if (s.hidden) cls.push('fog');
      if (s.selected) cls.push('selected');
      if (s.nudged) cls.push('nudged');
      return coinHTML(s.coin.type, s.face || 'H', cls.join(' '), i);
    }).join('');
    renderCallArea();
  }

  function renderCallArea() {
    const area = $('#callArea'); if (!area) return;
    if (!round.call) { area.innerHTML = ''; return; }
    const editable = phase() === 'flip' && round.tray.every(s => !s.face) && !busy;
    area.innerHTML = `<div class="call-bar"><span class="lbl">CALL</span>${round.call.map((f, i) =>
      `<div class="call-slot ${f} ${editable ? '' : 'locked'}" data-action="callslot" data-i="${i}">${faceGlyph(f)}</div>`).join('')}</div>`;
  }

  function updateHUD() {
    if (!round) return;
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    set('hudMoney', '$' + run.money);
    set('handsLeft', round.handsLeft);
    set('reflipsLeft', round.reflipsLeft);
    set('drawLeft', `${round.draw.length}/${run.purse.length}`);
    const bar = $('#progBar'); if (bar) bar.style.width = Math.min(100, round.score / round.target * 100) + '%';
  }

  function setScoreBox(name, lvl, chips, mult) {
    const pn = $('#patName'); if (!pn) return;
    pn.innerHTML = name ? `${esc(name)}${lvl ? `<span class="lvl">Lv.${lvl}</span>` : ''}` : '&nbsp;';
    $('#chipsVal').textContent = chips == null ? '–' : fmt(chips);
    $('#multVal').textContent = mult == null ? '–' : fmtMult(mult);
  }

  function refreshControls() {
    const act = $('#actions'); if (!act) return;
    const p = phase();
    const nSel = round.tray.filter(s => s.selected).length;
    if (p === 'flip') {
      const canCall = round.tray.every(s => !s.face) && round.tray.length === 5;
      act.innerHTML = `
        <button class="btn purple" data-action="call" ${!canCall || busy ? 'disabled' : ''}>${round.call ? '✖ Uncall' : '📣 Call'}<span class="sub">${canCall ? (round.call ? 'tap faces above' : 'guess all 5') : 'only on a fresh hand'}</span></button>
        <button class="btn primary" data-action="flip" ${busy ? 'disabled' : ''}>🪙 FLIP!</button>`;
      if (round.call) setScoreBox('Calling ' + round.call.map(faceGlyph).join(''), null, null, null);
      else setScoreBox('Ready to flip', null, null, null);
      $('#handTotal').innerHTML = '';
    } else {
      act.innerHTML = `
        <button class="btn blue" data-action="reflip" ${busy || !nSel || round.reflipsLeft <= 0 ? 'disabled' : ''}>🔄 Reflip${nSel ? ' ' + nSel : ''}<span class="sub">${round.reflipsLeft} left${!nSel && round.reflipsLeft ? ' · select coins' : ''}</span></button>
        <button class="btn primary" data-action="score" ${busy ? 'disabled' : ''}>⭐ SCORE<span class="sub">${nSel ? `${nSel} selected coin${nSel > 1 ? 's' : ''}` : 'all 5 coins'}</span></button>`;
      showPreview();
    }
    renderCallArea();
  }

  function showPreview() {
    if (busy) return;
    if (round.tray.some(s => s.hidden)) {
      setScoreBox('??? (hidden by The Fog)', null, null, null);
      $('#handTotal').innerHTML = '';
      return;
    }
    const pv = E.preview(run, round);
    if (!pv) return;
    setScoreBox(pv.name, pv.lvl, pv.chips, pv.mult);
    const ht = $('#handTotal');
    ht.className = 'hand-total';
    ht.innerHTML = round.call ? (pv.id === 'called' ? '<span style="color:var(--good)">Call matches! ✔</span>' : '<span style="color:var(--bad)">Call does not match yet</span>') : '';
  }

  /* ----- Round actions ----- */
  async function doFlip() {
    if (busy || phase() !== 'flip') return;
    busy = true; refreshControls();
    const els = $$('#tray .coin');
    const proms = [];
    let order = 0;
    round.tray.forEach((s, i) => {
      if (s.face) return;
      const r = E.flipFace(run, s.coin);
      s.face = r.face; s.nudged = r.nudged; s.hidden = round.boss === 'fog';
      const el = els[i];
      el.classList.remove('unflipped');
      proms.push(animateFlip(el, s.face, order * 90).then(() => {
        if (s.hidden) el.classList.add('fog');
        if (s.nudged) { el.classList.add('nudged'); floater(el, 'Nudged! ★', 'good'); }
        retrigger(el, 'pulse');
      }));
      order++;
    });
    await Promise.all(proms);
    busy = false;
    logHint();
    refreshControls();
  }

  async function doReflip() {
    if (busy || phase() !== 'play') return;
    const idxs = []; round.tray.forEach((s, i) => { if (s.selected) idxs.push(i); });
    if (!idxs.length || round.reflipsLeft <= 0) return;
    busy = true;
    round.reflipsLeft--;
    updateHUD();
    const els = $$('#tray .coin');
    const proms = idxs.map((i, k) => {
      const s = round.tray[i];
      s.selected = false;
      const r = E.flipFace(run, s.coin);
      s.face = r.face; s.nudged = r.nudged;
      const el = els[i];
      el.classList.remove('selected', 'nudged');
      return animateFlip(el, s.face, k * 80).then(() => {
        if (s.nudged) { el.classList.add('nudged'); floater(el, 'Nudged! ★', 'good'); }
        retrigger(el, 'pulse');
      });
    });
    refreshControls();
    await Promise.all(proms);
    busy = false;
    refreshControls();
  }

  async function doScore() {
    if (busy || phase() !== 'play') return;
    busy = true;
    const idxs = E.selectedIndices(round);
    refreshControls();
    const els = $$('#tray .coin');
    const log = $('#log');
    log.innerHTML = '';

    // Crosswind: one scored coin is reflipped by a gust first
    if (round.boss === 'crosswind') {
      const gi = idxs[Math.floor(Math.random() * idxs.length)];
      const s = round.tray[gi], el = els[gi];
      floater(el, '🌬️ Gust!', 'bad');
      retrigger(el, 'gust');
      await sleep(450);
      const r = E.flipFace(run, s.coin);
      s.face = r.face; s.nudged = r.nudged;
      await animateFlip(el, s.face, 0);
      if (!s.hidden) showPreviewDuringScore(idxs);
      addLog('Crosswind', `Gust reflipped coin ${gi + 1} → ${s.face === 'H' ? 'Heads' : 'Tails'}`, 'bad');
    }
    // Reveal hidden (Fog) coins
    const hiddenOnes = idxs.filter(i => round.tray[i].hidden);
    if (hiddenOnes.length) {
      hiddenOnes.forEach(i => { round.tray[i].hidden = false; els[i].classList.remove('fog'); retrigger(els[i], 'pulse'); });
      await sleep(400);
    }
    idxs.forEach(i => els[i].classList.add('scoring'));
    round.tray.forEach((s, i) => { if (idxs.indexOf(i) < 0) els[i].style.opacity = '.45'; });

    const res = E.scoreHand(run, round, idxs);
    const pat = PATTERN_BY_ID[res.pattern];
    const charmEls = $$('#charmRow .charm');
    const chipsEl = $('#chipsVal'), multEl = $('#multVal');
    const ht = $('#handTotal'); ht.innerHTML = ''; ht.className = 'hand-total';

    let prevChips = null, prevMult = null;
    const delay = 340;
    for (const st of res.steps) {
      let target = null, srcName = '';
      if (st.src.kind === 'pattern') { setScoreBox(pat.name, run.levels[res.pattern], null, null); target = $('#patName'); srcName = 'Pattern'; }
      else if (st.src.kind === 'coin') { target = els[st.src.idx]; srcName = `Coin ${st.src.idx + 1} (${COIN_TYPES[round.tray[st.src.idx].coin.type].name})`; if (target) retrigger(target, 'pulse'); }
      else if (st.src.kind === 'charm') {
        target = charmEls[st.src.idx]; const inst = run.charms[st.src.idx];
        srcName = CHARM_BY_ID[inst.id].name; if (target) retrigger(target, 'trig');
        if (st.src.coin != null && els[st.src.coin]) retrigger(els[st.src.coin], 'pulse');
      }
      else if (st.src.kind === 'boss') { target = $('.boss-banner') || $('#multVal'); srcName = round.info.name; }
      else if (st.src.kind === 'call') { target = $('#patName'); srcName = 'Call'; }
      if (st.src.kind !== 'pattern') floater(target, st.text, st.cls);
      if (st.chips !== prevChips) { chipsEl.textContent = fmt(st.chips); retrigger(chipsEl, 'bump'); }
      if (st.mult !== prevMult) { multEl.textContent = fmtMult(st.mult); retrigger(multEl, 'bump'); }
      prevChips = st.chips; prevMult = st.mult;
      if (st.money) $('#hudMoney').textContent = '$' + Math.max(0, run.money + st.money);
      addLog(srcName, st.text, st.cls);
      await sleep(st.src.kind === 'pattern' ? 520 : delay);
    }
    chipsEl.textContent = fmt(res.chips); multEl.textContent = fmtMult(res.mult);
    await sleep(200);
    ht.innerHTML = `${fmt(res.chips)} × ${fmtMult(res.mult)} = <b id="htNum">0</b>`;
    if (res.total >= round.target * 0.5 || res.total >= 10000) ht.classList.add('big');
    await countUp($('#htNum'), 0, res.total, 700);
    addLog('Hand total', `${fmt(res.chips)} × ${fmtMult(res.mult)} = ${fmt(res.total)}`, 'total');

    const oldScore = round.score;
    const out = E.commitHand(run, round, res);
    await countUp($('#roundScore'), oldScore, round.score, 650);
    updateHUD();
    if (res.money) floater($('#hudMoney'), res.money > 0 ? `+$${res.money}` : `-$${-res.money}`, 'money');

    if (res.total > records.bestHand) { records.bestHand = res.total; save(LS_REC, records); }

    if (out.shattered.length) {
      out.shattered.forEach(i => { els[i].classList.add('shatter'); floater(els[i], 'Shattered!', 'bad'); });
      toast(`💥 ${out.shattered.length > 1 ? out.shattered.length + ' Cursed coins' : 'A Cursed coin'} shattered!`);
      await sleep(700);
    }
    await sleep(350);
    // refresh charm badges (scaling)
    $('#charmRow').innerHTML = charmRowHTML();

    if (out.won) {
      busy = false;
      await sleep(250);
      toast('🎉 Blind beaten!', 1400);
      await sleep(600);
      lastCash = E.cashOut(run, round);
      renderCashout();
      return;
    }
    if (out.lost) {
      busy = false;
      await sleep(400);
      renderGameOver();
      return;
    }
    busy = false;
    renderTray();
    refreshControls();
    updateHUD();
    if (phase() === 'flip') logHintKeepLog();
  }

  function showPreviewDuringScore(idxs) {
    const slots = idxs.map(i => round.tray[i]);
    const ev = E.evaluate(slots, idxs.length === 5 ? round.call : null);
    const b = E.patternBase(run, ev.id);
    setScoreBox(b.name, b.lvl, b.chips, b.mult);
  }

  function logHintKeepLog() {
    const log = $('#log'); if (!log) return;
    const d = document.createElement('div');
    d.className = 'hint';
    d.textContent = round.tray.every(s => !s.face) ? 'Fresh hand: Call it, or just FLIP!' : 'Unscored coins stay put. Tap FLIP to toss the new ones.';
    log.appendChild(d); log.scrollTop = log.scrollHeight;
  }

  function addLog(src, text, cls) {
    const log = $('#log'); if (!log) return;
    const d = document.createElement('div');
    d.className = 'ln ' + (cls || '');
    d.innerHTML = `<span class="src">${esc(src)}</span><span class="txt">${esc(text)}</span>`;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
  }

  function toggleCoin(i) {
    if (busy || phase() !== 'play') return;
    const s = round.tray[i]; if (!s) return;
    s.selected = !s.selected;
    const el = $$('#tray .coin')[i];
    if (el) el.classList.toggle('selected', s.selected);
    refreshControls();
  }

  function toggleCall() {
    if (busy || phase() !== 'flip' || !round.tray.every(s => !s.face)) return;
    round.call = round.call ? null : ['H', 'H', 'H', 'H', 'H'];
    if (round.call) {
      const log = $('#log');
      log.innerHTML = `<div class="hint">Tap the faces in the CALL bar to set your guess (★ = Heads, ☾ = Tails). If the 5 scored coins match it exactly, you score a Called Sequence, the best pattern in the game. Missing halves your Mult, so use your Reflips to make it come true!</div>`;
    } else logHint();
    refreshControls();
  }
  function toggleCallSlot(i) {
    if (!round || !round.call || busy || !round.tray.every(s => !s.face)) return;
    round.call[i] = round.call[i] === 'H' ? 'T' : 'H';
    refreshControls();
  }

  /* ----- Cash out ----- */
  function renderCashout() {
    const c = lastCash;
    setScreen(`<section class="screen cash-screen">
      <div class="big-title win">Blind Beaten!</div>
      <p class="center muted">${esc(round.info.name)}: scored <b style="color:#fff">${fmt(round.score)}</b> / ${fmt(round.target)} in ${round.handsPlayed} hand${round.handsPlayed > 1 ? 's' : ''}</p>
      <div class="cash-lines">${c.lines.map((l, i) => `<div class="cash-line" style="animation-delay:${i * 0.12}s"><span>${esc(l.label)}</span><b>+$${l.amount}</b></div>`).join('')}</div>
      <div class="cash-total">+$<span id="cashNum">0</span></div>
      <p class="center">Money now: <span class="money">$${run.money}</span></p>
      <button class="btn green big wide" data-action="tocashnext">Cash Out ▶</button>
    </section>`);
    countUp($('#cashNum'), 0, c.total, 700);
  }

  function afterCashout() {
    const v = E.advance(run);
    round = null;
    records.bestAnte = Math.max(records.bestAnte, run.ante);
    if (v === 'victory') records.wins++;
    save(LS_REC, records);
    if (v === 'victory') { renderVictory(); return; }
    openShop();
  }

  /* ----- Shop ----- */
  function openShop() {
    shop = E.newShop(run);
    renderShop();
  }

  function offerHTML(item, row, i) {
    if (!item) return '';
    const price = E.priceOf(run, item.base);
    const afford = run.money >= price;
    let icon = '', name = '', sub = '', desc = '', cls = '';
    if (item.kind === 'charm') {
      const d = CHARM_BY_ID[item.id];
      icon = d.icon; name = d.name; sub = `<span class="or ${d.rarity}">${d.rarity} charm</span>`; desc = d.desc(null, run); cls = 'r-' + d.rarity;
    } else if (item.kind === 'addcoin') {
      icon = `<div class="mini-coin">${coinHTML(item.type, 'H', '', null, false)}</div>`;
      name = `${COIN_TYPES[item.type].name} Coin`; sub = '<span class="or common">Lucky Coin</span>';
      desc = 'Add to your purse. ' + COIN_TYPES[item.type].desc;
    } else if (item.kind === 'convert') {
      icon = `<div class="mini-coin">${coinHTML(item.type, 'T', '', null, false)}</div>`;
      name = `Alchemy: ${COIN_TYPES[item.type].name}`; sub = '<span class="or uncommon">Transmute</span>';
      desc = `Turn up to ${item.count} coins in your purse into ${COIN_TYPES[item.type].name} coins. (${COIN_TYPES[item.type].desc})`;
    } else if (item.kind === 'melt') {
      icon = '🫕'; name = 'Melt Down'; sub = '<span class="or uncommon">Service</span>';
      desc = `Remove up to ${item.count} coins from your purse so your best coins show up more often. (Minimum 5 coins.)`;
    } else if (item.kind === 'mint') {
      const p = PATTERN_BY_ID[item.pattern]; const lv = run.levels[item.pattern];
      const up = E.hasVoucher(run, 'press') ? 2 : 1;
      icon = '🏛️'; name = `Stamp: ${p.name}`; sub = `<span class="or rare" style="color:#c9a6ff">Mint · Lv.${lv} → ${lv + up}</span>`; cls = 'k-mint';
      desc = `+${p.lc * up} Chips and +${p.lm * up} Mult for ${p.name}. ${p.desc}`;
    } else if (item.kind === 'voucher') {
      const v = VOUCHER_BY_ID[item.id];
      icon = v.icon; name = v.name; sub = '<span class="or" style="color:var(--gold)">Upgrade · permanent</span>'; desc = v.desc; cls = 'k-voucher';
    }
    const full = item.kind === 'charm' && run.charms.length >= run.charmSlots;
    return `<div class="offer ${cls} ${item.sold ? 'sold' : ''}">
      <div class="oh"><div class="oi">${icon}</div><div><div class="on">${esc(name)}</div>${sub}</div></div>
      <div class="od">${esc(desc)}</div>
      <button class="btn ${afford && !full ? 'gold' : 'ghost'} small" data-action="buy" data-row="${row}" data-i="${i}" ${item.sold ? 'disabled' : ''}>${full ? 'Slots full' : 'Buy'} $${price}</button>
    </div>`;
  }

  function renderShop() {
    const rc = E.rerollCost(run, shop);
    const nb = E.blindInfo(run, run.ante, run.blindIdx);
    setScreen(`<section class="screen shop-screen">
      <div class="screen-head"><h2>🛒 The Shop</h2><span class="money" style="font-size:28px">$${run.money}</span></div>
      ${run.taxNext ? '<div class="boss-banner"><span class="bi">🧾</span><div><b>The Taxman:</b> all prices are +$1 in this shop.</div></div>' : ''}
      <div class="shop-sec"><h3><span>Charms</span><span>${run.charms.length}/${run.charmSlots} slots</span></h3><div class="offers">${shop.charms.map((it, i) => offerHTML(it, 'charms', i)).join('')}</div></div>
      <div class="shop-sec"><h3><span>Lucky Coins</span><span>purse: ${run.purse.length}</span></h3><div class="offers">${shop.coins.map((it, i) => offerHTML(it, 'coins', i)).join('')}</div></div>
      <div class="shop-sec"><h3><span>The Mint</span><span>level up patterns</span></h3><div class="offers">${shop.mint.map((it, i) => offerHTML(it, 'mint', i)).join('')}</div></div>
      ${shop.voucher ? `<div class="shop-sec"><h3><span>Upgrade</span><span>one per Ante</span></h3><div class="offers" style="grid-template-columns:1fr">${offerHTML(shop.voucher, 'voucher', 0)}</div></div>` : ''}
      <div class="panel">
        <div class="slots-label"><span>YOUR CHARMS · tap to sell or reorder</span><span>${run.charms.length}/${run.charmSlots}</span></div>
        <div class="charm-row">${charmRowHTML()}</div>
      </div>
      <div class="subactions">
        <button class="btn ghost small" data-action="purse">👛 Purse</button>
        <button class="btn ghost small" data-action="patterns">📜 Patterns</button>
        <button class="btn ghost small" data-action="menu">☰ Menu</button>
      </div>
      <div class="shop-foot">
        <button class="btn blue" data-action="reroll" ${run.money < rc ? 'disabled' : ''}>🔁 Reroll $${rc}</button>
        <button class="btn primary" data-action="nextblind">Next: ${esc(nb.name)} ▶</button>
      </div>
    </section>`);
  }

  function shopItem(row, i) { return row === 'voucher' ? shop.voucher : shop[row][i]; }

  function doBuy(row, i) {
    const item = shopItem(row, i);
    if (!item || item.sold) return;
    const price = E.priceOf(run, item.base);
    if (run.money < price) { toast('Not enough money'); return; }
    if (item.kind === 'convert' || item.kind === 'melt') { openPursePicker(item); return; }
    const err = E.buy(run, item);
    if (err) { toast(err); return; }
    if (item.kind === 'charm') toast(`${CHARM_BY_ID[item.id].icon} ${CHARM_BY_ID[item.id].name} joins your charms!`);
    else if (item.kind === 'addcoin') toast(`🪙 ${COIN_TYPES[item.type].name} coin added to your purse`);
    else if (item.kind === 'mint') toast(`🏛️ ${PATTERN_BY_ID[item.pattern].name} is now Lv.${run.levels[item.pattern]}`);
    else if (item.kind === 'voucher') toast(`${VOUCHER_BY_ID[item.id].icon} ${VOUCHER_BY_ID[item.id].name} unlocked!`);
    const y = app.firstElementChild.scrollTop;
    renderShop();
    app.firstElementChild.scrollTop = y;
  }

  /* ----- Game over / Victory ----- */
  function statsHTML() {
    const st = run.stats;
    let fav = '–', favN = 0;
    Object.keys(st.patternCounts).forEach(k => { if (st.patternCounts[k] > favN) { favN = st.patternCounts[k]; fav = PATTERN_BY_ID[k].name; } });
    return `<div class="stat-grid">
      <div class="st"><span>Ante reached</span><b>${run.ante}</b></div>
      <div class="st"><span>Blinds beaten</span><b>${st.roundsWon}</b></div>
      <div class="st"><span>Best hand</span><b>${fmt(st.bestHand)}</b>${st.bestPattern ? `<div class="muted" style="font-size:11px">${PATTERN_BY_ID[st.bestPattern].name}</div>` : ''}</div>
      <div class="st"><span>Hands played</span><b>${st.handsPlayed}</b></div>
      <div class="st"><span>Favourite pattern</span><b style="font-size:14px">${fav}</b></div>
      <div class="st"><span>Coins flipped</span><b>${st.coinsFlipped}</b></div>
      <div class="st"><span>Calls hit</span><b>${st.callsHit}</b></div>
      <div class="st"><span>Money earned</span><b class="money">$${st.moneyEarned}</b></div>
    </div>
    ${run.charms.length ? `<div class="panel"><div class="slots-label"><span>FINAL CHARMS</span></div><div class="charm-row" style="justify-content:center">${run.charms.map((c, i) => charmHTML(c, i)).join('')}</div></div>` : ''}`;
  }

  function finishRunRecords() {
    const prevBest = records.bestAnte;
    records.runs++;
    records.bestAnte = Math.max(records.bestAnte, run.ante);
    records.bestHand = Math.max(records.bestHand, run.stats.bestHand);
    save(LS_REC, records);
    return run.ante > prevBest;
  }

  function renderGameOver() {
    const newBest = finishRunRecords();
    const lostTo = round ? round.info : E.blindInfo(run, run.ante, run.blindIdx);
    const sc = round ? round.score : 0;
    setScreen(`<section class="screen result-screen">
      <div class="spacer"></div>
      <div class="big-title lose">BUSTED!</div>
      <p class="muted">${esc(lostTo.name)} (Ante ${run.ante}) needed <b style="color:#fff">${fmt(lostTo.target)}</b>, you scored <b style="color:#fff">${fmt(sc)}</b>.</p>
      ${newBest ? '<div class="newbest">★ New best Ante! ★</div>' : ''}
      ${statsHTML()}
      <div class="records">
        <div class="rec"><b>${records.bestAnte}</b><span>Best Ante</span></div>
        <div class="rec"><b>${fmt(records.bestHand)}</b><span>Best Hand</span></div>
        <div class="rec"><b>${records.wins}</b><span>Wins</span></div>
      </div>
      <button class="btn primary big wide" data-action="newrun">▶ New Run</button>
      <button class="btn ghost wide" data-action="title">Title Screen</button>
      <div class="spacer"></div>
    </section>`);
    round = null;
  }

  function renderVictory() {
    confetti();
    setScreen(`<section class="screen result-screen">
      <div class="spacer"></div>
      <div class="title-coins">${coinHTML('golden', 'H', 'spinY', null, false)}${coinHTML('golden', 'T', 'spinY', null, false)}</div>
      <div class="big-title win">YOU BEAT THE HOUSE!</div>
      <p class="muted">All 8 Antes cleared. The casino is speechless.</p>
      ${statsHTML()}
      <button class="btn gold big wide" data-action="endless">∞ Continue in Endless Mode</button>
      <button class="btn ghost wide" data-action="endrun">End Run &amp; New Game</button>
      <div class="spacer"></div>
    </section>`);
  }

  function confetti() {
    const colors = ['#ffc93c', '#ff4a3d', '#2f8fff', '#46d37a', '#ff5fd2', '#fff'];
    for (let i = 0; i < 70; i++) {
      const c = document.createElement('div');
      c.className = 'confetti';
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = (2 + Math.random() * 2.5) + 's';
      c.style.animationDelay = (Math.random() * 1.2) + 's';
      c.style.borderRadius = Math.random() < 0.5 ? '50%' : '2px';
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 6000);
    }
  }

  /* ---------------- Modals ---------------- */
  function openModal(html) { modalCard.innerHTML = html; modal.classList.remove('hidden'); modalCard.scrollTop = 0; }
  function closeModal() { modal.classList.add('hidden'); modalCard.innerHTML = ''; pickerState = null; }

  function showHowTo() {
    settings.seenHelp = true; save(LS_SET, settings);
    openModal(`<h2>How to Play</h2>
      <p><b>Goal:</b> beat 8 Antes. Each Ante has a <b>Small Blind</b>, a <b>Big Blind</b> and a <b>Boss Blind</b>. Reach each Blind's target score before you run out of <b>Hands</b>.</p>
      <h3>A hand</h3>
      <ol class="howto-steps">
        <li>Five coins from your purse are drawn. Optionally tap <span class="kbd">📣 Call</span> to guess all 5 faces in advance.</li>
        <li>Tap <span class="kbd">🪙 FLIP!</span> to toss them.</li>
        <li>Tap coins to select them, then <span class="kbd">🔄 Reflip</span> to re-toss just those. Reflips are shared across the whole round.</li>
        <li>Tap <span class="kbd">⭐ SCORE</span> to score the selected coins (or all of them). The pattern is read left to right.</li>
      </ol>
      <h3>Scoring</h3>
      <p>Score = <span class="chips-t">Chips</span> × <span class="mult-t">Mult</span>. The pattern sets the base, each scored coin adds Chips, then your Charms trigger <b>left to right</b>. Order matters for ×Mult Charms!</p>
      <h3>Patterns (best first)</h3>
      <table class="pt"><tr><th>Pattern</th><th>Example</th><th class="n">Base</th></tr>
        ${PATTERNS.map(p => `<tr><td><b>${p.name}</b></td><td class="muted">${patternExample(p.id)}</td><td class="n"><span class="chips-t">${p.chips}</span> × <span class="mult-t">${p.mult}</span></td></tr>`).join('')}
      </table>
      <p class="muted" style="font-size:12px">Runs count only coins <i>next to each other</i>. Scoring fewer than 5 coins can still make a Four, Three or Pair, but Full Sun, Full Moon, Alternating, Full House and Called Sequence need all 5.</p>
      <h3>Calls</h3>
      <p>Before a fresh hand is flipped you may Call a 5-coin sequence. Score exactly that sequence for a <b>Called Sequence</b>. Miss and your Mult is halved.</p>
      <h3>Money &amp; Shop</h3>
      <p>Beating a Blind pays its reward + $1 per unused Hand + interest ($1 per $5 held, up to $5). In the Shop buy <b>Charms</b> (5 slots), <b>Lucky Coins</b> (add to or transmute your purse), <b>Mint Stamps</b> (level up a pattern) and one permanent <b>Upgrade</b> per Ante.</p>
      <h3>Lucky Coins</h3>
      <div class="coin-legend">${Object.keys(COIN_TYPES).map(t => `<div class="cl">${coinHTML(t, 'H', '', null, false)}<div><b>${COIN_TYPES[t].name}:</b> ${COIN_TYPES[t].desc}</div></div>`).join('')}</div>
      <h3>Boss Blinds</h3>
      <ul>${BOSSES.map(b => `<li>${b.icon} <b>${b.name}:</b> ${b.rule}</li>`).join('')}</ul>
      <p class="muted" style="font-size:12px">Keyboard: 1–5 select coins · F flip · R reflip · S/Enter score · C call.</p>
      <div class="modal-actions"><button class="btn primary" data-action="close">Got it!</button></div>`);
  }
  function patternExample(id) {
    return { called: 'your guess', sun: '★★★★★', moon: '☾☾☾☾☾', alt: '★☾★☾★', four: '★★★★☾', house: '★★★☾☾', three: '☾★★★☾', twopair: '★★☾☾★', pair: '★☾☾★☾', high: '★☾ (few coins)' }[id];
  }

  function showPatterns() {
    openModal(`<h2>📜 Pattern Levels</h2>
      <table class="pt"><tr><th>Pattern</th><th>Lv</th><th class="n">Chips × Mult</th><th class="n">Played</th></tr>
      ${PATTERNS.map(p => { const b = E.patternBase(run, p.id); return `<tr><td><b>${p.name}</b><div class="muted" style="font-size:11px">${patternExample(p.id)}</div></td><td>${b.lvl}</td><td class="n"><span class="chips-t">${b.chips}</span> × <span class="mult-t">${b.mult}</span></td><td class="n">${run.stats.patternCounts[p.id] || 0}</td></tr>`; }).join('')}
      </table>
      <p class="muted" style="font-size:12px">Buy Mint Stamps in the Shop to level patterns up.</p>
      <div class="modal-actions"><button class="btn primary" data-action="close">Close</button></div>`);
  }

  function purseCounts() {
    const counts = {};
    run.purse.forEach(c => { counts[c.type] = (counts[c.type] || 0) + 1; });
    return counts;
  }
  function showPurse() {
    const counts = purseCounts();
    const sorted = run.purse.slice().sort((a, b) => a.type.localeCompare(b.type));
    openModal(`<h2>👛 Your Purse (${run.purse.length} coins)</h2>
      ${round ? `<p class="muted">${round.draw.length} left to draw this round. Scored coins return when the purse runs dry.</p>` : '<p class="muted">Each hand draws coins from your purse. Fewer, better coins means your best coins show up more.</p>'}
      <div class="purse-grid">${sorted.map(c => coinHTML(c.type, 'H', '', null, true)).join('')}</div>
      <h3>Coin types</h3>
      <div class="coin-legend">${Object.keys(COIN_TYPES).map(t => `<div class="cl">${coinHTML(t, 'H', '', null, false)}<div><b>${COIN_TYPES[t].name}${counts[t] ? ` ×${counts[t]}` : ''}:</b> ${COIN_TYPES[t].desc}</div></div>`).join('')}</div>
      <div class="modal-actions"><button class="btn primary" data-action="close">Close</button></div>`);
  }

  let pickerState = null;
  function openPursePicker(item) {
    pickerState = { item, picked: [] };
    renderPicker();
  }
  function renderPicker() {
    const { item, picked } = pickerState;
    const price = E.priceOf(run, item.base);
    const sorted = run.purse.slice().sort((a, b) => a.type.localeCompare(b.type));
    const verb = item.kind === 'convert' ? `Transmute to ${COIN_TYPES[item.type].name}` : 'Melt';
    const maxPick = item.kind === 'melt' ? Math.min(item.count, run.purse.length - 5) : item.count;
    openModal(`<h2>${item.kind === 'convert' ? '⚗️ Alchemy' : '🫕 Melt Down'}</h2>
      <p>${item.kind === 'convert' ? `Choose up to ${item.count} coins to turn into <b>${COIN_TYPES[item.type].name}</b> coins.` : (maxPick > 0 ? `Choose up to ${maxPick} coins to remove from your purse.` : 'Your purse is already at the minimum of 5 coins.')}</p>
      <div class="purse-grid">${sorted.map(c => `<div data-action="pick" data-uid="${c.uid}">${coinHTML(c.type, 'H', picked.indexOf(c.uid) >= 0 ? 'picked' : '', null, true)}</div>`).join('')}</div>
      <div class="modal-actions">
        <button class="btn ghost" data-action="close">Cancel</button>
        <button class="btn gold" data-action="pickconfirm" ${picked.length && run.money >= price ? '' : 'disabled'}>${verb} ($${price})</button>
      </div>`);
    pickerState.max = maxPick;
  }
  function pickToggle(uid) {
    if (!pickerState) return;
    const p = pickerState.picked; const k = p.indexOf(uid);
    if (k >= 0) p.splice(k, 1);
    else if (p.length < pickerState.max) p.push(uid);
    else if (pickerState.max > 0) { p.shift(); p.push(uid); }
    const y = modalCard.scrollTop; renderPicker(); modalCard.scrollTop = y;
  }
  function pickConfirm() {
    if (!pickerState) return;
    const { item, picked } = pickerState;
    const err = E.buyWithCoins(run, item, picked);
    if (err) { toast(err); return; }
    toast(item.kind === 'convert' ? `⚗️ ${picked.length} coin${picked.length > 1 ? 's' : ''} transmuted!` : `🫕 ${picked.length} coin${picked.length > 1 ? 's' : ''} melted`);
    closeModal();
    renderShop();
  }

  function showCharm(slot) {
    const inst = run.charms[slot]; if (!inst) return;
    const def = CHARM_BY_ID[inst.id];
    const canEdit = !busy;
    let mirrorNote = '';
    if (def.mirror) {
      const r = E.resolveCharm(run, slot);
      mirrorNote = `<p class="muted">${r ? `Currently copying <b>${r.def.name}</b>.` : 'Nothing to copy right now: place a Charm to its right.'}</p>`;
    }
    openModal(`<div class="charm-detail">${charmHTML(inst, slot)}<div>
        <h2 style="margin:0">${esc(def.name)}</h2>
        <span class="tag" style="color:var(--${def.rarity})">${def.rarity.toUpperCase()}</span></div></div>
      <p style="font-size:16px">${esc(charmDesc(inst))}</p>${mirrorNote}
      <p class="muted" style="font-size:12px">Charms trigger from left to right. Put +Mult Charms before ×Mult Charms.</p>
      <div class="modal-actions">
        <button class="btn ghost small" data-action="charmmove" data-slot="${slot}" data-dir="-1" ${slot === 0 || !canEdit ? 'disabled' : ''}>◀ Move left</button>
        <button class="btn ghost small" data-action="charmmove" data-slot="${slot}" data-dir="1" ${slot >= run.charms.length - 1 || !canEdit ? 'disabled' : ''}>Move right ▶</button>
      </div>
      <div class="modal-actions">
        <button class="btn red" data-action="charmsell" data-slot="${slot}" ${!canEdit ? 'disabled' : ''}>Sell for $${E.sellValue(inst)}</button>
        <button class="btn primary" data-action="close">Close</button>
      </div>`);
  }
  function rerenderAfterCharmChange() {
    if (round && $('#charmRow')) { $('#charmRow').innerHTML = charmRowHTML(); updateHUD(); if (phase() === 'play') showPreview(); }
    else if (shop && $('.shop-screen')) { const y = app.firstElementChild.scrollTop; renderShop(); app.firstElementChild.scrollTop = y; }
    else if ($('.map-screen')) renderMap();
  }
  function moveCharm(slot, dir) {
    const j = slot + dir;
    if (j < 0 || j >= run.charms.length) return;
    const a = run.charms; [a[slot], a[j]] = [a[j], a[slot]];
    rerenderAfterCharmChange();
    showCharm(j);
  }
  function sellCharm(slot) {
    const inst = run.charms[slot]; if (!inst) return;
    const def = CHARM_BY_ID[inst.id];
    const v = E.sellValue(inst);
    E.sellCharm(run, slot);
    // passive extras vanish immediately if sold mid-round
    if (round) {
      if (def.hands) { round.handsLeft = Math.max(1, round.handsLeft - def.hands); }
      if (def.reflips) { round.reflipsLeft = Math.max(0, round.reflipsLeft - def.reflips); }
    }
    closeModal();
    toast(`Sold ${def.name} for $${v}`);
    rerenderAfterCharmChange();
    if (round) refreshControls();
  }

  function showMenu() {
    const sp = settings.speed;
    openModal(`<h2>☰ Menu</h2>
      <h3>Animation speed</h3>
      <div class="modal-actions" style="margin-top:4px">
        ${[1, 1.75, 3].map((s, i) => `<button class="btn ${sp === s ? 'gold' : 'ghost'} small" data-action="speed" data-v="${s}">${['Normal', 'Fast', 'Turbo'][i]}</button>`).join('')}
      </div>
      <div class="modal-actions">
        <button class="btn blue" data-action="howto">How to Play</button>
      </div>
      ${run ? `<div class="modal-actions"><button class="btn red" data-action="abandon">Abandon Run</button></div>` : ''}
      <div class="modal-actions"><button class="btn primary" data-action="close">Resume</button></div>`);
  }
  function confirmAbandon() {
    openModal(`<h2>Abandon this run?</h2><p>Your progress in this run will be lost. Records are kept.</p>
      <div class="modal-actions"><button class="btn ghost" data-action="close">Keep playing</button><button class="btn red" data-action="abandonyes">Abandon</button></div>`);
  }

  /* ---------------- Flow ---------------- */
  function newRun() {
    run = E.newRun();
    round = null; shop = null; busy = false;
    renderMap();
    if (!settings.seenHelp) showHowTo();
  }
  function playBlind() {
    round = E.startRound(run);
    renderRound();
    if (round.boss) toast(`${round.info.boss.icon} ${round.info.boss.name}: ${round.info.boss.rule}`, 3200);
  }

  /* ---------------- Events ---------------- */
  function handleAction(action, el, ev) {
    switch (action) {
      case 'newrun': closeModal(); newRun(); break;
      case 'howto': showHowTo(); break;
      case 'title': closeModal(); renderTitle(); break;
      case 'play': playBlind(); break;
      case 'flip': doFlip(); break;
      case 'reflip': doReflip(); break;
      case 'score': doScore(); break;
      case 'call': toggleCall(); break;
      case 'callslot': toggleCallSlot(+el.dataset.i); break;
      case 'purse': showPurse(); break;
      case 'patterns': showPatterns(); break;
      case 'menu': showMenu(); break;
      case 'close': closeModal(); break;
      case 'speed': settings.speed = +el.dataset.v; save(LS_SET, settings); showMenu(); break;
      case 'abandon': confirmAbandon(); break;
      case 'abandonyes': closeModal(); if (run) finishRunRecords(); renderTitle(); break;
      case 'charm': if (el.dataset.slot != null && !el.closest('.modal')) showCharm(+el.dataset.slot); break;
      case 'charmmove': moveCharm(+el.dataset.slot, +el.dataset.dir); break;
      case 'charmsell': sellCharm(+el.dataset.slot); break;
      case 'tocashnext': afterCashout(); break;
      case 'buy': doBuy(el.dataset.row, +el.dataset.i); break;
      case 'reroll': if (E.reroll(run, shop)) { renderShop(); } else toast('Not enough money'); break;
      case 'nextblind': E.leaveShop(run); shop = null; renderMap(); break;
      case 'pick': pickToggle(+el.dataset.uid); break;
      case 'pickconfirm': pickConfirm(); break;
      case 'endless': run.endless = true; openShop(); break;
      case 'endrun': finishRunRecords(); renderTitle(); break;
    }
  }

  document.addEventListener('click', (ev) => {
    const coinEl = ev.target.closest('#tray .coin');
    if (coinEl && !ev.target.closest('.modal')) { toggleCoin(+coinEl.dataset.i); return; }
    const el = ev.target.closest('[data-action]');
    if (el) {
      if (el.disabled) return;
      handleAction(el.dataset.action, el, ev);
      return;
    }
    if (ev.target === modal) closeModal();
  });

  document.addEventListener('keydown', (ev) => {
    if (!modal.classList.contains('hidden')) { if (ev.key === 'Escape') closeModal(); return; }
    if (!round || !$('#tray')) return;
    const k = ev.key.toLowerCase();
    if (k >= '1' && k <= '5') toggleCoin(+k - 1);
    else if (k === 'f' || (k === ' ' && phase() === 'flip')) { ev.preventDefault(); doFlip(); }
    else if (k === 'r') doReflip();
    else if (k === 's' || k === 'enter') { ev.preventDefault(); doScore(); }
    else if (k === 'c') toggleCall();
  });

  // Block pinch / double-tap zoom on iOS Safari.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

  /* ---------------- Boot ---------------- */
  (function probeImage() {
    const img = new Image();
    img.onerror = () => document.body.classList.add('noimg');
    img.src = D.COIN_IMG;
  })();
  renderTitle();
})();
