/* Flip Frenzy — pure game logic (no DOM). Works in the browser and in node for simulations. */
(function (root) {
  'use strict';
  const D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.FF_DATA;
  const { PATTERNS, PATTERN_BY_ID, COIN_TYPES, CHARMS, CHARM_BY_ID, RARITY_WEIGHT, BOSSES, BOSS_BY_ID,
    VOUCHERS, VOUCHER_BY_ID, ANTE_BASE, BLINDS } = D;

  let uidCounter = 1;
  const uid = () => uidCounter++;
  const rnd = (n) => Math.floor(Math.random() * n);
  const pick = (arr) => arr[rnd(arr.length)];
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function weightedPick(items, wfn) {
    const total = items.reduce((s, it) => s + wfn(it), 0);
    let r = Math.random() * total;
    for (const it of items) { r -= wfn(it); if (r <= 0) return it; }
    return items[items.length - 1];
  }
  const round2 = (x) => Math.round(x * 100) / 100;

  /* ---------------- Run setup ---------------- */
  function newRun() {
    const purse = [];
    for (let i = 0; i < 8; i++) purse.push(makeCoin('plain'));
    const levels = {};
    PATTERNS.forEach(p => { levels[p.id] = 1; });
    const run = {
      ante: 1, blindIdx: 0, money: 4,
      baseHands: 4, baseReflips: 3, charmSlots: 5,
      charms: [], purse, levels, vouchers: [],
      bosses: {}, bossPool: [],
      endless: false, won: false, taxNext: false,
      stats: { handsPlayed: 0, bestHand: 0, roundsWon: 0, moneyEarned: 0, coinsFlipped: 0, callsHit: 0,
        patternCounts: {}, bestPattern: null, highestRound: 0 },
    };
    return run;
  }
  function makeCoin(type) { return { uid: uid(), type }; }
  function makeCharm(id) {
    const def = CHARM_BY_ID[id];
    return { uid: uid(), id, state: def.init ? def.init() : {} };
  }

  function bossFor(run, ante) {
    if (!run.bosses[ante]) {
      if (!run.bossPool.length) {
        run.bossPool = shuffle(BOSSES.map(b => b.id));
        // keep the very first boss gentle-ish
        if (ante === 1) run.bossPool = run.bossPool.filter(b => b !== 'wall').concat(['wall']);
      }
      run.bosses[ante] = run.bossPool.shift();
    }
    return BOSS_BY_ID[run.bosses[ante]];
  }

  function anteBase(ante) {
    if (ante <= 8) return ANTE_BASE[ante - 1];
    return Math.round(ANTE_BASE[7] * Math.pow(2.1, ante - 8) / 100) * 100;
  }

  function blindInfo(run, ante, idx) {
    const b = BLINDS[idx];
    const boss = idx === 2 ? bossFor(run, ante) : null;
    let mult = b.mult;
    if (boss && boss.id === 'wall') mult = 3;
    return { idx, name: boss ? boss.name : b.name, kind: b.name, target: Math.round(anteBase(ante) * mult), reward: b.reward + (ante > 8 ? 2 : 0), boss };
  }

  /* ---------------- Charm resolution (Mirror) ---------------- */
  function resolveCharm(run, i, depth) {
    depth = depth || 0;
    const inst = run.charms[i];
    if (!inst || depth > run.charms.length) return null;
    const def = CHARM_BY_ID[inst.id];
    if (def.mirror) {
      const r = resolveCharm(run, i + 1, depth + 1);
      return r ? { def: r.def, inst: r.inst, copied: true, slot: i } : null;
    }
    return { def, inst, copied: false, slot: i };
  }
  function activeCharms(run) {
    const out = [];
    for (let i = 0; i < run.charms.length; i++) { const r = resolveCharm(run, i); if (r) out.push(r); }
    return out;
  }
  const hasVoucher = (run, id) => run.vouchers.indexOf(id) >= 0;

  /* ---------------- Rounds ---------------- */
  function startRound(run) {
    const info = blindInfo(run, run.ante, run.blindIdx);
    let hands = run.baseHands + (hasVoucher(run, 'steady') ? 1 : 0);
    let reflips = run.baseReflips + (hasVoucher(run, 'pockets') ? 1 : 0);
    activeCharms(run).forEach(r => { hands += r.def.hands || 0; reflips += r.def.reflips || 0; });
    const boss = info.boss ? info.boss.id : null;
    if (boss === 'shaky') hands = Math.max(1, hands - 1);
    if (boss === 'butter') reflips = Math.min(reflips, 1);
    const round = {
      info, boss, target: info.target, score: 0,
      hands, handsLeft: hands, reflips, reflipsLeft: reflips,
      draw: shuffle(run.purse.slice()), used: [], tray: [], call: null,
      handsPlayed: 0, moneyLost: 0, bestHand: 0,
    };
    drawToTray(run, round);
    return round;
  }

  function drawToTray(run, round) {
    while (round.tray.length < 5) {
      if (!round.draw.length) {
        const inTray = new Set(round.tray.map(t => t.coin.uid));
        round.draw = shuffle(run.purse.filter(c => !inTray.has(c.uid)));
        round.used = [];
        if (!round.draw.length) break;
      }
      round.tray.push({ coin: round.draw.pop(), face: null, selected: false, hidden: false });
    }
  }

  /** Flip one coin; returns {face, nudged}. */
  function flipFace(run, coin) {
    const pH = COIN_TYPES[coin.type].pH;
    let face = Math.random() < pH ? 'H' : 'T';
    let nudged = false;
    if (face === 'T') {
      for (const r of activeCharms(run)) {
        if (r.def.nudge && Math.random() < r.def.nudge) { face = 'H'; nudged = true; break; }
      }
    }
    run.stats.coinsFlipped++;
    return { face, nudged };
  }

  const isWild = (slot) => slot.coin.type === 'wild' || (slot.coin.type === 'moon' && slot.face === 'T');

  /* ---------------- Pattern evaluation ---------------- */
  function runsOf(faces) {
    const runs = [];
    for (let i = 0; i < faces.length; i++) {
      if (i > 0 && faces[i] === faces[i - 1]) runs[runs.length - 1]++;
      else runs.push(1);
    }
    return runs;
  }
  function classify(faces, call) {
    const n = faces.length;
    if (!n) return 'high';
    const runs = runsOf(faces);
    const maxRun = Math.max.apply(null, runs);
    if (n === 5 && call && faces.join('') === call.join('')) return 'called';
    if (n === 5 && maxRun === 5) return faces[0] === 'H' ? 'sun' : 'moon';
    if (n === 5 && maxRun === 1) return 'alt';
    if (maxRun >= 4) return 'four';
    if (n === 5 && runs.length === 2 && maxRun === 3) return 'house';
    if (maxRun === 3) return 'three';
    if (runs.filter(r => r >= 2).length >= 2) return 'twopair';
    if (maxRun === 2) return 'pair';
    return 'high';
  }
  /** slots: tray entries in scoring order. Returns {id, faces (resolved), maxRun}. */
  function evaluate(slots, call) {
    const base = slots.map(s => s.face);
    const wildIdx = [];
    slots.forEach((s, i) => { if (isWild(s)) wildIdx.push(i); });
    let best = null;
    const combos = 1 << wildIdx.length;
    for (let m = 0; m < combos; m++) {
      const faces = base.slice();
      wildIdx.forEach((wi, b) => { faces[wi] = (m >> b) & 1 ? 'T' : 'H'; });
      const id = classify(faces, call);
      const rank = PATTERN_BY_ID[id].rank;
      if (!best || rank < best.rank) best = { id, rank, faces };
    }
    const runs = runsOf(best.faces);
    best.maxRun = runs.length ? Math.max.apply(null, runs) : 0;
    return best;
  }

  function patternBase(run, id) {
    const p = PATTERN_BY_ID[id];
    const lvl = run.levels[id];
    return { chips: p.chips + (lvl - 1) * p.lc, mult: p.mult + (lvl - 1) * p.lm, lvl, name: p.name };
  }

  function selectedIndices(round) {
    const sel = [];
    round.tray.forEach((s, i) => { if (s.selected) sel.push(i); });
    return sel.length ? sel : round.tray.map((s, i) => i);
  }

  function preview(run, round) {
    const idxs = selectedIndices(round);
    const slots = idxs.map(i => round.tray[i]);
    if (slots.some(s => !s.face)) return null;
    const ev = evaluate(slots, idxs.length === 5 ? round.call : null);
    return Object.assign({ id: ev.id, n: idxs.length }, patternBase(run, ev.id));
  }

  /* ---------------- Scoring ---------------- */
  /**
   * Builds the full ordered list of scoring steps for the given tray indices.
   * Each step: {src:{kind:'pattern'|'coin'|'charm'|'boss'|'call', idx}, text, chips, mult, money, cls}
   * chips/mult on a step are the running totals AFTER the step.
   */
  function scoreHand(run, round, idxs) {
    const slots = idxs.map(i => round.tray[i]);
    const call = idxs.length === 5 ? round.call : null;
    const ev = evaluate(slots, call);
    const base = patternBase(run, ev.id);
    let chips = base.chips, mult = base.mult, money = 0;
    const steps = [];
    const push = (src, text, cls) => steps.push({ src, text, chips, mult, money, cls });
    push({ kind: 'pattern' }, `${base.name} Lv.${base.lvl}: ${base.chips} Chips x ${base.mult} Mult`, 'base');

    const scored = slots.map((s, k) => ({ coin: s.coin, face: ev.faces[k], rawFace: s.face, wild: isWild(s), pos: k, trayIdx: idxs[k] }));
    const heads = scored.filter(c => c.face === 'H').length;
    const ctx = { run, round, scored, n: scored.length, heads, tails: scored.length - heads, pattern: ev.id, maxRun: ev.maxRun,
      call, callHit: !!call && ev.id === 'called', badCall: !!round.call && ev.id !== 'called', inst: null };
    const charms = activeCharms(run);

    function apply(eff, src, defaultCls) {
      if (!eff) return;
      const list = Array.isArray(eff) ? eff : [eff];
      for (const e of list) {
        if (!e) continue;
        const parts = [];
        if (e.chips) { chips += e.chips; parts.push(`+${e.chips} Chips`); }
        if (e.mult) { mult += e.mult; parts.push(`+${round2(e.mult)} Mult`); }
        if (e.xmult) { mult = mult * e.xmult; parts.push(`x${round2(e.xmult)} Mult`); }
        if (e.money) { money += e.money; parts.push(e.money > 0 ? `+$${e.money}` : `-$${-e.money}`); }
        if (e.balance) { const avg = (chips + mult) / 2; chips = avg; mult = avg; }
        const cls = e.xmult ? 'xmult' : e.mult ? 'mult' : e.chips ? 'chips' : e.money ? 'money' : (defaultCls || 'info');
        push(src, e.text || parts.join('  '), e.none ? 'info' : cls);
      }
    }

    for (const c of scored) {
      let triggers = 1;
      for (const r of charms) { if (r.def.retrigger) { ctx.inst = r.inst; triggers += r.def.retrigger(ctx, c) || 0; } }
      for (let t = 0; t < triggers; t++) {
        if (t > 0) push({ kind: 'coin', idx: c.trayIdx }, 'Again!', 'info');
        // coin's own effects
        const type = c.coin.type;
        if (round.boss === 'eclipse' && c.face === 'H') push({ kind: 'coin', idx: c.trayIdx }, 'Eclipsed: 0 Chips', 'info');
        else apply({ chips: type === 'silver' ? 30 : 5 }, { kind: 'coin', idx: c.trayIdx });
        if (type === 'moon') apply({ mult: 4 }, { kind: 'coin', idx: c.trayIdx });
        if (type === 'cursed') apply({ xmult: 2 }, { kind: 'coin', idx: c.trayIdx });
        if (type === 'golden') apply({ money: 1 }, { kind: 'coin', idx: c.trayIdx });
        for (const r of charms) {
          if (!r.def.onCoin) continue;
          ctx.inst = r.inst;
          apply(r.def.onCoin(ctx, c), { kind: 'charm', idx: r.slot, coin: c.trayIdx });
        }
      }
    }
    for (const r of charms) {
      if (!r.def.onHand) continue;
      ctx.inst = r.inst;
      apply(r.def.onHand(ctx), { kind: 'charm', idx: r.slot });
    }
    if (round.boss === 'house' && PATTERN_BY_ID[ev.id].rank > PATTERN_BY_ID.four.rank) {
      mult = mult / 2; push({ kind: 'boss' }, 'The House takes its cut: x0.5 Mult', 'bad');
    }
    if (ctx.badCall) {
      if (charms.some(r => r.def.noBadCall)) push({ kind: 'call' }, 'Missed Call (the Oracle protects you)', 'info');
      else { mult = mult / 2; push({ kind: 'call' }, 'Missed Call: x0.5 Mult', 'bad'); }
    } else if (ctx.callHit) {
      push({ kind: 'call' }, 'Called it!', 'good');
    }
    if (round.boss === 'taxman') { money -= 1; push({ kind: 'boss' }, 'Taxman: -$1', 'bad'); }

    chips = Math.round(chips);
    mult = round2(mult);
    const total = Math.floor(chips * mult);
    return { pattern: ev.id, faces: ev.faces, steps, chips, mult, total, money, ctx, idxs };
  }

  /** Apply a finished hand to the run/round. Returns {shattered:[trayIdx], won, lost}. */
  function commitHand(run, round, res) {
    round.score += res.total;
    round.handsLeft--;
    round.handsPlayed++;
    round.bestHand = Math.max(round.bestHand, res.total);
    const before = run.money;
    run.money = Math.max(0, run.money + res.money);
    if (res.money > 0) run.stats.moneyEarned += res.money;
    if (run.money < before) round.moneyLost += before - run.money;
    const st = run.stats;
    st.handsPlayed++;
    st.patternCounts[res.pattern] = (st.patternCounts[res.pattern] || 0) + 1;
    if (res.total > st.bestHand) { st.bestHand = res.total; st.bestPattern = res.pattern; }
    if (res.ctx.callHit) st.callsHit++;

    // scaling charms (originals only)
    run.charms.forEach(inst => { const d = CHARM_BY_ID[inst.id]; if (d.afterScore) d.afterScore(res.ctx, inst); });

    // cursed coins may shatter
    const shattered = [];
    res.idxs.forEach(i => {
      const s = round.tray[i];
      if (s.coin.type === 'cursed' && Math.random() < 0.2 && run.purse.length > 5) {
        run.purse = run.purse.filter(c => c.uid !== s.coin.uid);
        shattered.push(i);
        run.charms.forEach(inst => { const d = CHARM_BY_ID[inst.id]; if (d.onShatter) d.onShatter(run, inst); });
      }
    });

    // remove scored coins from the tray (keep unscored ones as they are)
    const scoredSet = new Set(res.idxs);
    round.tray.forEach((s, i) => { if (scoredSet.has(i) && shattered.indexOf(i) < 0) round.used.push(s.coin); });
    round.tray = round.tray.filter((s, i) => !scoredSet.has(i));
    round.tray.forEach(s => { s.selected = false; });
    round.call = null;
    const won = round.score >= round.target;
    const lost = !won && round.handsLeft <= 0;
    if (!won && !lost) drawToTray(run, round);
    return { shattered, won, lost };
  }

  /* ---------------- Cash out ---------------- */
  function cashOut(run, round) {
    const lines = [];
    lines.push({ label: `${round.info.name} defeated`, amount: round.info.reward });
    if (round.handsLeft > 0) lines.push({ label: `Unused Hands (${round.handsLeft} x $1)`, amount: round.handsLeft });
    const cap = hasVoucher(run, 'vault') ? 10 : 5;
    const interest = Math.min(cap, Math.floor(run.money / 5));
    if (interest > 0) lines.push({ label: `Interest ($1 per $5, max $${cap})`, amount: interest });
    activeCharms(run).forEach(r => {
      if (r.def.endMoney) { const m = r.def.endMoney(run, r.inst); if (m) lines.push({ label: `${CHARM_BY_ID[run.charms[r.slot].id].name}${r.copied ? ' (copying ' + r.def.name + ')' : ''}`, amount: m }); }
    });
    run.charms.forEach(inst => { const d = CHARM_BY_ID[inst.id]; if (d.onRoundEnd) d.onRoundEnd(run, inst); });
    const total = lines.reduce((s, l) => s + l.amount, 0);
    run.money += total;
    run.stats.moneyEarned += total;
    run.stats.roundsWon++;
    run.stats.highestRound = Math.max(run.stats.highestRound, round.score);
    if (round.boss === 'taxman') run.taxNext = true;
    return { lines, total };
  }

  /** Advance to the next blind. Returns 'victory' when Ante 8's boss was just beaten (first time). */
  function advance(run) {
    let result = null;
    if (run.blindIdx === 2) {
      if (run.ante === 8 && !run.won) { run.won = true; result = 'victory'; }
      run.ante++; run.blindIdx = 0;
    } else run.blindIdx++;
    return result;
  }

  /* ---------------- Shop ---------------- */
  function priceOf(run, base) {
    let p = base;
    if (hasVoucher(run, 'coupon')) p = Math.ceil(p * 0.75);
    if (run.taxNext) p += 1;
    return Math.max(1, p);
  }
  function rerollCost(run, shop) { return Math.max(1, 5 + shop.rerolls - (hasVoucher(run, 'reroll') ? 2 : 0)); }

  function rollCharmOffer(run, exclude) {
    const owned = new Set(run.charms.map(c => c.id).concat(exclude || []));
    const pool = CHARMS.filter(c => !owned.has(c.id));
    if (!pool.length) return null;
    const def = weightedPick(pool, c => RARITY_WEIGHT[c.rarity]);
    return { kind: 'charm', id: def.id, base: def.price, sold: false };
  }
  const COIN_OFFER_TYPES = ['weighted', 'golden', 'silver', 'moon', 'wild', 'cursed'];
  function rollCoinOffer(run) {
    const r = Math.random();
    if (r < 0.5) { const t = pick(COIN_OFFER_TYPES); return { kind: 'addcoin', type: t, base: COIN_TYPES[t].price, sold: false }; }
    if (r < 0.85) { const t = pick(COIN_OFFER_TYPES); return { kind: 'convert', type: t, count: 2, base: t === 'cursed' ? 2 : 4, sold: false }; }
    return { kind: 'melt', count: 2, base: 3, sold: false };
  }
  function rollMintOffer(run, exclude) {
    const pool = PATTERNS.filter(p => (exclude || []).indexOf(p.id) < 0);
    const p = weightedPick(pool, p => (p.id === 'called' || p.id === 'sun' || p.id === 'moon') ? 2 : p.id === 'high' ? 1 : 3);
    return { kind: 'mint', pattern: p.id, base: p.rank <= 3 ? 4 : 3, sold: false };
  }
  function rollVoucher(run) {
    const pool = VOUCHERS.filter(v => !hasVoucher(run, v.id));
    if (!pool.length) return null;
    const v = pick(pool);
    return { kind: 'voucher', id: v.id, base: v.price, sold: false };
  }
  function rollShopRows(run, shop) {
    const c1 = rollCharmOffer(run); const c2 = rollCharmOffer(run, c1 ? [c1.id] : []);
    shop.charms = [c1, c2].filter(Boolean);
    shop.coins = [rollCoinOffer(run), rollCoinOffer(run)];
    const m1 = rollMintOffer(run); shop.mint = [m1, rollMintOffer(run, [m1.pattern])];
  }
  function newShop(run) {
    const shop = { rerolls: 0, charms: [], coins: [], mint: [], voucher: null };
    rollShopRows(run, shop);
    if (!run.voucherAnte || run.voucherAnte.ante !== run.ante) run.voucherAnte = { ante: run.ante, offer: rollVoucher(run) };
    shop.voucher = run.voucherAnte.offer;
    return shop;
  }
  function reroll(run, shop) {
    const cost = rerollCost(run, shop);
    if (run.money < cost) return false;
    run.money -= cost; shop.rerolls++;
    rollShopRows(run, shop);
    return true;
  }
  /** Buy a non-picker item. Returns error string or null. */
  function buy(run, item) {
    if (!item || item.sold) return 'Sold out';
    const cost = priceOf(run, item.base);
    if (run.money < cost) return 'Not enough money';
    if (item.kind === 'charm') {
      if (run.charms.length >= run.charmSlots) return 'No free Charm slot (sell one first)';
      run.charms.push(makeCharm(item.id));
    } else if (item.kind === 'addcoin') {
      run.purse.push(makeCoin(item.type));
    } else if (item.kind === 'mint') {
      run.levels[item.pattern] += hasVoucher(run, 'press') ? 2 : 1;
    } else if (item.kind === 'voucher') {
      run.vouchers.push(item.id);
      if (item.id === 'bracelet') run.charmSlots++;
    } else return 'Needs a coin choice';
    run.money -= cost; item.sold = true;
    return null;
  }
  /** Convert / melt chosen coin uids. */
  function buyWithCoins(run, item, uids) {
    if (!item || item.sold) return 'Sold out';
    const cost = priceOf(run, item.base);
    if (run.money < cost) return 'Not enough money';
    if (!uids.length) return 'Choose at least one coin';
    if (item.kind === 'convert') {
      run.purse.forEach(c => { if (uids.indexOf(c.uid) >= 0) c.type = item.type; });
    } else if (item.kind === 'melt') {
      if (run.purse.length - uids.length < 5) return 'Your purse must keep at least 5 coins';
      run.purse = run.purse.filter(c => uids.indexOf(c.uid) < 0);
    }
    run.money -= cost; item.sold = true;
    return null;
  }
  function sellValue(inst) { return Math.max(1, Math.floor(CHARM_BY_ID[inst.id].price / 2)); }
  function sellCharm(run, idx) {
    const inst = run.charms[idx]; if (!inst) return;
    run.money += sellValue(inst);
    run.charms.splice(idx, 1);
  }
  function leaveShop(run) { run.taxNext = false; }

  const ENGINE = { newRun, makeCoin, makeCharm, blindInfo, bossFor, startRound, drawToTray, flipFace, isWild,
    evaluate, classify, patternBase, preview, selectedIndices, scoreHand, commitHand, cashOut, advance,
    newShop, reroll, rerollCost, buy, buyWithCoins, priceOf, sellCharm, sellValue, leaveShop, activeCharms, resolveCharm,
    hasVoucher, anteBase, shuffle };
  if (typeof module !== 'undefined' && module.exports) module.exports = ENGINE;
  else root.FF_ENGINE = ENGINE;
})(typeof window !== 'undefined' ? window : globalThis);
