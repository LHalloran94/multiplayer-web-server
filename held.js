// ==============================================================================================================
//  held.js — THE THINGS YOU HOLD IN YOUR HAND, AND HOW EACH ONE BEHAVES. One entry per held thing, keyed by its
//  LOOK (the object's `look`: 'sword', 'torch', …).
//
//  This exact file runs in TWO places, the same way `materials.js` and `avatar-sim.js` do:
//    • server/index.js requires it            (which looks are held things, which stick where they land, which burn)
//    • the extension bundle inlines it        (build.js / dev/serve.js prepend it → `self.MWHeld`; the wielding code
//                                              in 16n/16m/16o/16p/16k reads every difference between items from here)
//  ⚠️ ONE TABLE, TWO READERS — nothing here may be re-declared on either side.
//
//  ⭐⭐ WHY IT EXISTS (the user, 2026-10-14, `scratchpad/kickoff_held_items_plan.md` §5): before any new item, the sword's
//  and the torch's differences were moved out of the code ("is this the torch?" checks, about a dozen of them) and into
//  this list, WITH NO CHANGE IN PLAY, so that a new item is mostly a new entry here. Every held item uses one family of
//  controls (scheme P); an entry says which of its actions this item has and how big, heavy and where-held it is.
//  What is NOT here, because it is art rather than a setting: how an item is DRAWN (16b `drawStampLook`, one branch per
//  look) and its flame (16k). A new item needs a drawing there and an entry here.
//  ⚠️ The object physics' main step is close to V8's size limit (`scratchpad/probe_bytecode_size.js`): new behaviour for
//  an item should be a setting the existing code reads, not another branch inside that step.
//
//  Items in the pouch (server/items.js) point at an entry here for their shape (`objOf`), so a sword's size is written
//  once whether it came out of a pouch or from the debug panel's give-me button.
// ==============================================================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root || (typeof self !== 'undefined' ? self : globalThis)).MWHeld = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // ── WHAT EACH SETTING MEANS ──────────────────────────────────────────────────────────────────────────────
  //  Its shape (the object made when it is out of the pouch):
  //    w, h        length end to end, and thickness (px)
  //    wt          its weight (the object's `lwt`): how hard it is to swing and how hard it hits
  //    content     the emoji stamp it falls back to where it has no drawing
  //    tag         two letters in the id of one made for your hand (`<you>-<tag>…`)
  //    lenDial     the debug panel's give-me copy takes its length from the Weapons tab's sword-length dial instead of `w`
  //  How it is held:
  //    grip        where the hand closes on it, as a fraction of its length from the butt end
  //    rest        where it sits when you are not using it: 'belt' = in front of you at the belt, point up and forward ·
  //                'upright' = upright beside you
  //    aimsAtRest  its tip follows the pointer with no button held (in the schemes that are "always in hand") — false: it
  //                rests until left is held
  //    scheme      null = the Weapons tab's scheme picker decides its buttons · 'P' = always scheme P
  //    offTilt     how far it leans in the OFF hand at each of that hand's rest poses (Items tab → The off hand →
  //                "Where the off-hand item rests"): beside / back / raised, in radians, towards the way you face
  //  What it does:
  //    hurtFrom, hurtPad   where the part that can hurt begins: this fraction of its length from the butt end, plus this
  //                fraction of its thickness (the sword: the crossguard's far face — "I can stab with the handle" was a fault)
  //    carves      left held carves along the path the point is drawn
  //    pierces     it has an edge and a point: a stab or slash goes INTO a body (wounds, blood, held in them), into soft
  //                ground (and glances off hard), and it can plunge downward. Without it a hit is a club's: knocked back in full
  //    sticks      thrown, it sticks in ground / objects / people, and bounces off what it cannot stick in
  //    fire        it carries a flame: lit, it burns what it touches, gives light, goes out, sets a hit player alight
  //    strikes     false = no stab and no swing on its buttons (a shield) — absent = it strikes
  //    raise       'face' = while held to the pointer it sits between you and the pointer, `raiseAt` px clear of your body, its face
  //                turned to the pointer (a shield) — absent = its TIP goes on the pointer (a sword, a torch)
  //    shield, model   a shield, and the curved board it is drawn from (see the shields below)
  //    hands, grip2    hands 2 = it takes BOTH hands (the off hand is put away while it is out, and it cannot go in the off hand);
  //                grip2 = where the second hand closes on it (a fraction of its length, like `grip`)
  //    noSlide     (2026-11-03) two hands, but the upper one stays put through a swing (a greatsword's hands are on a short grip; a staff's are mid-shaft; a scythe's on its handles) — 16z `heldSlides`
  //    twoFree     held in BOTH hands (at `grip2`) while the other hand is empty, in one otherwise — it can go in the off hand (a spear)
  //    stabBack    how far a QUICK stab draws back before it drives in (px) — absent = the Weapons tab's dial (a spear's is longer)
  //    spin        right SPINS it round your hand instead of stabbing (the flail — its head on its chain does the hitting)
  //    daze        a hard blow from it leaves them dazed for a moment (a blunt weapon)
  //    cracks      a strike that meets the ground breaks the cells it hits (a hammer)
  //    nicks       its blunt blow also wounds a little — a few drops of blood (a mace's flanges, a spiked head, a hammer's beak)
  //    hitHalf     how far either side of its long axis it can hit somebody (its head's reach across: an axe, a hammer) — absent = half its box
  //    pole        a POLEARM (2026-10-20, plan file §5z41): rests upright, butt on the ground (`rest: 'pole'`); its swing turns about the
  //                point between its hands (16s `armAt`)
  //    both        what BOTH BUTTONS do instead of the carve / heavy blow (16n `wieldPButtonNew`, 16s): 'hook' = a swing with the hook that
  //                pulls a shield or held weapon it catches aside · 'butt' = a swing with the OTHER end · 'hammer' = a swing with the
  //                hammer face on its back. They strike blunt (the hammer face, the hook). `hookBack` = the hook is on its BACK
  //    ends        2 = both ENDS strike (the quarterstaff): a swing asked for just as the last one lands is swung with the other end, and
  //                the next such with the first again (16s `sw3ChainGo`) (2026-10-20, plan file §5z44)
  //    back        a DIFFERENT HEAD ON ITS BACK (a hook, a hammer face, a beak, a spike): the mouse wheel turns it round to lead with that
  //                head, and its swings then strike with it, blunt (16n `wieldWheel`, 16q `shieldFacing`). Others: the wheel spins it in the hand
  //    inFrom      how much of it can be IN somebody, from this fraction of its length to its point — absent = its blade (`hurtFrom`). The
  //                pike: its shaft too, ahead of the front hand — run onto it, it goes right through them (16o `woundChord`, §5z46)
  //    brace       crouched with it, you are planted and anybody who runs onto its point is hurt by their own speed (the pike, 16n)
  //    model3d     it is drawn from a 3D MODEL (client 16r, keyed by its look) rather than a flat drawing
  //    mat         what the part that meets things is MADE of: 'steel' · 'iron' · 'wood' (2026-10-20, plan file §5z38). A clash sounds
  //                and throws sparks or chips by it — wood in it = a thud and chips, metal on metal = a ring and sparks (16n
  //                `wieldClashMat`). Nothing burns by it yet.
  //  Its pictures:
  //    icon        how big its drawing is in an inventory tile (1 = the tile's width)
  //    pieces(w,h) what it collides with when it meets another held item, in its own frame (middle at 0,0, the point
  //                towards +x): x0, y0, x1, y1, half-width — five numbers a piece. It follows the drawing's own numbers.
  //                Without it the item is one rounded bar.
  const LOOKS = {
    sword: {
      w: 64, h: 8, wt: 1, content: '🗡️', tag: 'sw', lenDial: true,
      grip: 0.1, rest: 'belt', aimsAtRest: true, scheme: null,
      offTilt: { beside: -0.35, back: 0.5, raised: 0.25 },
      hurtFrom: 0.2, hurtPad: 0.3,
      carves: true, pierces: true, sticks: true, fire: false, mat: 'steel',
      icon: 1.24,
      pieces(w, h) {                                            // (16b `drawStampLook`'s own numbers)
        const x0 = -w / 2, x1 = w / 2, gx = x0 + w * 0.2, bh = Math.max(1.5, h * 0.62), r = bh / 2;
        return [x0 + h * 0.3, 0, x0 + h * 0.3, 0, h * 0.42,         // the pommel
                x0 + h * 0.3, 0, gx - h * 0.3, 0, h * 0.3,          // the grip
                gx, -h * 0.85, gx, h * 0.85, h * 0.3,               // the crossguard (h × 0.6 wide, h × 2.3 tall)
                gx + h * 0.3, 0, x1 - bh - r * 0.2, 0, r,           // the blade, as far as it is full width
                x1 - bh * 0.5, 0, x1 - bh * 0.5, 0, r * 0.5,        // …half-way down its taper
                x1 - bh * 0.25, 0, x1 - 0.5, 0, 0.5];               // …and its point
      },
    },
    // the torch is the hotbar torch's size (the user: "the same size as the other torch"): 16k's drawn torch is 0.36 of a
    //   body radius of handle below the hand, a radius of stick above it, and 0.2 more of wrapped head = 1.56 radii = 31px
    //   (2026-10-19, the user: "we scaled down weapons but I'm not sure if we ever scaled down shields or torches") — 0.6 of that, as the melee family
    torch: {
      w: 19, h: 3.6, wt: 0.6, content: '🔥', tag: 'tc', lenDial: false,
      grip: 0.23, rest: 'upright', aimsAtRest: false, scheme: 'P',
      offTilt: { beside: 0.04, back: 0.06, raised: 0.3 },
      hurtFrom: 0.5, hurtPad: 0,                                // its upper half
      carves: false, pierces: false, sticks: false, fire: true, mat: 'wood',
      icon: 0.92,
      pieces(w, h) {
        const x0 = -w / 2, x1 = w / 2, st = h * 0.667, hl = h * 1.067, hw = h * 1.133;
        return [x0 + st / 2, 0, x1 - st, 0, st / 2,                 // the stick
                x1 - hl / 2, 0, x1 - hl / 2, 0, Math.min(hl, hw) / 2];   // the wrapped head
      },
    },
  };

  // (no prototype, so `LOOKS[look]` is a plain read that cannot find 'constructor' and friends — the client asks it per object per frame)
  Object.setPrototypeOf(LOOKS, null);
  // ── SHIELDS (2026-10-14, `scratchpad/kickoff_held_items_plan.md` §5b — the user picked the "well curved, seen side-on (0°)" version of
  //    all five designs from `scratchpad/look/items/shield/side.html`). A shield is a curved board seen from the side: `model` is that
  //    board (U = half its width across the face, V = half its height, `dome` = curved both ways rather than side to side, t = its
  //    thickness, curve = how far its middle stands forward as a fraction of its larger half-size) — the client draws it from this
  //    model (16q) and the object's box is worked out from it here, so the two cannot disagree.
  //    Its LONG AXIS is its height: at rest it is upright (rest 'upright', angle −90°), its FACE towards the way its holder faces
  //    (the drawing flips with them). Held in its middle (grip 0.5).
  //    raise 'face' = while the button that works it is held (right on its own in the off hand, left in the main hand) it goes between
  //    you and the pointer, `raiseAt` px clear of your body, its FACE turned to the pointer. strikes false = no stab and no swing.
  //    It blocks by being a solid thing in the way: held items stop dead against it, and things thrown at you hit it.
  //    (2026-10-19, the user: "perhaps the issue is that shields are too big, since we scaled down weapons but I'm not sure if we ever scaled
  //    down shields or torches") — made at `SHIELD_K` of the model's size, as the melee family is at `MELEE_K` (the model and its paint stay
  //    in board px; the client draws it at w / 2V of them).
  const SHIELD_K = 0.6;
  const shield = (model, wt, tag, extra) => {
    const depth = model.curve * Math.max(model.U, model.V), h = Math.max(3.6, +((depth + model.t) * SHIELD_K).toFixed(2));
    return Object.assign({
      w: +(2 * model.V * SHIELD_K).toFixed(2), h, wt, content: '🛡️', tag, lenDial: false, model, shield: true,
      grip: 0.5, rest: 'upright', aimsAtRest: false, scheme: 'P', offTilt: { beside: 0, back: 0, raised: 0 },
      hurtFrom: 0, hurtPad: 0, carves: false, pierces: false, sticks: false, fire: false, strikes: false,
      raise: 'face', raiseAt: 5, icon: 1, mat: 'wood',
    }, extra || {});
  };
  LOOKS.roundshield  = shield({ U: 17, V: 17, dome: true,  t: 2.2, curve: 0.24 }, 1.2, 'rs');
  LOOKS.heatershield = shield({ U: 14, V: 20, dome: false, t: 2,   curve: 0.24 }, 1.4, 'hs');
  LOOKS.buckler      = shield({ U: 11, V: 11, dome: true,  t: 1.4, curve: 0.24 }, 0.7, 'bk', { mat: 'steel' });
  LOOKS.towershield  = shield({ U: 13, V: 26, dome: false, t: 2.6, curve: 0.24 }, 2.4, 'ts');
  LOOKS.kiteshield   = shield({ U: 13, V: 27, dome: false, t: 2,   curve: 0.24 }, 1.6, 'ks');

  // ── THE MELEE FAMILY (2026-10-14, plan file §5e — "build all of them at once"; looks from `scratchpad/look/items/melee/v2.html`, refined).
  //    Every one is a type with its own character, not a rarity (the user: rarity comes later with crafting and enchanting). Its model (how
  //    it looks) is client art, 16r; this is what it IS: L long, box h thick, weight, where the hand(s) go, what hurts and how.
  //    edge = carves + pierces + sticks (swords, daggers, spears, axes) · blunt = none of those, and dazes (clubs, maces, hammers).
  //  ⭐ THEIR SIZE (2026-10-15, plan file §5m/§5t — the user, after trying the test dial in play: "we'll definitely change the weapon size down
  //    to 0.6x"): every number below is written at the size the models were designed at, and made at `MELEE_K` of it — length, thickness,
  //    and the two settings measured in px (`hitHalf`, `stabBack`). Grips and `hurtFrom` are fractions, and the weight is unchanged.
  const MELEE_K = 0.6;
  const weapon = (L, h, wt, grip, hurtFrom, kind, tag, extra) => {
    const S = Object.assign({
      w: Math.round(L * MELEE_K), h: +(h * MELEE_K).toFixed(2), wt, content: '🗡️', tag, lenDial: false, model3d: true,
      grip, rest: 'belt', aimsAtRest: true, scheme: null, offTilt: { beside: -0.35, back: 0.5, raised: 0.25 },
      hurtFrom, hurtPad: 0, carves: kind === 'edge', pierces: kind === 'edge', sticks: kind === 'edge', fire: false,
      daze: kind === 'blunt', icon: 1.24,
      // (2026-10-20) what it is made of where it strikes: blades steel, the blunt heads iron (clubs say wood)
      mat: kind === 'edge' ? 'steel' : 'iron',
      // (2026-10-15) what RIGHT does with the off hand free: 'stab' (a blade with a point) or 'chop' (axes and every blunt weapon — the swing,
      //   never a stab; the user: "axes … hammers, and clubs, and any other weapons which are more blunt force than stabbing"). 16n `wieldPButton`.
      right: kind === 'blunt' ? 'chop' : 'stab',
      // (2026-10-15) the MARK a blunt blow leaves on skin (16o `woundBruiseDraw`): 'rod' two bands with a pale strip between · 'face' the
      //   hammer face's square · 'flange' a row of short bars · 'spikes' punctures · none = a plain bruise
      mark: null,
      // (2026-10-15) a CHARGED swing that cuts somebody goes INTO them for a moment before it carries on, and leaves an open wound (16n
      //   `wieldHits` → `stopUntil`; 16o `cleave`) — axes and the greatswords (the user: "axes and similar bladed weapons should … cleave")
      cleaves: false,
    }, extra || {});
    if (S.hitHalf) S.hitHalf = +(S.hitHalf * MELEE_K).toFixed(2);
    if (S.stabBack) S.stabBack = +(S.stabBack * MELEE_K).toFixed(2);
    return S;
  };
  const two = (g2) => ({ hands: 2, grip2: g2 });
  Object.assign(LOOKS, {
    // swords
    armingsword:   weapon(66, 7, 1.0, 0.13, 0.225, 'edge', 'as'),
    longsword:     weapon(84, 7, 1.2, 0.12, 0.255, 'edge', 'ls'),
    falchion:      weapon(62, 8, 1.1, 0.12, 0.23, 'edge', 'fa', { hitHalf: 4 }),
    sabre:         weapon(70, 7, 0.9, 0.11, 0.21, 'edge', 'sa'),
    rapier:        weapon(84, 6, 0.8, 0.10, 0.17, 'edge', 'ra'),
    // greatswords (two hands)
    greatsword:    weapon(100, 8, 2.2, 0.06, 0.285, 'edge', 'gs', Object.assign({ cleaves: true, noSlide: true }, two(0.2))),
    claymore:      weapon(108, 8, 2.4, 0.06, 0.275, 'edge', 'cl', Object.assign({ cleaves: true, noSlide: true }, two(0.2))),
    flamberge:     weapon(118, 8, 2.6, 0.05, 0.26, 'edge', 'fl', Object.assign({ cleaves: true, noSlide: true }, two(0.2))),
    // daggers
    dagger:        weapon(30, 6, 0.5, 0.18, 0.35, 'edge', 'dg'),
    stiletto:      weapon(31, 6, 0.4, 0.18, 0.34, 'edge', 'st'),
    kris:          weapon(36, 6, 0.5, 0.16, 0.35, 'edge', 'kr'),
    // spears (one hand — the user's pick; held low on the shaft, 0.2 — the user: held "quite high up and it makes their range actually quite lacklustre")
    //   …and both hands on it while the other hand is free (the user, 2026-10-14), the second further up the shaft; a quick stab draws back further
    spear:         weapon(120, 6, 1.4, 0.20, 0.89, 'edge', 'sp', { twoFree: true, grip2: 0.42, stabBack: 26 }),
    wingedspear:   weapon(124, 6, 1.6, 0.20, 0.85, 'edge', 'ws', { twoFree: true, grip2: 0.42, stabBack: 26 }),
    trident:       weapon(122, 6, 1.7, 0.20, 0.85, 'edge', 'tr', { hitHalf: 6, twoFree: true, grip2: 0.42, stabBack: 26 }),
    // axes (they carve — the user's pick)
    handaxe:       weapon(44, 6, 1.0, 0.12, 0.76, 'edge', 'ha', { right: 'chop', cleaves: true, hitHalf: 7 }),
    beardedaxe:    weapon(60, 6, 1.4, 0.10, 0.70, 'edge', 'ba', { right: 'chop', cleaves: true, hitHalf: 8 }),
    steelaxe:      weapon(52, 6, 1.5, 0.11, 0.72, 'edge', 'sx', { right: 'chop', cleaves: true, hitHalf: 7, back: true }),
    crescentaxe:   weapon(58, 6, 1.6, 0.10, 0.70, 'edge', 'cx', { right: 'chop', cleaves: true, hitHalf: 9 }),
    battleaxe:     weapon(64, 6, 1.8, 0.10, 0.68, 'edge', 'bx', { right: 'chop', cleaves: true, hitHalf: 9 }),
    greataxe:      weapon(104, 7, 2.6, 0.05, 0.80, 'edge', 'ga', Object.assign({ right: 'chop', cleaves: true, hitHalf: 11, back: true }, two(0.22))),
    greatbattleaxe: weapon(110, 7, 3.0, 0.05, 0.78, 'edge', 'gb', Object.assign({ right: 'chop', cleaves: true, hitHalf: 12 }, two(0.2))),
    daneaxe:       weapon(118, 6, 2.2, 0.05, 0.82, 'edge', 'da', Object.assign({ right: 'chop', cleaves: true, hitHalf: 10 }, two(0.25))),
    executioner:   weapon(100, 7, 3.2, 0.05, 0.74, 'edge', 'ex', Object.assign({ right: 'chop', cleaves: true, hitHalf: 12 }, two(0.2))),
    // clubs
    club:          weapon(50, 8, 1.4, 0.12, 0.55, 'blunt', 'cb', { hitHalf: 4, mark: 'rod', mat: 'wood' }),
    spikedclub:    weapon(52, 8, 1.6, 0.12, 0.60, 'blunt', 'sc', { hitHalf: 6, nicks: true, mark: 'spikes', mat: 'wood' }),
    greatclub:     weapon(96, 10, 2.8, 0.05, 0.55, 'blunt', 'gc', Object.assign({ hitHalf: 6, mark: 'rod', mat: 'wood' }, two(0.2))),
    // maces and flails
    mace:          weapon(52, 7, 1.6, 0.12, 0.76, 'blunt', 'mc', { hitHalf: 6, nicks: true, mark: 'flange' }),
    morningstar:   weapon(56, 7, 1.8, 0.12, 0.78, 'blunt', 'ms', { hitHalf: 7, nicks: true, mark: 'spikes' }),
    flail:         weapon(62, 6, 1.7, 0.12, 0.82, 'blunt', 'fs', { hitHalf: 6, nicks: true, spin: true, mark: 'spikes' }),   // (spin: right whirls it — no stab; 2026-10-15)
    // hammers (they crack ground — the user's pick)
    warhammer:     weapon(60, 7, 1.5, 0.11, 0.82, 'blunt', 'wh', { hitHalf: 9, nicks: true, cracks: true, mark: 'face', back: true }),
    maul:          weapon(100, 10, 3.0, 0.05, 0.85, 'blunt', 'ml', Object.assign({ hitHalf: 12, cracks: true, mark: 'face' }, two(0.2))),
    runedhammer:   weapon(106, 10, 3.2, 0.05, 0.80, 'blunt', 'rh', Object.assign({ hitHalf: 13, cracks: true, mark: 'face' }, two(0.21))),
  });
  // ── POLEARMS (2026-10-20, plan file §5z41 — the user picked all eleven; looks `scratchpad/look/items/polearms/index.html`). ALWAYS BOTH
  //    HANDS (the user's pick). `pole` = a long two-handed weapon: it rests upright with its butt on the ground (`rest: 'pole'`, 16n
  //    `wieldRestPose`) and its swing turns about a point between the hands (16s `armAt`, Weapons → "Polearms swing about a point between
  //    the hands"). Grips are where the model's wraps are. Round 2 (§5z43): `both` (the hook on halberd, bill, Lucerne hammer · the
  //    staff's other end · the poleaxe's hammer face), `brace` (the pike), `pullCut` (the scythe).
  const pole = (g2, extra) => Object.assign({ pole: true, rest: 'pole' }, two(g2), extra || {});
  Object.assign(LOOKS, {
    quarterstaff:  weapon(150, 5, 1.6, 0.30, 0.82, 'blunt', 'qs', pole(0.56, { hitHalf: 3, mark: 'rod', mat: 'wood', right: 'stab', ends: 2, noSlide: true })),
    pike:          weapon(230, 4, 2.2, 0.12, 0.95, 'edge', 'pk', pole(0.34, { hitHalf: 2, stabBack: 30, brace: true, inFrom: 0.42 })),
    glaive:        weapon(136, 6, 2.2, 0.10, 0.80, 'edge', 'gv', pole(0.38, { hitHalf: 5, cleaves: true })),
    naginata:      weapon(132, 6, 1.8, 0.10, 0.74, 'edge', 'ng', pole(0.40, { hitHalf: 4 })),
    guandao:       weapon(128, 7, 2.8, 0.12, 0.78, 'edge', 'gd', pole(0.42, { hitHalf: 10, cleaves: true })),
    halberd:       weapon(136, 7, 2.6, 0.10, 0.79, 'edge', 'hd', pole(0.38, { hitHalf: 15, cleaves: true, both: 'hook', hookBack: true, back: true })),
    bardiche:      weapon(128, 7, 2.8, 0.08, 0.57, 'edge', 'bd', pole(0.36, { hitHalf: 16, cleaves: true })),
    poleaxe:       weapon(112, 7, 2.4, 0.10, 0.82, 'edge', 'px', pole(0.40, { hitHalf: 12, cleaves: true, both: 'hammer', back: true })),
    // (blunt, but its long top spike stabs and pierces — a puncture, not a cut)
    lucerne:       weapon(130, 7, 2.6, 0.10, 0.80, 'blunt', 'lh', pole(0.38, { hitHalf: 12, right: 'stab', pierces: true, nicks: true, cracks: true, mark: 'spikes', both: 'hook', hookBack: true, back: true })),
    bill:          weapon(136, 7, 2.4, 0.10, 0.72, 'edge', 'bi', pole(0.38, { hitHalf: 16, cleaves: true, both: 'hook', back: true })),
    // (no point to stab with: right swings it, both buttons are the heavy blow)
    scythe:        weapon(130, 6, 2.0, 0.08, 0.92, 'edge', 'sy', pole(0.46, { hitHalf: 30, right: 'chop', noSlide: true })),
  });

  // ── BOWS (2026-10-20, plan file §5z38 piece 2 — looks agreed in four rounds of renders, `scratchpad/look/items/bow/index.html`; the models
  //    are client art, 16r `WM`, ported from `scratchpad/make_bow_renders.js`). Its LONG AXIS is the stave, tip to tip; held in its middle.
  //    The bow is in the OFF hand and the MAIN hand works the string (the user's words): both hands while it is out (`hands: 2`). Its own
  //    buttons (client 16w): left held draws, let go looses, right nocks an arrow / lets the string down, the wheel picks the arrow.
  //    Out, it is held up turned to the pointer; H = low by your side (`rest: 'low'`). It strikes nothing and cuts nothing.
  //    `bow` = its model's name in 16r. Made at BOW_K of the melee family's size (the user: "a little too big") — the Weapons tab's
  //    "Bows — …" → "Bow size (×)" is a test dial on top, and the arrows scale with the bow.
  const BOW_K = 0.8;
  // (2026-10-20, piece 3 played — the user: "Different bows could have different draw times and different reach, as well as the force the arrow is
  //   shot at … some tradeoff between the force/reach and the draw time, so a lighter bow draws faster but shoots less far and is less powerful.
  //   However, some of the rarer bows could be good in both areas") — `drawMs` (to full draw) and `power` (× the arrow's speed and its hurt)
  const bowE = (L, wt, tag, drawMs, power) => ({ drawMs, power, w: Math.round(L * MELEE_K * BOW_K), h: 3, wt, content: '🏹', tag, lenDial: false, model3d: true, bow: true,
    grip: 0.5, rest: 'low', aimsAtRest: true, scheme: 'P', offTilt: { beside: 0, back: 0, raised: 0 }, hands: 2,
    hurtFrom: 1, hurtPad: 0, carves: false, pierces: false, sticks: false, fire: false, strikes: false, mat: 'wood', icon: 1.15 });
  Object.assign(LOOKS, {
    // (light and quick → heavy and slow; the two rare ones, elven and ebon, are quick AND strong)
    shortbow: bowE(84, 0.6, 'sb', 600, 0.75), horsebow: bowE(82, 0.6, 'hb', 650, 0.85), recurve: bowE(96, 0.7, 'rc', 800, 0.95),
    bonebow: bowE(90, 0.8, 'nb', 900, 1.05), longbow: bowE(118, 0.8, 'lb', 1150, 1.15),
    elvenbow: bowE(104, 0.6, 'eb', 650, 1.12), ebonbow: bowE(94, 0.8, 'ob', 750, 1.18),
  });
  // (…and the size of an ARROW at the bow's own scale — client 16w draws them nocked and in the quiver)
  const ARROW_W = Math.round(60 * MELEE_K * BOW_K);
  // ⭐ ARROWS (2026-10-20, plan file §5z38 piece 3): in the pouch a stack (server/items.js, kind 'ammo'); LOOSED, a real object with one of these
  //   looks — it flies point first, sticks where a thrown blade would, wounds, is stopped by a shield, and E puts it back in your pouch. It is
  //   never taken into a hand (`arrow`). Its model is 16r's, keyed by the same id.
  //   (the user: "The different arrow types could also have an effect on damage/reach/fly speed") — `speedK` × its speed, `gravK` × how hard it
  //   falls, `dmgK` × its hurt: a field point is the plain one, a bodkin flies a little truer, a broadhead hurts most but drops, an elven one flies
  //   fast and flat
  //   (arrows round 3, the user: "the arrow wounds are larger than the actual arrow … the different arrows should create different wounds based on
  //   their tips … no larger than the tip and should match the shape") — `cut` = [how wide its head is, in the model's units of a 60-long arrow
  //   (16r `arrowParts`), 1 = a round point that PUNCTURES · 0 = a flat blade that leaves a SLIT as wide as it] — 16o sizes the wound from it
  const arrowE = (tag, speedK, gravK, dmgK, cut) => ({ speedK, gravK, dmgK, cut, w: ARROW_W, h: 2, wt: 0.3, content: '➵', tag, lenDial: false, model3d: true, arrow: true,
    grip: 0.08, rest: 'belt', aimsAtRest: false, scheme: 'P', offTilt: { beside: 0, back: 0, raised: 0 },
    hurtFrom: 0.85, hurtPad: 0, carves: false, pierces: true, sticks: true, fire: false, strikes: false, mat: 'wood', icon: 1.1 });
  Object.assign(LOOKS, { arrow_bodkin: arrowE('ab', 1.06, 0.9, 1, [1.8, 1]), arrow_broad: arrowE('ar', 0.93, 1.2, 1.35, [5.2, 0]), arrow_field: arrowE('af', 1, 1, 0.8, [1.56, 1]), arrow_elven: arrowE('ae', 1.12, 0.75, 1.15, [3.4, 0]) });
  // ⭐ (magic 7a, 2026-11-20) THE ICE SHARD the Frost spell makes (spells.js `iceshard`): flown, stuck and wounding as an arrow — but never an item (no pouch, no hand) and it MELTS
  //   (the server takes it away after the spell's `secs`). A round point that punctures. Its model is 16r's `iceshard`.
  LOOKS.iceshard = Object.assign(arrowE('is', 1, 1, 1, [2.4, 1]), { w: Math.round(ARROW_W * 0.62), content: '❄', mat: 'glass', shard: true, hurtFrom: 0.7 });
  // ⭐ (2026-12-06, CLIMBING — pitons + rope + harness, part 1) A PITON hammered into the rock (client 16zza `climbHamStep`): never flown, never in a hand — put straight
  //   into the rock beside you and stuck there (`sticks`, `obj-stick`), its point (+x) in, its eye out. Its model is 16r's `piton`. `piton`: E takes it out, not into a hand.
  LOOKS.piton = Object.assign(arrowE('pt', 1, 1, 0, [1, 0]), { w: 12, h: 3, wt: 0.15, content: '⚲', mat: 'steel', arrow: false, piton: true, hurtFrom: 0.42, pierces: false });
  // ⭐ (2026-12-06, CLIMBING — HANDHOLDS) A CLIMBING HOLD hammered in as a piton is (client 16zza): an iron STAPLE — two legs into the rock (+x), the rung across them outside
  //   (along the depth) that a hand grips and a foot stands on. Its model is 16r's `climbhold`. `climbHold`: gripped and stood on, E takes it out.
  LOOKS.climbhold = Object.assign(arrowE('ch', 1, 1, 0, [1, 0]), { w: 12, h: 5, wt: 0.3, content: '⊐', mat: 'steel', arrow: false, piton: true, climbHold: true, hurtFrom: 0.9, pierces: false });

  // ⭐ THROWABLES (2026-10-21, plan file §5z54 — the user's pick after polearms; looks agreed over two rounds, `scratchpad/look/items/throwables/`).
  //    A STACK in the pouch (server/items.js `stack`) with ONE in your main hand as the real object: throwing it spends it, and the next one comes
  //    to hand. Their buttons (client 16x): LEFT held winds up an overarm throw (longer = harder and flatter), let go throws · MIDDLE = an underarm
  //    lob · RIGHT = the thing's own move (a blade stabs or chops, as a dagger does), or cancels a wind-up.
  //    `throwable` = one of these · `thrDmg` = what it does when it goes IN somebody (light things hurt little by weight × speed) ·
  //    `spinFly` = it turns end over end in flight (rad a step) instead of flying point first — it sticks when its head end leads ·
  //    `stickAny` = any point of it sticks (a star: it spins flat, every point is a point).
  //    Piece 1 = the thrown blades: they fly, stick, wound and bleed as a thrown sword does, and E puts one lying or stuck back in the pouch.
  const thrown = (L, h, wt, grip, hurtFrom, tag, extra) => weapon(L, h, wt, grip, hurtFrom, 'edge', tag, Object.assign({ throwable: true, carves: false, icon: 1.1 }, extra || {}));
  Object.assign(LOOKS, {
    //    `thrK` = how fast and far it is thrown, 1 = as fast as anything can be (another weapon's comes from its weight — client 16m `carryThrowWf`) ·
    //    `thrGk` = how much it drops in flight, × the throw's gravity (light throwing things nearly flat — 16m `carryThrowG`) (§5z55).
    //    `right: 'chop'` on a throwable = right SWINGS it as an axe swings (the tomahawk — the user: "swinging them like an axe, not a poke").
    throwknife: thrown(24, 4, 0.35, 0.2, 0.36, 'tk', { thrDmg: 3, thrK: 1, thrGk: 0.4 }),
    kunai:      thrown(27, 5, 0.45, 0.25, 0.41, 'ku', { thrDmg: 4, thrK: 0.95, thrGk: 0.5 }),
    dart:       thrown(19, 3, 0.15, 0.48, 0.62, 'dr', { thrDmg: 2, thrK: 1, thrGk: 0.35 }),
    throwstar:  thrown(15, 15, 0.25, 0.5, 0, 'xs', { thrDmg: 2, thrK: 1, thrGk: 0.35, stickAny: true, hitHalf: 7 }),
    javelin:    thrown(100, 4, 1.1, 0.45, 0.88, 'jv', { thrDmg: 6, thrK: 0.9, thrGk: 0.6 }),
    tomahawk:   thrown(38, 6, 0.7, 0.16, 0.76, 'tm', { thrDmg: 5, thrK: 0.8, thrGk: 0.75, spinFly: 0.42, right: 'chop', hitHalf: 6, cleaves: true }),
  });
  // ⭐ THROWABLES, PIECE 2: EXPLOSIVES (2026-10-21, plan file §5z58 — the user's picks: the bomb, the PLAIN dynamite, the normal bundle, the TAR BALL).
  //    The Level bomb's own machinery (client 16b `bombBlast`, server `armBomb`): the object carries a FUSE (`boom`, seconds — what makes anything go
  //    up), RIGHT lights it in your hand (held too long it goes off there), and one thrown unlit is lit as it leaves your hand. When the fuse is done
  //    everybody's screen blasts it where it is; the one who lit it digs the hole; the server takes the spent object away.
  //    `blastR` = how far the blast reaches (px) · `blastF` = how hard it throws you · `dig` = the hole, × the blast's reach · `sticky` = it sticks
  //    to whatever it hits — rock, a crate, a person (on them, not in them) — and goes off there.
  //    They are blunt to hold (right is the fuse, not a strike) and heavier than the blades, so they fly in a rounder arc.
  // (§5z77 — the user: "flashbang fuses are too short. I think most things should have the same fuse time, except molotovs, so that players can learn the
  //   timing more easily") — ONE fuse for every explosive (the Molotov's rag is its own, `fuse` 15s)
  const THR_FUSE = 3;
  const boomE = (L, h, wt, grip, tag, boom, blastR, blastF, dig, extra) => weapon(L, h, wt, grip, 1, 'blunt', tag, Object.assign({ throwable: true, boom, blastR, blastF, dig,
    daze: false, right: 'light', icon: 1.1, mat: 'iron',
    // (§5z59 — the user: "they are held sideways in the player's hand, rather than upright") — held UPRIGHT at your side, fuse up, as a torch rests
    // (§5z67 — the user: "thrown items like bombs and so on should follow your pointer in your hand, but you could press H to set them to a more neutral
    //   mode like with weapons") — they follow the pointer now (`aimsAtRest`), and H rests them upright at your side
    //   (§5z68 — "they should still stay upright, just the hand should move") — `holdUpright`: the hand follows the pointer, the thing stays upright
    rest: 'upright', aimsAtRest: true, holdUpright: true }, extra || {}));
  // (§5z59 — the user: "the explosion size doesn't change enough across the different explosives") — spread wide: dynamite a small bang that digs deep, the
  //   bundle more than twice the bomb. `blastD` = × the blast's hurt.
  Object.assign(LOOKS, {
    thbomb:    boomE(22, 14, 0.9, 0.3, 'bm', THR_FUSE, 110, 20, 0.4, { thrK: 0.8, thrGk: 0.9, blastD: 1 }),
    dynamite:  boomE(26, 5, 0.6, 0.35, 'dy', THR_FUSE, 55, 9, 1.5, { thrK: 0.9, thrGk: 0.75, mat: 'wood', blastD: 0.6 }),
    dynbundle: boomE(27, 9, 1.4, 0.35, 'db', THR_FUSE, 240, 40, 0.5, { thrK: 0.65, thrGk: 1.0, mat: 'wood', blastD: 1.6 }),
    tarball:   boomE(21, 13, 0.8, 0.3, 'tb', THR_FUSE, 85, 14, 0.45, { thrK: 0.8, thrGk: 0.9, sticky: true, sticks: true, stickAny: true, mat: 'wood', blastD: 0.85 }),
  });
  // ⭐ THROWABLES, PIECE 3 PART A (2026-10-21, plan file §5z62 — looks agreed over five rounds of renders, `scratchpad/look/items/throwables/effects/`):
  //    two more on the explosives' FUSE, each its own kind of BURST (`burst`, client 16x): no hurt, no hole, nothing set alight or off.
  //    PRESSURE BOMB (the user: the gust flask "less magic … some sort of pressure bomb … that pushes outward"; P1, the brass canister; V1, the vapour
  //    burst) — `burst: 'push'`: it hisses from its valve while the fuse runs, then bursts in white vapour and dust, throwing people and loose things
  //    outward (`blastR`, `blastF`) and hurting nobody.
  //    FLASH-BANG (C, the painted stripe) — `burst: 'flash'`: a bang and a white flash that lights everything; whoever can SEE it within `blastR` and
  //    was facing it is whited out (the afterimage) and dazed (eyes screwed shut, then blinking it off — D2); facing away, only a glare.
  Object.assign(LOOKS, {
    canister:  boomE(21, 9, 0.8, 0.3, 'pc', THR_FUSE, 130, 16, 0, { burst: 'push', thrK: 0.8, thrGk: 0.9, blastD: 0, mat: 'iron' }),
    flashbang: boomE(20, 8, 0.5, 0.3, 'fx', THR_FUSE, 300, 0, 0, { burst: 'flash', thrK: 0.9, thrGk: 0.8, blastD: 0, mat: 'iron' }),
  });
  // ⭐ PIECE 3 PART B1 (2026-10-21, plan file §5z65): THE MOLOTOV — a bottle with a burning rag that BREAKS on whatever it meets (`breaks: 'fire'`,
  //    client 16x `thrBreak`; server `thr-break`): a whoomp of burning fuel thrown on with the bottle's momentum, burning drops flung out that light the
  //    ground / a wall / a person where they land, the fire creeping outward from each, the edges dying first (round 4 of the renders). Not liquid.
  //    `sticks` + `stickAny` = it flies along its path and is looked for at its leading end, as a thrown star is — it breaks there instead of sticking.
  Object.assign(LOOKS, {
    molotov: weapon(27, 9, 0.7, 0.3, 1, 'blunt', 'mo', { iconUp: true, throwable: true, breaks: 'fire', sticks: true, stickAny: true, carves: false, daze: false, icon: 1.1,
      thrK: 0.8, thrGk: 0.9, rest: 'upright', aimsAtRest: true, holdUpright: true, fuse: 15 }),   // (§5z67) follows the pointer (H rests it) · lit, its rag burns 15s, then it bursts where it is
    // ⭐ PIECE 3 PART B2 (2026-10-21, plan file §5z69): THE GREASE FLASK — a corked flask of dark grease that BREAKS as the Molotov does (`breaks: 'grease'`):
    //    whoever it strikes is SOAKED (the coat sweeps across them from the hit, runs down, drips into a puddle — round 5 of the renders), the spray lands
    //    round about as grease on the ground's cells. Greased = slippery, and what is greased BURNS much harder. Nothing to light: right does nothing.
    //    (held by its NECK — `grip` 0.7: at 0.3, as the Molotov, the hand covered its whole belly)
    greaseflask: weapon(26, 12, 0.75, 0.7, 1, 'blunt', 'gf', { iconUp: true, throwable: true, breaks: 'grease', sticks: true, stickAny: true, carves: false, daze: false, icon: 1.1,
      thrK: 0.8, thrGk: 0.9, rest: 'upright', aimsAtRest: true, holdUpright: true }),
    // ⭐ PIECE 3 PART C (2026-10-21, plan file §5z72): THE FROST FLASK (the user's F1 — "frosted and held still; water within reach turns to ice") and
    //    THE SMOKE FLASK (B — "part of sight"). Both break the same way; `reach` = how far the frost goes (px), `hold` = how long somebody is frozen (s).
    frostflask: weapon(26, 12, 0.75, 0.7, 1, 'blunt', 'ff', { iconUp: true, throwable: true, breaks: 'frost', reach: 56, hold: 2.5, sticks: true, stickAny: true, carves: false, daze: false, icon: 1.1,
      thrK: 0.8, thrGk: 0.9, rest: 'upright', aimsAtRest: true, holdUpright: true }),
  });
  // (§5z73 — the user: "It should also look more like a real smoke bomb, rather than a flask, in the same vein as the flash-bang") THE SMOKE BOMB: a can on
  //    the explosives' fuse (right lights it), whose burst is a cloud VENTED where it goes off (`burst: 'smoke'`, client 16x `thrSmokeFx`) — no blast
  //    (§5z74 — "it should actually come out of the grenade, and it shouldn't just disappear") the can STAYS for `vent` s after its fuse (server
  //    `bombItemSweep`; client `bombGone`), lying and rollable, the cloud pouring out of wherever it is; then it is taken away
  Object.assign(LOOKS, {
    smokebomb: boomE(21, 9, 0.6, 0.3, 'sk', THR_FUSE, 0, 0, 0, { burst: 'smoke', vent: 14, thrK: 0.9, thrGk: 0.8, blastD: 0, mat: 'iron' }),
  });
  // ⭐ PIECE 4 (2026-10-22, plan file §5z76 — the user's answers): THE FUN ONES.
  //    THE DODGEBALL — a rubber ball that BOUNCES (its object's `lbnc`, server/items.js), hurts nobody: a hit is a BUMP (H1 — a small shove and a
  //    rubbery wobble, client 16x `thrBallHit`), and a bare-handed PARRY facing it CATCHES it as an arrow is caught (`catches`: into the catcher's
  //    hand). Right does nothing. Held cupped at its edge (round 1's hand).
  //    THE EGG — it BREAKS on whatever it meets (`breaks: 'egg'`, the flasks' way): E2, a realistic splat — clear glossy white, a soft yolk — and
  //    EGG-SIZED (the user: "it's also way too big. It should be appropriate to the size of the egg"); on a body it runs down and the yolk slides off
  //    (client 16x `thrEggStart`). Nothing on your screen when it hits your face (F0).
  Object.assign(LOOKS, {
    dodgeball: weapon(22, 22, 0.45, 0.12, 1, 'blunt', 'zb', { throwable: true, ball: true, catches: true, carves: false, daze: false, icon: 1.1,
      thrK: 0.85, thrGk: 0.85, rest: 'upright', aimsAtRest: true, holdUpright: true, mat: 'wood' }),
    egg: weapon(9, 7, 0.12, 0.35, 1, 'blunt', 'ze', { throwable: true, breaks: 'egg', sticks: true, stickAny: true, carves: false, daze: false, icon: 1.1,
      thrK: 0.85, thrGk: 0.9, rest: 'upright', aimsAtRest: true, holdUpright: true }),
  });
  // ⭐ LIGHTS, PIECE 1 (2026-10-22, plan file §5z96 — the user's F1, the aluminium flashlight). One-handed, in either hand. `lamp` = it carries
  //    a LAMP (client 16y): `at` = where its light comes out, as a fraction of its length from the butt (the lens), `col` = its light's colour
  //    (0..1, brightest channel 1 — a cold white), `cone` = it shines in a cone along its length (the width, power, reach, glow, bounce and
  //    beam in the air are Items → "The flashlight" dials). Its beam follows the pointer in either hand (`aimsAtRest`; the off hand too —
  //    16p), RIGHT switches it on and off (`right: 'switch'` — on and off is the object's server record, `torch-out`'s `out`, so every
  //    screen agrees), BOTH buttons are a light club hit, MIDDLE throws it; lying, it stays on and shines the way it points. It never runs out.
  Object.assign(LOOKS, {
    flashlight: weapon(21, 5.6, 0.5, 0.36, 0.6, 'blunt', 'fz', { content: '🔦', lamp: { at: 20.1 / 21, r: 2.8 / 21, col: [0.88, 0.93, 1], cone: true },   /* (r: its head's half-width, a fraction of its length — the lens glow's size) */
      right: 'switch', daze: false, hitHalf: 3, icon: 1.1, mat: 'steel',
      // (§5z98, the user) H rests it pointing the way you face (`rest: 'level'`); in the OTHER hand it is held up as the torch is (its tilts), raised to the pointer
      //   while right is held, switched by a double click (client 16p `handOffRight`)
      // (§5z99, the user: "it should point in the direction you are facing, not straight up") — its off-hand tilts are a quarter turn from upright: level, the
      //   way you face, at every rest (a hair short of a quarter, so crossing in front it turns over the top, not under)
      rest: 'level', offTilt: { beside: 1.55, back: -1.55, raised: 1.55 } }),
  });
  // ⭐ LIGHTS, PIECE 2 (2026-10-24, plan file §5z96 — the user's L2, the STORM LANTERN). A light you carry WITHOUT A HAND: `belt` = H clips it to your
  //    belt (client 16y `lanternToBelt`; picking its number again, or H with your main hand empty, brings it back). `lamp.round` = a ROUND light, not a
  //    cone — as strong as a torch (the user's A2), warm; it NEVER burns anything (no `fire`). RIGHT = the SHUTTER (`right: 'switch'` — the flashlight's
  //    switch: the object's `out`). Held by its BAIL at the top (`grip` 0.96), so it HANGS from your fist (`rest: 'hang'`, `holdUpright`); LEFT held =
  //    held out towards the pointer (scheme P with `aimsAtRest` false — the torch's way); MIDDLE lobs it. It BREAKS when it hits something hard
  //    (`breaks: 'oil'`, client 16x — a small Molotov's splash of burning oil, always burning: the wick is lit; `oilK` = its size against a Molotov's).
  Object.assign(LOOKS, {
    lantern: weapon(34, 15.3, 0.5, 0.96, 0.6, 'blunt', 'ln', { iconUp: true, content: '🏮', lamp: { at: 9.4 / 25, r: 4.4 / 25, col: [1, 0.86, 0.62], round: true }, belt: true,
      right: 'switch', breaks: 'oil', oilK: 0.35, sticks: true, stickAny: true, daze: false, carves: false, icon: 1.1, mat: 'iron', strikes: false,   /* (sticks + stickAny: thrown, it is looked for along its path and BREAKS on what it meets, as the bottles do) */
      scheme: 'P', aimsAtRest: false, holdUpright: true, rest: 'hang', offTilt: { beside: 0, back: 0, raised: 0 } }),
  });
  // ⭐ LIGHTS, PIECE 4 (2026-10-24, plan file §5z96 — the user's R1 road flare and G1 glowsticks). THROWABLES (a stack in the pouch, one in the hand — the
  //    throwables' buttons: left throws, middle lobs, RIGHT STRIKES / CRACKS it — client 16x `thrPress`; server `thr-light`). `lamp.lit` = it shines only once
  //    struck (the object's `lit`, not the flashlight's switch). Their light is FULLY COLOURED (the user's D3). Dials: Items → "Flares and glowsticks".
  //    THE FLARE: `burn` s after it is struck it has burnt out and is gone (the server takes it away); while it burns it SETS THINGS ALIGHT that its burning end
  //    touches, as a lit torch lying there does (client 16y `flareStep`). THE GLOWSTICKS (`glow`): four colours as a stand-in, never run out, burn nothing.
  const glowStick = (col) => weapon(20, 2.2, 0.08, 0.5, 1, 'blunt', 'gs', { throwable: true, glow: true, lamp: { at: 0.5, r: 0.06, col, round: true, cfg: 'glow', lit: true },
    carves: false, daze: false, icon: 1.1, thrK: 0.9, thrGk: 0.9, rest: 'upright', aimsAtRest: true, holdUpright: true, mat: 'wood' });
  Object.assign(LOOKS, {
    flare: weapon(24, 3.6, 0.15, 0.3, 1, 'blunt', 'fl', { throwable: true, flare: true, burn: 60, lamp: { at: 21 / 22, r: 1.6 / 22, col: [1, 0.22, 0.14], round: true, cfg: 'flare', lit: true },
      carves: false, daze: false, icon: 1.1, thrK: 0.85, thrGk: 0.9, rest: 'upright', aimsAtRest: true, holdUpright: true, mat: 'wood' }),
    glowg: glowStick([0.55, 1, 0.4]), glowy: glowStick([0.95, 1, 0.35]), glowc: glowStick([0.4, 0.92, 1]), glowp: glowStick([1, 0.45, 0.85]),
  });
  // ⭐ LIGHTS, PIECE 3 (2026-10-24, plan file §5z96 — the user's H1, the LED headlamp). WORN: `wear` = RIGHT puts it on your head (the stand-in for worn gear —
  //    client 16y `headWear`): it is then no object, drawn on your face BETWEEN YOUR EYES on a flat band round the head, turning with your face; its beam goes the
  //    way you face, tilted up or down by the pointer (±30° — the user's C2), and into the foreground when you face us. Right with both hands empty takes it off
  //    (as does picking its number again). In a hand it is a small lamp, its beam at the pointer (`lamp.cfg` 'head' = Items → "The headlamp" dials).
  Object.assign(LOOKS, {
    // (§5z132, the user: in your hand "it should be much smaller, consistent with the size it is when on your head") · (§5z133: "It's not really visible in your hand
    //   at all … better if it was held in such a way as to be a bit visible") — CARRIED BY ITS STRAP: the model is the strap's loop (in your fist, `grip` 0.2) and the
    //   lamp beyond it, the lamp about the size it is on your head; 16 px end to end
  //   (2026-12-06, the user: "it shouldn't be held by the band when holding it in the hand") — held by its POD now (`grip` 0.74), the strap trailing behind the hand
    headlamp: weapon(27, 8, 0.15, 0.74, 0.6, 'blunt', 'hl', { content: '🔦', lamp: { at: 13.9 / 14, r: 1.9 / 14, col: [0.92, 0.96, 1], cone: true, cfg: 'head' }, wear: true,
      right: 'switch', daze: false, carves: false, icon: 1.1, mat: 'steel', strikes: false, rest: 'level', offTilt: { beside: 1.55, back: -1.55, raised: 1.55 } }),
  });
  // ⭐ TOOLS, PIECE 1 (2026-10-25, the tools plan `scratchpad/kickoff_tools.md` §4, §13 — looks from `scratchpad/look/items/tools/round2.html`):
  //    THE PICKAXE (two hands) and THE HAND PICK (one hand). Made at their size in the game (`px`, the round-2 sizes — not × MELEE_K). They are weapons
  //    of their kind too (a pick pierces). `dig` = what the tool does when its SWING meets the ground (client 16z) — weapons never touch it:
  //      kind 'pick' — the point EMBEDS where it lands, as far in as `deep` cells (less in harder rock), and you are held there; RIGHT held PRIES:
  //        after `pryMs` (longer in harder rock) the cells it is in and a patch round them come off, each its own pick-up. Which patch, by the swing
  //        (the user: "a vertical swing would … pierce and pry off more terrain … the horizontal swing might only get a few in a horizontal line"):
  //        an overhead swing takes `face` cells down the face and `behind` in the layer behind it; a level swing a row of `row` going in.
  //        LEFT while it is in pulls it out. `pull` = the prise's pulling budget (2026-10-25 round 6): each cell costs 0.5 + 0.5 × strength × what is left
  //        of it (stone 2, earth 1, granite 2.5) — the patch above is only where it may come from (client 16z `toolPrySet`).
  const tool = (px, h, wt, grip, hurtFrom, tag, extra, kind) => {
    const S = weapon(px / MELEE_K, h / MELEE_K, wt, grip, hurtFrom, kind || 'edge', tag, Object.assign({ carves: false, cleaves: false, icon: 1.2, mat: 'iron', tool: true }, extra || {}));
    S.w = px; S.h = h; if (extra && extra.hitHalf) S.hitHalf = extra.hitHalf;   // (px, as made: not the melee family's 0.6)
    return S;
  };
  Object.assign(LOOKS, {
    pickaxe:  tool(40, 3.4, 1.6, 0.1, 0.86, 'pa', Object.assign({ hitHalf: 11.7, right: 'pry', dig: { kind: 'pick', deep: 2, face: 4, behind: 2, row: 3, pryMs: 450, pull: 12 } }, two(0.5))),
    // (piece 2) …its BACK is a hammer poll: the wheel turns it round (`back`), and then it strikes as a small hammer (`dig.back`)
    handpick: tool(24, 3, 0.8, 0.14, 0.82, 'hp', { hitHalf: 8.6, right: 'pry', back: true, dig: { kind: 'pick', deep: 1.25, face: 2, behind: 1, row: 2, pryMs: 320, pull: 6,
      back: { kind: 'hammer', dmg: 0.22, v: [[0, 0], [1, 0]], h: [[0, 0], [0, 1]] } } }),
    // ⭐ (2026-12-05, CLIMBING round 1 — scratchpad/kickoff_climbing.md) THE CLIMBING AXE: one in each hand (the item `climbing_axes` is a pair). A short
    //   curved shaft, a drooping pick (+y — what goes into the rock), a small adze behind, a spike at the foot. `climb` = it plants into rock where you point
    //   and holds you (client 16zza). No `dig`: it digs nothing; swung away from rock it is a light piercing weapon.
    climbaxe: tool(22, 3, 0.6, 0.12, 0.8, 'ic', { hitHalf: 7.5, right: 'stab', climb: { tipIn: 3 } }),
  });
  // ⭐ TOOLS, PIECE 2 (2026-10-25, the tools plan §4c, §13): THE SLEDGEHAMMER (two hands) and THE CLUB HAMMER (one hand) — blunt. `dig` kind 'hammer'
  //   (client 16z `toolHammer`): its swing stops where it meets the ground (no going in) and every blow DAMAGES A PATCH of cells — the user: "the
  //   sledgehammer could do less damage but over a wider area … it might take more hits to break the terrain, but you hit more cells at the same time".
  //   `dmg` = how much of a cell's strength one blow takes (a cell of strength s breaks after s ÷ dmg blows; the middle cell more, brittle rock more);
  //   `v` = the patch on an overhead swing, `h` on a level one, as [along the face (the way it was going), into the ground] from the cell it struck —
  //   round 2's §5 shapes. A cell that breaks comes off as a single pick-up ("knock loose cells off"); one behind a cell still there only cracks.
  Object.assign(LOOKS, {
    sledgehammer: tool(40, 4.6, 2.6, 0.08, 0.86, 'sg', Object.assign({ hitHalf: 5.4, mark: 'face', dig: { kind: 'hammer', dmg: 0.4, shake: 3,
      v: [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, 1], [0, 1], [1, 1]], h: [[-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1], [0, 2]] } }, two(0.5)), 'blunt'),
    clubhammer: tool(18, 3.2, 1.1, 0.15, 0.8, 'ch', { hitHalf: 3.2, mark: 'face', tapMs: 300, dig: { kind: 'hammer', dmg: 0.25, shake: 1.5,
      v: [[-1, 0], [0, 0], [1, 0], [0, 1]], h: [[0, 0], [0, 1], [-1, 0], [-1, 1]] } }, 'blunt'),
  });
  // ⭐ TOOLS, PIECE 3 (2026-10-25, the tools plan §4c, §13): THE CHISEL PAIRS — a club hammer + COLD CHISEL, a wooden MALLET + WOOD CHISEL. Each pair is ONE
  //   item (server/items.js `pair`): the hammer in the main hand, the chisel in the off hand. RIGHT held puts the chisel to the rock where you point; LEFT held
  //   taps the hammer into its end (`tapMs` a tap). `chisel.n` = how many strokes take a cell of strength 1…4 (earth … granite), `wood` = a cell of wood or
  //   timber — exactly one cell, nothing else touched (client 16z `toolChiselStroke`). Damaged rock takes fewer. The chisels strike nothing themselves.
  const CHISEL_TILT = { beside: Math.PI - 0.3, back: -(Math.PI - 0.3), raised: Math.PI - 0.3 };
  Object.assign(LOOKS, {
    // (`offTilt` ≈ π: at rest it hangs EDGE DOWN in the fist, its striking end up, leaning a little forward — the user: "The idle chisel in the off hand is held upside down")
    coldchisel: tool(10, 1.4, 0.15, 0.4, 0.95, 'cz', { hitHalf: 0.8, strikes: false, mat: 'steel', chisel: { n: [2, 3, 5, 7], wood: 3 }, offTilt: CHISEL_TILT }),
    woodchisel: tool(11, 1.8, 0.12, 0.3, 0.95, 'wz', { hitHalf: 0.9, strikes: false, mat: 'steel', chisel: { n: [2, 3, 10, 16], wood: 2 }, offTilt: CHISEL_TILT }),
    // (on its own — left without the chisel set — a mallet is a weak hammer)
    mallet: tool(14, 4, 0.45, 0.15, 0.8, 'mt', { hitHalf: 3, mark: 'face', mat: 'wood', tapMs: 340, dig: { kind: 'hammer', dmg: 0.12, shake: 1,
      v: [[0, 0], [1, 0]], h: [[0, 0], [0, 1]] } }, 'blunt'),
  });
  // ⭐ TOOLS, PIECE 4 (2026-10-25, the tools plan §2 "Shovels", §4c): THE SPADE (two hands, a D handle) and THE SMALL SPADE (one hand, a T grip) — round 2's
  //   models. `spade` = what the blade does (client 16z `toolSpadeMain`): HELD, it is PUSHED along the line from you to the pointer into soft ground, `deep` px
  //   at most, taking `full` s to get there in sand (longer in earthier ground); LET GO, the scoop — up to `n` cells' worth (`SPADE_SOFT`: what a cell costs) from
  //   round the blade's push, `reach` px past the blade and `wide` px either side of it — is thrown back over your shoulder (`thrMs` the lift and flick): LEFT lands
  //   as ground again, RIGHT as pick-ups. In rock: a clang. Not a weapon (the user: "there would be no blunt swing or anything").
  // What a spade goes into, and what each cell of it costs of a scoop (1 = sand): the powders 1, earthy ground 1.5, clay and mud 2. Shared: the server checks a
  //   thrown scoop against it. Earth 1 · Sand 3 · Mud 5 · Snow 8 · Turf 18 · Clay 19 · Peat 20 · Scree 21 · Ash 38 · Gravel 39 · Ooze 90 · Cinder 93
  const SPADE_SOFT = { 1: 1.5, 3: 1, 5: 2, 8: 1, 18: 1.5, 19: 2, 20: 1.5, 21: 1, 38: 1, 39: 1.5, 90: 1.5, 93: 1 };
  Object.assign(LOOKS, {
    // (`hurtFrom` = where the blade starts — it strikes nothing (`strikes: false`), but a fast swing's TRAIL is drawn from there to its end: round 2 had 2, and the
    //   trail was drawn far out past the blade — the user: "The motion blur for the spade … shows much further out than the tip is")
    spade: tool(34, 2, 1.4, 0.03, 0.77, 'sd', Object.assign({ hitHalf: 3.4, strikes: false, spade: { deep: 14, full: 0.45, n: 6, reach: 10, wide: 8, thrMs: 380 } }, two(0.55)), 'blunt'),
    smallspade: tool(18, 1.6, 0.6, 0.04, 0.69, 'sq', { hitHalf: 2.3, strikes: false, spade: { deep: 8, full: 0.32, n: 3, reach: 8, wide: 6, thrMs: 320 } }, 'blunt'),
  });
  // ⭐ TOOLS, PIECE 5 (2026-10-25, the tools plan §1b, §2 "Axes" / "Mattock" / "One piece of metal", §4c): THE FELLING AXE (two hands) and THE HATCHET (one hand) —
  //   `dig` kind 'axe' (client 16z `toolChop`): left a downward chop, right the level felling cut — held, drawn back; let go, it swings to land at the pointer
  //   (round 2; a left click is the quick chop);
  //   where its edge meets wood the chop CUTS INTO the wood it meets (2026-10-29: `dmg` of each cell's strength a chop, broken when used up — it used to break at once) — `v` cells on a downward chop (on along the way the edge was going), `h` in a horizontal
  //   line on a level one — the user: "if you swing vertically down against it it cuts into a cell or two, but if you swing it horizontally into the wood you might
  //   hit 2 or 3 cells in a horizontal line". Wood, timber, charcoal and every plant are cut; soft ground stops it with a thud, rock with a clang. Nothing to pull.
  //   THE MATTOCK (two hands): its pick leads (the pickaxe's numbers); turned round (`back`, the wheel) the ADZE — "a wider pick": `vDeep` = how far in, of `deep`,
  //   on a downward swing (almost nothing), `wide` = the row ACROSS the face a level swing pries, `hardK` = each strength step dearer to pry (best in soft ground).
  //   THE PICK-HEAD AXE (two hands): its axe leads (the felling axe's cut); turned round, a pick a little smaller than the pickaxe.
  Object.assign(LOOKS, {
    // (2026-10-29, the user: wood took one hit — it should take several, so axes can be better or worse) `dmg` = the strength a chop takes off each cell it cuts
    //   (wood takes 2: the felling axe 2 chops, the pick-head axe 3, the hatchet 4); a cell of strength 1 (leaves, plants) still goes at once
    // (round 2, the user: "the level swing cutting away 3 cells seems like too much and it should probably be 2" → felling 1 / 2, hatchet 1 / 1)
    fellingaxe: tool(38, 3, 1.5, 0.08, 0.84, 'fe', Object.assign({ hitHalf: 7, dig: { kind: 'axe', v: 1, h: 2, dmg: 1 } }, two(0.5))),
    hatchet: tool(20, 2.4, 0.7, 0.14, 0.78, 'hc', { hitHalf: 5.6, dig: { kind: 'axe', v: 1, h: 1, dmg: 0.5 } }),
    mattock: tool(40, 3.4, 1.7, 0.1, 0.86, 'mk', Object.assign({ hitHalf: 11, right: 'pry', back: true, dig: { kind: 'pick', deep: 2, face: 4, behind: 2, row: 3, pryMs: 450, pull: 12,
      back: { kind: 'pick', adze: true, deep: 1, vDeep: 0.3, face: 1, behind: 0, row: 1, wide: 5, hardK: 0.6, pryMs: 400, pull: 9 } } }, two(0.5))),
    pickheadaxe: tool(38, 3, 1.6, 0.08, 0.84, 'pq', Object.assign({ hitHalf: 8.8, right: 'pry', back: true, dig: { kind: 'axe', v: 1, h: 2, dmg: 0.7,
      back: { kind: 'pick', deep: 1.75, face: 3, behind: 1, row: 3, pryMs: 420, pull: 10 } } }, two(0.5))),
  });
  // ⭐ TOOLS, PIECE 6 (2026-10-26, the tools plan §1b, §1d, §2 "Grapple"): THE GRAPPLING HOOK ON A ROPE (one hand, ~10 px — round 2's G1) — client 16za.
  //   Its buttons are a throwable's (LEFT held winds up, let go throws, the dotted arc shows where; MIDDLE lobs), but it is no stack: it is the item itself, and
  //   once thrown it is nobody's — anybody may pull its rope or pick it up. Thrown, it takes `hook.len` px of the game's own rope with it, `hook.h` thick (a built
  //   rope is 8), its far end tied to the hook's eye and the near end in the thrower's hands; the spare lies in a heap at their feet and is paid out as it flies.
  //   RIGHT HELD on the rope pulls it in hand over hand; dragged so, its prongs (`tipX` of its length back from the far end, `tipY` px either side) bite into
  //   rock, ice, packed ground or wood they are pulled against, and it holds while pulled the way it bit (the client's dials: Items → "Grappling hook: …").
  Object.assign(LOOKS, {
    grapnel: tool(10, 6, 0.35, 0.16, 1, 'gn', { hitHalf: 3, throwable: true, strikes: false, sticks: false, pierces: false, right: 'none', mat: 'iron',
      hook: { len: 640, h: 4, tipX: 0.24, tipY: 2.4 } }, 'blunt'),
  });
  // ⭐ TOOLS, PIECE 7 (2026-11-03, the tools plan §1b, §1d, §2 "Grapple"): THE GRAPPLE LAUNCHER (one hand, either hand, ~14 px — round 2's G2 with a new grip) — client 16zc.
  //   It fires the player's own grapple ability (16e `grapFire`), the same rope and hook as the Z key. Its one button is the click of whichever hand it is in (left in the main
  //   hand, right in the off hand): press fires · with a rope out a tap lets go and fires again, a hold lets go. The wheel sets the rope's length. It points at the pointer.
  //   `launcher.at` / `launcher.y` = its muzzle, as fractions of its length (16r `M.launcher`).
  Object.assign(LOOKS, {
    launcher: tool(14, 8, 0.6, 0.19, 1, 'gl', { hitHalf: 3, strikes: false, sticks: false, pierces: false, right: 'none', mat: 'steel', rest: 'level', offTilt: { beside: 1.55, back: -1.55, raised: 1.55 },
      launcher: { at: 1, y: -6 / 26 } }, 'blunt'),
  });
  // ⭐ TOOLS, PIECE 8 (2026-11-03, the tools plan §10): THE BUCKETS AND FLASKS — client 16zd, server `vessel-flow`. Hangs from the fist by its bail (the lantern's way); RIGHT held: in liquid it fills, out of
  //   it it tips towards the pointer and pours real liquid. `vessel`: `cap` units (24 = one cell of liquid), `rate` units a second, `holds` the liquids it may take (ranks: 0 lava · 1 quicksand ·
  //   2 brine · 3 acid · 4 water · 5 oil — the user, 2026-11-03: acid only in glass), and the inside of it as fractions of its length: `floor`, `floorR`, `rim`, `rimR`.
  Object.assign(LOOKS, {
    woodbucket: tool(20, 11.5, 0.7, 0.97, 1, 'wb', { content: '🪣', hitHalf: 5, sticks: false, pierces: false, daze: false, right: 'none', mat: 'wood', scheme: 'P', aimsAtRest: false, holdUpright: true, rest: 'hang', offTilt: { beside: 0, back: 0, raised: 0 },
      // (`burn`: 2026-11-03, the user: it catches in lava, as a flare burns, for this many seconds, and is gone. Server `vessel-burn`, client 16zd `vesselBurnStep`)
      vessel: { cap: 96, rate: 64, holds: [1, 2, 4, 5], open: true, bail: true, burn: 6, floor: 1.2 / 26, floorR: 5.6 / 26, rim: 12.6 / 26, rimR: 6.5 / 26 } }, 'blunt'),
    // (increment 2) THE STEEL PAIL: as the bucket, ribbed; it holds lava too (`holds` 0), not acid: only glass does (the user, 2026-11-03).
    steelpail: tool(20, 11.5, 0.8, 0.97, 1, 'vp', { content: '🪣', hitHalf: 5, sticks: false, pierces: false, daze: false, right: 'none', mat: 'steel', scheme: 'P', aimsAtRest: false, holdUpright: true, rest: 'hang', offTilt: { beside: 0, back: 0, raised: 0 },
      vessel: { cap: 96, rate: 64, holds: [0, 1, 2, 4, 5], open: true, bail: true, floor: 1 / 26, floorR: 5.4 / 26, rim: 13 / 26, rimR: 7 / 26 } }, 'blunt'),
    // (increment 2) THE FLASKS, glass: the round flask (2 cells) and the smaller bottle (1 cell; the user: "the flask should be made slightly bigger and should be the one that holds more"), corked, held by the neck (at the belly the hand hid it, as it did the grease flask's): `pivot` = the hand, what they turn about as they tip; `inner` = their inside, from the floor's
    //   middle up to the mouth, as fractions of their length. They hold water, brine, oil, ACID and LAVA (the user, 2026-11-03: lava makes glass, it does not break it), not quicksand (the neck is too narrow). `breaks: 'vessel'` (client 16x, server `thrBreakDo`):
    //   thrown, or dropped hard, what is in it lands as real liquid.
    roundflask: tool(20.9, 9.6, 0.5, 0.549, 1, 'rf', { content: '⚗️', hitHalf: 3, throwable: true, breaks: 'vessel', sticks: true, stickAny: true, strikes: false, pierces: false, daze: false, right: 'none', mat: 'glass', thrK: 0.8, thrGk: 0.9, rest: 'upright', aimsAtRest: true, holdUpright: true, offTilt: { beside: 0, back: 0, raised: 0 },
      vessel: { cap: 48, rate: 32, holds: [0, 2, 3, 4, 5], glass: true, pivot: 0.549, rim: 21.5 / 25.5, rimR: 1.3 / 25.5, inner: [[0.45 / 25.5, 0], [0.45 / 25.5, 2.9 / 25.5], [1.2 / 25.5, 4.5 / 25.5], [2.9 / 25.5, 5.45 / 25.5], [5.6 / 25.5, 5.75 / 25.5], [8.3 / 25.5, 5.35 / 25.5], [10.2 / 25.5, 4 / 25.5], [11.6 / 25.5, 2.2 / 25.5], [12.5 / 25.5, 1.35 / 25.5], [21.5 / 25.5, 1.3 / 25.5]] } }, 'blunt'),
    bottleflask: tool(16.7, 5.8, 0.4, 0.552, 1, 'bf', { content: '🍾', hitHalf: 3, throwable: true, breaks: 'vessel', sticks: true, stickAny: true, strikes: false, pierces: false, daze: false, right: 'none', mat: 'glass', thrK: 0.8, thrGk: 0.9, rest: 'upright', aimsAtRest: true, holdUpright: true, offTilt: { beside: 0, back: 0, raised: 0 },
      vessel: { cap: 24, rate: 24, holds: [0, 2, 3, 4, 5], glass: true, pivot: 0.552, rim: 25.2 / 29, rimR: 1.25 / 29, inner: [[0.5 / 29, 0], [0.5 / 29, 3.5 / 29], [1 / 29, 3.95 / 29], [12 / 29, 3.95 / 29], [13.9 / 29, 3.15 / 29], [15.9 / 29, 1.3 / 29], [25.2 / 29, 1.25 / 29]] } }, 'blunt'),
  });
  // ⭐ MAGIC, STEP 1 (2026-11-16, `scratchpad/kickoff_magic.md` §ROUND 3): THE CATALYSTS — client 16zj, the spells in server/spells.js. `catalyst` = its kind there (cooldown ×, strength ×,
  //   its innate ability); `tip` = where a spell gathers on it, as a fraction of its length from the butt. Catalyst in the MAIN hand: hold LEFT, put the inputs in, RIGHT fires; in the
  //   OFF hand the buttons are swapped. The STAFF (two hands, 64 px — the user: the first ones were "a little too tall") is also a blunt weapon: RIGHT, not casting, swings it.
  //   The wand and the orb do not strike.
  Object.assign(LOOKS, {
    // (step 2b, 2026-11-17, the user: "staffs can be used one-handed … two-handed if nothing is held in the offhand … perhaps stronger when used two-handed") — `twoFree` as a spear: both hands while the other is empty
    magestaff: weapon(64 / MELEE_K, 5, 1.4, 0.30, 0.8, 'blunt', 'ms', { pole: true, rest: 'pole', twoFree: true, grip2: 0.56, hitHalf: 3, mark: 'rod', mat: 'wood', right: 'chop', noSlide: true, catalyst: 'staff', tip: 139 / 150, aimsAtRest: false }),
    magewand: tool(24, 3, 0.15, 0.1, 1, 'mw', { hitHalf: 1.5, strikes: false, sticks: false, pierces: false, daze: false, right: 'none', mat: 'wood', catalyst: 'wand', tip: 1, aimsAtRest: false }, 'blunt'),
    mageorb: tool(19, 10, 0.5, 0.2, 1, 'mo', { hitHalf: 4, strikes: false, sticks: false, pierces: false, daze: false, right: 'none', mat: 'iron', catalyst: 'orb', tip: 20 / 27.5, aimsAtRest: false }, 'blunt'),
  });
  // ⭐ MAGIC, STEP 2 (2026-11-17): THE TOME and THE SCROLL (client 16zj; what is in them: server/spells.js `TOMES`, `SCROLLS`). One item, more than one look, swapped on each screen
  //   (the server's object keeps the first): a TOME is SHUT (`tome_<cover>`: carried hanging from your hand by the top of its spine, the cover to us) or OPEN (`…_open`, while
  //   its holder reads it: held up in front of the face on the hand under the spine, its pages turned to the reader). A SCROLL is ROLLED (`scroll`, carried upright in the fist),
  //   UNROLLED (`scroll_open`, while the starting button is held: hung from its top rod in front of the face, the writing to the reader) and then BURNING as its spell leaves
  //   (`scroll_b1` … `scroll_b4`, less of the sheet each). `tip` = where the practice signs / the spell gather, as a fraction of its length.
  { const TOMEX = { hitHalf: 4, strikes: false, sticks: false, pierces: false, daze: false, right: 'none', mat: 'wood', aimsAtRest: false };
    for (const cov of ['hearth', 'scorched', 'wayfarer', 'master']) {
      // (step 2c, the user with photos of people carrying books: "held in the middle of the spine … tucked upwards along their arm") — `rest: 'carry'` (client 16zj `magicRestPose`)
      LOOKS['tome_' + cov] = tool(14, 9.5, 0.4, 0.5, 1, 'tm', Object.assign({ tome: cov, rest: 'carry', tip: 0.5, offTilt: { beside: 0, back: 0, raised: 0 } }, TOMEX), 'blunt');
      LOOKS['tome_' + cov + '_open'] = tool(14, 9.5, 0.4, 0.3, 1, 'tm', Object.assign({ tome: cov, open: true, rest: 'read', tip: 0.55, offTilt: { beside: 0, back: 0, raised: 0 }, stateOf: 'tome_' + cov }, TOMEX), 'blunt');   // (`stateOf`: a look the item takes on, not an item — the build menu leaves it out)
    }
    const SCX = { hitHalf: 2.2, strikes: false, sticks: false, pierces: false, daze: false, right: 'none', mat: 'wood', aimsAtRest: false, scroll: true };
    // (step 2b) one family of looks a scroll's SPELL (`scroll_<spell>`: its back shows the spell's school sign and its tier — the user: "so that other players can see"), and the plain `scroll`.
    //   `rest: 'read'` = held up in front of the face (client 16zj `magicReadRest`), turned round you as any resting thing (16n / 16p). A scroll is held in the OFF hand with the other free
    //   (it casts from that hand): client 16p `handWant`.
    //   ⚠️ held.js is inlined in the client BEFORE spells.js, so the spells are listed here — one per spells.js `SCROLLS` entry (server/items.js refuses to start if one is missing)
    for (const base of ['scroll', 'scroll_firebolt', 'scroll_greatbolt', 'scroll_gust', 'scroll_lightorb']) {
      LOOKS[base] = tool(14, 4.4, 0.1, 0.5, 1, 'sc', Object.assign({ rest: 'upright', tip: 1 }, SCX), 'blunt');
      // (step 2d, the user: held from the TOP rod "makes more sense") hung from its top rod in front of your face, its writing to you, its back (the spell's sign) to everybody else
      for (const k of ['open', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'b10', 'b11', 'b12']) LOOKS[base + '_' + k] = tool(14, 4.4, 0.1, 0.03, 1, 'sc', Object.assign({ rest: 'read', open: true, tip: 0.7, stateOf: base }, SCX), 'blunt');
    }
  }
  const is = (look) => typeof look === 'string' && LOOKS[look] !== undefined;
  const of = (look) => is(look) ? LOOKS[look] : null;
  // an item's object shape, as server/items.js and the wire carry it
  const objOf = (look) => { const L = LOOKS[look]; return { look, w: L.w, h: L.h, lwt: L.wt, content: L.content }; };

  // ⭐ YOUR HANDS' SIZE (2026-10-15, plan file §5t — the user: "the hand size down to 0.65x"), as a fraction of what they were drawn at, holding
  //   anything — here so every screen draws everybody's hands the same. The Weapons tab's "Hand size (×)" is a test dial on top of it.
  const HAND_K = 0.65;

  return { LOOKS, is, of, objOf, HAND_K, MELEE_K, BOW_K, ARROW_W, SPADE_SOFT };
});
