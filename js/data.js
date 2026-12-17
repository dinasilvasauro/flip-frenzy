/* Flip Frenzy — static game data: patterns, coins, charms, bosses, upgrades. */
(function (root) {
  'use strict';

  const COIN_IMG = 'media-generation-a-pair-of-shiny-golden-game-co-0-62b287b5-5784-413d-aba4-737d4c5a8704.webp';

  // Ordered strongest -> weakest. This order is also the tie-break rank when wilds resolve.
  const PATTERNS = [
    { id: 'called', name: 'Called Sequence', chips: 120, mult: 10, lc: 40, lm: 3, desc: 'Score exactly the 5-coin sequence you Called before flipping.' },
    { id: 'sun',    name: 'Full Sun',        chips: 100, mult: 9,  lc: 35, lm: 3, desc: 'All five coins Heads.' },
    { id: 'moon',   name: 'Full Moon',       chips: 100, mult: 9,  lc: 35, lm: 3, desc: 'All five coins Tails.' },
    { id: 'alt',    name: 'Alternating',     chips: 60,  mult: 7,  lc: 30, lm: 3, desc: 'Five coins that alternate: HTHTH or THTHT.' },
    { id: 'four',   name: 'Four of a Kind',  chips: 50,  mult: 6,  lc: 25, lm: 3, desc: 'Four matching coins in a row.' },
    { id: 'house',  name: 'Full House',      chips: 40,  mult: 4,  lc: 25, lm: 2, desc: 'A run of three plus a run of two (e.g. HHHTT).' },
    { id: 'three',  name: 'Three of a Kind', chips: 30,  mult: 3,  lc: 20, lm: 2, desc: 'Three matching coins in a row.' },
    { id: 'twopair',name: 'Two Pair',        chips: 20,  mult: 2,  lc: 20, lm: 1, desc: 'Two separate runs of two (e.g. HHTTH).' },
    { id: 'pair',   name: 'One Pair',        chips: 10,  mult: 2,  lc: 15, lm: 1, desc: 'Two matching coins next to each other.' },
    { id: 'high',   name: 'High Coin',       chips: 5,   mult: 1,  lc: 10, lm: 1, desc: 'No two matching coins side by side.' },
  ];
  const PATTERN_BY_ID = {};
  PATTERNS.forEach((p, i) => { p.rank = i; PATTERN_BY_ID[p.id] = p; });

  const COIN_TYPES = {
    plain:    { name: 'Plain',    pH: 0.5,  price: 2, desc: '+5 Chips when scored.' },
    weighted: { name: 'Weighted', pH: 0.75, price: 4, desc: 'Lands Heads 75% of the time. +5 Chips when scored.' },
    golden:   { name: 'Golden',   pH: 0.5,  price: 5, desc: '+5 Chips and earns $1 when scored.' },
    silver:   { name: 'Silver',   pH: 0.5,  price: 4, desc: '+30 Chips when scored.' },
    moon:     { name: 'Moon',     pH: 0.5,  price: 5, desc: '+4 Mult when scored. Counts as Wild for patterns when it lands Tails.' },
    wild:     { name: 'Wild',     pH: 0.5,  price: 6, desc: 'Counts as Heads or Tails, whichever makes the best pattern. +5 Chips.' },
    cursed:   { name: 'Cursed',   pH: 0.3,  price: 3, desc: 'x2 Mult when scored, but lands Tails 70% of the time and has a 1 in 5 chance to shatter (destroyed) after scoring.' },
  };

  /* ---------------- Charms ----------------
     Hooks (all optional):
       onCoin(ctx, c)  -> effect | effect[]   per scored coin (c = {coin, face, wild, pos})
       onHand(ctx)     -> effect | effect[]   after all coins
       retrigger(ctx,c)-> number              extra triggers for a coin
       hands / reflips (number)               passive extra per round
       endMoney(run, inst) -> $               at cash-out
       onRoundEnd(run, inst)                  scaling (not copied by Mirror)
       afterScore(ctx, inst)                  scaling (not copied by Mirror)
       onShatter(run, inst)                   scaling (not copied by Mirror)
     effect = {chips|mult|xmult|money|balance, text}
  */
  const has = (arr, v) => arr.indexOf(v) >= 0;
  const CHARMS = [
    // ---- Common ----
    { id: 'sunny', name: 'Sunny Side', icon: '☀️', rarity: 'common', price: 4,
      desc: () => '+2 Mult for each Heads scored.',
      onCoin: (ctx, c) => c.face === 'H' ? { mult: 2 } : null },
    { id: 'owl', name: 'Night Owl', icon: '🦉', rarity: 'common', price: 4,
      desc: () => '+20 Chips for each Tails scored.',
      onCoin: (ctx, c) => c.face === 'T' ? { chips: 20 } : null },
    { id: 'penny', name: 'Lucky Penny', icon: '🍀', rarity: 'common', price: 3,
      desc: () => '+4 Mult.',
      onHand: () => ({ mult: 4 }) },
    { id: 'twins', name: 'Twins', icon: '👯', rarity: 'common', price: 4,
      desc: () => '+6 Mult if the scored coins contain two matching coins in a row.',
      onHand: (ctx) => ctx.maxRun >= 2 ? { mult: 6 } : null },
    { id: 'hattrick', name: 'Hat Trick', icon: '🎩', rarity: 'common', price: 5,
      desc: () => '+10 Mult if the scored coins contain three matching coins in a row.',
      onHand: (ctx) => ctx.maxRun >= 3 ? { mult: 10 } : null },
    { id: 'allowance', name: 'Allowance', icon: '💵', rarity: 'common', price: 5,
      desc: () => 'Earn $3 at the end of each round.',
      endMoney: () => 3 },
    { id: 'pocket', name: 'Spare Pocket', icon: '👖', rarity: 'common', price: 5,
      desc: () => '+1 Reflip each round.',
      reflips: 1 },
    { id: 'patience', name: 'Patience', icon: '⏳', rarity: 'common', price: 4,
      desc: () => '+25 Chips for each unused Reflip.',
      onHand: (ctx) => ctx.round.reflipsLeft > 0 ? { chips: 25 * ctx.round.reflipsLeft } : null },
    { id: 'wallet', name: 'Fat Wallet', icon: '👛', rarity: 'common', price: 5,
      desc: () => '+2 Chips for each $1 you have.',
      onHand: (ctx) => ctx.run.money > 0 ? { chips: 2 * ctx.run.money } : null },
    { id: 'nudge', name: 'Nudge', icon: '👉', rarity: 'common', price: 5,
      desc: () => 'Every coin that lands Tails has a 1 in 4 chance to tip over to Heads.',
      nudge: 0.25 },
    { id: 'snowball', name: 'Snowball', icon: '⛄', rarity: 'common', price: 5, scaling: true,
      init: () => ({ v: 0 }),
      desc: (i) => `Gains +6 Chips every hand scored. (Currently +${i ? i.state.v : 0} Chips)`,
      onHand: (ctx) => ctx.inst.state.v > 0 ? { chips: ctx.inst.state.v } : null,
      afterScore: (ctx, inst) => { inst.state.v += 6; } },
    { id: 'lucky7', name: 'Slot Machine', icon: '🎰', rarity: 'common', price: 4,
      desc: () => '1 in 3 chance for +20 Mult.',
      onHand: () => Math.random() < 1 / 3 ? { mult: 20, text: 'Jackpot! +20 Mult' } : { text: 'No luck', none: true } },
    { id: 'collector', name: 'Collector', icon: '🗃️', rarity: 'common', price: 5,
      desc: (i, run) => `+3 Mult for each Lucky (non-Plain) coin in your purse.${run ? ` (Currently +${3 * run.purse.filter(c => c.type !== 'plain').length})` : ''}`,
      onHand: (ctx) => { const n = ctx.run.purse.filter(c => c.type !== 'plain').length; return n ? { mult: 3 * n } : null; } },

    // ---- Uncommon ----
    { id: 'first', name: 'First Impression', icon: '✨', rarity: 'uncommon', price: 6,
      desc: () => 'Retrigger the first scored coin 2 more times.',
      retrigger: (ctx, c) => c.pos === 0 ? 2 : 0 },
    { id: 'perfect', name: 'Perfectionist', icon: '💎', rarity: 'uncommon', price: 7,
      desc: () => 'x3 Mult if 3+ coins are scored and they all show the same face.',
      onHand: (ctx) => ctx.n >= 3 && (ctx.heads === ctx.n || ctx.tails === ctx.n) ? { xmult: 3 } : null },
    { id: 'solar', name: 'Solar Flare', icon: '🌞', rarity: 'uncommon', price: 6,
      desc: () => 'x2 Mult if 4 or more Heads are scored.',
      onHand: (ctx) => ctx.heads >= 4 ? { xmult: 2 } : null },
    { id: 'wolf', name: 'Werewolf', icon: '🐺', rarity: 'uncommon', price: 6,
      desc: () => 'x2 Mult if 4 or more Tails are scored.',
      onHand: (ctx) => ctx.tails >= 4 ? { xmult: 2 } : null },
    { id: 'zigzag', name: 'Zigzag', icon: '⚡', rarity: 'uncommon', price: 6,
      desc: () => 'x3 Mult if the pattern is Alternating.',
      onHand: (ctx) => ctx.pattern === 'alt' ? { xmult: 3 } : null },
    { id: 'minimal', name: 'Minimalist', icon: '🤏', rarity: 'uncommon', price: 6,
      desc: () => 'x3 Mult if 3 or fewer coins are scored.',
      onHand: (ctx) => ctx.n <= 3 ? { xmult: 3 } : null },
    { id: 'rolling', name: 'Rolling Stone', icon: '🪨', rarity: 'uncommon', price: 6, scaling: true,
      init: () => ({ v: 2 }),
      desc: (i) => `Gains +3 Mult at the end of every round. (Currently +${i ? i.state.v : 2} Mult)`,
      onHand: (ctx) => ({ mult: ctx.inst.state.v }),
      onRoundEnd: (run, inst) => { inst.state.v += 3; } },
    { id: 'arm', name: 'Extra Arm', icon: '💪', rarity: 'uncommon', price: 7,
      desc: () => '+1 Hand each round.',
      hands: 1 },
    { id: 'midas', name: 'Midas Touch', icon: '👑', rarity: 'uncommon', price: 7,
      desc: () => 'Golden coins earn $1 more and give x1.5 Mult when scored.',
      onCoin: (ctx, c) => c.coin.type === 'golden' ? { money: 1, xmult: 1.5, text: '+$1  x1.5 Mult' } : null },
    { id: 'oracle', name: 'Oracle', icon: '🔮', rarity: 'uncommon', price: 6, noBadCall: true,
      desc: () => 'Hitting a Call earns $4. Missing a Call no longer halves your Mult.',
      onHand: (ctx) => ctx.callHit ? { money: 4 } : null },
    { id: 'wildfire', name: 'Wildfire', icon: '🔥', rarity: 'uncommon', price: 7,
      desc: () => 'Wild and Moon coins give x1.5 Mult when scored.',
      onCoin: (ctx, c) => (c.coin.type === 'wild' || c.coin.type === 'moon') ? { xmult: 1.5 } : null },
    { id: 'well', name: 'Wishing Well', icon: '⛲', rarity: 'uncommon', price: 6, scaling: true,
      init: () => ({ v: 1 }),
      desc: (i) => `Gains x0.5 Mult every time a Cursed coin shatters. (Currently x${i ? i.state.v : 1})`,
      onHand: (ctx) => ctx.inst.state.v > 1 ? { xmult: ctx.inst.state.v } : null,
      onShatter: (run, inst) => { inst.state.v += 0.5; } },
    { id: 'tails', name: 'Heads or Tails', icon: '🎲', rarity: 'uncommon', price: 6,
      desc: () => '+4 Mult for each Tails scored.',
      onCoin: (ctx, c) => c.face === 'T' ? { mult: 4 } : null },

    // ---- Rare ----
    { id: 'mirror', name: 'Mirror', icon: '🪞', rarity: 'rare', price: 10, mirror: true,
      desc: () => 'Copies the ability of the Charm to its right.' },
    { id: 'echo', name: 'Echo', icon: '📣', rarity: 'rare', price: 9,
      desc: () => 'Retrigger every scored Lucky (non-Plain) coin.',
      retrigger: (ctx, c) => c.coin.type !== 'plain' ? 1 : 0 },
    { id: 'streak', name: 'Hot Streak', icon: '☄️', rarity: 'rare', price: 9, scaling: true,
      init: () => ({ v: 1 }),
      desc: (i) => `Gains x0.75 Mult every time a Call hits. Resets on a missed Call. (Currently x${i ? i.state.v : 1})`,
      onHand: (ctx) => ctx.inst.state.v > 1 ? { xmult: ctx.inst.state.v } : null,
      afterScore: (ctx, inst) => { if (ctx.callHit) inst.state.v += 0.75; else if (ctx.badCall) inst.state.v = 1; } },
    { id: 'balance', name: 'Equilibrium', icon: '⚖️', rarity: 'rare', price: 10,
      desc: () => 'Balances Chips and Mult: both become their average.',
      onHand: () => ({ balance: true, text: 'Balanced!' }) },
  ];
  const CHARM_BY_ID = {};
  CHARMS.forEach(c => { CHARM_BY_ID[c.id] = c; });
  const RARITY_WEIGHT = { common: 68, uncommon: 26, rare: 6 };

  const BOSSES = [
    { id: 'fog',       name: 'The Fog',       icon: '🌫️', rule: 'Coin faces are hidden until they are scored.' },
    { id: 'taxman',    name: 'The Taxman',    icon: '🧾', rule: 'Lose $1 for every hand scored. Shop prices +$1 in the next shop.' },
    { id: 'crosswind', name: 'Crosswind',     icon: '🌬️', rule: 'When you Score, a gust reflips one random scored coin first.' },
    { id: 'house',     name: 'The House',     icon: '🏛️', rule: 'Mult is halved unless the pattern is Four of a Kind or better.' },
    { id: 'shaky',     name: 'Shaky Hand',    icon: '🫨', rule: 'You get 1 fewer Hand this round.' },
    { id: 'wall',      name: 'The Wall',      icon: '🧱', rule: 'Huge target: x3 instead of the usual x2.' },
    { id: 'butter',    name: 'Butterfingers', icon: '🧈', rule: 'You get only 1 Reflip this round.' },
    { id: 'eclipse',   name: 'The Eclipse',   icon: '🌑', rule: 'Coins that land Heads give no Chips.' },
  ];
  const BOSS_BY_ID = {};
  BOSSES.forEach(b => { BOSS_BY_ID[b.id] = b; });

  const VOUCHERS = [
    { id: 'pockets',  name: 'Deep Pockets',    icon: '🧥', price: 10, desc: '+1 Reflip every round.' },
    { id: 'steady',   name: 'Steady Hands',    icon: '🖐️', price: 10, desc: '+1 Hand every round.' },
    { id: 'bracelet', name: 'Charm Bracelet',  icon: '📿', price: 10, desc: '+1 Charm slot.' },
    { id: 'coupon',   name: 'Coupon Book',     icon: '🎟️', price: 10, desc: 'Everything in the shop is 25% cheaper.' },
    { id: 'vault',    name: 'Vault',           icon: '🏦', price: 10, desc: 'Raises the interest cap from $5 to $10.' },
    { id: 'reroll',   name: 'Reroll Lever',    icon: '🔁', price: 10, desc: 'Rerolls cost $2 less.' },
    { id: 'press',    name: 'Gold Press',      icon: '🏭', price: 10, desc: 'Mint stamps level a pattern up twice.' },
  ];
  const VOUCHER_BY_ID = {};
  VOUCHERS.forEach(v => { VOUCHER_BY_ID[v.id] = v; });

  // Base target per ante (Small Blind). Big = x1.5, Boss = x2 (The Wall x3).
  const ANTE_BASE = [250, 900, 2200, 5000, 11000, 22000, 40000, 70000];
  const BLINDS = [
    { name: 'Small Blind', mult: 1,   reward: 3 },
    { name: 'Big Blind',   mult: 1.5, reward: 4 },
    { name: 'Boss Blind',  mult: 2,   reward: 5 },
  ];

  const DATA = { COIN_IMG, PATTERNS, PATTERN_BY_ID, COIN_TYPES, CHARMS, CHARM_BY_ID, RARITY_WEIGHT,
    BOSSES, BOSS_BY_ID, VOUCHERS, VOUCHER_BY_ID, ANTE_BASE, BLINDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.FF_DATA = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
