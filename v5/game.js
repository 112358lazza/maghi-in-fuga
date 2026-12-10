(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const SFX = window.GameAudio || {
    init() {}, toggleMute() { return false; }, setMusic() {}, voice() {}, uiClick() {}, jump() {}, land() {}, dash() {}, bush() {}, splash() {},
    door() {}, talk() {}, fountain() {}, potion() {}, material() {}, build() {}, wallHit() {}, truceTick() {}, truceEnd() {},
    cantBuild() {}, shield() {}, escape() {}, backpack() {}, dragonHatch() {}, dragonRoar() {}, dragonWing() {}, legendary() {}, dragonSummon() {},
    pickup() {}, alert() {}, encounter() {}, spell() {}, hit() {}, victory() {}, defeat() {}
  };

  // ---- PERSISTENCE (localStorage · isolated v5.0 profile, settings & lifetime stats) ----
  const STORE_KEY = 'maghi_v5_store';
  const QUALITY_LEVELS = ['low', 'medium', 'high'];
  const prefersReducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const defaultQuality = () => {
    const mem = navigator.deviceMemory || 8;
    const cores = navigator.hardwareConcurrency || 8;
    return (mem <= 2 || cores <= 2) ? 'low' : ((mem <= 4 || cores <= 4) ? 'medium' : 'high');
  };
  const MAGE_RANKS = [
    { xp: 0, name: 'Apprendista' },
    { xp: 150, name: 'Novizio' },
    { xp: 400, name: 'Adepto' },
    { xp: 800, name: 'Mago' },
    { xp: 1500, name: 'Arcimago' },
    { xp: 2500, name: 'Gran Maestro' }
  ];
  const Store = (() => {
    const defaults = () => ({
      v: 1,
      prefs: {},
      settings: { music: 0.8, sfx: 0.9, voice: 0.9, quality: defaultQuality(), reduceMotion: prefersReducedMotion, muted: false },
      stats: { games: 0, wins: 0, best: 0, kos: 0, xp: 0 }
    });
    let data = defaults();
    try {
      const raw = window.localStorage && localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const d = defaults();
          data = {
            v: 1,
            prefs: { ...(parsed.prefs || {}) },
            settings: { ...d.settings, ...(parsed.settings || {}) },
            stats: { ...d.stats, ...(parsed.stats || {}) }
          };
        }
      }
    } catch (e) { data = defaults(); }
    if (!QUALITY_LEVELS.includes(data.settings.quality)) data.settings.quality = defaultQuality();
    const save = () => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) { /* private mode / quota: keep running */ }
    };
    return {
      get data() { return data; },
      save,
      resetStats() { data.stats = defaults().stats; save(); }
    };
  })();
  const settings = Store.data.settings;
  const rankForXp = (xp) => {
    let idx = 0;
    for (let i = 0; i < MAGE_RANKS.length; i++) if (xp >= MAGE_RANKS[i].xp) idx = i;
    const next = MAGE_RANKS[idx + 1] || null;
    return { idx, name: MAGE_RANKS[idx].name, next };
  };

  // ---- HiDPI CANVAS SETUP (quality-aware) ----
  const canvas = $('#gameCanvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const VIEW_W = 360;
  const VIEW_H = 640;
  const MAX_PARTICLES = 180;
  let DPR = 1;
  function applyQuality() {
    const devDpr = window.devicePixelRatio || 1;
    DPR = settings.quality === 'low' ? 1 : Math.min(settings.quality === 'medium' ? 1.5 : 2, devDpr);
    canvas.width = Math.round(VIEW_W * DPR);
    canvas.height = Math.round(VIEW_H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingEnabled = true;
    document.body.classList.toggle('quality-low', settings.quality === 'low');
    document.body.classList.toggle('reduce-motion', Boolean(settings.reduceMotion));
  }
  applyQuality();
  // ctx.filter is very slow on Safari / low-end Android: skipped entirely on LOW quality
  const setCtxFilter = (f) => { if (settings.quality !== 'low') ctx.filter = f; };
  const ambientMoteLimit = (len) => (settings.quality === 'low' ? 0 : (settings.quality === 'medium' ? Math.min(len, 12) : len));

  // ---- WORLD CONSTANTS ----
  const TILE = 24;
  const COLS = 128;
  const ROWS = 96;
  const WORLD_W = COLS * TILE;
  const WORLD_H = ROWS * TILE;
  const CENTER = { x: WORLD_W / 2, y: WORLD_H / 2 };

  // ---- 5 CONTEXTUAL BATTLE ARENAS ----
  const ARENAS = {
    meadow:    { key: 'arena_meadow',    pill: '🌿 PRATO DELLE RUNE',  short: 'PRATO',     label: 'Prato delle Rune' },
    shore:     { key: 'arena_shore',     pill: '🌊 BAIA COSTIERA',     short: 'COSTA',     label: 'Baia Costiera' },
    sanctuary: { key: 'arena_sanctuary', pill: '✦ SANTUARIO ANTICO',   short: 'SANTUARIO', label: 'Santuario Antico' },
    forest:    { key: 'arena_forest',    pill: '🌲 BOSCO SMERALDO',    short: 'BOSCO',     label: 'Bosco Smeraldo' },
    village:   { key: 'arena_village',   pill: '🏡 VILLAGGIO',         short: 'VILLAGGIO', label: 'Piazza del Villaggio' }
  };

  // ---- 5 PROCEDURAL ELEMENTAL PLANETS (1 PER ELEMENT · 128×96 NON-SQUARE GEOGRAPHIES) ----
  const ISLAND_STYLES = [
    {
      id: 'emerald',
      geo: 'continent',
      dominantElem: 'rovo',
      name: '🌿 CONTINENTE SMERALDO',
      treeWeights: [
        { sprite: 'prop_tree_oak', w: 0.58 },
        { sprite: 'prop_tree_blossom', w: 0.24 },
        { sprite: 'prop_tree_pine', w: 0.18 }
      ],
      hasRiver: true,
      isletRange: [1, 2],
      bridgeTile: 'tile_bridge_v',
      sandWidth: 1,
      grassTint: 'rgba(255,246,186,0.06)',
      waterTint: 'rgba(20,118,162,0.06)',
      shallowTint: 'rgba(79,208,216,0.45)',
      particleMode: 'meadow',
      minimap: { waterDeep: '#23789c', waterShallow: '#49c2cf', sand: '#ead28b', grass: '#6cb45e', tree: '#3b7a48' }
    },
    {
      id: 'sakura',
      geo: 'atoll',
      dominantElem: 'onda',
      name: '🌸 ARCIPELAGO SAKURA',
      treeWeights: [
        { sprite: 'prop_tree_blossom', w: 0.68 },
        { sprite: 'prop_tree_oak', w: 0.24 },
        { sprite: 'prop_tree_pine', w: 0.08 }
      ],
      hasRiver: false,
      crescentBay: true,
      isletRange: [2, 3],
      bridgeTile: 'tile_stepping_stones',
      sandWidth: 2,
      grassTint: 'rgba(255,204,224,0.10)',
      waterTint: 'rgba(42,132,190,0.06)',
      shallowTint: 'rgba(108,224,232,0.52)',
      particleMode: 'sakura',
      minimap: { waterDeep: '#2c84b2', waterShallow: '#68d8e2', sand: '#f2dcb0', grass: '#78bd73', tree: '#d67aa2' }
    },
    {
      id: 'amber',
      geo: 'peninsulas',
      dominantElem: 'braci',
      name: '🌅 BAIE D\'AMBRA',
      treeWeights: [
        { sprite: 'prop_tree_oak', w: 0.56 },
        { sprite: 'prop_tree_pine', w: 0.24 },
        { sprite: 'prop_tree_blossom', w: 0.20 }
      ],
      hasRiver: false,
      peninsulaShape: true,
      isletRange: [1, 2],
      bridgeTile: 'tile_bridge_v',
      sandWidth: 2,
      grassTint: 'rgba(246,178,72,0.16)',
      waterTint: 'rgba(24,100,148,0.09)',
      shallowTint: 'rgba(74,194,189,0.46)',
      particleMode: 'amber',
      minimap: { waterDeep: '#246e99', waterShallow: '#4cc2be', sand: '#efd07a', grass: '#9cb254', tree: '#5c7d3a' }
    },
    {
      id: 'moonfjord',
      geo: 'twinfjord',
      dominantElem: 'brina',
      name: '✨ FIORDI DI LUNA',
      treeWeights: [
        { sprite: 'prop_tree_pine', w: 0.66 },
        { sprite: 'prop_tree_oak', w: 0.24 },
        { sprite: 'prop_tree_blossom', w: 0.10 }
      ],
      hasRiver: false,
      twinFjord: true,
      fjordCoves: true,
      isletRange: [1, 2],
      bridgeTile: 'tile_bridge_v',
      sandWidth: 1,
      grassTint: 'rgba(48,140,162,0.15)',
      waterTint: 'rgba(18,74,126,0.18)',
      shallowTint: 'rgba(62,201,196,0.44)',
      particleMode: 'firefly',
      minimap: { waterDeep: '#1b5c86', waterShallow: '#3bc0bc', sand: '#ded4a6', grass: '#4f9c74', tree: '#296152' }
    },
    {
      id: 'aether',
      geo: 'astral',
      dominantElem: 'lampo',
      name: '🌌 ISOLE ASTRALI',
      treeWeights: [
        { sprite: 'prop_tree_blossom', w: 0.48 },
        { sprite: 'prop_tree_pine', w: 0.36 },
        { sprite: 'prop_tree_oak', w: 0.16 }
      ],
      hasRiver: false,
      astralIsles: true,
      isletRange: [1, 2],
      bridgeTile: 'tile_stepping_stones',
      sandWidth: 1,
      grassTint: 'rgba(136,112,238,0.16)',
      waterTint: 'rgba(34,26,96,0.22)',
      shallowTint: 'rgba(130,192,255,0.48)',
      particleMode: 'firefly',
      minimap: { waterDeep: '#1c2459', waterShallow: '#4e6ec9', sand: '#cfc7eb', grass: '#6d62b5', tree: '#403482' }
    }
  ];

  const LUMA_TIPS = [
    'Tutti i maghi partono a zero! Apri i Bauli e raccogli le Gemme elementali (♦) finite dell\'isola.',
    'Nei Rifugi impari nuove mosse (2♦) o le evolvi fino a LV.3 Suprema (3♦). Max 4 mosse!',
    'Ogni attacco in duello consuma Gemme: 1♦ Base, 2♦ Avanzata, 3♦ Suprema. Senza gemme puoi Difenderti (0♦) o Scappare subito!',
    'In tutta l\'isola esistono solo 5 Uova di Drago uniche: porta un Uovo all\'Obelisco per evocarlo (3♦ → 5♦ → 8♦)!',
    'Un Drago nativo del pianeta attuale riceve automaticamente +15% HP e potenza!',
    'Ricorda gli elementi: Etere batte Acqua e Aria, Fuoco batte Terra e Aria, Acqua spegne Fuoco!'
  ];

  // ---- 35s TRUCE, SUDDEN DEATH, FINITE GEM ECONOMY & 5 UNIQUE DRAGONS ----
  const TRUCE_DURATION = 35;
  const SUDDEN_DEATH_DURATION = 22;
  const FINITE_GEM_BUDGET = 105;
  const ELEM_IDS = ['lampo', 'braci', 'rovo', 'brina', 'onda'];
  const DRAGON_SPECIES = ['emerald', 'sakura', 'amber', 'moonfjord', 'aether'];
  const DRAGON_SPECIES_ELEM = Object.freeze({
    emerald: 'rovo',
    sakura: 'onda',
    amber: 'braci',
    moonfjord: 'brina',
    aether: 'lampo'
  });
  const MOVE_TIER_POWER = [22, 31, 44];
  const MOVE_TIER_COST = [1, 2, 3];
  const MOVE_TIER_LABEL = ['Base', 'Avanzata', 'Suprema'];
  const MISSION_XP = 35;
  const MISSION_POOL = [
    { id: 'chests',  label: 'Apri 2 Bauli',           icon: '🧰', target: 2 },
    { id: 'gems',    label: 'Raccogli 6 Gemme',       icon: '♦',  target: 6 },
    { id: 'learn',   label: 'Impara 1 Mossa in Casa', icon: '📖', target: 1 },
    { id: 'duels',   label: 'Vinci 1 Duello',         icon: '⚔️', target: 1 },
    { id: 'refuge',  label: 'Visita 1 Rifugio',       icon: '🏡', target: 1 },
    { id: 'dragon',  label: 'Evoca o Cattura 1 Drago',icon: '🐉', target: 1 }
  ];
  const BOT_LV_HP_BONUS = [0, 14, 32, 64, 86];
  const WEAPONS = [
    { id: 'wand_star',    kind: 'wand',  icon: '🪄', img: 'assets/ui/weapon_wand.png',   name: 'Bacchetta Stellare',      atk: 6,  crit: 0.12, charge: 0, desc: '+6 PT · +12% Crit' },
    { id: 'wand_crystal', kind: 'wand',  icon: '🪄', img: 'assets/ui/weapon_wand.png',   name: 'Bacchetta di Cristallo',  atk: 9,  crit: 0.16, charge: 0, desc: '+9 PT · +16% Crit' },
    { id: 'staff_arcane', kind: 'staff', icon: '🔮', img: 'assets/ui/weapon_staff.png',  name: 'Bastone Arcano',          atk: 11, crit: 0.05, charge: 1, desc: '+11 PT · +1 Carica' },
    { id: 'staff_rune',   kind: 'staff', icon: '🔮', img: 'assets/ui/weapon_staff.png',  name: 'Bastone delle Rune',      atk: 15, crit: 0.08, charge: 1, desc: '+15 PT · +1 Carica' },
    { id: 'mythic_dragon_scepter', kind: 'mythic', icon: '🌟', img: 'assets/ui/weapon_mythic.png', name: 'Bastone-Bacchetta Draconico', atk: 19, crit: 0.20, charge: 1, summonDragons: true, desc: 'MITICA · +19 PT · +20% Crit · +1 Carica · Evoca Draghi!' }
  ];
  const weaponById = (id) => WEAPONS.find((w) => w.id === id) || null;
  const MATERIALS = {
    wood:     { id: 'wood',     name: 'Legno',   maxHp: 3,  grant: 3, fill: '#c88342', top: '#e3a562', dark: '#7c4823', particle: '#d99a5b' },
    concrete: { id: 'concrete', name: 'Cemento', maxHp: 6,  grant: 3, fill: '#9ca8b0', top: '#cfd8de', dark: '#5b6770', particle: '#c0cad0' },
    iron:     { id: 'iron',     name: 'Ferro',   maxHp: 10, grant: 2, fill: '#5d81a4', top: '#a7cde8', dark: '#2f465e', particle: '#b8e2ff' }
  };
  const MATERIAL_ORDER = ['wood', 'concrete', 'iron'];
  const IMPACT_ATLAS_INDEX = Object.freeze({ lampo: 0, braci: 1, rovo: 2, brina: 3, onda: 4, cura: 5 });

  // ---- ELEMENTS & MOVES (Internal keys preserved for sprites/badges/audio; user-facing names v4.0!) ----
  const POWER_LIST = [
    {
      id: 'lampo', name: 'Etere', jp: '空', roleLabel: 'ASSALTO ARCANO', trait: '✦ +2 Carica Super', color: '#f5c344', cardBg: '#ffe36b', badge: 'assets/ui/badge_lampo.png',
      moves: [
        { name: 'Scintilla d\'Etere', power: 19, role: 'fast', chargeGain: 1 },
        { name: 'Impulso Astrale', power: 23, role: 'tactic', bonus: 'charge', desc: '+2 Carica' },
        { name: 'Folgore Eterea', power: 33, role: 'heavy' }
      ]
    },
    {
      id: 'braci', name: 'Fuoco', jp: '火', roleLabel: 'FUOCO DEVASTANTE', trait: '🔥 Brucia (-7 HP/turno)', color: '#f07148', cardBg: '#ffad7d', badge: 'assets/ui/badge_braci.png',
      moves: [
        { name: 'Dardo di Fuoco', power: 19, role: 'fast', chargeGain: 1 },
        { name: 'Vampata', power: 22, role: 'tactic', bonus: 'burn', desc: 'Brucia' },
        { name: 'Meteora Ignis', power: 34, role: 'heavy' }
      ]
    },
    {
      id: 'rovo', name: 'Terra', jp: '土', roleLabel: 'FORZA DELLA TERRA', trait: '🪨 Drena +10 HP', color: '#58b867', cardBg: '#9ee89e', badge: 'assets/ui/badge_rovo.png',
      moves: [
        { name: 'Sasso Runico', power: 19, role: 'fast', chargeGain: 1 },
        { name: 'Radici di Pietra', power: 21, role: 'tactic', bonus: 'drain', desc: '+10 HP' },
        { name: 'Sisma Antico', power: 33, role: 'heavy' }
      ]
    },
    {
      id: 'brina', name: 'Aria', jp: '風', roleLabel: 'DOMINIO DEI VENTI', trait: '🌪 Scudo Vento (-50%)', color: '#6fd3f0', cardBg: '#b8f0ff', badge: 'assets/ui/badge_brina.png',
      moves: [
        { name: 'Lama di Vento', power: 19, role: 'fast', chargeGain: 1 },
        { name: 'Raffica Gelida', power: 21, role: 'tactic', bonus: 'shield', desc: 'Scudo' },
        { name: 'Tempesta Celeste', power: 34, role: 'heavy' }
      ]
    },
    {
      id: 'onda', name: 'Acqua', jp: '水', roleLabel: 'CONTROLLO MAREE', trait: '🌊 Muro d\'Acqua (-50%)', color: '#38b5cc', cardBg: '#8ce3f5', badge: 'assets/ui/badge_onda.png',
      moves: [
        { name: 'Getto d\'Acqua', power: 19, role: 'fast', chargeGain: 1 },
        { name: 'Marea', power: 21, role: 'tactic', bonus: 'shield', desc: 'Scudo' },
        { name: 'Tidal Wave', power: 33, role: 'heavy' }
      ]
    }
  ];

  const SKINS = [
    { id: 'laguna',   name: 'Sora',  title: 'Mago Blu Tempesta', color: '#4d98d4', owDown: 'hero_ow_down' },
    { id: 'papavero', name: 'Kael',  title: 'Mago Rosso Fiamma', color: '#e66c5c', owDown: 'hero_ow_papavero_down' },
    { id: 'salvia',   name: 'Riku',  title: 'Mago Verde Giada',  color: '#6fb368', owDown: 'hero_ow_salvia_down' },
    { id: 'miele',    name: 'Yuki',  title: 'Mago Oro Solare',   color: '#ebb646', owDown: 'hero_ow_miele_down' },
    { id: 'lilla',    name: 'Akira', title: 'Mago Viola Etere',  color: '#a87ad4', owDown: 'hero_ow_lilla_down' }
  ];
  const PRESENTATIONS = [
    { id: 'maschile', name: 'Maschile' },
    { id: 'femminile', name: 'Femminile' },
    { id: 'neutro', name: 'Neutro' }
  ];
  const HEIGHTS = [
    { id: 'basso', name: 'Basso', factor: 0.90 },
    { id: 'medio', name: 'Medio', factor: 1.00 },
    { id: 'alto', name: 'Alto', factor: 1.12 }
  ];
  const DURATIONS = [
    { seconds: 120, label: '2 MIN', detail: 'RAPIDA' },
    { seconds: 180, label: '3 MIN', detail: 'CLASSICA' },
    { seconds: 300, label: '5 MIN', detail: 'LUNGA' }
  ];
  const BOT_NAMES = [
    'Sora', 'Kael', 'Riku', 'Yuki', 'Akira', 'Mira', 'Zeno', 'Kiro', 'Runa', 'Ren', 'Haru', 'Nyx',
    'Tessa', 'Iris', 'Alba', 'Lupo', 'Sole', 'Noa', 'Elia', 'Milo', 'Kira', 'Soren', 'Lyra', 'Vex',
    'Edo', 'Vale', 'Koji', 'Nori', 'Cora', 'Vera', 'Kai', 'Yuna', 'Jiro', 'Hana', 'Taro', 'Rami',
    'Simo', 'Aoi', 'Ivo', 'Mina', 'Otto', 'Nilo', 'Fede', 'Gaya', 'Rocco', 'Ares', 'Lina', 'Dax'
  ];

  const SUPER_EFFECTIVE = {
    lampo: ['onda', 'brina'],
    braci: ['rovo', 'brina'],
    rovo: ['onda', 'lampo'],
    brina: ['rovo'],
    onda: ['braci']
  };
  const WEAK_TO = {
    lampo: ['rovo'],
    braci: ['onda'],
    rovo: ['braci', 'brina'],
    brina: ['braci', 'lampo'],
    onda: ['lampo', 'rovo']
  };

  // ---- ASSET PRELOADER (progress-tracked, never blocks on a broken file) ----
  const IMG = {};
  // Battle-only & optional v5 art streams in the background so loading overlay never stalls
  const isDeferredAsset = (key) => /(_battle$|^arena_|^vfx_|aether|^gem_)/.test(key);
  const loadStats = { core: 0, coreDone: 0, total: 0, done: 0, failed: 0 };
  const loadImg = (key, src) => {
    const im = new Image();
    const core = !isDeferredAsset(key);
    loadStats.total++;
    if (core) loadStats.core++;
    let settled = false;
    const settle = (ok) => {
      if (settled) return;
      settled = true;
      loadStats.done++;
      if (!ok) loadStats.failed++;
      if (core) loadStats.coreDone++;
      onAssetProgress();
    };
    im.onload = () => settle(true);
    im.onerror = () => settle(false);
    im.decoding = 'async';
    im.src = src;
    IMG[key] = im;
    return im;
  };
  let loadingHidden = false;
  function onAssetProgress() {
    if (loadingHidden) return;
    const ratio = loadStats.core ? loadStats.coreDone / loadStats.core : 1;
    const bar = document.getElementById('loadingBarFill');
    const txt = document.getElementById('loadingText');
    if (bar) bar.style.width = `${Math.round(ratio * 100)}%`;
    if (txt) txt.textContent = `Preparo l'Arcipelago… ${Math.round(ratio * 100)}%`;
    if (loadStats.core > 0 && loadStats.coreDone >= loadStats.core) hideLoadingOverlay();
  }
  function hideLoadingOverlay() {
    if (loadingHidden) return;
    loadingHidden = true;
    const ov = document.getElementById('loadingOverlay');
    if (!ov) return;
    ov.classList.add('done');
    setTimeout(() => { ov.hidden = true; }, 360);
  }
  // Fail-safe: never trap the player behind the loading screen on very slow networks
  setTimeout(hideLoadingOverlay, 15000);
  const ready = (im) => Boolean(im && im.complete && im.naturalWidth > 0);

  // 5 Contextual Battle Arenas
  loadImg('arena_meadow', 'assets/arenas/battle_arena_meadow.png');
  loadImg('arena_shore', 'assets/arenas/battle_arena_shore.png');
  loadImg('arena_sanctuary', 'assets/arenas/battle_arena_sanctuary.png');
  loadImg('arena_forest', 'assets/arenas/battle_arena_forest.png');
  loadImg('arena_village', 'assets/arenas/battle_arena_village.png');

  ['grass_sunlit', 'grass_clover', 'grass_flowers', 'tall_grass', 'road_dirt', 'road_cobble',
   'plaza_rune', 'ruins_moss', 'sand_plain', 'sand_shells', 'water_shallow', 'water_deep',
   'bridge_h', 'bridge_v', 'shore_grass_sand', 'stepping_stones'].forEach((t) => loadImg(`tile_${t}`, `assets/world/${t}.png`));
  loadImg('meadow_seamless', 'assets/world/meadow_seamless.png');
  loadImg('meadow_emerald', 'assets/world/meadow_emerald.png');
  loadImg('meadow_sakura', 'assets/world/meadow_sakura.png');
  loadImg('meadow_amber', 'assets/world/meadow_amber.png');
  loadImg('meadow_moonfjord', 'assets/world/meadow_moonfjord.png');
  loadImg('meadow_aether', 'assets/world/meadow_aether.png');
  loadImg('water_seamless', 'assets/world/water_seamless.png');
  loadImg('water_shallow_seamless', 'assets/world/water_shallow_seamless.png');
  loadImg('water_caustics_seamless', 'assets/world/water_caustics_seamless.png');
  loadImg('sand_seamless', 'assets/world/sand_seamless.png');
  ['obelisk_emerald', 'obelisk_sakura', 'obelisk_amber', 'obelisk_moonfjord', 'obelisk_aether'].forEach((o) => loadImg(`prop_${o}`, `assets/props/${o}.png`));

  ['tree_oak', 'tree_pine', 'tree_blossom', 'bush_normal', 'bush_ambush', 'rune_waystone',
   'house_luna', 'house_corallo', 'house_erbe', 'house_ambra',
   'flora_daisy', 'flora_wildflower', 'flora_clover', 'flora_stone', 'flora_pebbles', 'flora_tuft', 'flora_signpost', 'flora_fairy',
   'chest_normal', 'chest_legendary', 'chest_mythic',
   'prop_fountain'].forEach((p) => loadImg(`prop_${p}`, `assets/props/${p}.png`));
  ['prop_island_emerald', 'prop_island_sakura', 'prop_island_amber', 'prop_island_moonfjord', 'prop_island_aether'].forEach((p) => loadImg(p, `assets/props/${p}.png`));

  ['rival_lampo', 'rival_braci', 'rival_rovo', 'rival_brina', 'rival_onda',
   'hero_back_maschile', 'hero_back_femminile', 'hero_back_neutro',
   'hero_ow_down', 'hero_ow_up', 'hero_ow_right', 'hero_ow_left', 'hero_ow_swim',
   'hero_ow_papavero_down', 'hero_ow_papavero_up', 'hero_ow_papavero_right', 'hero_ow_papavero_left',
   'hero_ow_salvia_down', 'hero_ow_salvia_up', 'hero_ow_salvia_right', 'hero_ow_salvia_left',
   'hero_ow_miele_down', 'hero_ow_miele_up', 'hero_ow_miele_right', 'hero_ow_miele_left',
   'hero_ow_lilla_down', 'hero_ow_lilla_up', 'hero_ow_lilla_right', 'hero_ow_lilla_left',
   'rival_ow_lampo', 'rival_ow_braci', 'rival_ow_rovo', 'rival_ow_brina', 'rival_ow_onda',
   'dragon_mount', 'dragon_mythic', 'dragon_emerald', 'dragon_sakura', 'dragon_amber', 'dragon_moonfjord', 'dragon_aether'].forEach((c) => loadImg(c, `assets/characters/${c}.png`));
  ['dragon_egg', 'dragon_egg_emerald', 'dragon_egg_sakura', 'dragon_egg_amber', 'dragon_egg_moonfjord'].forEach((e) => loadImg(e, `assets/pickups/${e}.png`));
  loadImg('dragon_egg_aether', 'assets/pickups/egg_aether.png');

  const ISLAND_DRAGON_THEME = {
    emerald:   { species: 'emerald',   elem: 'rovo',  name: 'Drago Smeraldo',    plural: 'Draghi Smeraldo',    eggName: 'Uovo Smeraldo (Terra)',    primary: '#52e891', secondary: '#ffe37a', glow: '82, 232, 145' },
    sakura:    { species: 'sakura',    elem: 'onda',  name: 'Drago dei Ciliegi', plural: 'Draghi dei Ciliegi', eggName: 'Uovo Sakura (Acqua)',      primary: '#ff9ec7', secondary: '#fff0f7', glow: '255, 168, 208' },
    amber:     { species: 'amber',     elem: 'braci', name: 'Drago d\'Ambra',    plural: 'Draghi d\'Ambra',    eggName: 'Uovo d\'Ambra (Fuoco)',    primary: '#ffab40', secondary: '#ffe985', glow: '255, 178, 72' },
    moonfjord: { species: 'moonfjord', elem: 'brina', name: 'Drago della Luna',  plural: 'Draghi della Luna',  eggName: 'Uovo Lunare (Aria)',       primary: '#7ef7f0', secondary: '#cfa6ff', glow: '142, 232, 255' },
    aether:    { species: 'aether',    elem: 'lampo', name: 'Drago Astrale',     plural: 'Draghi Astrali',     eggName: 'Uovo Astrale (Etere)',     primary: '#c9a6ff', secondary: '#ffe875', glow: '198, 152, 255' }
  };
  const dragonThemeBySpecies = (species) => ISLAND_DRAGON_THEME[species] || ISLAND_DRAGON_THEME[game.islandStyle?.id] || ISLAND_DRAGON_THEME.emerald;
  const islandDragonTheme = () => dragonThemeBySpecies(game.islandStyle?.id);
  ['item_backpack', 'weapon_wand', 'weapon_staff', 'weapon_mythic'].forEach((u) => loadImg(u, `assets/ui/${u}.png`));
  // 4-Frame Flying Dragon Sprite Sheets, 4-Frame Character Walk/Swim Cycles & 4-Frame Battle Sheets
  ['dragon_emerald_fly', 'dragon_sakura_fly', 'dragon_amber_fly', 'dragon_moonfjord_fly', 'dragon_aether_fly', 'dragon_mythic_fly',
   'hero_ow_down_walk', 'hero_ow_up_walk', 'hero_ow_right_walk', 'hero_ow_left_walk', 'hero_ow_swim_walk',
   'hero_ow_papavero_down_walk', 'hero_ow_papavero_up_walk', 'hero_ow_papavero_right_walk', 'hero_ow_papavero_left_walk', 'hero_ow_papavero_swim_walk',
   'hero_ow_salvia_down_walk', 'hero_ow_salvia_up_walk', 'hero_ow_salvia_right_walk', 'hero_ow_salvia_left_walk', 'hero_ow_salvia_swim_walk',
   'hero_ow_miele_down_walk', 'hero_ow_miele_up_walk', 'hero_ow_miele_right_walk', 'hero_ow_miele_left_walk', 'hero_ow_miele_swim_walk',
   'hero_ow_lilla_down_walk', 'hero_ow_lilla_up_walk', 'hero_ow_lilla_right_walk', 'hero_ow_lilla_left_walk', 'hero_ow_lilla_swim_walk',
   'rival_ow_lampo_walk', 'rival_ow_braci_walk', 'rival_ow_rovo_walk', 'rival_ow_brina_walk', 'rival_ow_onda_walk',
   'hero_back_maschile_battle', 'hero_back_femminile_battle', 'hero_back_neutro_battle',
   'rival_lampo_battle', 'rival_braci_battle', 'rival_rovo_battle', 'rival_brina_battle', 'rival_onda_battle']
    .forEach((a) => loadImg(a, `assets/characters/${a}.png`));

  function getHeroSpriteSet(skinId, direction, swimming = false) {
    const prefix = (skinId && skinId !== 'laguna') ? `hero_ow_${skinId}` : 'hero_ow';
    if (swimming) {
      return {
        staticImg: IMG.hero_ow_swim,
        walkImg: IMG[`${prefix}_swim_walk`] || IMG.hero_ow_swim_walk,
        isSwim: true
      };
    }
    const dir = (direction === 'up' || direction === 'right' || direction === 'left') ? direction : 'down';
    return {
      staticImg: IMG[`${prefix}_${dir}`] || IMG[`hero_ow_${dir}`],
      walkImg: IMG[`${prefix}_${dir}_walk`] || IMG[`hero_ow_${dir}_walk`],
      isSwim: false
    };
  }

  const MANGA_SFX = Object.freeze({
    lampo: 'バチッ!!',
    braci: 'ドーン!!',
    rovo:  'ズバッ!!',
    brina: 'キラーン!!',
    onda:  'ザパーン!!',
    dragon: 'ゴゴゴ!!'
  });

  POWER_LIST.forEach((p) => {
    loadImg(`rune_${p.id}`, `assets/pickups/rune_${p.id}.png`);
    loadImg(`scroll_${p.id}`, `assets/pickups/scroll_${p.id}.png`);
    loadImg(`gem_${p.id}`, `assets/ui/gem_${p.id}.png`);
    loadImg(`vfx_${p.id}`, `assets/vfx/vfx_${p.id}.png`);
    loadImg(`badge_${p.id}`, p.badge);
  });
  loadImg('vfx_cura', 'assets/vfx/vfx_cura.png');
  loadImg('vfx_parallel', 'assets/vfx/parallel/spell_impact_atlas_6elements_1k_cutout.png');
  loadImg('icon_drink', 'assets/ui/icon_drink.png');
  ['wave', 'cool', 'laugh', 'sparkle'].forEach((e) => loadImg(`emote_${e}`, `assets/ui/emote_${e}.png`));

  // ---- STATE ----
  const keyInput = { up: false, down: false, left: false, right: false };
  const joyInput = { active: false, vx: 0, vy: 0 };

  const game = {
    state: 'setup', // setup | world | interior | encounter | battle | end
    selectedPower: 'lampo',
    selectedSkin: 'laguna',
    selectedGender: 'maschile',
    selectedHeight: 'medio',
    selectedDuration: 180,
    selectedIslandStyle: 'random',
    matchLength: 180,

    map: [],
    islandStyle: ISLAND_STYLES[0],
    terrainCanvas: null,
    minimapCanvas: null,
    meadowPattern: null,
    isletCenters: [],
    coastPoints: [],
    reachableLand: [],
    bridgeWaypoints: [],
    bushOccupant: new Map(),
    islandMaxR: 0,
    obelisk: null,
    meadowDecor: [],
    sunPools: [],
    signposts: [],
    trees: [],
    bushes: [],
    houses: [],
    landmarks: [],
    bots: [],
    pickups: [],
    chests: [],
    materialNodes: [],
    structures: [],
    freeDragons: [],
    dragonRegistry: [],
    gemPool: { initialTotal: 0, spent: 0, destroyed: 0 },
    particles: [],
    botProjectiles: [],
    worldFloats: [],
    worldBursts: [],
    ambientMotes: [],

    mode: 'setup',
    drop: null,
    killFeedUntil: 0,
    player: null,
    interior: null,
    truceRemaining: TRUCE_DURATION,
    truceLastSec: TRUCE_DURATION,
    selectedMaterial: 'wood',
    elapsed: 0,
    zoneRadius: 0,
    npcDuelClock: 3.0,
    nextZoneDamage: 0,
    cameraX: 0,
    cameraY: 0,
    dash: 0,
    dashCooldown: 0,
    noticeUntil: 0,
    lastFrame: 0,
    rng: Math.random,
    rngSeed: 1,

    encounter: null,
    battle: null,
    lastFx: null,
    emote: null,
    waterFx: null,
    lumaTipIdx: 0,
    paused: false,
    loopRunning: false,
    hudAccum: 0,
    botTick: 0,
    suddenDeathAnnounced: false,
    missions: [],
    onboardingStep: 3,
    stats: { damage: 0, refugesVisited: 0, potionsTaken: 0, defeatedBy: '' }
  };

  // Restore saved lobby preferences (validated against the current content lists)
  (function restorePrefs() {
    const p = Store.data.prefs || {};
    if (SKINS.some((s) => s.id === p.skin)) game.selectedSkin = p.skin;
    if (PRESENTATIONS.some((s) => s.id === p.gender)) game.selectedGender = p.gender;
    if (HEIGHTS.some((s) => s.id === p.height)) game.selectedHeight = p.height;
    if (POWER_LIST.some((s) => s.id === p.power)) game.selectedPower = p.power;
    if (DURATIONS.some((d) => d.seconds === Number(p.duration))) game.selectedDuration = Number(p.duration);
    if (p.island === 'random' || ISLAND_STYLES.some((s) => s.id === p.island)) game.selectedIslandStyle = p.island;
  })();
  function savePrefs() {
    Store.data.prefs = {
      skin: game.selectedSkin, gender: game.selectedGender, height: game.selectedHeight,
      power: game.selectedPower, duration: game.selectedDuration, island: game.selectedIslandStyle
    };
    Store.save();
  }

  const powerById = (id) => POWER_LIST.find((p) => p.id === id) || POWER_LIST[0];
  const skinById = (id) => SKINS.find((s) => s.id === id) || SKINS[0];
  const heroVoicePitch = () => (game.selectedGender === 'maschile' ? 0.86 : (game.selectedGender === 'femminile' ? 1.08 : 0.97));
  const rivalVoicePitch = (bot) => 0.84 + ((bot?.name?.charCodeAt(0) || 65) % 7) * 0.045;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const randInt = (n) => Math.floor(game.rng() * n);
  const randBetween = (a, b) => a + game.rng() * (b - a);
  const setSeed = (s) => {
    game.rngSeed = s >>> 0;
    game.rng = () => {
      game.rngSeed = (game.rngSeed * 1664525 + 1013904223) >>> 0;
      return game.rngSeed / 4294967296;
    };
  };

  // ---- AUDIO MUTE SYNC (persisted) ----
  if (typeof SFX.setVolumes === 'function') SFX.setVolumes({ music: settings.music, sfx: settings.sfx, voice: settings.voice });
  if (settings.muted && !SFX.muted) SFX.toggleMute();
  function syncMuteIcons() {
    const muted = Boolean(SFX.muted);
    const label = muted ? 'Audio disattivato (riattiva)' : 'Audio attivo (silenzia)';
    ['#setupMuteBtn', '#hudMuteBtn'].forEach((sel) => {
      const btn = $(sel);
      if (!btn) return;
      btn.classList.toggle('is-muted', muted);
      btn.setAttribute('aria-pressed', String(muted));
      btn.setAttribute('aria-label', label);
      btn.title = label;
    });
  }
  const onMuteClick = () => {
    SFX.toggleMute();
    settings.muted = Boolean(SFX.muted);
    Store.save();
    syncMuteIcons();
    SFX.uiClick();
  };
  $('#setupMuteBtn').addEventListener('click', onMuteClick);
  $('#hudMuteBtn').addEventListener('click', onMuteClick);
  syncMuteIcons();

  // ---- SETUP PICKERS & MANGA ELEMENT BENEFITS CARD ----
  const getElementSynergyBonus = () => {
    const count = game.player?.powers?.length || 1;
    return Math.max(0, count - 1) * 3; // +3 PT per extra element collected (up to +12 PT with all 5!)
  };

  function renderElementInfoCard(powerId) {
    const el = $('#elementInfoCard');
    if (!el) return;
    const pw = powerById(powerId);
    const strongList = (SUPER_EFFECTIVE[pw.id] || []).map((id) => powerById(id));
    const weakList = (WEAK_TO[pw.id] || []).map((id) => powerById(id));
    const chipHtml = (list) => list.map((p) => `<span class="mini-elem-chip"><img src="${p.badge}" alt="" />${p.name}</span>`).join('');
    el.innerHTML = `
      <div class="elem-card-top">
        <div class="elem-card-id">
          <img src="${pw.badge}" alt="${pw.name}" />
          <div>
            <strong>${pw.name.toUpperCase()} · ${pw.jp}</strong>
            <small>${pw.roleLabel}</small>
          </div>
        </div>
        <span class="elem-trait-pill" style="--elem-bg:${pw.cardBg}">${pw.trait}</span>
      </div>
      <div class="elem-matchups">
        <div class="matchup-box strong">
          <span>▲ SUPER ×1.4 CONTRO</span>
          <div class="matchup-badges">${chipHtml(strongList)}</div>
        </div>
        <div class="matchup-box weak">
          <span>▼ ATTENZIONE A</span>
          <div class="matchup-badges">${chipHtml(weakList)}</div>
        </div>
      </div>
      <div class="elem-moves-row">
        ${pw.moves.map((m, mi) => `<div class="elem-move-mini"><b>${m.name}</b><small>${MOVE_TIER_POWER[mi]} PT · ${MOVE_TIER_COST[mi]}♦${m.desc ? ` · ${m.desc}` : ''}</small></div>`).join('')}
      </div>
      <div class="synergy-tip-bar">
        ✦ <b>Affinità +15%:</b> parti a zero, raccogli <b>Gemme (♦)</b> finite e impara/evolvi fino a <b>4 mosse</b> dai Maestri nelle Case (<b>2♦ / 3♦</b>)!
      </div>
    `;
  }

  function renderCodexModal() {
    const inMatch = game.state !== 'setup' && Boolean(game.player);
    const pl = game.player;
    const affId = inMatch ? (pl.affinity || game.selectedPower) : game.selectedPower;
    const wep = inMatch ? weaponById(pl.equippedWeapon) : null;
    const dr = inMatch ? pl.dragon : null;
    const drDmg = (dr && dr.state === 'hatched') ? Math.round((12 + dr.level * 4) * (dr.resonant ? 1.15 : 1)) : 0;

    $('#codexSummary').innerHTML = inMatch ? `
      <div class="codex-stat highlight"><small>AFFINITÀ (${powerById(affId).name.toUpperCase()})</small><strong>+15% danno · ${totalGems(pl.gems)}♦ totali</strong></div>
      <div class="codex-stat"><small>MOSSE IMPARATE</small><strong>${(pl.moves || []).length} / 4 (Case: 2♦/3♦)</strong></div>
      <div class="codex-stat"><small>ARMA EQUIPAGGIATA</small><strong>${wep ? `${wep.icon} +${wep.atk} PT` : 'Nessuna (apri Bauli!)'}</strong></div>
      <div class="codex-stat"><small>5 DRAGHI UNICI (${countLivingDragons()}/5)</small><strong>${drDmg ? `🐉 +${drDmg} PT${dr.resonant ? ' ✨+15%' : ''}` : (dr ? `🥚 Obelisco (${getObeliskSummonCost()}♦)` : '5 Uova nei Bauli')}</strong></div>
    ` : `
      <div class="codex-stat highlight"><small>AFFINITÀ MAGO</small><strong>+15% sulle tue mosse</strong></div>
      <div class="codex-stat"><small>CASE &amp; MAESTRI</small><strong>Impara 2♦ · Evolvi 3♦</strong></div>
      <div class="codex-stat"><small>COSTO IN DUELLO</small><strong>1♦ Base · 2♦ Av. · 3♦ Sup.</strong></div>
      <div class="codex-stat"><small>5 DRAGHI ALL'OBELISCO</small><strong>3♦ → 5♦ → 8♦ (+15% Ris.)</strong></div>
    `;

    $('#codexList').innerHTML = POWER_LIST.map((pw) => {
      const learned = inMatch ? (pl.moves || []).find((m) => m.elem === pw.id) : null;
      const isAff = pw.id === affId;
      const gemsN = inMatch ? (pl.gems?.[pw.id] || 0) : 0;
      const beats = (SUPER_EFFECTIVE[pw.id] || []).map((id) => powerById(id).name).join(', ');
      const tag = inMatch
        ? (learned ? `LV.${learned.level} · ${gemsN}♦` : `${gemsN}♦ · IN CASA`)
        : (isAff ? '★ +15% AFFINITÀ' : 'IMPARA 2♦');
      return `
        <button type="button" class="codex-row ${learned ? 'owned' : ''} ${isAff ? 'active-el' : ''}" data-codex-power="${pw.id}" disabled>
          <img src="${pw.badge}" alt="${pw.name}" />
          <div class="codex-row-body">
            <div class="codex-row-head">
              <strong>${pw.name.toUpperCase()} (${pw.jp})${isAff ? ' ★' : ''}</strong>
              <span class="codex-lv-tag ${learned || isAff ? '' : 'locked'}">${tag}</span>
            </div>
            <div class="codex-row-sub">
              ${pw.trait} · <b>SUPER ×1.4:</b> ${beats}
            </div>
          </div>
        </button>`;
    }).join('');
  }

  function openCodexModal() {
    SFX.uiClick();
    if (game.state === 'world' || game.state === 'interior') {
      resetInput();
      closeEmotePicker();
      closeBagModal();
    }
    renderCodexModal();
    $('#codexOverlay').hidden = false;
  }

  function closeCodexModal() {
    $('#codexOverlay').hidden = true;
  }

  const ELEMENT_STAGE_META = Object.freeze({
    lampo: { title: 'Mago dell\'Etere', dragonDefault: 'emerald',   stats: { atk: 88, mag: 82, def: 64, agi: 94 } },
    braci: { title: 'Mago del Fuoco',   dragonDefault: 'amber',     stats: { atk: 94, mag: 90, def: 66, agi: 76 } },
    rovo:  { title: 'Mago della Terra', dragonDefault: 'emerald',   stats: { atk: 78, mag: 86, def: 84, agi: 78 } },
    brina: { title: 'Mago dell\'Aria',  dragonDefault: 'moonfjord', stats: { atk: 80, mag: 88, def: 90, agi: 70 } },
    onda:  { title: 'Mago dell\'Acqua', dragonDefault: 'sakura',    stats: { atk: 82, mag: 84, def: 86, agi: 82 } }
  });

  const PLANET_UI_META = Object.freeze({
    random:    { icon: '🎲', label: 'Casuale · 5 Pianeti' },
    emerald:   { icon: '🌿', label: 'Smeraldo · Terra' },
    sakura:    { icon: '🌸', label: 'Sakura · Acqua' },
    amber:     { icon: '🌅', label: 'Ambra · Fuoco' },
    moonfjord: { icon: '✨', label: 'Fiordi · Aria' },
    aether:    { icon: '🌌', label: 'Astrali · Etere' }
  });

  function updateHeroPreview(animatePop = false) {
    const pw = powerById(game.selectedPower);
    const sk = skinById(game.selectedSkin);
    const meta = ELEMENT_STAGE_META[pw.id] || ELEMENT_STAGE_META.lampo;
    const hObj = HEIGHTS.find((h) => h.id === game.selectedHeight) || HEIGHTS[1];
    const hMod = game.selectedHeight === 'basso'
      ? { atk: -2, mag: 2, def: -4, agi: 10, scale: 0.94 }
      : game.selectedHeight === 'alto'
        ? { atk: 6, mag: 0, def: 8, agi: -6, scale: 1.07 }
        : { atk: 2, mag: 2, def: 2, agi: 2, scale: 1.0 };

    const dragonStyle = game.selectedIslandStyle && game.selectedIslandStyle !== 'random'
      ? game.selectedIslandStyle
      : meta.dragonDefault;

    const stage = $('#heroStage');
    if (stage) {
      stage.dataset.elem = pw.id;
      stage.dataset.planet = dragonStyle;
    }
    const kanji = $('#stageKanji');
    if (kanji) kanji.textContent = pw.jp || '空';
    const kicker = $('#stageRoleKicker');
    if (kicker) kicker.textContent = `${pw.roleLabel} · ${pw.jp}`;
    const title = $('#stageRoleTitle');
    if (title) title.textContent = `${sk.name} · Affinità ${pw.name} +15%`;
    const desc = $('#stageHeroDesc');
    if (desc) desc.textContent = `${pw.trait} · ${sk.title || meta.title}`;

    const backImg = $('#stageHeroBack');
    if (backImg) {
      backImg.src = `assets/characters/hero_back_${game.selectedGender}.png`;
      backImg.style.transform = `scale(${hMod.scale})`;
    }
    const previewImg = $('#heroPreviewImg');
    if (previewImg) {
      const lobbySrc = `assets/characters/hero_lobby_${sk.id}.png`;
      const fallbackSrc = `assets/characters/${sk.owDown}.png`;
      if (previewImg.dataset.targetSkin !== sk.id) {
        previewImg.dataset.targetSkin = sk.id;
        previewImg.onerror = () => {
          previewImg.onerror = null;
          if (!previewImg.src.endsWith(fallbackSrc)) previewImg.src = fallbackSrc;
        };
        previewImg.src = lobbySrc;
      }
      previewImg.style.setProperty('--hero-scale', String(hMod.scale));
      if (animatePop) {
        previewImg.classList.remove('hero-pop');
        void previewImg.offsetWidth;
        previewImg.classList.add('hero-pop');
      }
    }
    const drgImg = $('#stageDragonImg');
    if (drgImg) {
      const drgSrc = dragonStyle === 'aether' && !ready(IMG.dragon_aether)
        ? 'assets/characters/dragon_mythic.png'
        : `assets/characters/dragon_${dragonStyle}.png`;
      drgImg.src = drgSrc;
    }

    const statsEl = $('#stageStats');
    if (statsEl) {
      const rows = [
        { label: 'ATTACCO', val: clamp(meta.stats.atk + hMod.atk, 30, 99) },
        { label: 'MAGIA',   val: clamp(meta.stats.mag + hMod.mag, 30, 99) },
        { label: 'DIFESA',  val: clamp(meta.stats.def + hMod.def, 30, 99) },
        { label: 'AGILITÀ', val: clamp(meta.stats.agi + hMod.agi, 30, 99) }
      ];
      statsEl.innerHTML = rows.map((r) => `
        <div class="stat-bar-row">
          <span>${r.label}</span>
          <div class="stat-bar-track"><span class="stat-bar-fill" style="width:${r.val}%"></span></div>
          <b>${r.val}</b>
        </div>`).join('');
    }

    // Sync Brawl Stars bottom dock cards
    const customSub = $('#customizeSub');
    if (customSub) customSub.textContent = `${pw.name} +15% · ${hObj.name}`;
    const pMeta = PLANET_UI_META[game.selectedIslandStyle] || PLANET_UI_META.random;
    const pIco = $('#planetCardIcon');
    if (pIco) pIco.textContent = pMeta.icon;
    const pName = $('#planetCardName');
    if (pName) pName.textContent = pMeta.label;
    const durObj = DURATIONS.find((d) => d.seconds === game.selectedDuration) || DURATIONS[1];
    const pDur = $('#planetCardDur');
    if (pDur) pDur.textContent = `ANELLO ${durObj.label} · CAMBIA`;

    $('#heroPreviewBadge').src = pw.badge;
    renderElementInfoCard(game.selectedPower);
  }

  function openCustomizeDrawer(tabName = 'hero') {
    const dr = $('#customizeDrawer');
    if (!dr) return;
    const tabsEl = $('#lockerTabs');
    if (tabsEl) {
      tabsEl.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === tabName)));
      document.querySelectorAll('.locker-pane[data-pane]').forEach((pane) => {
        pane.hidden = pane.dataset.pane !== tabName;
      });
    }
    dr.hidden = false;
  }

  function closeCustomizeDrawer() {
    const dr = $('#customizeDrawer');
    if (dr) dr.hidden = true;
  }

  function buildSetupUI() {
    // 3-Tab Drawer switcher (hero / element / match)
    const tabsEl = $('#lockerTabs');
    if (tabsEl) {
      tabsEl.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-tab]');
        if (!tab) return;
        SFX.uiClick();
        const target = tab.dataset.tab;
        tabsEl.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
        document.querySelectorAll('.locker-pane[data-pane]').forEach((pane) => {
          pane.hidden = pane.dataset.pane !== target;
        });
      });
    }

    // Brawl Stars Left/Right Character Switch Arrows
    const cycleSkin = (dir) => {
      const idx = Math.max(0, SKINS.findIndex((s) => s.id === game.selectedSkin));
      const next = SKINS[(idx + dir + SKINS.length) % SKINS.length];
      SFX.uiClick();
      game.selectedSkin = next.id;
      $('#skinPicker').querySelectorAll('[data-skin]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.skin === next.id)));
      updateHeroPreview(true);
    };
    $('#heroPrevBtn')?.addEventListener('click', () => cycleSkin(-1));
    $('#heroNextBtn')?.addEventListener('click', () => cycleSkin(1));

    // Brawl Stars Drawer Open/Close triggers
    $('#customizeBtn')?.addEventListener('click', () => { SFX.uiClick(); openCustomizeDrawer('hero'); });
    $('#planetQuickBtn')?.addEventListener('click', () => { SFX.uiClick(); openCustomizeDrawer('match'); });
    $('#customizeCloseBtn')?.addEventListener('click', () => { SFX.uiClick(); closeCustomizeDrawer(); });
    $('#customizeDoneBtn')?.addEventListener('click', () => { SFX.uiClick(); closeCustomizeDrawer(); });
    $('#customizeDrawer')?.addEventListener('click', (e) => {
      if (e.target === $('#customizeDrawer')) { SFX.uiClick(); closeCustomizeDrawer(); }
    });

    // Real Hero Portrait Cards for Mage Selection (Sora, Kael, Riku, Yuki, Akira)
    $('#skinPicker').innerHTML = SKINS.map((s) => `
      <button class="skin-option" type="button" data-skin="${s.id}" aria-pressed="${s.id === game.selectedSkin}" style="--skin-color:${s.color}" title="${s.title || s.name}">
        <img class="skin-portrait" src="assets/characters/${s.owDown}.png" alt="${s.name}" />
        <span>${s.name}</span>
      </button>`).join('');
    $('#skinPicker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-skin]');
      if (!btn) return;
      SFX.uiClick();
      game.selectedSkin = btn.dataset.skin;
      $('#skinPicker').querySelectorAll('[data-skin]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      updateHeroPreview(true);
    });

    const buildPills = (id, list, attr, key) => {
      const el = $(`#${id}`);
      el.innerHTML = list.map((it) => `<button type="button" class="choice-pill" data-${attr}="${it.id}" aria-pressed="${game[key] === it.id}">${it.name}</button>`).join('');
      el.addEventListener('click', (e) => {
        const btn = e.target.closest(`[data-${attr}]`);
        if (!btn) return;
        SFX.uiClick();
        game[key] = btn.dataset[attr];
        el.querySelectorAll(`[data-${attr}]`).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        updateHeroPreview();
      });
    };
    buildPills('genderPicker', PRESENTATIONS, 'gender', 'selectedGender');
    buildPills('heightPicker', HEIGHTS, 'height', 'selectedHeight');

    $('#durationPicker').innerHTML = DURATIONS.map((d) => `
      <button type="button" class="duration-option" data-duration="${d.seconds}" aria-pressed="${d.seconds === game.selectedDuration}">
        <strong>${d.label}</strong><small>${d.detail}</small>
      </button>`).join('');
    $('#durationPicker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-duration]');
      if (!btn) return;
      SFX.uiClick();
      game.selectedDuration = Number(btn.dataset.duration);
      $('#durationPicker').querySelectorAll('[data-duration]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      updateHeroPreview();
    });

    $('#powerPicker').innerHTML = POWER_LIST.map((p) => `
      <button type="button" class="power-option" data-power="${p.id}" aria-pressed="${p.id === game.selectedPower}">
        <img src="${p.badge}" alt="${p.name}" />
        <span class="option-name">${p.name}</span>
      </button>`).join('');
    $('#powerPicker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-power]');
      if (!btn) return;
      SFX.uiClick();
      game.selectedPower = btn.dataset.power;
      $('#powerPicker').querySelectorAll('[data-power]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      updateHeroPreview();
    });

    const islPicker = $('#islandPicker');
    if (islPicker) {
      const opts = [
        { id: 'random',    icon: '🎲', label: 'Casuale' },
        { id: 'emerald',   icon: '🌿', label: 'Smeraldo' },
        { id: 'sakura',    icon: '🌸', label: 'Sakura' },
        { id: 'amber',     icon: '🌅', label: 'Ambra' },
        { id: 'moonfjord', icon: '✨', label: 'Fiordi' },
        { id: 'aether',    icon: '🌌', label: 'Astrali' }
      ];
      islPicker.innerHTML = opts.map((it) => `
        <button type="button" class="island-option" data-island="${it.id}" aria-pressed="${game.selectedIslandStyle === it.id}">
          <span>${it.icon}</span><span>${it.label}</span>
        </button>`).join('');
      islPicker.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-island]');
        if (!btn) return;
        SFX.uiClick();
        game.selectedIslandStyle = btn.dataset.island;
        islPicker.querySelectorAll('[data-island]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        updateHeroPreview();
      });
    }

    updateHeroPreview();
    // Persist every lobby choice (skin, look, height, element, island, duration)
    $('#setup').addEventListener('click', () => setTimeout(savePrefs, 0));
    renderProfilePill();
  }

  // ---- WORLD GENERATION ----
  function mapNoise(x, y, salt = 0) {
    const v = Math.sin((x * 127.1 + y * 311.7 + salt * 74.7) * 0.019) * 43758.5453;
    return v - Math.floor(v);
  }

  function insideHouse(x, y, pad = 0) {
    return game.houses.some((h) =>
      x + pad > h.x - h.w / 2 && x - pad < h.x + h.w / 2 &&
      y + pad > h.y - h.h / 2 && y - pad < h.y + h.h / 2
    );
  }

  function pickWeighted(list) {
    const total = list.reduce((s, item) => s + item.w, 0);
    let r = game.rng() * total;
    for (const item of list) {
      r -= item.w;
      if (r <= 0) return item;
    }
    return list[0];
  }

  function angleDiff(a, b) {
    return Math.atan2(Math.sin(a - b), Math.cos(a - b));
  }

  function getObeliskSector(dx, dy) {
    if (Math.hypot(dx, dy) < 4) return 'Centro';
    const ang = Math.atan2(dy, dx); // -PI..PI, 0=Est, PI/2=Sud, -PI/2=Nord
    const oct = Math.round(ang / (Math.PI / 4));
    return ({
      '0': 'Est', '1': 'Sud-Est', '2': 'Sud', '3': 'Sud-Ovest',
      '4': 'Ovest', '-4': 'Ovest', '-3': 'Nord-Ovest', '-2': 'Nord', '-1': 'Nord-Est'
    })[String(oct)] || 'Centro';
  }

  function buildWorld() {
    const MAP_CX = Math.floor(COLS / 2);
    const MAP_CY = Math.floor(ROWS / 2);

    // 1. Pick 1 of 4 distinct Island Geographies (supports lobby selection OR random per match!)
    const chosenStyle = game.selectedIslandStyle && game.selectedIslandStyle !== 'random'
      ? ISLAND_STYLES.find((s) => s.id === game.selectedIslandStyle)
      : null;
    const style = chosenStyle || ISLAND_STYLES[randInt(ISLAND_STYLES.length)];
    game.islandStyle = style;
    if (game.terrainCanvas) { game.terrainCanvas.width = 0; game.terrainCanvas.height = 0; }
    game.terrainCanvas = null;
    game.isletCenters = [];
    game.coastPoints = [];
    game.reachableLand = [];
    game.bridgeWaypoints = [];
    game.bushOccupant = new Map();
    game.freeDragons = [];
    game.dragonRegistry = [];

    // 2. Organic Non-Square Island Silhouette (128×96, 6-8+ tiles of open ocean on all 4 sides!)
    const marginX = 7;
    const marginY = 6;
    const rxBase = style.geo === 'peninsulas'
      ? randBetween(49.5, 53.5)
      : (style.geo === 'twinfjord' ? randBetween(50.0, 53.5) : randBetween(46.5, 51.0));
    const ryBase = style.geo === 'peninsulas'
      ? randBetween(33.5, 36.5)
      : (style.geo === 'twinfjord' ? randBetween(33.5, 36.5) : randBetween(32.5, 36.0));
    const rotAngle = randBetween(-0.42, 0.42);
    const cosR = Math.cos(rotAngle), sinR = Math.sin(rotAngle);

    let harmonics;
    const coves = [];
    const mainCoveAng = randBetween(0, Math.PI * 2);

    if (style.geo === 'peninsulas') {
      // 🌅 PENISOLE D'AMBRA: 3-4 elongated golden peninsulas separated by deep golden bays!
      const penCount = game.rng() < 0.5 ? 3 : 4;
      const penPh = randBetween(0, Math.PI * 2);
      harmonics = [
        { k: penCount, amp: randBetween(0.20, 0.26), ph: penPh },
        { k: 2, amp: randBetween(0.06, 0.12), ph: randBetween(0, Math.PI * 2) },
        { k: penCount + 2, amp: randBetween(0.05, 0.09), ph: randBetween(0, Math.PI * 2) },
        { k: 7, amp: randBetween(0.025, 0.045), ph: randBetween(0, Math.PI * 2) }
      ];
      for (let i = 0; i < penCount; i++) {
        const valleyAng = (i * Math.PI * 2 - penPh - Math.PI / 2) / penCount;
        coves.push({ ang: valleyAng, depth: randBetween(0.18, 0.28), width: randBetween(0.24, 0.34) });
      }
    } else if (style.geo === 'atoll') {
      // 🌸 ARCIPELAGO ATOLLO SAKURA: sweeping crescent lagoon + outer coral arms!
      harmonics = [
        { k: 2, amp: randBetween(0.06, 0.12), ph: randBetween(0, Math.PI * 2) },
        { k: 3, amp: randBetween(0.08, 0.14), ph: randBetween(0, Math.PI * 2) },
        { k: 4, amp: randBetween(0.05, 0.09), ph: randBetween(0, Math.PI * 2) },
        { k: 5, amp: randBetween(0.03, 0.07), ph: randBetween(0, Math.PI * 2) }
      ];
      coves.push({ ang: mainCoveAng, depth: randBetween(0.42, 0.54), width: randBetween(0.62, 0.78) });
      coves.push({ ang: mainCoveAng + randBetween(2.3, 3.8), depth: randBetween(0.18, 0.28), width: randBetween(0.32, 0.44) });
    } else if (style.geo === 'twinfjord') {
      // ✨ FIORDI GEMELLI DI LUNA: jagged Nordic coastline surrounding Twin Landmasses!
      harmonics = [
        { k: 2, amp: randBetween(0.08, 0.14), ph: randBetween(0, Math.PI * 2) },
        { k: 3, amp: randBetween(0.07, 0.13), ph: randBetween(0, Math.PI * 2) },
        { k: 5, amp: randBetween(0.05, 0.09), ph: randBetween(0, Math.PI * 2) },
        { k: 7, amp: randBetween(0.045, 0.075), ph: randBetween(0, Math.PI * 2) }
      ];
      coves.push({ ang: mainCoveAng, depth: randBetween(0.26, 0.36), width: randBetween(0.22, 0.30) });
      coves.push({ ang: mainCoveAng + randBetween(2.2, 3.9), depth: randBetween(0.24, 0.34), width: randBetween(0.22, 0.30) });
    } else {
      // 🌿 GRANDE CONTINENTE SMERALDO: grand lush multi-lobe continent!
      harmonics = [
        { k: 2, amp: randBetween(0.07, 0.13), ph: randBetween(0, Math.PI * 2) },
        { k: 3, amp: randBetween(0.09, 0.15), ph: randBetween(0, Math.PI * 2) },
        { k: 4, amp: randBetween(0.05, 0.10), ph: randBetween(0, Math.PI * 2) },
        { k: 5, amp: randBetween(0.04, 0.08), ph: randBetween(0, Math.PI * 2) },
        { k: 7, amp: randBetween(0.02, 0.045), ph: randBetween(0, Math.PI * 2) }
      ];
      const coveCount = game.rng() < 0.65 ? 2 : 1;
      for (let i = 0; i < coveCount; i++) {
        coves.push({
          ang: mainCoveAng + i * randBetween(2.3, 3.8),
          depth: randBetween(0.20, 0.32),
          width: randBetween(0.32, 0.46)
        });
      }
    }

    const warpSalt = randBetween(10, 900);
    const landMask = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
    const bridgeMask = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
    const riverMask = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
    const fjordMask = Array.from({ length: ROWS }, () => Array(COLS).fill(false));

    if (style.geo === 'astral') {
      // 🌌 ISOLE ASTRALI (5° Pianeta · Etere): 3 distinct organic Astral Islands connected by 3 wide runic stepping-stone bridges!
      const astralBaseAng = randBetween(0, Math.PI * 2);
      const triNodes = [
        { cx: MAP_CX + Math.round(Math.cos(astralBaseAng) * 24), cy: MAP_CY + Math.round(Math.sin(astralBaseAng) * 16), rx: randBetween(19, 22), ry: randBetween(14, 17), ph: randBetween(0, 6.28) },
        { cx: MAP_CX + Math.round(Math.cos(astralBaseAng + 2.1) * 26), cy: MAP_CY + Math.round(Math.sin(astralBaseAng + 2.1) * 18), rx: randBetween(17, 20), ry: randBetween(13, 16), ph: randBetween(0, 6.28) },
        { cx: MAP_CX + Math.round(Math.cos(astralBaseAng + 4.2) * 26), cy: MAP_CY + Math.round(Math.sin(astralBaseAng + 4.2) * 18), rx: randBetween(17, 20), ry: randBetween(13, 16), ph: randBetween(0, 6.28) }
      ].map((n) => ({
        ...n,
        cx: clamp(n.cx, 24, COLS - 25),
        cy: clamp(n.cy, 20, ROWS - 21)
      }));
      for (const nd of triNodes) {
        for (let y = marginY; y < ROWS - marginY; y++) {
          for (let x = marginX; x < COLS - marginX; x++) {
            const ang = Math.atan2(y - nd.cy, x - nd.cx);
            const wob = 1 + Math.sin(ang * 3 + nd.ph) * 0.14 + Math.cos(ang * 5 - nd.ph) * 0.07;
            const d = ((x - nd.cx) / (nd.rx * wob)) ** 2 + ((y - nd.cy) / (nd.ry * wob)) ** 2;
            if (d <= 1.0) landMask[y][x] = true;
          }
        }
      }
      // Connect all 3 Astral Islands with 3 wide runic stepping-stone bridges!
      const pairs = [[0, 1], [1, 2], [2, 0]];
      for (const [ia, ib] of pairs) {
        const A = triNodes[ia], B = triNodes[ib];
        const steps = Math.ceil(Math.hypot(B.cx - A.cx, B.cy - A.cy) * 2.2);
        const horiz = Math.abs(B.cx - A.cx) >= Math.abs(B.cy - A.cy);
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const bx = Math.round(A.cx + (B.cx - A.cx) * t);
          const by = Math.round(A.cy + (B.cy - A.cy) * t);
          for (let wOff = -1; wOff <= 1; wOff++) {
            const tx = horiz ? bx : bx + wOff;
            const ty = horiz ? by + wOff : by;
            if (tx < marginX + 1 || tx >= COLS - marginX - 1 || ty < marginY + 1 || ty >= ROWS - marginY - 1) continue;
            if (!landMask[ty][tx]) bridgeMask[ty][tx] = 'tile_stepping_stones';
          }
        }
      }
      // Keep primary astral node for Obelisk placement below
      game._astralMain = triNodes[0];
    } else {
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          // Keep open ocean around all 4 map borders (6-8+ tiles of sea!)
          if (x < marginX || x >= COLS - marginX || y < marginY || y >= ROWS - marginY) continue;
          const ox = x - MAP_CX, oy = y - MAP_CY;
          const rx = (ox * cosR - oy * sinR) / rxBase;
          const ry = (ox * sinR + oy * cosR) / ryBase;
          const rNorm = Math.hypot(rx, ry);
          const theta = Math.atan2(ry, rx);

          let targetR = 1.0;
          for (const h of harmonics) targetR += h.amp * Math.sin(h.k * theta + h.ph);
          for (const cv of coves) {
            const da = angleDiff(theta, cv.ang);
            targetR -= cv.depth * Math.exp(-((da / cv.width) ** 2));
          }
          const w1 = Math.sin(x * 0.17 + warpSalt) * Math.cos(y * 0.16 - warpSalt * 0.6);
          const w2 = Math.sin((x + y) * 0.11 + warpSalt * 1.3);
          const microWarp = (w1 * 0.038) + (w2 * 0.025);
          targetR = clamp(targetR + microWarp, 0.50, 1.18);

          const edgeX = Math.min(x - marginX, (COLS - 1 - marginX) - x);
          const edgeY = Math.min(y - marginY, (ROWS - 1 - marginY) - y);
          const edgeFade = Math.min(1, Math.min(edgeX, edgeY) / 4.2);
          if (rNorm <= targetR * (0.72 + 0.28 * edgeFade)) {
            landMask[y][x] = true;
          }
        }
      }
    }

    // 2A. ✨ FIORDI GEMELLI DI LUNA: Carve navigable central fjord splitting the island into TWO Twin Lands + 2 sturdy bridges!
    let fjordVertical = true;
    let fjordFreq = 0.09, fjordAmp = 4.2, fjordPhase = 0;
    const fjordCenterAt = (coord) => (fjordVertical ? MAP_CX : MAP_CY) + Math.sin(coord * fjordFreq + fjordPhase) * fjordAmp;
    if (style.twinFjord) {
      fjordVertical = game.rng() < 0.68;
      fjordFreq = randBetween(0.075, 0.115);
      fjordAmp = randBetween(3.0, 4.8);
      fjordPhase = randBetween(0, Math.PI * 2);
      const halfW = randBetween(2.6, 3.3);
      for (let y = marginY; y < ROWS - marginY; y++) {
        for (let x = marginX; x < COLS - marginX; x++) {
          const dChan = fjordVertical ? Math.abs(x - fjordCenterAt(y)) : Math.abs(y - fjordCenterAt(x));
          if (dChan <= halfW) {
            landMask[y][x] = false;
            fjordMask[y][x] = true;
          }
        }
      }
    }

    // 2B. Dynamic Central Obelisk Placement! "Il centro cambia in base a dove l'obelisco è piazzato."
    let obTx = MAP_CX;
    let obTy = MAP_CY;
    if (style.geo === 'astral' && game._astralMain) {
      obTx = game._astralMain.cx;
      obTy = game._astralMain.cy;
    } else if (style.twinFjord) {
      const twinSide = game.rng() < 0.5 ? -1 : 1;
      for (let attempt = 0; attempt < 16; attempt++) {
        let candX, candY;
        if (fjordVertical) {
          candY = clamp(Math.round(MAP_CY + randBetween(-14, 14)), 20, ROWS - 21);
          const chanX = fjordCenterAt(candY);
          candX = clamp(Math.round(chanX + twinSide * randBetween(16, 24)), 24, COLS - 25);
        } else {
          candX = clamp(Math.round(MAP_CX + randBetween(-20, 20)), 24, COLS - 25);
          const chanY = fjordCenterAt(candX);
          candY = clamp(Math.round(chanY + twinSide * randBetween(14, 20)), 20, ROWS - 21);
        }
        obTx = candX;
        obTy = candY;
        if (landMask[candY]?.[candX]) break;
      }
    } else {
      for (let attempt = 0; attempt < 18; attempt++) {
        const obAng = randBetween(0, Math.PI * 2);
        const obDist = randBetween(10.0, 20.0);
        const offX = clamp(Math.round(Math.cos(obAng) * obDist * 1.15), -22, 22);
        const offY = clamp(Math.round(Math.sin(obAng) * obDist * 0.78), -14, 14);
        const candX = clamp(MAP_CX + offX, 24, COLS - 25);
        const candY = clamp(MAP_CY + offY, 20, ROWS - 21);
        obTx = candX;
        obTy = candY;
        if (landMask[candY]?.[candX]) break;
      }
    }

    // Blend a comfortable organic land core (~11 tiles) around the Obelisk so Plaza & 4 Refuges sit cleanly on dry land!
    const obCorePhase = randBetween(0, Math.PI * 2);
    for (let y = Math.max(marginY + 1, obTy - 13); y <= Math.min(ROWS - marginY - 2, obTy + 13); y++) {
      for (let x = Math.max(marginX + 1, obTx - 13); x <= Math.min(COLS - marginX - 2, obTx + 13); x++) {
        if (style.twinFjord && fjordMask[y][x]) continue;
        const dOb = Math.hypot(x - obTx, y - obTy);
        const angOb = Math.atan2(y - obTy, x - obTx);
        const coreR = 10.9 + Math.sin(angOb * 3 + obCorePhase) * 0.85 + Math.cos(angOb * 5 - obCorePhase) * 0.45;
        if (dOb <= coreR) landMask[y][x] = true;
      }
    }

    // Build 2 sturdy 3-tile-wide wooden bridges connecting the Twin Lands across the central fjord!
    if (style.twinFjord) {
      const spanMin = fjordVertical ? marginY + 12 : marginX + 14;
      const spanMax = fjordVertical ? ROWS - marginY - 12 : COLS - marginX - 14;
      const targets = [
        Math.round(spanMin + (spanMax - spanMin) * randBetween(0.26, 0.36)),
        Math.round(spanMin + (spanMax - spanMin) * randBetween(0.64, 0.74))
      ];
      for (const mainCoord of targets) {
        const bKey = fjordVertical ? 'tile_bridge_h' : 'tile_bridge_v';
        const cPos = Math.round(fjordCenterAt(mainCoord));
        // Bridge 3 tiles wide across the fjord + ensure solid land anchor on both banks!
        for (let wOff = -1; wOff <= 1; wOff++) {
          const coord = mainCoord + wOff;
          for (let d = -6; d <= 6; d++) {
            const tx = fjordVertical ? cPos + d : coord;
            const ty = fjordVertical ? coord : cPos + d;
            if (tx < marginX + 1 || tx >= COLS - marginX - 1 || ty < marginY + 1 || ty >= ROWS - marginY - 1) continue;
            if (Math.abs(d) >= 5) {
              landMask[ty][tx] = true;
              fjordMask[ty][tx] = false;
            } else if (!landMask[ty][tx]) {
              bridgeMask[ty][tx] = bKey;
            }
          }
        }
      }
    }

    // Update CENTER in place so the Sanctuary, 4 Refuges, Roads, Player Spawn & Safe Zone Circle all follow the Obelisk!
    CENTER.x = obTx * TILE + TILE / 2;
    CENTER.y = obTy * TILE + TILE / 2;
    game.obelisk = {
      x: CENTER.x,
      y: CENTER.y,
      tx: obTx,
      ty: obTy,
      sector: getObeliskSector(obTx - MAP_CX, obTy - MAP_CY)
    };

    // 4 Enterable Village Refuges around the Dynamic Obelisk Sanctuary (inhabited by Masters + real 1-Mage Occupancy!)
    const baseHouses = [
      { id: 'rifugio-luna', spriteKey: 'prop_house_luna', name: 'Rifugio della Luna', masterName: 'Maestra Luma', x: CENTER.x - 148, y: CENTER.y - 144, w: 72, h: 60, roof: '#377ca8', roofDark: '#234c6b', trim: '#f7d17e', doorSide: 'south', healed: false, visited: false, chestOpened: false, chestLoot: 'wand_star' },
      { id: 'rifugio-corallo', spriteKey: 'prop_house_corallo', name: 'Casa del Corallo', masterName: 'Maestro Kiro', x: CENTER.x + 148, y: CENTER.y - 144, w: 72, h: 60, roof: '#c45b4e', roofDark: '#7a3334', trim: '#ffd699', doorSide: 'south', healed: false, visited: false, chestOpened: false, chestLoot: 'staff_arcane' },
      { id: 'rifugio-erbe', spriteKey: 'prop_house_erbe', name: 'Casa delle Erbe', masterName: 'Maestra Runa', x: CENTER.x - 148, y: CENTER.y + 144, w: 72, h: 60, roof: '#4e8a5b', roofDark: '#2c553b', trim: '#e8e09e', doorSide: 'north', healed: false, visited: false, chestOpened: false, chestLoot: 'wand_crystal' },
      { id: 'rifugio-ambra', spriteKey: 'prop_house_ambra', name: 'Casa dell\'Ambra', masterName: 'Maestro Sol', x: CENTER.x + 148, y: CENTER.y + 144, w: 72, h: 60, roof: '#c79038', roofDark: '#7c5324', trim: '#ffdf8c', doorSide: 'north', healed: false, visited: false, chestOpened: false, chestLoot: 'staff_rune' }
    ];
    let hasSpecial = false;
    game.houses = baseHouses.map((h) => {
      const roll = game.rng();
      let chestTier = 'normal';
      let chestLoot = h.chestLoot;
      if (roll < 0.16) {
        chestTier = 'mythic';
        chestLoot = 'mythic_pack';
        hasSpecial = true;
      } else if (roll < 0.42) {
        chestTier = 'legendary';
        chestLoot = 'legendary_pack';
        hasSpecial = true;
      }
      return {
        ...h,
        chestTier,
        chestLoot,
        chestGems: null,
        eggSpecies: null,
        occupantId: null,
        occupantTimer: 0,
        door: { x: h.x, y: h.y + (h.doorSide === 'south' ? h.h / 2 + 12 : -h.h / 2 - 12) }
      };
    });
    if (!hasSpecial) {
      const pick = game.houses[randInt(game.houses.length)];
      pick.chestTier = 'legendary';
      pick.chestLoot = 'legendary_pack';
    }

    // 3. Optional Curved River cutting the opposite lobe on Emerald Continent (never touching Obelisk Village!)
    const makeRiver = Boolean(style.hasRiver && !style.twinFjord);
    if (makeRiver) {
      const horiz = game.rng() < 0.55;
      const side = horiz ? (obTy >= MAP_CY ? -1 : 1) : (obTx >= MAP_CX ? -1 : 1);
      const freq = randBetween(0.065, 0.10);
      const amp = randBetween(3.0, 5.2);
      const phase = randBetween(0, Math.PI * 2);
      if (horiz) {
        const baseY = MAP_CY + side * randBetween(13.5, 18.5);
        for (let x = marginX; x < COLS - marginX; x++) {
          const ry = baseY + Math.sin(x * freq + phase) * amp;
          for (let dy = -1; dy <= 1; dy++) {
            const ty = Math.round(ry + dy * 0.8);
            if (ty <= marginY || ty >= ROWS - marginY) continue;
            if (Math.hypot(x - obTx, ty - obTy) <= 12.4) continue;
            if (landMask[ty][x]) {
              landMask[ty][x] = false;
              riverMask[ty][x] = true;
            }
          }
        }
      } else {
        const baseX = MAP_CX + side * randBetween(16.0, 22.0);
        for (let y = marginY; y < ROWS - marginY; y++) {
          const rx = baseX + Math.sin(y * freq + phase) * amp;
          for (let dx = -1; dx <= 1; dx++) {
            const tx = Math.round(rx + dx * 0.8);
            if (tx <= marginX || tx >= COLS - marginX) continue;
            if (Math.hypot(tx - obTx, y - obTy) <= 12.4) continue;
            if (landMask[y][tx]) {
              landMask[y][tx] = false;
              riverMask[y][tx] = true;
            }
          }
        }
      }
    }

    // 4. Generate 1-3 Satellite Islets in Open Ocean connected by 2-tile Bridges / Stepping Stones!
    const [minIsl, maxIsl] = style.isletRange || [1, 2];
    const isletCount = minIsl === maxIsl ? minIsl : (minIsl + randInt(maxIsl - minIsl + 1));
    const baseIsletAng = coves[0]?.ang ?? randBetween(0, Math.PI * 2);

    for (let i = 0; i < isletCount; i++) {
      const startAng = baseIsletAng + i * ((Math.PI * 2) / Math.max(2, isletCount)) + randBetween(-0.25, 0.25);
      for (let attempt = 0; attempt < 14; attempt++) {
        const ang = startAng + attempt * 0.48;
        const dx = Math.cos(ang), dy = Math.sin(ang);
        let lastLand = null;
        for (let step = 12; step < 62; step += 0.5) {
          const tx = Math.round(MAP_CX + dx * step);
          const ty = Math.round(MAP_CY + dy * step);
          if (tx < 2 || tx >= COLS - 2 || ty < 2 || ty >= ROWS - 2) break;
          if (landMask[ty][tx]) lastLand = { tx, ty, step };
        }
        if (!lastLand) continue;

        const gap = randBetween(5.5, 7.8);
        const ix = Math.round(lastLand.tx + dx * gap);
        const iy = Math.round(lastLand.ty + dy * gap);
        if (ix < 10 || ix >= COLS - 10 || iy < 9 || iy >= ROWS - 9) continue;
        if (landMask[iy][ix]) continue;
        if (game.isletCenters.some((ic) => Math.hypot(ic.tx - ix, ic.ty - iy) < 16)) continue;

        const irx = randBetween(4.0, 5.4);
        const iry = randBetween(3.4, 4.5);
        const iPhase = randBetween(0, Math.PI * 2);
        for (let y = Math.floor(iy - iry - 1); y <= Math.ceil(iy + iry + 1); y++) {
          for (let x = Math.floor(ix - irx - 1); x <= Math.ceil(ix + irx + 1); x++) {
            if (x < 5 || x >= COLS - 5 || y < 5 || y >= ROWS - 5) continue;
            const a = Math.atan2(y - iy, x - ix);
            const wob = 1 + Math.sin(a * 3 + iPhase) * 0.14;
            if (((x - ix) / (irx * wob)) ** 2 + ((y - iy) / (iry * wob)) ** 2 <= 1) {
              landMask[y][x] = true;
              riverMask[y][x] = false;
            }
          }
        }

        // Lay a strictly STRAIGHT orthogonal 2-tile-wide bridge (NEVER a diagonal staircase!) anchored cleanly onto both shores
        const isHoriz = Math.abs(ix - lastLand.tx) >= Math.abs(iy - lastLand.ty);
        const bKey = style.bridgeTile === 'tile_stepping_stones'
          ? 'tile_stepping_stones'
          : (isHoriz ? 'tile_bridge_h' : 'tile_bridge_v');
        if (isHoriz) {
          const yAnchor = Math.round((lastLand.ty + iy) * 0.5);
          const xStart = Math.min(lastLand.tx, ix);
          const xEnd = Math.max(lastLand.tx, ix);
          // Find exact water span along yAnchor and extend 1 tile onto each shore as a clean abutment
          let wMin = xEnd, wMax = xStart;
          for (let tx = xStart; tx <= xEnd; tx++) {
            if (!landMask[yAnchor]?.[tx] || !landMask[yAnchor + 1]?.[tx]) {
              if (tx < wMin) wMin = tx;
              if (tx > wMax) wMax = tx;
            }
          }
          if (wMin <= wMax) {
            for (let tx = Math.max(3, wMin - 1); tx <= Math.min(COLS - 4, wMax + 1); tx++) {
              for (const ty of [yAnchor, yAnchor + 1]) {
                if (ty < 3 || ty >= ROWS - 3) continue;
                bridgeMask[ty][tx] = bKey;
              }
            }
          }
        } else {
          const xAnchor = Math.round((lastLand.tx + ix) * 0.5);
          const yStart = Math.min(lastLand.ty, iy);
          const yEnd = Math.max(lastLand.ty, iy);
          let wMin = yEnd, wMax = yStart;
          for (let ty = yStart; ty <= yEnd; ty++) {
            if (!landMask[ty]?.[xAnchor] || !landMask[ty]?.[xAnchor + 1]) {
              if (ty < wMin) wMin = ty;
              if (ty > wMax) wMax = ty;
            }
          }
          if (wMin <= wMax) {
            for (let ty = Math.max(3, wMin - 1); ty <= Math.min(ROWS - 4, wMax + 1); ty++) {
              for (const tx of [xAnchor, xAnchor + 1]) {
                if (tx < 3 || tx >= COLS - 3) continue;
                bridgeMask[ty][tx] = bKey;
              }
            }
          }
        }

        game.isletCenters.push({ tx: ix, ty: iy, x: ix * TILE + TILE / 2, y: iy * TILE + TILE / 2, rx: irx, ry: iry });
        break;
      }
    }

    // 5. Build initial cell grid & compute coastal distance fields (seaDist & landDist via multi-source BFS)
    const INF = 999;
    const seaDist = Array.from({ length: ROWS }, () => Array(COLS).fill(INF));
    const landDist = Array.from({ length: ROWS }, () => Array(COLS).fill(INF));
    const qSea = [];
    const qLand = [];

    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (landMask[y][x] || bridgeMask[y][x]) {
          seaDist[y][x] = 0;
          qSea.push([x, y]);
        } else {
          landDist[y][x] = 0;
          qLand.push([x, y]);
        }
      }
    }
    const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let qi = 0; qi < qSea.length; qi++) {
      const [x, y] = qSea[qi];
      const nd = seaDist[y][x] + 1;
      for (const [dx, dy] of dirs4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
        if (seaDist[ny][nx] > nd) { seaDist[ny][nx] = nd; qSea.push([nx, ny]); }
      }
    }
    for (let qi = 0; qi < qLand.length; qi++) {
      const [x, y] = qLand[qi];
      const nd = landDist[y][x] + 1;
      for (const [dx, dy] of dirs4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
        if (landDist[ny][nx] > nd) { landDist[ny][nx] = nd; qLand.push([nx, ny]); }
      }
    }

    // 6. Trace 4 gently meandering cardinal roads radiating from the Obelisk (obTx, obTy) & stop before the beach!
    const roadMask = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
    game.landmarks = [{ x: CENTER.x, y: CENTER.y - 4, name: 'Obelisco Centrale', isObelisk: true }];
    game.signposts = [
      { x: CENTER.x - 42, y: CENTER.y - 40 },
      { x: CENTER.x + 42, y: CENTER.y + 44 }
    ].filter((sp) => !insideHouse(sp.x, sp.y, 16));

    const cardinals = [
      { name: 'Monolite Nord',  dx: 0,  dy: -1, horiz: false },
      { name: 'Monolite Sud',   dx: 0,  dy: 1,  horiz: false },
      { name: 'Monolite Ovest', dx: -1, dy: 0,  horiz: true  },
      { name: 'Monolite Est',   dx: 1,  dy: 0,  horiz: true  }
    ];
    for (const dir of cardinals) {
      const curveFreq = randBetween(0.12, 0.20);
      const curvePhase = randBetween(0, Math.PI * 2);
      const curveAmp = randBetween(1.2, 2.3);
      const pathPts = [];
      let prevLat = 0;

      for (let step = 3; step < 76; step++) {
        const lat = step <= 8 ? 0 : Math.round(Math.sin((step - 8) * curveFreq + curvePhase) * curveAmp);
        const tx = obTx + dir.dx * step + (dir.horiz ? 0 : lat);
        const ty = obTy + dir.dy * step + (dir.horiz ? lat : 0);
        if (tx < marginX || tx >= COLS - marginX || ty < marginY || ty >= ROWS - marginY) break;

        // Bridge straight across an interior river (lock lateral wobble + uniform 2-tile width + shore abutments)
        if (!landMask[ty][tx] && riverMask[ty][tx]) {
          const bKey = dir.horiz ? 'tile_bridge_h' : 'tile_bridge_v';
          const fixedTx = dir.horiz ? tx : (obTx + prevLat);
          const fixedTy = dir.horiz ? (obTy + prevLat) : ty;
          if (fixedTx >= 3 && fixedTx < COLS - 3 && fixedTy >= 3 && fixedTy < ROWS - 3) {
            bridgeMask[fixedTy][fixedTx] = bKey;
            const nx = fixedTx + (dir.horiz ? 0 : 1), ny = fixedTy + (dir.horiz ? 1 : 0);
            if (nx < COLS - 3 && ny < ROWS - 3) bridgeMask[ny][nx] = bKey;
          }
          pathPts.push({ tx: fixedTx, ty: fixedTy, bridge: true });
          continue;
        }
        // Stop naturally 2 tiles before the open sea or fjord beach!
        if (!landMask[ty][tx] || landDist[ty][tx] <= 2) break;

        if (lat !== prevLat) {
          const midX = obTx + dir.dx * step + (dir.horiz ? 0 : prevLat);
          const midY = obTy + dir.dy * step + (dir.horiz ? prevLat : 0);
          if (landMask[midY]?.[midX] && landDist[midY][midX] > 2) roadMask[midY][midX] = true;
        }
        prevLat = lat;
        roadMask[ty][tx] = true;
        pathPts.push({ tx, ty, bridge: false });
      }

      const dryPts = pathPts.filter((p) => !p.bridge && landDist[p.ty][p.tx] >= 3);
      if (dryPts.length >= 6) {
        const wp = dryPts[Math.min(dryPts.length - 2, Math.floor(dryPts.length * 0.62))];
        const sideOff = dir.horiz ? [0, -TILE] : [TILE, 0];
        let lx = wp.tx * TILE + TILE / 2 + sideOff[0];
        let ly = wp.ty * TILE + TILE / 2 + sideOff[1];
        if (insideHouse(lx, ly, 24) || !landMask[Math.floor(ly / TILE)]?.[Math.floor(lx / TILE)]) {
          lx = wp.tx * TILE + TILE / 2;
          ly = wp.ty * TILE + TILE / 2;
        }
        game.landmarks.push({ x: lx, y: ly, name: dir.name });

        const endPt = dryPts[dryPts.length - 1];
        const sx = endPt.tx * TILE + TILE / 2 + (dir.horiz ? 0 : 14);
        const sy = endPt.ty * TILE + TILE / 2 + (dir.horiz ? -12 : 0);
        if (!insideHouse(sx, sy, 18)) game.signposts.push({ x: sx, y: sy });
      }
    }

    // Ensure any curved river has at least 2 crossing bridges across the island!
    if (makeRiver) {
      const riverCells = [];
      for (let y = marginY + 1; y < ROWS - marginY - 1; y++) {
        for (let x = marginX + 1; x < COLS - marginX - 1; x++) {
          if (riverMask[y][x] && !bridgeMask[y][x]) riverCells.push({ x, y });
        }
      }
      if (riverCells.length > 10) {
        const sample = riverCells[Math.floor(riverCells.length * 0.28)];
        const sample2 = riverCells[Math.floor(riverCells.length * 0.72)];
        for (const s of [sample, sample2]) {
          if (!s) continue;
          let hasNearBridge = false;
          for (let dy = -5; dy <= 5 && !hasNearBridge; dy++) {
            for (let dx = -5; dx <= 5; dx++) {
              if (bridgeMask[s.y + dy]?.[s.x + dx]) { hasNearBridge = true; break; }
            }
          }
          if (hasNearBridge) continue;
          const horizRiver = riverMask[s.y]?.[s.x - 1] || riverMask[s.y]?.[s.x + 1];
          const bKey = horizRiver ? 'tile_bridge_v' : 'tile_bridge_h';
          // Find exact river span perpendicular to river flow and anchor 1 tile onto both banks cleanly
          let kMin = 0, kMax = 0;
          for (let k = -4; k <= 4; k++) {
            const tx = horizRiver ? s.x : s.x + k;
            const ty = horizRiver ? s.y + k : s.y;
            if (riverMask[ty]?.[tx]) {
              if (k < kMin) kMin = k;
              if (k > kMax) kMax = k;
            }
          }
          for (let k = kMin - 1; k <= kMax + 1; k++) {
            const tx = horizRiver ? s.x : s.x + k;
            const ty = horizRiver ? s.y + k : s.y;
            if (tx < 3 || tx >= COLS - 4 || ty < 3 || ty >= ROWS - 4) continue;
            bridgeMask[ty][tx] = bKey;
            const tx2 = horizRiver ? tx + 1 : tx;
            const ty2 = horizRiver ? ty : ty + 1;
            bridgeMask[ty2][tx2] = bKey;
          }
        }
      }
    }

    // 7. Construct game.map with seaDist, landDist, shallow flag & organic coastal beaches!
    const sandW = style.sandWidth || 1;
    game.map = Array.from({ length: ROWS }, (_, y) => Array.from({ length: COLS }, (_, x) => {
      const plaza = Math.abs(x - obTx) <= 2 && Math.abs(y - obTy) <= 2;
      const villageSquare = Math.abs(x - obTx) <= 8 && Math.abs(y - obTy) <= 8;
      const bKey = bridgeMask[y][x];
      const isLand = landMask[y][x];
      const sd = seaDist[y][x];
      const ld = landDist[y][x];

      let kind = 'water';
      if (bKey) kind = 'bridge';
      else if (plaza) kind = 'plaza';
      else if (roadMask[y][x]) kind = 'road';
      else if (isLand) {
        const isBeach = !villageSquare && (ld === 1 || (sandW >= 2 && ld === 2 && mapNoise(x, y, 53) > 0.34));
        kind = isBeach ? 'sand' : 'grass';
      }

      const n = mapNoise(x, y, 7);
      const n2 = mapNoise(x, y, 19);
      let tileKey = 'tile_grass_sunlit';
      if (kind === 'grass') {
        if (!villageSquare && n2 > 0.84) tileKey = 'tile_tall_grass';
        else if (n > 0.88) tileKey = 'tile_grass_flowers';
        else if (n > 0.50) tileKey = 'tile_grass_clover';
      } else if (kind === 'sand') {
        tileKey = mapNoise(x, y, 13) > 0.64 ? 'tile_sand_shells' : 'tile_sand_plain';
      } else if (kind === 'plaza') {
        tileKey = (x === obTx && y === obTy) ? 'tile_plaza_rune' : 'tile_ruins_moss';
      } else if (kind === 'road') {
        tileKey = villageSquare ? 'tile_road_cobble' : 'tile_road_dirt';
      } else if (kind === 'bridge') {
        tileKey = bKey;
      } else {
        tileKey = sd <= 2 ? 'tile_water_shallow' : 'tile_water_deep';
      }

      return {
        kind,
        tileKey,
        tree: false,
        tallGrass: kind === 'grass' && tileKey === 'tile_tall_grass',
        seaDist: sd,
        landDist: ld,
        shallow: kind === 'water' && sd <= 2,
        wave: mapNoise(x, y, 21)
      };
    }));

    // 7B. Extract Bridge Waypoints (centroid + both bank entry/exit anchors) so bots cross fjords & lagoons smartly!
    {
      const seenBridge = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
      for (let y = 1; y < ROWS - 1; y++) {
        for (let x = 1; x < COLS - 1; x++) {
          if (seenBridge[y][x] || game.map[y][x].kind !== 'bridge') continue;
          const comp = [];
          const q = [[x, y]];
          seenBridge[y][x] = true;
          for (let qi = 0; qi < q.length; qi++) {
            const [cx, cy] = q[qi];
            comp.push({ x: cx, y: cy });
            for (const [dx, dy] of dirs4) {
              const nx = cx + dx, ny = cy + dy;
              if (nx < 1 || nx >= COLS - 1 || ny < 1 || ny >= ROWS - 1 || seenBridge[ny][nx]) continue;
              if (game.map[ny][nx].kind === 'bridge') { seenBridge[ny][nx] = true; q.push([nx, ny]); }
            }
          }
          if (comp.length < 2) continue;
          let sx = 0, sy = 0;
          for (const t of comp) { sx += t.x; sy += t.y; }
          const avgX = sx / comp.length, avgY = sy / comp.length;
          let mid = comp[0], midD = Infinity;
          for (const t of comp) {
            const d = Math.hypot(t.x - avgX, t.y - avgY);
            if (d < midD) { midD = d; mid = t; }
          }
          const midPt = { x: mid.x * TILE + TILE / 2, y: mid.y * TILE + TILE / 2 };

          // Collect adjacent dry-land anchor tiles on both ends of this bridge
          const borderMap = new Map();
          for (const t of comp) {
            for (const [dx, dy] of dirs4) {
              const nx = t.x + dx, ny = t.y + dy;
              const c = game.map[ny]?.[nx];
              if (c && c.kind !== 'water' && c.kind !== 'bridge') {
                const k = `${nx},${ny}`;
                if (!borderMap.has(k)) borderMap.set(k, { x: nx, y: ny });
              }
            }
          }
          const borders = Array.from(borderMap.values());
          let anchorA = midPt, anchorB = midPt;
          if (borders.length >= 2) {
            let p1 = borders[0], p2 = borders[1], maxD = -1;
            for (let i = 0; i < borders.length; i++) {
              for (let j = i + 1; j < borders.length; j++) {
                const d = Math.hypot(borders[i].x - borders[j].x, borders[i].y - borders[j].y);
                if (d > maxD) { maxD = d; p1 = borders[i]; p2 = borders[j]; }
              }
            }
            const g1 = [], g2 = [];
            for (const bp of borders) {
              if (Math.hypot(bp.x - p1.x, bp.y - p1.y) <= Math.hypot(bp.x - p2.x, bp.y - p2.y)) g1.push(bp);
              else g2.push(bp);
            }
            const snapGroup = (grp, fallback) => {
              if (!grp.length) return { x: fallback.x * TILE + TILE / 2, y: fallback.y * TILE + TILE / 2 };
              let gx = 0, gy = 0;
              for (const g of grp) { gx += g.x; gy += g.y; }
              gx /= grp.length; gy /= grp.length;
              let best = grp[0], bd = Infinity;
              for (const g of grp) {
                const d = Math.hypot(g.x - gx, g.y - gy);
                if (d < bd) { bd = d; best = g; }
              }
              return { x: best.x * TILE + TILE / 2, y: best.y * TILE + TILE / 2 };
            };
            anchorA = snapGroup(g1, p1);
            anchorB = snapGroup(g2, p2);
          }
          game.bridgeWaypoints.push({ x: midPt.x, y: midPt.y, a: anchorA, b: anchorB, tiles: comp.length });
        }
      }
    }

    // 8. Populate game.coastPoints ({ x, y, nx, ny, phase }) for animated shoreline foam!
    for (let y = 1; y < ROWS - 1; y++) {
      for (let x = 1; x < COLS - 1; x++) {
        const cell = game.map[y][x];
        if (cell.kind === 'water' || cell.kind === 'bridge') continue;
        let nx = 0, ny = 0;
        for (const [dx, dy] of dirs4) {
          if (game.map[y + dy][x + dx].kind === 'water') { nx += dx; ny += dy; }
        }
        if (nx !== 0 || ny !== 0) {
          const len = Math.hypot(nx, ny) || 1;
          const ux = nx / len, uy = ny / len;
          game.coastPoints.push({
            x: x * TILE + TILE / 2 + ux * (TILE * 0.46),
            y: y * TILE + TILE / 2 + uy * (TILE * 0.46),
            nx: ux,
            ny: uy,
            phase: mapNoise(x, y, 41) * Math.PI * 2
          });
        }
      }
    }

    // 9. Spacious Theme-Weighted Tree Groves (~105-120 trees, trunk spacing >= 58px = 2.45 tiles!)
    game.trees = [];
    const nearBridge = (tx, ty) => {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (game.map[ty + dy]?.[tx + dx]?.kind === 'bridge') return true;
        }
      }
      return false;
    };
    const nearTreeTrunk = (tx, ty) => {
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          if (Math.hypot(dx, dy) < 2.48 && game.map[ty + dy]?.[tx + dx]?.tree) return true;
        }
      }
      return false;
    };

    const targetTrees = 108 + randInt(14);
    for (let i = 0; i < 190 && game.trees.length < targetTrees; i++) {
      const cx = marginX + 1 + randInt(COLS - marginX * 2 - 2);
      const cy = marginY + 1 + randInt(ROWS - marginY * 2 - 2);
      if (Math.abs(cx - obTx) < 9 && Math.abs(cy - obTy) < 9) continue;
      if (!landMask[cy]?.[cx]) continue;
      const rad = 1.8 + game.rng() * 2.2;
      for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad) && game.trees.length < targetTrees; y++) {
        for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad) && game.trees.length < targetTrees; x++) {
          if (x < 3 || x >= COLS - 3 || y < 3 || y >= ROWS - 3) continue;
          if (Math.hypot(x - cx, y - cy) > rad + 0.15) continue;
          const cell = game.map[y][x];
          if (cell.kind !== 'grass' || cell.tree || cell.landDist <= 1) continue;
          if (nearBridge(x, y) || nearTreeTrunk(x, y)) continue;
          const wx = x * TILE + TILE / 2, wy = y * TILE + TILE;
          if (insideHouse(wx, wy, 30)) continue;
          if (game.landmarks.some((lm) => dist(lm, { x: wx, y: wy }) < 34)) continue;
          if (game.rng() > 0.34) {
            cell.tree = true;
            cell.tallGrass = false;
            game.trees.push({
              x: wx,
              y: wy,
              sprite: pickWeighted(style.treeWeights).sprite,
              scale: randBetween(0.88, 1.15),
              flip: game.rng() > 0.5
            });
          }
        }
      }
    }

    // 10. BFS Reachability from Dynamic Obelisk Sanctuary -> game.reachableLand + exact game.islandMaxR from CENTER (Obelisk)!
    const vis = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
    const bfsQ = [[obTx, obTy + 2]];
    vis[obTy + 2][obTx] = true;
    let maxR = 540;
    for (let qi = 0; qi < bfsQ.length; qi++) {
      const [tx, ty] = bfsQ[qi];
      const cell = game.map[ty][tx];
      const wx = tx * TILE + TILE / 2;
      const wy = ty * TILE + TILE / 2;
      if (cell.kind !== 'water' && !cell.tree && !insideHouse(wx, wy, 8)) {
        game.reachableLand.push({ tx, ty, x: wx, y: wy, kind: cell.kind });
        const dC = Math.hypot(wx - CENTER.x, wy - CENTER.y);
        if (dC > maxR) maxR = dC;
      }
      for (const [dx, dy] of dirs4) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 1 || nx >= COLS - 1 || ny < 1 || ny >= ROWS - 1 || vis[ny][nx]) continue;
        const nc = game.map[ny][nx];
        if (nc.kind === 'water' || nc.tree) continue;
        if (insideHouse(nx * TILE + TILE / 2, ny * TILE + TILE / 2, 8)) continue;
        vis[ny][nx] = true;
        bfsQ.push([nx, ny]);
      }
    }
    game.islandMaxR = maxR + 52;

    // 11. Stealth Ambush Bushes (~74 across the 128×96 archipelago, kept clear of large tree trunks >= 36px!)
    game.bushes = [];
    let bushAttempts = 0;
    while (game.bushes.length < 74 && bushAttempts < 1800) {
      bushAttempts++;
      const pt = findOpenPosition(CENTER, 125);
      const cell = cellAt(pt.x, pt.y);
      if (!cell || cell.kind !== 'grass' || cell.tree || insideHouse(pt.x, pt.y, 28)) continue;
      if (game.bushes.some((b) => dist(b, pt) < 92)) continue;
      if (game.trees.some((tr) => dist(tr, pt) < 36)) continue;
      game.bushes.push({
        id: `bush-${game.bushes.length}`,
        x: Math.floor(pt.x / TILE) * TILE + TILE / 2,
        y: Math.floor(pt.y / TILE) * TILE + TILE,
        sway: game.rng() * 6
      });
    }

    // 12. Lush Studio Ghibli Meadow Flora + Island-Signature Landmark Props!
    game.meadowDecor = [];
    const islandPropKey = `prop_island_${style.id}`;
    const islandPropGlow = style.id === 'moonfjord' ? 'moon' : (style.id === 'emerald' ? 'soft' : false);
    const floraTypes = [
      { key: 'prop_flora_clover',     min: 11, max: 14, sway: true,  w: style.id === 'emerald' ? 24 : 17 },
      { key: 'prop_flora_daisy',      min: 12, max: 15, sway: true,  w: style.id === 'sakura' ? 26 : (style.id === 'emerald' ? 20 : 13) },
      { key: 'prop_flora_pebbles',    min: 12, max: 15, sway: false, w: (style.id === 'amber' || style.id === 'moonfjord') ? 16 : 9 },
      { key: 'prop_flora_wildflower', min: 14, max: 17, sway: true,  w: style.id === 'sakura' ? 24 : (style.id === 'amber' ? 22 : 18) },
      { key: 'prop_flora_tuft',       min: 14, max: 18, sway: true,  w: style.id === 'amber' ? 28 : 23 },
      { key: 'prop_flora_fairy',      min: 16, max: 19, sway: true,  glow: true, w: style.id === 'moonfjord' ? 20 : (style.id === 'sakura' ? 15 : 8) },
      { key: 'prop_flora_stone',      min: 17, max: 21, sway: false, w: style.id === 'moonfjord' ? 16 : (style.id === 'amber' ? 14 : 9) },
      { key: islandPropKey,           min: 18, max: 24, sway: style.id === 'sakura', glow: islandPropGlow, w: 15 }
    ];
    const pickFlora = () => pickWeighted(floraTypes);
    for (let y = 2; y < ROWS - 2; y++) {
      for (let x = 2; x < COLS - 2; x++) {
        const cell = game.map[y][x];
        if (cell.tree) continue;
        const wx = x * TILE + randBetween(4, TILE - 4);
        const wy = y * TILE + randBetween(6, TILE - 2);
        if (insideHouse(wx, wy, 20)) continue;
        // On Baia d'Ambra, scatter starfish & seashells (prop_island_amber) across sandy beaches too!
        if (cell.kind === 'sand') {
          if (style.id === 'amber' && mapNoise(x, y, 47) > 0.84) {
            game.meadowDecor.push({
              key: 'prop_island_amber', x: wx, y: wy, size: randBetween(14, 19),
              sway: false, glow: false, flip: game.rng() > 0.5, phase: game.rng() * 6.28
            });
          }
          continue;
        }
        if (cell.kind !== 'grass') continue;
        if (cell.tallGrass) {
          game.meadowDecor.push({
            key: 'prop_flora_tuft', x: wx, y: wy, size: randBetween(18, 22),
            sway: true, glow: false, flip: game.rng() > 0.5, phase: game.rng() * 6.28
          });
          if (game.rng() > 0.52) {
            const sub = game.rng() > 0.45 ? 'prop_flora_clover' : 'prop_flora_daisy';
            game.meadowDecor.push({
              key: sub, x: wx + randBetween(-8, 8), y: wy + randBetween(-5, 5), size: randBetween(11, 14),
              sway: true, glow: false, flip: game.rng() > 0.5, phase: game.rng() * 6.28
            });
          }
          continue;
        }
        const n = mapNoise(x, y, 31);
        if (n > 0.78) {
          const fl = pickFlora();
          game.meadowDecor.push({
            key: fl.key, x: wx, y: wy, size: randBetween(fl.min, fl.max),
            sway: fl.sway, glow: fl.glow || false, flip: game.rng() > 0.5, phase: game.rng() * 6.28
          });
        }
      }
    }

    // Soft sunlit dappled light pools across the island
    game.sunPools = Array.from({ length: 42 }, () => {
      const pt = game.reachableLand.length ? game.reachableLand[randInt(game.reachableLand.length)] : CENTER;
      return {
        x: pt.x + randBetween(-24, 24),
        y: pt.y + randBetween(-24, 24),
        rx: randBetween(46, 110),
        ry: randBetween(32, 74),
        phase: randBetween(0, Math.PI * 2),
        warm: style.id === 'amber' ? true : (style.id === 'moonfjord' ? game.rng() > 0.65 : game.rng() > 0.35)
      };
    });

    // 13. Pre-render static minimap terrain bitmap reflecting this match's unique island silhouette & style!
    const mm = document.createElement('canvas');
    mm.width = COLS;
    mm.height = ROWS;
    const mctx = mm.getContext('2d');
    const mp = style.minimap;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const c = game.map[y][x];
        if (c.kind === 'water') mctx.fillStyle = c.shallow ? mp.waterShallow : mp.waterDeep;
        else if (c.kind === 'sand') mctx.fillStyle = mp.sand;
        else if (c.kind === 'road') mctx.fillStyle = '#c8aa74';
        else if (c.kind === 'bridge') mctx.fillStyle = '#9c6e46';
        else if (c.kind === 'plaza') mctx.fillStyle = '#b9d4ca';
        else if (c.tree) mctx.fillStyle = mp.tree;
        else mctx.fillStyle = mp.grass;
        mctx.fillRect(x, y, 1, 1);
      }
    }
    for (const h of game.houses) {
      mctx.fillStyle = h.roof;
      mctx.fillRect(Math.floor(h.x / TILE) - 1, Math.floor(h.y / TILE) - 1, 3, 3);
    }
    game.minimapCanvas = mm;

    game.ambientMotes = Array.from({ length: 26 }, () => ({
      x: randBetween(0, VIEW_W), y: randBetween(0, VIEW_H),
      r: randBetween(1.1, 2.3), sp: randBetween(8, 17), ph: randBetween(0, Math.PI * 2)
    }));
  }

  function cellAt(x, y) {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (tx < 1 || tx >= COLS - 1 || ty < 1 || ty >= ROWS - 1) return null;
    return game.map[ty][tx];
  }

  function structureAtPoint(x, y, radius = 6) {
    const half = TILE / 2;
    for (const s of game.structures) {
      if (x + radius > s.x - half && x - radius < s.x + half &&
          y + radius > s.y - half && y - radius < s.y + half) {
        return s;
      }
    }
    return null;
  }

  function walkable(x, y, radius = 6, swimming = false, jumping = false) {
    if (insideHouse(x, y, radius + 2)) return false;
    if (!jumping && structureAtPoint(x, y, radius)) return false;
    const rWater = Math.max(4, radius - 1);
    const rTree = Math.min(radius, 5);
    const center = cellAt(x, y);
    if (!center || center.tree || (!swimming && !jumping && center.kind === 'water')) return false;
    for (const [dx, dy] of [[-rWater, 0], [rWater, 0], [0, -rWater], [0, rWater]]) {
      const c = cellAt(x + dx, y + dy);
      if (!c || (!swimming && !jumping && c.kind === 'water')) return false;
    }
    for (const [dx, dy] of [[-rTree, 0], [rTree, 0], [0, -rTree], [0, rTree]]) {
      const c = cellAt(x + dx, y + dy);
      if (!c || c.tree) return false;
    }
    return true;
  }

  function findOpenPosition(avoid, sep = 0) {
    const pool = game.reachableLand;
    if (pool && pool.length) {
      for (let i = 0; i < 420; i++) {
        const pick = pool[randInt(pool.length)];
        const pt = { x: pick.x + randBetween(-4, 4), y: pick.y + randBetween(-4, 4) };
        if (!walkable(pt.x, pt.y, 6)) continue;
        if (avoid && dist(pt, avoid) < sep) continue;
        return pt;
      }
    }
    for (let i = 0; i < 1000; i++) {
      const pt = { x: TILE * (2 + game.rng() * (COLS - 4)), y: TILE * (2 + game.rng() * (ROWS - 4)) };
      if (!walkable(pt.x, pt.y, 6)) continue;
      if (avoid && dist(pt, avoid) < sep) continue;
      return pt;
    }
    return { x: CENTER.x + randBetween(-80, 80), y: CENTER.y + randBetween(40, 90) };
  }

  function findWalkableNear(pt, maxRadius = 48) {
    if (!pt) return null;
    if (walkable(pt.x, pt.y, 5)) return { x: pt.x, y: pt.y };
    for (let r = 10; r <= maxRadius; r += 10) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
        const tx = pt.x + Math.cos(a) * r;
        const ty = pt.y + Math.sin(a) * r;
        if (walkable(tx, ty, 5)) return { x: tx, y: ty };
      }
    }
    return null;
  }

  function nearestWater(maxD = 44) {
    if (!game.player) return null;
    const tx = Math.floor(game.player.x / TILE);
    const ty = Math.floor(game.player.y / TILE);
    const r = Math.ceil(maxD / TILE) + 1;
    let best = null;
    for (let y = ty - r; y <= ty + r; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        if (game.map[y]?.[x]?.kind !== 'water') continue;
        const pt = { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 };
        const d = dist(game.player, pt);
        if (d <= maxD && (!best || d < best.distance)) best = { ...pt, distance: d };
      }
    }
    return best;
  }

  function nearestDryPosition(maxD = 56) {
    if (!game.player) return null;
    const tx = Math.floor(game.player.x / TILE);
    const ty = Math.floor(game.player.y / TILE);
    const r = Math.ceil(maxD / TILE) + 1;
    let best = null;
    for (let y = ty - r; y <= ty + r; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        const pt = { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 };
        const d = dist(game.player, pt);
        if (d > maxD || !walkable(pt.x, pt.y, 5)) continue;
        if (!best || d < best.distance) best = { ...pt, distance: d };
      }
    }
    return best;
  }

  function nearestChest(maxD = 36) {
    if (!game.player) return null;
    return game.chests.filter((c) => !c.opened).map((c) => ({ c, d: dist(game.player, c) })).filter((e) => e.d <= maxD).sort((a, b) => a.d - b.d)[0]?.c || null;
  }

  function nearestHouse(maxD = 42) {
    if (!game.player) return null;
    return game.houses.map((h) => ({ h, d: dist(game.player, h.door) })).filter((e) => e.d <= maxD).sort((a, b) => a.d - b.d)[0]?.h || null;
  }

  function nearestBush(maxD = 38) {
    if (!game.player) return null;
    return game.bushes.map((b) => ({ b, d: dist(game.player, b) })).filter((e) => e.d <= maxD).sort((a, b) => a.d - b.d)[0]?.b || null;
  }

  function nearestRival(maxD = Infinity) {
    if (!game.player) return null;
    return aliveBots().map((b) => ({ b, d: dist(game.player, b) })).filter((e) => e.d <= maxD).sort((a, b) => a.d - b.d)[0]?.b || null;
  }

  function aliveBots() { return game.bots.filter((b) => b.alive); }

  const dragonMaxHp = (level = 1) => 65 + Math.max(0, level - 1) * 15;

  function createBotDragon(level = 1) {
    const maxHp = dragonMaxHp(level);
    return { state: 'hatched', count: 1, level, hp: maxHp, maxHp, riding: false };
  }

  function healPlayerDragon(amount = 25, full = false) {
    const dr = game.player?.dragon;
    if (!dr || dr.state !== 'hatched') return 0;
    const before = dr.hp;
    dr.hp = full ? dr.maxHp : Math.min(dr.maxHp, dr.hp + amount);
    return Math.round(dr.hp - before);
  }

  function levelUpBot(bot, extraHeal = 0) {
    if (!bot) return;
    if ((bot.level || 1) < 5) {
      const prevBonus = BOT_LV_HP_BONUS[Math.max(0, (bot.level || 1) - 1)] || 0;
      bot.level = (bot.level || 1) + 1;
      const nextBonus = BOT_LV_HP_BONUS[Math.min(4, bot.level - 1)] || 0;
      const gain = Math.max(10, nextBonus - prevBonus);
      bot.maxHp += gain;
      bot.hp = Math.min(bot.maxHp, bot.hp + gain + extraHeal);
    } else if (extraHeal > 0) {
      bot.hp = Math.min(bot.maxHp, bot.hp + extraHeal);
    }
  }

  function setEntityBush(entity, bushId) {
    if (!entity) return;
    const prev = entity.hiddenBushId;
    if (prev && game.bushOccupant.get(prev) === entity) game.bushOccupant.delete(prev);
    entity.hiddenBushId = bushId || null;
    if (bushId) game.bushOccupant.set(bushId, entity);
  }

  function computeZoneRadius() {
    const startR = game.islandMaxR || (Math.hypot(CENTER.x, CENTER.y) + 42);
    if (game.elapsed <= game.matchLength) {
      const prog = clamp(game.elapsed / Math.max(1, game.matchLength), 0, 1);
      return startR - (startR - 125) * prog;
    }
    const sdProg = clamp((game.elapsed - game.matchLength) / SUDDEN_DEATH_DURATION, 0, 1);
    return Math.max(0, 125 * (1 - sdProg));
  }
  const isSuddenDeath = () => game.truceRemaining <= 0 && game.elapsed >= game.matchLength;

  function createMatchMissions() {
    const pool = MISSION_POOL.slice();
    const picked = [];
    while (picked.length < 3 && pool.length) {
      const idx = randInt(pool.length);
      const m = pool.splice(idx, 1)[0];
      picked.push({ ...m, progress: 0, done: false });
    }
    return picked;
  }

  function progressMission(id, delta = 1) {
    if (!game.missions || !game.missions.length) return;
    for (const m of game.missions) {
      if (m.id !== id || m.done) continue;
      m.progress = Math.min(m.target, m.progress + delta);
      if (m.progress >= m.target) {
        m.done = true;
        SFX.pickup?.(true);
        showNotice(`★ Missione completata: ${m.label} (+${MISSION_XP} XP!)`, 2400);
      }
    }
  }

  // ---- FINITE GEM ECONOMY (~105 GEMS · ZERO INFLATION) & 5 UNIQUE DRAGONS ----
  const emptyGems = () => ({ lampo: 0, braci: 0, rovo: 0, brina: 0, onda: 0 });
  const totalGems = (g) => ELEM_IDS.reduce((acc, k) => acc + (g?.[k] || 0), 0);
  const moveGemCost = (level = 1) => MOVE_TIER_COST[clamp((level || 1) - 1, 0, 2)];

  function addGems(target, delta) {
    if (!target || !delta) return 0;
    if (!target.gems) target.gems = emptyGems();
    let added = 0;
    for (const k of ELEM_IDS) {
      const n = delta[k] || 0;
      if (n > 0) { target.gems[k] = (target.gems[k] || 0) + n; added += n; }
    }
    return added;
  }

  function transferGems(loser, winner) {
    if (!loser?.gems) return 0;
    let moved = 0;
    if (winner && !winner.gems) winner.gems = emptyGems();
    for (const k of ELEM_IDS) {
      const n = loser.gems[k] || 0;
      if (n > 0) {
        if (winner) winner.gems[k] = (winner.gems[k] || 0) + n;
        else game.gemPool.destroyed += n;
        loser.gems[k] = 0;
        moved += n;
      }
    }
    return moved;
  }

  function dropEntityGems(entity) {
    if (!entity?.gems) return 0;
    let dropped = 0;
    for (const k of ELEM_IDS) {
      const n = entity.gems[k] || 0;
      if (n <= 0) continue;
      entity.gems[k] = 0;
      const pt = findWalkableNear({ x: entity.x + randBetween(-16, 16), y: entity.y + randBetween(-16, 16) }, 44);
      if (pt) {
        game.pickups.push({
          id: `drop-gem-${k}-${Date.now()}-${Math.floor(game.rng() * 9999)}`,
          x: pt.x, y: pt.y, power: k, kind: 'gem', amount: n, taken: false, phase: game.rng() * 6
        });
        dropped += n;
      } else {
        game.gemPool.destroyed += n;
      }
    }
    return dropped;
  }

  function formatGemBundle(g) {
    if (!g) return '';
    return ELEM_IDS
      .filter((k) => (g[k] || 0) > 0)
      .map((k) => `+${g[k]}♦ ${powerById(k).name}`)
      .join(' · ');
  }

  function pickWeightedGemElem(x, y) {
    const dom = game.islandStyle?.dominantElem || 'rovo';
    const others = ELEM_IDS.filter((k) => k !== dom);
    // ~40% planet dominant element, ~15% each other element with mild local biome flavor!
    const weights = {};
    weights[dom] = 0.40;
    for (const o of others) weights[o] = 0.15;
    const cell = cellAt(x, y);
    if (cell?.kind === 'sand' || (cell?.landDist || 9) <= 2) { weights.onda += 0.04; weights[dom] -= 0.02; }
    else if (cell?.tallGrass) { weights.rovo += 0.04; weights[dom] -= 0.02; }
    else if (cell?.kind === 'plaza') { weights.lampo += 0.04; weights[dom] -= 0.02; }
    let sum = 0;
    for (const k of ELEM_IDS) sum += Math.max(0.05, weights[k]);
    let r = game.rng() * sum;
    for (const k of ELEM_IDS) {
      r -= Math.max(0.05, weights[k]);
      if (r <= 0) return k;
    }
    return dom;
  }

  function makeGemBundle(count, x, y) {
    const g = emptyGems();
    for (let i = 0; i < count; i++) {
      const k = pickWeightedGemElem(x, y);
      g[k] = (g[k] || 0) + 1;
    }
    return g;
  }

  function countWorldAndHeldGems() {
    let chestG = 0, groundG = 0, playerG = 0, botsG = 0;
    for (const h of game.houses || []) if (!h.chestOpened && h.chestGems) chestG += totalGems(h.chestGems);
    for (const ch of game.chests || []) if (!ch.opened && ch.gems) chestG += totalGems(ch.gems);
    for (const pk of game.pickups || []) if (!pk.taken && pk.kind === 'gem') groundG += (pk.amount || 1);
    if (game.player) playerG = totalGems(game.player.gems);
    for (const b of game.bots || []) if (b.alive) botsG += totalGems(b.gems);
    const spent = game.gemPool?.spent || 0;
    const destroyed = game.gemPool?.destroyed || 0;
    return { chestG, groundG, playerG, botsG, spent, destroyed, total: chestG + groundG + playerG + botsG + spent + destroyed };
  }

  function getObeliskSummonCost() {
    const frac = clamp(game.elapsed / Math.max(1, game.matchLength), 0, 1);
    if (isSuddenDeath() || frac >= 0.75) return 8;
    if (frac >= 0.40) return 5;
    return 3;
  }

  function payGemsForObelisk(entity, preferredElem, cost) {
    if (!entity?.gems || totalGems(entity.gems) < cost) return false;
    let left = cost;
    const takeFrom = (k) => {
      const avail = entity.gems[k] || 0;
      const take = Math.min(avail, left);
      if (take > 0) { entity.gems[k] -= take; left -= take; }
    };
    if (preferredElem) takeFrom(preferredElem);
    const rest = ELEM_IDS.filter((k) => k !== preferredElem).sort((a, b) => (entity.gems[b] || 0) - (entity.gems[a] || 0));
    for (const k of rest) { if (left <= 0) break; takeFrom(k); }
    game.gemPool.spent += cost;
    return true;
  }

  function setDragonRegistryStatus(species, status, ownerId = null) {
    const rec = (game.dragonRegistry || []).find((d) => d.species === species);
    if (rec) { rec.status = status; rec.ownerId = ownerId; }
  }

  function countLivingDragons() {
    if (!game.dragonRegistry || !game.dragonRegistry.length) return 0;
    return game.dragonRegistry.filter((d) => d.status !== 'slain').length;
  }

  function countActiveUniqueDragonsBreakdown() {
    let inChest = 0, onGround = 0, heldEgg = 0, hatched = 0, free = 0, slain = 0;
    for (const h of game.houses || []) if (!h.chestOpened && h.eggSpecies) inChest++;
    for (const ch of game.chests || []) if (!ch.opened && ch.eggSpecies) inChest++;
    for (const pk of game.pickups || []) if (!pk.taken && pk.kind === 'egg') onGround++;
    if (game.player?.dragon) { if (game.player.dragon.state === 'egg') heldEgg++; else hatched++; }
    for (const b of game.bots || []) {
      if (!b.alive || !b.dragon) continue;
      if (b.dragon.state === 'egg') heldEgg++; else hatched++;
    }
    free = (game.freeDragons || []).length;
    slain = (game.dragonRegistry || []).filter((d) => d.status === 'slain').length;
    return { inChest, onGround, heldEgg, hatched, free, slain, liveTotal: inChest + onGround + heldEgg + hatched + free, grandTotal: inChest + onGround + heldEgg + hatched + free + slain };
  }

  function summonDragonAtObelisk(entity) {
    const dr = entity?.dragon;
    if (!dr || dr.state !== 'egg') return false;
    const cost = getObeliskSummonCost();
    const elem = dr.elem || DRAGON_SPECIES_ELEM[dr.species] || 'lampo';
    if (!payGemsForObelisk(entity, elem, cost)) return false;
    const resonant = dr.species === game.islandStyle?.id;
    const baseHp = dragonMaxHp(1);
    const maxHp = resonant ? Math.round(baseHp * 1.15) : baseHp;
    dr.state = 'hatched';
    dr.count = 1;
    dr.level = 1;
    dr.resonant = resonant;
    dr.maxHp = maxHp;
    dr.hp = maxHp;
    dr.riding = entity === game.player ? false : (game.rng() < 0.5);
    setDragonRegistryStatus(dr.species, 'hatched', entity === game.player ? 'player' : entity.id);
    const dTheme = dragonThemeBySpecies(dr.species);
    if (entity === game.player) {
      SFX.dragonHatch();
      spawnParticles(CENTER.x, CENTER.y - 18, dTheme.primary, 26, 78, 4.4, true);
      spawnParticles(CENTER.x, CENTER.y - 18, dTheme.secondary, 16, 62, 3.4, true);
      spawnWorldBurst(CENTER.x, CENTER.y - 10, dTheme.primary, dTheme.secondary, 'dragon_hatch', true, 1.05);
      showNotice(`🐉 ${dTheme.name} evocato all'Obelisco (−${cost}♦)${resonant ? ' · ✨ RISONANZA +15%!' : ''}! Premi R per volare!`, 3600);
      progressMission('dragon', 1);
      if (!$('#bagOverlay').hidden) renderBagModal();
      updateHUD();
    } else if (dist(entity, game.player) < 320) {
      spawnWorldBurst(CENTER.x, CENTER.y - 10, dTheme.primary, dTheme.secondary, 'dragon_hatch', true, 0.85);
      pushKillFeed(`🐉 ${entity.name} ha evocato ${dTheme.name}!`);
    }
    return true;
  }

  function spawnFreeDragon(dr, x, y) {
    if (!dr || dr.state !== 'hatched') return;
    const pt = findWalkableNear({ x, y }, 48) || { x: CENTER.x, y: CENTER.y + 36 };
    game.freeDragons.push({
      id: `freedrg-${dr.species}-${Date.now()}`,
      species: dr.species,
      elem: dr.elem || DRAGON_SPECIES_ELEM[dr.species] || 'rovo',
      level: dr.level || 1,
      resonant: Boolean(dr.resonant),
      hp: Math.max(Math.round((dr.maxHp || 65) * 0.45), Math.ceil(dr.hp || 30)),
      maxHp: dr.maxHp || dragonMaxHp(dr.level || 1),
      x: pt.x,
      y: pt.y,
      phase: game.rng() * 6
    });
    setDragonRegistryStatus(dr.species, 'free', null);
  }

  function dropDragonEggOnGround(species, x, y) {
    if (!species) return;
    const pt = findWalkableNear({ x, y }, 44) || { x: CENTER.x, y: CENTER.y + 36 };
    game.pickups.push({
      id: `egg-drop-${species}-${Date.now()}`,
      x: pt.x, y: pt.y, kind: 'egg', species, power: DRAGON_SPECIES_ELEM[species] || 'lampo', taken: false, phase: game.rng() * 6
    });
    setDragonRegistryStatus(species, 'chest', null);
  }

  function slayDragonPermanently(species) {
    if (!species) return;
    setDragonRegistryStatus(species, 'slain', null);
  }

  function handleDragonOnDefeat(loser, winner) {
    const dr = loser?.dragon;
    if (!dr) return;
    loser.dragon = null;
    if (dr.state === 'egg') {
      if (winner && !winner.dragon) {
        winner.dragon = { ...dr, riding: false, inBag: false };
        setDragonRegistryStatus(dr.species, 'egg_held', winner === game.player ? 'player' : winner.id);
      } else {
        dropDragonEggOnGround(dr.species, loser.x, loser.y);
      }
      return;
    }
    // Hatched Dragon: winner without dragon inherits it; otherwise it becomes a Free Dragon hovering on the map!
    if (winner && !winner.dragon) {
      winner.dragon = {
        ...dr,
        hp: Math.max(Math.round(dr.maxHp * 0.45), dr.hp),
        riding: winner === game.player ? false : (game.rng() < 0.5),
        inBag: false
      };
      setDragonRegistryStatus(dr.species, 'hatched', winner === game.player ? 'player' : winner.id);
      if (winner === game.player) {
        showNotice(`🐉 Hai ereditato ${dragonThemeBySpecies(dr.species).name} da ${loser.name}!`, 2800);
        progressMission('dragon', 1);
      }
    } else {
      spawnFreeDragon(dr, loser.x, loser.y);
      if (game.player && dist(loser, game.player) < 340) {
        pushKillFeed(`🐉 ${dragonThemeBySpecies(dr.species).name} ora è un Drago Libero!`);
      }
    }
  }

  function nearestFreeDragon(maxD = 58) {
    if (!game.player || !game.freeDragons?.length) return null;
    let best = null, bestD = maxD;
    for (const fd of game.freeDragons) {
      const d = dist(game.player, fd);
      if (d < bestD) { bestD = d; best = fd; }
    }
    return best;
  }

  function interactFreeDragon(fd) {
    if (!fd || !game.player) return;
    const idx = game.freeDragons.indexOf(fd);
    if (idx === -1) return;
    const pl = game.player;
    const dTheme = dragonThemeBySpecies(fd.species);
    if (!pl.dragon) {
      // Capture Free Dragon!
      game.freeDragons.splice(idx, 1);
      pl.dragon = {
        species: fd.species, elem: fd.elem, state: 'hatched', count: 1,
        level: fd.level, resonant: fd.resonant, hp: fd.hp, maxHp: fd.maxHp,
        riding: false, inBag: false
      };
      setDragonRegistryStatus(fd.species, 'hatched', 'player');
      SFX.dragonHatch();
      spawnWorldBurst(fd.x, fd.y - 10, dTheme.primary, dTheme.secondary, 'dragon_hatch', true, 0.9);
      showNotice(`🐉 Hai catturato ${dTheme.name}${fd.resonant ? ' (Risonanza +15%!)' : ''}!`, 2800);
      progressMission('dragon', 1);
    } else {
      // Slay Free Dragon permanently (removes from match, never grants victory!)
      game.freeDragons.splice(idx, 1);
      slayDragonPermanently(fd.species);
      SFX.hit(1.4, true);
      spawnParticles(fd.x, fd.y - 14, dTheme.primary, 20, 74, 4.0, true);
      spawnWorldBurst(fd.x, fd.y - 10, '#ff6b57', '#ffe875', 'wall_break', true, 0.55);
      showNotice(`⚔ ${dTheme.name} abbattuto! Rimangono ${countLivingDragons()}/5 Draghi.`, 2600);
    }
    updateHUD();
  }

  function syncEntityPowers(entity) {
    if (!entity) return;
    const uniq = [];
    for (const m of (entity.moves || [])) if (!uniq.includes(m.elem)) uniq.push(m.elem);
    entity.powers = uniq;
    entity.moveLevels = {};
    for (const m of (entity.moves || [])) entity.moveLevels[m.elem] = Math.max(0, (m.level || 1) - 1);
    if (uniq.length && !uniq.includes(entity.power)) entity.power = uniq[0];
    else if (!uniq.length) entity.power = entity.affinity || game.selectedPower;
  }

  function createBots() {
    game.bots = [];
    for (let i = 0; i < 99; i++) {
      const pos = findOpenPosition(game.player, 165);
      const p = POWER_LIST[randInt(POWER_LIST.length)];
      const base = BOT_NAMES[i % BOT_NAMES.length];
      const name = i < BOT_NAMES.length ? base : `${base} ${String(i + 1).padStart(2, '0')}`;
      const lv = 1;
      const maxHp = 84 + randInt(8);
      game.bots.push({
        id: `bot-${i}`, idx: i, name, x: pos.x, y: pos.y, hp: maxHp, maxHp, level: lv,
        kills: 0, weaponTier: 0, dragon: null,
        affinity: p.id, power: p.id, moves: [], powers: [], moveLevels: {}, gems: emptyGems(),
        inHouseId: null, houseCooldown: randBetween(2, 9),
        hiddenBushId: null, ambushTimer: 0, ambushTelegraph: 0, ambushCooldown: randBetween(2, 11),
        duelTargetId: null, duelTargetIdx: -1, duelCd: randBetween(0.3, 1.1), combatShowTimer: 0, hitFlash: 0, castGlow: 0,
        alive: true, speed: randBetween(24, 38),
        targetX: pos.x, targetY: pos.y, nextThink: randBetween(0.4, 2.8), wobble: game.rng() * 6,
        escapeImmunity: 0, bumpCooldown: 0,
        wallSteerTimer: 0, wallSteerDir: i % 2 === 0 ? 1 : -1,
        bridgeNav: null,
        aggro: game.rng() < 0.44, stuckTime: 0
      });
    }
  }

  function createMaterialNodes() {
    // v5.0: Wood/Concrete/Iron materials & wall building completely removed!
    game.materialNodes = [];
    game.structures = [];
  }

  // ---- FINITE TREASURE CHESTS (NON-REGENERATING), ~105 GEMS & 5 UNIQUE DRAGON EGGS ----
  function createPickups() {
    game.pickups = [];
    // Ground Healing Potions (+25 HP, zero gems created!)
    const placed = [];
    for (let i = 0; i < 16; i++) {
      const pt = findOpenPosition(game.player, 95);
      if (placed.some((o) => dist(o, pt) < 56)) continue;
      game.pickups.push({ id: `potion-${i}`, x: pt.x, y: pt.y, power: 'onda', kind: 'potion', taken: false, phase: game.rng() * 6 });
      placed.push(pt);
    }
  }

  function createChests() {
    game.chests = [];
    const placed = [];
    const addChest = (loot, idx, pt, tier = 'normal') => {
      game.chests.push({ id: `chest-${idx}`, x: pt.x, y: pt.y, loot, tier, opened: false, gems: null, eggSpecies: null, phase: game.rng() * 6 });
      placed.push(pt);
    };
    // 3 guaranteed starter chests near the Sanctuary / Village for the 35s Truce!
    const starters = [
      ['wand_star', 52, 86],
      ['wand_crystal', -64, 88],
      ['staff_arcane', 102, -62]
    ];
    starters.forEach(([loot, ox, oy], idx) => {
      const pt = { x: CENTER.x + ox, y: CENTER.y + oy };
      if (walkable(pt.x, pt.y, 6)) addChest(loot, `st-${idx}`, pt, 'normal');
    });
    // High-tier Legendary / Mythic Chests on satellite islets
    let placedIsletSpecial = false;
    game.isletCenters.forEach((isl, idx) => {
      const pt = findWalkableNear(isl, 48);
      if (!pt) return;
      if (idx === 0) {
        const isMythic = game.rng() < 0.30;
        addChest(isMythic ? 'mythic_pack' : 'legendary_pack', `isl-special-${idx}`, pt, isMythic ? 'mythic' : 'legendary');
        placedIsletSpecial = true;
      } else {
        const isLeg = game.rng() < 0.65;
        addChest(isLeg ? 'legendary_pack' : 'staff_rune', `isl-special-${idx}`, pt, isLeg ? 'legendary' : 'normal');
      }
    });
    // Additional non-regenerating chests across the 128×96 island
    const lootPool = ['wand_star', 'wand_crystal', 'staff_arcane', 'staff_rune'];
    for (let i = 0; i < 20; i++) {
      const pt = findOpenPosition(game.player, 120);
      if (placed.some((o) => dist(o, pt) < 78)) continue;
      const tier = (i === 0 && !placedIsletSpecial) ? 'legendary' : 'normal';
      addChest(tier === 'legendary' ? 'legendary_pack' : lootPool[i % lootPool.length], i, pt, tier);
    }

    // 1. Place EXACTLY 5 UNIQUE DRAGON EGGS (1 per species!) into 5 random distinct chests!
    const allChestHolders = [
      ...game.houses.map((h) => ({ type: 'house', ref: h, x: h.x, y: h.y, tier: h.chestTier })),
      ...game.chests.map((ch) => ({ type: 'world', ref: ch, x: ch.x, y: ch.y, tier: ch.tier }))
    ];
    // Fisher-Yates shuffle with game.rng()
    const shuffled = allChestHolders.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = randInt(i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    game.dragonRegistry = [];
    for (let di = 0; di < DRAGON_SPECIES.length; di++) {
      const sp = DRAGON_SPECIES[di];
      const holder = shuffled[di];
      if (holder) {
        holder.ref.eggSpecies = sp;
        game.dragonRegistry.push({ species: sp, elem: DRAGON_SPECIES_ELEM[sp], status: 'chest', ownerId: null });
      }
    }

    // 2. Distribute EXACT FINITE GEM BUDGET (~105 gems total: 2-5 per chest + remaining on ground!)
    game.gemPool = { initialTotal: 0, spent: 0, destroyed: 0 };
    let budgetLeft = FINITE_GEM_BUDGET;
    const targetChestBudget = Math.round(FINITE_GEM_BUDGET * 0.70); // ~74 gems inside non-regenerating chests, ~31 on ground!
    let chestAssigned = 0;
    for (let i = 0; i < allChestHolders.length; i++) {
      const h = allChestHolders[i];
      const remainingChests = allChestHolders.length - i;
      const desired = h.tier === 'mythic' ? 5 : (h.tier === 'legendary' ? 4 : (2 + randInt(2)));
      const maxAllow = Math.max(2, Math.min(desired, targetChestBudget - chestAssigned - (remainingChests - 1) * 2));
      const count = clamp(maxAllow, 2, Math.min(5, budgetLeft));
      if (count <= 0) continue;
      const bundle = makeGemBundle(count, h.x, h.y);
      if (h.type === 'house') h.ref.chestGems = bundle;
      else h.ref.gems = bundle;
      chestAssigned += count;
      budgetLeft -= count;
    }

    // Place the remaining finite gems (~31) as collectible ground elemental gems (including starter ring near Sanctuary!)
    const starterGemOffsets = [[-56, 36], [60, 44], [-72, -32], [80, -40], [-44, -64], [54, -66]];
    let gemIdx = 0;
    for (const [ox, oy] of starterGemOffsets) {
      if (budgetLeft <= 0) break;
      const pt = { x: CENTER.x + ox, y: CENTER.y + oy };
      if (!walkable(pt.x, pt.y, 6)) continue;
      const elem = pickWeightedGemElem(pt.x, pt.y);
      game.pickups.push({ id: `gem-s-${gemIdx++}`, x: pt.x, y: pt.y, power: elem, kind: 'gem', amount: 1, taken: false, phase: game.rng() * 6 });
      budgetLeft--;
    }
    while (budgetLeft > 0) {
      const pt = findOpenPosition(null, 0);
      const elem = pickWeightedGemElem(pt.x, pt.y);
      game.pickups.push({ id: `gem-${gemIdx++}`, x: pt.x, y: pt.y, power: elem, kind: 'gem', amount: 1, taken: false, phase: game.rng() * 6 });
      budgetLeft--;
    }
    game.gemPool.initialTotal = FINITE_GEM_BUDGET;
  }

  function grantWeaponToPlayer(weaponId) {
    const pl = game.player;
    const w = weaponById(weaponId);
    if (!w) return false;
    const isNew = !pl.weapons.includes(w.id);
    if (isNew) {
      pl.weapons.push(w.id);
      const cur = weaponById(pl.equippedWeapon);
      if (!cur || w.atk > cur.atk) pl.equippedWeapon = w.id;
    }
    return isNew;
  }

  function grantUniqueEggToPlayer(species, fxX, fxY) {
    const pl = game.player;
    if (!species) return '';
    const dTheme = dragonThemeBySpecies(species);
    if (!pl.dragon) {
      pl.dragon = {
        species, elem: DRAGON_SPECIES_ELEM[species] || 'lampo',
        state: 'egg', count: 0, level: 1,
        resonant: species === game.islandStyle?.id,
        hp: 0, maxHp: 0, riding: false, inBag: false
      };
      setDragonRegistryStatus(species, 'egg_held', 'player');
      return `🥚 ${dTheme.eggName} (porta all'Obelisco!)`;
    }
    // Player already owns 1 Dragon/Egg (max 1): drop the unique egg on the ground so invariant <= 5 holds!
    dropDragonEggOnGround(species, pl.x, pl.y);
    return `🥚 ${dTheme.eggName} lasciato a terra (max 1 Drago!)`;
  }

  function openChestLoot(lootId, fxX, fxY, worldSpace = true, tier = 'normal', chestObj = null) {
    const pl = game.player;
    const unlockedBag = !pl.hasBackpack;
    if (unlockedBag) pl.hasBackpack = true;
    progressMission('chests', 1);

    // 1. Grant finite chest gems (zero inflation!)
    const gemBundle = chestObj ? (chestObj.chestGems || chestObj.gems) : null;
    let gemTxt = '';
    if (gemBundle) {
      const nGems = addGems(pl, gemBundle);
      gemTxt = formatGemBundle(gemBundle);
      if (chestObj.chestGems) chestObj.chestGems = null;
      if (chestObj.gems) chestObj.gems = null;
      if (nGems > 0) progressMission('gems', nGems);
    }

    // 2. Grant unique Dragon Egg if this chest was 1 of the 5 chosen egg chests!
    let eggTxt = '';
    if (chestObj && chestObj.eggSpecies) {
      const sp = chestObj.eggSpecies;
      chestObj.eggSpecies = null;
      eggTxt = grantUniqueEggToPlayer(sp, fxX, fxY);
    }

    // 3. Weapons & VFX by chest tier
    if (tier === 'mythic' || lootId === 'mythic_pack') {
      SFX.legendary();
      spawnParticles(fxX, fxY - 8, '#d68fff', 22, 72, 4.2, worldSpace);
      spawnParticles(fxX, fxY - 8, '#ffe066', 18, 60, 3.8, worldSpace);
      spawnWorldBurst(fxX, fxY - 6, '#d68fff', '#ffe875', 'chest_mythic', worldSpace, 1.05);
      grantWeaponToPlayer('mythic_dragon_scepter');
      showNotice(`🌟 BAULE MITICO! Bastone Draconico${gemTxt ? ` · ${gemTxt}` : ''}${eggTxt ? ` · ${eggTxt}` : ''}!`, 3600);
    } else if (tier === 'legendary' || lootId === 'legendary_pack') {
      SFX.legendary();
      spawnParticles(fxX, fxY - 8, '#ffe066', 24, 72, 4.2, worldSpace);
      spawnParticles(fxX, fxY - 8, '#ff758f', 16, 58, 3.6, worldSpace);
      spawnWorldBurst(fxX, fxY - 6, '#ff8e53', '#ffe875', 'chest_legendary', worldSpace, 0.92);
      const staffPick = game.rng() > 0.45 ? 'staff_rune' : 'staff_arcane';
      const wandPick = game.rng() > 0.45 ? 'wand_crystal' : 'wand_star';
      grantWeaponToPlayer(staffPick);
      grantWeaponToPlayer(wandPick);
      showNotice(`👑 BAULE LEGGENDARIO! 2 Armi${gemTxt ? ` · ${gemTxt}` : ''}${eggTxt ? ` · ${eggTxt}` : ''}!`, 3600);
    } else {
      SFX.backpack();
      spawnParticles(fxX, fxY - 8, '#ffe066', 16, 56, 3.6, worldSpace);
      spawnWorldBurst(fxX, fxY - 6, '#ffe066', '#fff8d4', 'chest_normal', worldSpace, 0.72);
      const w = weaponById(lootId);
      const addedW = w ? grantWeaponToPlayer(w.id) : false;
      const parts = [
        gemTxt,
        addedW ? `${w.icon} ${w.name}` : '',
        eggTxt
      ].filter(Boolean);
      const prefix = unlockedBag ? '🎒 Zaino + ' : '🧰 Baule: ';
      showNotice(`${prefix}${parts.join(' · ') || '+15 HP'}!`, 2800);
      if (!parts.length) pl.hp = Math.min(pl.maxHp, pl.hp + 15);
    }
    if (!$('#bagOverlay').hidden) renderBagModal();
    updateHUD();
  }

  function tickDragon(dt) {
    // v5.0: Eggs no longer auto-hatch on a timer; bring them to the Central Obelisk to summon!
  }

  function safeDismountLanding(pl) {
    const cell = cellAt(pl.x, pl.y);
    if (cell?.kind === 'water') {
      pl.swimming = true;
      SFX.splash();
      spawnParticles(pl.x, pl.y, '#9beeff', 12, 46, 3.2, true);
      return;
    }
    pl.swimming = false;
    if (!walkable(pl.x, pl.y, 6, false, false)) {
      nudgeOutOfBlockedSpot(pl);
    }
  }

  function toggleRideDragon() {
    const pl = game.player;
    const dr = pl?.dragon;
    if (!dr) return;
    if (dr.state === 'egg') {
      SFX.uiClick();
      const cost = getObeliskSummonCost();
      showNotice(`🥚 Porta l'Uovo all'Obelisco Centrale per evocarlo (${cost}♦ · hai ${totalGems(pl.gems)}♦)!`, 2400);
      return;
    }
    if (game.state !== 'world') {
      SFX.uiClick();
      showNotice('Esci all\'aperto per cavalcare il Drago!', 1400);
      return;
    }
    if (pl.hidden) { pl.hidden = false; setEntityBush(pl, null); }
    dr.riding = !dr.riding;
    if (dr.riding) {
      dr.inBag = false;
      pl.swimming = false;
      pl.jumpT = 0;
      pl.jumpZ = 0;
      SFX.dragonWing();
      spawnParticles(pl.x, pl.y - 12, '#9bf5c2', 14, 52, 3.4, true);
      showNotice('🐉 Cavalchi il Drago! Voli veloce sopra acqua e muri!', 2000);
    } else {
      SFX.land();
      safeDismountLanding(pl);
      showNotice('Scendi dal Drago.', 1200);
    }
    if (!$('#bagOverlay').hidden) renderBagModal();
    updateHUD();
  }

  function toggleDragonInBag() {
    const pl = game.player;
    const dr = pl?.dragon;
    if (!dr || dr.state !== 'hatched') return;
    SFX.uiClick();
    if (dr.riding) {
      dr.riding = false;
      if (game.state === 'world') safeDismountLanding(pl);
    }
    dr.inBag = !dr.inBag;
    showNotice(dr.inBag ? '🎒 Drago riposto nello Zaino (ti aiuta comunque in battaglia!).' : '🐉 Il Drago esce dallo Zaino e vola accanto a te!', 2100);
    renderBagModal();
    updateHUD();
  }

  function openBagModal() {
    if (game.state !== 'world' && game.state !== 'interior') return;
    SFX.uiClick();
    if (!game.player.hasBackpack) {
      showNotice('Apri un Baule (sulla mappa o dentro una casa) per trovare uno Zaino!', 2200);
      return;
    }
    resetInput();
    closeEmotePicker();
    renderBagModal();
    $('#bagOverlay').hidden = false;
  }

  function closeBagModal() {
    $('#bagOverlay').hidden = true;
  }

  function renderBagModal() {
    const pl = game.player;
    if (!pl) return;
    const wList = $('#weaponList');
    if (!pl.weapons.length) {
      wList.innerHTML = `<div class="bag-empty">Nessuna arma ancora. Apri i Bauli nelle case (anche Leggendari/Mitici!) o sulla mappa!</div>`;
    } else {
      wList.innerHTML = pl.weapons.map((id) => {
        const w = weaponById(id);
        const eq = pl.equippedWeapon === id;
        const isMyth = w.kind === 'mythic';
        return `
          <button type="button" class="weapon-item ${eq ? 'equipped' : ''} ${isMyth ? 'mythic' : ''}" data-weapon="${id}">
            <div class="weapon-lead">
              <img class="weapon-thumb" src="${w.img}" alt="" />
              <div><strong>${w.name}</strong><small>${w.desc}</small></div>
            </div>
            <span class="weapon-badge">${eq ? (isMyth ? 'MITICA ✓' : 'EQUIP') : 'USA'}</span>
          </button>`;
      }).join('');
    }

    const dBox = $('#dragonBox');
    const dr = pl.dragon;
    if (!dr) {
      dBox.innerHTML = `<div class="bag-empty">Nessun Uovo di Drago. Solo 5 Uova uniche esistono nei Bauli dell'isola!</div>`;
    } else if (dr.state === 'egg') {
      const dTheme = dragonThemeBySpecies(dr.species);
      const cost = getObeliskSummonCost();
      const have = totalGems(pl.gems);
      const pct = clamp((have / Math.max(1, cost)) * 100, 0, 100);
      const eggSrc = dr.species === 'aether'
        ? (ready(IMG.dragon_egg_aether) ? 'assets/pickups/egg_aether.png' : 'assets/pickups/dragon_egg_moonfjord.png')
        : `assets/pickups/dragon_egg_${dr.species || 'emerald'}.png`;
      dBox.innerHTML = `
        <div class="dragon-head-row">
          <img class="dragon-thumb" src="${eggSrc}" alt="${dTheme.eggName}" />
          <div style="flex:1;min-width:0">
            <div class="dragon-status" style="margin-bottom:2px">${dTheme.eggName}${dr.resonant ? ' · ✨+15%' : ''}</div>
            <div class="egg-track"><div class="egg-fill" style="width:${pct}%"></div></div>
            <small style="font-size:10px;font-weight:700;color:#536482">Porta all'Obelisco per evocare: <b>${have}/${cost}♦</b></small>
          </div>
        </div>`;
    } else {
      const dTheme = dragonThemeBySpecies(dr.species);
      const breathDmg = Math.round((12 + dr.level * 4) * (dr.resonant ? 1.15 : 1));
      const dHpPct = clamp((dr.hp / dr.maxHp) * 100, 0, 100);
      const drgSrc = dr.species === 'aether' && !ready(IMG.dragon_aether)
        ? 'assets/characters/dragon_mythic.png'
        : `assets/characters/dragon_${dr.species || 'emerald'}.png`;
      dBox.innerHTML = `
        <div class="dragon-head-row">
          <img class="dragon-thumb" src="${drgSrc}" alt="${dTheme.name}" />
          <div style="flex:1;min-width:0">
            <div class="dragon-status" style="margin-bottom:2px">${dTheme.name}${dr.resonant ? ' ✨+15%' : ''} (Soffio +${breathDmg})</div>
            <div class="egg-track" style="margin:3px 0 4px"><div class="egg-fill" style="width:${dHpPct}%;background:${dHpPct < 35 ? '#f0624d' : '#4cd388'}"></div></div>
            <div style="font-size:10.5px;font-weight:700;color:#3d5748">HP Drago: <b>${Math.ceil(dr.hp)} / ${dr.maxHp}</b> · ${dr.riding ? 'In volo' : (dr.inBag ? 'Nello Zaino' : 'Accanto a te')}</div>
          </div>
        </div>
        <div class="dragon-actions">
          <button type="button" class="dragon-btn" id="bagRideBtn">${dr.riding ? '⬇ SCENDI' : '🐉 CAVALCA (R)'}</button>
          <button type="button" class="dragon-btn alt" id="bagStoreBtn">${dr.inBag ? '✨ TIRA FUORI' : '🎒 NELLO ZAINO'}</button>
        </div>`;
    }
  }

  // ---- REFUGE MASTER TRAINING SYSTEM (LEARN 2♦ · EVOLVE 3♦ · MAX 4 MOVES) ----
  let masterPendingLearnElem = null;

  function learnOrUpgradeMove(entity, elem, isUpgrade = false, replaceIdx = -1) {
    if (!entity || !ELEM_IDS.includes(elem)) return false;
    if (!entity.moves) entity.moves = [];
    if (!entity.gems) entity.gems = emptyGems();
    const existing = entity.moves.find((m) => m.elem === elem);
    if (isUpgrade) {
      if (!existing || existing.level >= 3) return false;
      if ((entity.gems[elem] || 0) < 3) return false;
      entity.gems[elem] -= 3;
      game.gemPool.spent += 3;
      existing.level++;
      syncEntityPowers(entity);
      return true;
    }
    if (existing) return false;
    if ((entity.gems[elem] || 0) < 2) return false;
    if (entity.moves.length >= 4 && (replaceIdx < 0 || replaceIdx >= entity.moves.length)) return false;
    entity.gems[elem] -= 2;
    game.gemPool.spent += 2;
    const entry = { elem, level: 1 };
    if (entity.moves.length >= 4) entity.moves[replaceIdx] = entry;
    else entity.moves.push(entry);
    syncEntityPowers(entity);
    return true;
  }

  function openMasterModal() {
    if (game.state !== 'interior' || !game.interior || !game.player) return;
    SFX.talk();
    resetInput();
    closeLumaDialog();
    closeBagModal();
    closeCodexModal();
    masterPendingLearnElem = null;
    const h = game.interior.house;
    const titleEl = $('#masterTitle');
    if (titleEl) titleEl.textContent = `${h.masterName || 'Maestro'} · ${h.name}`;
    renderMasterModal();
    $('#masterOverlay').hidden = false;
  }

  function closeMasterModal() {
    masterPendingLearnElem = null;
    const ov = $('#masterOverlay');
    if (ov) ov.hidden = true;
  }

  function renderMasterModal() {
    const pl = game.player;
    if (!pl) return;
    const gemsEl = $('#masterGems');
    if (gemsEl) {
      gemsEl.innerHTML = ELEM_IDS.map((k) => {
        const pw = powerById(k);
        const n = pl.gems?.[k] || 0;
        const aff = pl.affinity === k ? ' ★' : '';
        return `<span class="master-gem-chip ${n > 0 ? '' : 'is-empty'} ${pl.affinity === k ? 'is-aff' : ''}" style="--gem-bg:${pw.cardBg}"><img class="gem-ico" src="assets/ui/gem_${k}.png" alt="" /><span>${pw.name}${aff}</span><b>${n}</b></span>`;
      }).join('');
    }
    const slotsTitle = $('#masterSlotsTitle');
    if (slotsTitle) {
      slotsTitle.textContent = masterPendingLearnElem
        ? `SCEGLI SLOT DA SOSTITUIRE CON ${powerById(masterPendingLearnElem).name.toUpperCase()} (2♦)`
        : `MOSSE IMPARATE (${pl.moves.length}/4) · EVOLVI (3♦)`;
    }
    const learnedEl = $('#masterLearnedList');
    if (learnedEl) {
      if (!pl.moves.length) {
        learnedEl.innerHTML = `<div class="bag-empty">Nessuna mossa imparata ancora. Raccogli 2 Gemme dello stesso elemento e imparane una qui sotto!</div>`;
      } else {
        learnedEl.innerHTML = pl.moves.map((m, idx) => {
          const pw = powerById(m.elem);
          const mv = pw.moves[clamp(m.level - 1, 0, 2)];
          const have = pl.gems?.[m.elem] || 0;
          const isMax = m.level >= 3;
          const canUp = !isMax && have >= 3;
          const isReplacing = Boolean(masterPendingLearnElem);
          const nextCost = moveGemCost(Math.min(3, m.level + 1));
          const btnHtml = isReplacing
            ? `<button type="button" class="weapon-badge" data-master-replace="${idx}" style="cursor:pointer;background:#ff758f;color:#fffdf4;">SOSTITUISCI</button>`
            : (isMax
              ? `<span class="weapon-badge">MAX LV.3</span>`
              : `<button type="button" class="weapon-badge" data-master-upgrade="${m.elem}" ${canUp ? '' : 'disabled'} style="cursor:${canUp ? 'pointer' : 'not-allowed'};opacity:${canUp ? 1 : 0.48};">EVOLVI 3♦</button>`);
          return `
            <div class="weapon-item" style="cursor:default;background:${pw.cardBg}44;">
              <div class="weapon-lead">
                <img class="weapon-thumb" src="${pw.badge}" alt="" />
                <div>
                  <strong>${mv.name} · LV.${m.level} ${MOVE_TIER_LABEL[m.level - 1]}</strong>
                  <small>${pw.name}${pl.affinity === m.elem ? ' (+15% Aff.)' : ''} · ${MOVE_TIER_POWER[m.level - 1]} PT · Costa ${moveGemCost(m.level)}♦${!isMax ? ` → LV.${m.level + 1} (${nextCost}♦)` : ''}</small>
                </div>
              </div>
              ${btnHtml}
            </div>`;
        }).join('');
      }
    }
    const learnEl = $('#masterLearnList');
    if (learnEl) {
      const unlearned = ELEM_IDS.filter((k) => !pl.moves.some((m) => m.elem === k));
      if (!unlearned.length) {
        learnEl.innerHTML = `<div class="bag-empty">Conosci già mosse di 4 elementi! Evolvile sopra a LV.3 Suprema!</div>`;
      } else {
        learnEl.innerHTML = unlearned.map((k) => {
          const pw = powerById(k);
          const mv = pw.moves[0];
          const have = pl.gems?.[k] || 0;
          const canLearn = have >= 2;
          const needReplace = pl.moves.length >= 4;
          const affTag = pl.affinity === k ? ' · ★+15% AFFINITÀ' : '';
          return `
            <div class="weapon-item" style="cursor:default;">
              <div class="weapon-lead">
                <img class="weapon-thumb" src="${pw.badge}" alt="" />
                <div>
                  <strong>${mv.name} (${pw.name})</strong>
                  <small>LV.1 Base · ${MOVE_TIER_POWER[0]} PT · Costa 1♦ in duello · Hai ${have}♦${affTag}</small>
                </div>
              </div>
              <button type="button" class="weapon-badge" data-master-learn="${k}" ${canLearn ? '' : 'disabled'} style="cursor:${canLearn ? 'pointer' : 'not-allowed'};opacity:${canLearn ? 1 : 0.48};">${needReplace ? 'SOST. 2♦' : 'IMPARA 2♦'}</button>
            </div>`;
        }).join('');
      }
    }
  }

  function selectMaterial(kind) {
    if (!MATERIALS[kind]) return;
    game.selectedMaterial = kind;
    SFX.uiClick();
    updateHUD();
  }

  function getBuildTargetTile() {
    const pl = game.player;
    if (!pl) return null;
    const ptx = Math.floor(pl.x / TILE);
    const pty = Math.floor(pl.y / TILE);
    const off = pl.direction === 'up' ? [0, -1]
      : pl.direction === 'down' ? [0, 1]
      : pl.direction === 'left' ? [-1, 0] : [1, 0];
    return { tx: ptx + off[0], ty: pty + off[1] };
  }

  function autoSelectAvailableMaterial() {
    const mats = game.player?.materials;
    if (!mats) return;
    if ((mats[game.selectedMaterial] || 0) <= 0) {
      const next = MATERIAL_ORDER.find((k) => (mats[k] || 0) > 0);
      if (next) game.selectedMaterial = next;
    }
  }

  function spawnWorldFloat(x, y, text, color = '#ffe875', dur = 0.72) {
    game.worldFloats.push({ x, y, text, color, life: dur, maxLife: dur });
  }

  function canPlaceStructure(tx, ty) {
    if (tx < 2 || tx >= COLS - 2 || ty < 2 || ty >= ROWS - 2) return false;
    const cell = game.map[ty]?.[tx];
    if (!cell || cell.kind === 'water' || cell.tree) return false;
    const cx = tx * TILE + TILE / 2;
    const cy = ty * TILE + TILE / 2;
    if (game.player && dist(game.player, { x: cx, y: cy }) < 13) return false;
    if (insideHouse(cx, cy, 14)) return false;
    if (game.houses.some((h) => dist({ x: cx, y: cy }, h.door) < 28)) return false;
    if (game.landmarks.some((lm) => dist(lm, { x: cx, y: cy }) < 20)) return false;
    if (game.chests.some((ch) => !ch.opened && dist(ch, { x: cx, y: cy }) < 18)) return false;
    if (game.structures.some((s) => s.tx === tx && s.ty === ty)) return false;
    if (aliveBots().some((b) => dist(b, { x: cx, y: cy }) < 16)) return false;
    return true;
  }

  function placeStructure() {
    if (game.state !== 'world' || !game.player || game.player.hidden || game.player.swimming) return;
    const mats = game.player.materials;
    let kind = game.selectedMaterial;
    if ((mats[kind] || 0) <= 0) {
      const fallback = MATERIAL_ORDER.find((k) => (mats[k] || 0) > 0);
      if (!fallback) { SFX.cantBuild(); showNotice('Nessun materiale! Raccogli Legno, Cemento o Ferro.', 1500); return; }
      kind = fallback;
      game.selectedMaterial = kind;
    }
    const target = getBuildTargetTile();
    if (!target || !canPlaceStructure(target.tx, target.ty)) {
      SFX.cantBuild();
      showNotice('Non puoi costruire qui!', 1100);
      return;
    }
    const mat = MATERIALS[kind];
    mats[kind]--;
    const cx = target.tx * TILE + TILE / 2;
    const cy = target.ty * TILE + TILE / 2;
    game.structures.push({
      id: `wall-${Date.now()}-${Math.random()}`,
      tx: target.tx, ty: target.ty, x: cx, y: cy,
      kind, hp: mat.maxHp, maxHp: mat.maxHp, hitShake: 0, flash: 0
    });
    SFX.build(kind);
    spawnParticles(cx, cy, mat.particle, 10, 42, 3.2, true);
    progressMission('walls', 1);
    autoSelectAvailableMaterial();
    updateHUD();
  }

  function damageStructure(wall, dmg, entity, dirX = 0, dirY = 0) {
    if (!wall) return;
    const mat = MATERIALS[wall.kind];
    wall.hp -= dmg;
    wall.hitShake = 1.0;
    wall.flash = 0.2;
    const broke = wall.hp <= 0;

    // Gentle bounce recoil so bumping feels physical without getting stuck!
    if (entity && (dirX || dirY)) {
      const len = Math.hypot(dirX, dirY) || 1;
      for (const distBack of [4.6, 2.2]) {
        const bx = entity.x - (dirX / len) * distBack;
        const by = entity.y - (dirY / len) * distBack;
        if (walkable(bx, by, 5, Boolean(entity.swimming))) {
          entity.x = bx;
          entity.y = by;
          break;
        }
      }
    }

    const nearPlayer = entity === game.player || dist(wall, game.player) < 220;
    if (nearPlayer) {
      SFX.wallHit(wall.kind, broke);
      if (entity === game.player || dist(wall, game.player) < 170) {
        spawnWorldFloat(
          wall.x, wall.y - 14,
          broke ? '💥' : (dmg >= 2 ? `-${dmg} ⚡` : `-${dmg}`),
          broke ? '#ff9466' : (dmg >= 2 ? '#ffe875' : '#ffffff'),
          broke ? 0.8 : 0.55
        );
      }
    }
    spawnParticles(wall.x, wall.y - 4, mat.particle, broke ? 16 : 6, broke ? 72 : 42, broke ? 3.8 : 2.6, true);

    if (broke) {
      const idx = game.structures.indexOf(wall);
      if (idx !== -1) game.structures.splice(idx, 1);
      spawnWorldBurst(wall.x, wall.y - 2, mat.top, '#fffdf4', 'wall_break', true, 0.45);
      if (entity === game.player) showNotice(`💥 Muro di ${mat.name} sfondato!`, 1100);
    }
  }

  // ---- PARTICLES & WORLD CELEBRATION BURSTS ----
  function spawnWorldBurst(x, y, color, accent = '#fffdf4', kind = 'chest_normal', worldSpace = true, dur = 0.85, element = null) {
    game.worldBursts.push({ x, y, color, accent, kind, worldSpace, life: dur, maxLife: dur, element });
  }

  function spawnParticles(x, y, color, count = 8, speed = 40, size = 3, worldSpace = true) {
    // Hard cap keeps big multi-burst fights smooth on mid-range phones
    const cap = settings.quality === 'low' ? Math.round(MAX_PARTICLES / 2) : MAX_PARTICLES;
    const room = cap - game.particles.length;
    if (room <= 0) return;
    if (settings.quality === 'low') count = Math.ceil(count / 2);
    count = Math.min(count, room);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      game.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.35, maxLife: 0.7,
        color, size: size * (0.7 + Math.random() * 0.6), worldSpace
      });
    }
  }

  // ---- FORTNITE-STYLE DROP-IN MAP & 2.5D SKY DESCENT ----
  function isLandTile(wx, wy) {
    const c = cellAt(wx, wy);
    return Boolean(c && c.kind !== 'water' && !c.tree);
  }

  function snapToReachableLand(wx, wy) {
    const cx = clamp(wx, TILE * 2, WORLD_W - TILE * 2);
    const cy = clamp(wy, TILE * 2, WORLD_H - TILE * 2);
    if (isLandTile(cx, cy) && walkable(cx, cy, 8, false, false) && !insideHouse(cx, cy, 18)) {
      // Confirm it is near reachableLand (not an isolated rock)
      if (!game.reachableLand.length || game.reachableLand.some((p) => dist(p, { x: cx, y: cy }) < TILE * 3.5)) {
        return { x: cx, y: cy };
      }
    }
    // Snap to closest reachable dry land point outside houses!
    let best = null;
    let bestD = Infinity;
    for (const pt of game.reachableLand) {
      if (insideHouse(pt.x, pt.y, 18)) continue;
      const c = cellAt(pt.x, pt.y);
      if (!c || c.kind === 'water' || c.tree) continue;
      const d = Math.hypot(pt.x - cx, pt.y - cy);
      if (d < bestD) { bestD = d; best = pt; }
    }
    return best ? { x: best.x, y: best.y } : { x: CENTER.x, y: CENTER.y + 42 };
  }

  function describeDropSpot(x, y) {
    const pt = { x, y };
    const cell = cellAt(x, y);
    let zone = '🌿 Prato delle Rune';
    if (game.isletCenters.some((isl) => dist(pt, isl) < 110)) zone = '🏝 Isolotto Segreto';
    else if (cell?.kind === 'plaza' || game.landmarks.some((lm) => dist(pt, lm) < 92)) zone = '✦ Santuario dell\'Obelisco';
    else if (game.houses.some((h) => dist(pt, h) < 130)) zone = '🏡 Villaggio dei Rifugi';
    else if (cell?.kind === 'sand' || cell?.kind === 'bridge' || (cell?.landDist || 9) <= 2) zone = '🌊 Baia Costiera';
    else if (game.trees.reduce((acc, tr) => acc + (dist(pt, tr) < 95 ? 1 : 0), 0) >= 2 || cell?.tallGrass) zone = '🌲 Bosco Antico';
    const dOb = dist(pt, CENTER);
    const nearChests = (game.chests || []).reduce((acc, ch) => acc + (dist(pt, ch) < 260 ? 1 : 0), 0);
    const risk = dOb < 260
      ? '⚠ Alta affluenza · Case & Molti bauli'
      : (nearChests >= 3 || dOb < 560 ? '⚖ Affluenza media · Buoni bauli' : '🌿 Zona tranquilla · Pochi rivali');
    const domPw = powerById(game.islandStyle?.dominantElem || 'rovo');
    return `${zone} · ${risk} · ♦${domPw.name} 40%`;
  }

  function setDropSelection(wx, wy, playSfx = false) {
    if (!game.drop) return;
    const snapped = snapToReachableLand(wx, wy);
    game.drop.x = snapped.x;
    game.drop.y = snapped.y;
    game.drop.zoneName = describeDropSpot(snapped.x, snapped.y);
    const infoEl = $('#dropZoneInfo');
    if (infoEl) infoEl.textContent = `📍 ${game.drop.zoneName} · Doppio tap per lanciarti!`;
    if (playSfx) SFX.uiClick();
  }

  function openDropOverlay() {
    const defaultSpot = snapToReachableLand(CENTER.x, CENTER.y + 42);
    // Generate a dramatic diagonal sky-route crossing the entire island!
    const ang = randBetween(0.28, Math.PI - 0.28) + (game.rng() < 0.5 ? 0 : Math.PI);
    const cx = WORLD_W / 2 + randBetween(-260, 260);
    const cy = WORLD_H / 2 + randBetween(-180, 180);
    const span = Math.hypot(WORLD_W, WORLD_H) * 0.55;
    game.drop = {
      x: defaultSpot.x,
      y: defaultSpot.y,
      timer: 12.0,
      flightStart: { x: cx - Math.cos(ang) * span, y: cy - Math.sin(ang) * span },
      flightEnd: { x: cx + Math.cos(ang) * span, y: cy + Math.sin(ang) * span },
      flightT: 0.12,
      lastTapAt: 0,
      lastTapX: 0,
      lastTapY: 0,
      zoneName: ''
    };
    game.state = 'drop';
    game.mode = 'drop';
    setDropSelection(defaultSpot.x, defaultSpot.y, false);
    const kicker = $('#dropKicker');
    if (kicker) kicker.textContent = `降下ポイント · ${game.islandStyle.name}`;
    const pill = $('#dropTimerPill');
    if (pill) {
      pill.textContent = '12s';
      pill.classList.remove('urgent');
    }
    $('#dropOverlay').hidden = false;
    drawDropMap(performance.now());
  }

  function updateDrop(dt) {
    if (!game.drop || game.state !== 'drop') return;
    game.drop.timer = Math.max(0, game.drop.timer - dt);
    game.drop.flightT = (game.drop.flightT + dt * 0.11) % 1;
    const sec = Math.ceil(game.drop.timer);
    const pill = $('#dropTimerPill');
    if (pill) {
      const txt = `${sec}s`;
      if (pill.textContent !== txt) pill.textContent = txt;
      pill.classList.toggle('urgent', sec <= 4);
    }
    if (game.drop.timer <= 0) {
      confirmDrop();
    }
  }

  function confirmDrop(customSpot = null) {
    if (game.state !== 'drop' || !game.player) return;
    const spot = customSpot ? snapToReachableLand(customSpot.x, customSpot.y) : snapToReachableLand(game.drop?.x || CENTER.x, game.drop?.y || CENTER.y + 42);
    const pl = game.player;
    pl.x = spot.x;
    pl.y = spot.y;
    pl.dropZ = 240;
    pl.dropTimer = 1.05;
    pl.dropDuration = 1.05;
    pl.encounterImmunity = 2.0;
    // Gently push any rival bot that spawned right on top of the landing beacon
    for (const b of game.bots) {
      if (b.alive && dist(b, pl) < 110) {
        const alt = findOpenPosition(pl, 165);
        b.x = alt.x; b.y = alt.y; b.targetX = alt.x; b.targetY = alt.y;
      }
    }
    game.cameraX = clamp(pl.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    game.cameraY = clamp(pl.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
    game.drop = null;
    game.state = 'world';
    game.mode = 'world';
    $('#dropOverlay').hidden = true;
    SFX.dragonWing();
    updateHUD();
  }

  function drawDropMap(now) {
    const c = $('#dropMapCanvas');
    if (!c || !game.drop) return;
    const dctx = c.getContext('2d');
    if (!dctx) return;
    const w = c.width, h = c.height;
    const sx = w / WORLD_W, sy = h / WORLD_H;

    // 1. Island map base (full smooth terrainCanvas if ready, else stylized minimapCanvas)
    dctx.fillStyle = game.islandStyle?.minimap?.waterDeep || '#1c638c';
    dctx.fillRect(0, 0, w, h);
    if (!game.terrainCanvas) game.terrainCanvas = buildTerrainCanvas();
    if (game.terrainCanvas) {
      dctx.drawImage(game.terrainCanvas, 0, 0, w, h);
    } else if (game.minimapCanvas) {
      dctx.drawImage(game.minimapCanvas, 0, 0, w, h);
    }

    // 2. Highlight bridges subtly
    dctx.fillStyle = 'rgba(222, 174, 108, 0.88)';
    for (const wp of game.bridgeWaypoints || []) {
      dctx.beginPath();
      dctx.arc(wp.x * sx, wp.y * sy, 3.2, 0, Math.PI * 2);
      dctx.fill();
    }

    // 3. Satellite islet reward markers
    for (const isl of game.isletCenters || []) {
      const ix = isl.x * sx, iy = isl.y * sy;
      dctx.fillStyle = '#ffe875';
      dctx.strokeStyle = '#242c44';
      dctx.lineWidth = 1.2;
      dctx.beginPath();
      dctx.arc(ix, iy, 3.2, 0, Math.PI * 2);
      dctx.fill(); dctx.stroke();
    }

    // 4. Four Village Refuge houses
    for (const hs of game.houses || []) {
      const hx = hs.x * sx, hy = hs.y * sy;
      dctx.fillStyle = hs.roof || '#e08b4f';
      dctx.strokeStyle = '#fffdf4';
      dctx.lineWidth = 1.2;
      dctx.beginPath();
      dctx.rect(hx - 3.2, hy - 3.2, 6.4, 6.4);
      dctx.fill(); dctx.stroke();
    }

    // 5. Dynamic Central Obelisk glowing diamond
    const ox = CENTER.x * sx, oy = CENTER.y * sy;
    const obPulse = 0.65 + Math.sin(now / 260) * 0.35;
    dctx.save();
    dctx.fillStyle = `rgba(130, 252, 240, ${0.26 * obPulse})`;
    dctx.beginPath(); dctx.arc(ox, oy, 10, 0, Math.PI * 2); dctx.fill();
    dctx.fillStyle = '#8efbf2';
    dctx.strokeStyle = '#242c44';
    dctx.lineWidth = 1.4;
    dctx.beginPath();
    dctx.moveTo(ox, oy - 5.5); dctx.lineTo(ox + 4.5, oy); dctx.lineTo(ox, oy + 5.5); dctx.lineTo(ox - 4.5, oy);
    dctx.closePath();
    dctx.fill(); dctx.stroke();
    dctx.restore();

    // 6. Animated Fortnite-style dashed flight route + gliding magic skyship!
    const fs = game.drop.flightStart, fe = game.drop.flightEnd;
    dctx.save();
    dctx.strokeStyle = 'rgba(255, 253, 244, 0.85)';
    dctx.lineWidth = 2.0;
    dctx.setLineDash([7, 5]);
    dctx.lineDashOffset = -(now / 30);
    dctx.beginPath();
    dctx.moveTo(fs.x * sx, fs.y * sy);
    dctx.lineTo(fe.x * sx, fe.y * sy);
    dctx.stroke();
    dctx.setLineDash([]);

    const ft = game.drop.flightT;
    const bx = (fs.x + (fe.x - fs.x) * ft) * sx;
    const by = (fs.y + (fe.y - fs.y) * ft) * sy;
    const bang = Math.atan2((fe.y - fs.y) * sy, (fe.x - fs.x) * sx);
    dctx.translate(bx, by);
    dctx.rotate(bang);
    dctx.fillStyle = '#ffe875';
    dctx.strokeStyle = '#242c44';
    dctx.lineWidth = 1.6;
    dctx.beginPath();
    dctx.moveTo(9, 0); dctx.lineTo(-6, -5.2); dctx.lineTo(-3, 0); dctx.lineTo(-6, 5.2);
    dctx.closePath();
    dctx.fill(); dctx.stroke();
    dctx.restore();

    // 7. Pulsing landing target crosshair!
    const tx = game.drop.x * sx, ty = game.drop.y * sy;
    const ringR = 11 + Math.sin(now / 150) * 2.4;
    dctx.save();
    dctx.strokeStyle = 'rgba(255, 232, 117, 0.96)';
    dctx.lineWidth = 2.2;
    dctx.beginPath(); dctx.arc(tx, ty, ringR, 0, Math.PI * 2); dctx.stroke();
    dctx.strokeStyle = '#242c44';
    dctx.lineWidth = 3.2;
    dctx.beginPath();
    dctx.moveTo(tx - 15, ty); dctx.lineTo(tx - 5, ty);
    dctx.moveTo(tx + 5, ty); dctx.lineTo(tx + 15, ty);
    dctx.moveTo(tx, ty - 15); dctx.lineTo(tx, ty - 5);
    dctx.moveTo(tx, ty + 5); dctx.lineTo(tx, ty + 15);
    dctx.stroke();
    dctx.strokeStyle = '#ff5a4a';
    dctx.lineWidth = 1.8;
    dctx.beginPath();
    dctx.moveTo(tx - 15, ty); dctx.lineTo(tx - 5, ty);
    dctx.moveTo(tx + 5, ty); dctx.lineTo(tx + 15, ty);
    dctx.moveTo(tx, ty - 15); dctx.lineTo(tx, ty - 5);
    dctx.moveTo(tx, ty + 5); dctx.lineTo(tx, ty + 15);
    dctx.stroke();
    dctx.fillStyle = '#ffe875';
    dctx.beginPath(); dctx.arc(tx, ty, 3, 0, Math.PI * 2); dctx.fill();
    dctx.restore();
  }

  function initDropControls() {
    const c = $('#dropMapCanvas');
    if (c) {
      c.addEventListener('pointerdown', (e) => {
        if (game.state !== 'drop' || !game.drop) return;
        SFX.init();
        e.preventDefault();
        const rect = c.getBoundingClientRect();
        const cx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * c.width;
        const cy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * c.height;
        const wx = (cx / c.width) * WORLD_W;
        const wy = (cy / c.height) * WORLD_H;
        const now = performance.now();
        const isDoubleTap = (now - game.drop.lastTapAt) < 360 && Math.hypot(cx - game.drop.lastTapX, cy - game.drop.lastTapY) < 22;
        game.drop.lastTapAt = now;
        game.drop.lastTapX = cx;
        game.drop.lastTapY = cy;
        setDropSelection(wx, wy, true);
        drawDropMap(now);
        if (isDoubleTap) confirmDrop();
      });
    }
    const confirmBtn = $('#dropConfirmBtn');
    if (confirmBtn) confirmBtn.addEventListener('click', () => { SFX.uiClick(); confirmDrop(); });
    const randomBtn = $('#dropRandomBtn');
    if (randomBtn) randomBtn.addEventListener('click', () => {
      if (game.state !== 'drop') return;
      SFX.uiClick();
      const randSpot = findOpenPosition(null, 0);
      setDropSelection(randSpot.x, randSpot.y, false);
      confirmDrop(randSpot);
    });
  }

  // ---- START MATCH ----
  function startGame() {
    clearBattleTimers(game.battle);
    savePrefs();
    game.paused = false;
    game.hudAccum = 0;
    $('#pauseOverlay').hidden = true;
    $('#settingsOverlay').hidden = true;
    SFX.init();
    SFX.uiClick();
    SFX.setMusic('overworld');
    setSeed((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
    buildWorld();
    game.terrainCanvas = buildTerrainCanvas();
    game.player = {
      x: CENTER.x, y: CENTER.y + 42, hp: 100, maxHp: 100,
      affinity: game.selectedPower, power: game.selectedPower, skin: game.selectedSkin,
      moves: [], powers: [], moveLevels: {}, gems: emptyGems(),
      gender: game.selectedGender,
      heightFactor: HEIGHTS.find((h) => h.id === game.selectedHeight)?.factor || 1,
      kills: 0, direction: 'down', bob: 0, hidden: false, hiddenBushId: null,
      swimming: false, drinkCooldown: 0, charge: 0, bumpCooldown: 0,
      jumpT: 0, jumpZ: 0, jumpCooldown: 0, jumpBuffer: 0, encounterImmunity: 0, stormGrace: 0,
      dropZ: 240, dropTimer: 0, dropDuration: 1.05,
      hasBackpack: false, weapons: [], equippedWeapon: null, dragon: null,
      materials: { wood: 0, concrete: 0, iron: 0 }
    };
    game.interior = null;
    game.truceRemaining = TRUCE_DURATION;
    game.truceLastSec = TRUCE_DURATION;
    game.selectedMaterial = 'wood';
    game.structures = [];
    game.elapsed = 0;
    game.matchLength = game.selectedDuration;
    game.zoneRadius = game.islandMaxR || (Math.hypot(CENTER.x, CENTER.y) + 42);
    game.suddenDeathAnnounced = false;
    game.botTick = 0;
    game.bushOccupant = new Map();
    game.freeDragons = [];
    game.missions = createMatchMissions();
    game.onboardingStep = (Store.data.stats.games || 0) === 0 ? 0 : 3;
    game.npcDuelClock = 4.2;
    game.nextZoneDamage = 0;
    game.encounter = null;
    game.battle = null;
    game.dash = 0;
    game.dashCooldown = 0;
    game.lastFx = null;
    game.emote = null;
    game.waterFx = null;
    game.killFeedUntil = 0;
    game.particles = [];
    game.botProjectiles = [];
    game.worldFloats = [];
    game.worldBursts = [];
    game.stats = { damage: 0, refugesVisited: 0, potionsTaken: 0, defeatedBy: '' };
    createBots();
    createPickups();
    createMaterialNodes();
    createChests();

    game.cameraX = clamp(game.player.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    game.cameraY = clamp(game.player.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);

    $('#setup').hidden = true;
    $('#gameShell').hidden = false;
    $('#endOverlay').hidden = true;
    $('#battlePanel').hidden = true;
    $('#lumaDialog').hidden = true;
    $('#bagOverlay').hidden = true;
    $('#codexOverlay').hidden = true;
    if ($('#masterOverlay')) $('#masterOverlay').hidden = true;
    if ($('#customizeDrawer')) $('#customizeDrawer').hidden = true;
    if ($('#killFeed')) $('#killFeed').hidden = true;
    if ($('#obeliskSummonBtn')) $('#obeliskSummonBtn').hidden = true;
    $('#exploreHud').hidden = false;
    $('#exploreControls').hidden = false;
    $('#biomeTag').hidden = false;
    $('#zoneHint').hidden = false;
    openDropOverlay();
    updateHUD();
    game.lastFrame = performance.now();
  }

  function showNotice(msg, ms = 1900) {
    game.noticeUntil = performance.now() + ms;
    $('#notice').textContent = msg;
    $('#notice').classList.add('visible');
  }

  function pushKillFeed(msg, ms = 3000) {
    const el = $('#killFeed');
    if (!el) return;
    game.killFeedUntil = performance.now() + ms;
    el.textContent = msg;
    el.hidden = false;
  }

  function formatTime(sec) {
    const w = Math.max(0, Math.ceil(sec));
    return `${String(Math.floor(w / 60)).padStart(2, '0')}:${String(w % 60).padStart(2, '0')}`;
  }

  function setActivePower(powerId) {
    if (!game.player || !game.player.powers.includes(powerId)) return;
    game.player.power = powerId;
    SFX.uiClick();
    updateHUD();
    if (game.state === 'battle') { updateBattleHUD(); buildMoveButtons(); }
  }

  function cycleActivePower() {
    if (!game.player || game.player.powers.length < 2) return;
    const idx = game.player.powers.indexOf(game.player.power);
    const next = game.player.powers[(idx + 1) % game.player.powers.length];
    setActivePower(next);
    if (game.state === 'battle' && game.battle) {
      game.battle.message = `Passi all'elemento ${powerById(next).name}!`;
      updateBattleHUD();
    } else {
      showNotice(`Elemento attivo: ${powerById(next).name}`, 1200);
    }
  }

  function setHpVisual(fillEl, ghostEl, ratio) {
    const pct = `${clamp(ratio, 0, 1) * 100}%`;
    fillEl.style.width = pct;
    if (ghostEl) ghostEl.style.width = pct;
    fillEl.classList.toggle('mid', ratio <= 0.5 && ratio > 0.25);
    fillEl.classList.toggle('low', ratio <= 0.25);
  }

  // ---- INTERIOR HELPERS (4 VILLAGE REFUGES + LUMA + FOUNTAIN + CHEST) ----
  const ROOM = {
    left: 46, right: VIEW_W - 46, top: 158, bottom: VIEW_H - 166,
    fountain: { x: 106, y: 248 },
    chest: { x: VIEW_W / 2, y: 204 },
    luma: { x: VIEW_W - 96, y: 256 },
    exit: { x: VIEW_W / 2, y: VIEW_H - 172 }
  };

  function enterHouse(house) {
    if (!house || game.state !== 'world') return;
    if (house.occupantId) {
      SFX.cantBuild();
      showNotice(`🔒 ${house.name} è OCCUPATA da un altro mago! Attendi che esca.`, 2100);
      return;
    }
    const pl = game.player;
    if (pl.dragon?.riding) pl.dragon.riding = false;
    pl.jumpT = 0;
    pl.jumpZ = 0;
    pl.jumpBuffer = 0;
    pl.swimming = false;
    pl.hidden = false;
    setEntityBush(pl, null);
    game.dash = 0;
    SFX.door(true);
    resetInput();
    closeEmotePicker();
    closeBagModal();
    closeCodexModal();
    closeMasterModal();
    if (!house.visited) { house.visited = true; game.stats.refugesVisited++; progressMission('refuge', 1); }
    game.interior = {
      house,
      player: { x: VIEW_W / 2, y: ROOM.bottom - 14, direction: 'up', bob: 0, jumpT: 0, jumpZ: 0, jumpBuffer: 0 }
    };
    game.state = 'interior';
    SFX.setMusic('refuge');
    $('#lumaDialog').hidden = true;
    showNotice(`Entri in ${house.name}. Parla con ${house.masterName || 'il Maestro'} (E) per imparare mosse!`, 2500);
    updateHUD();
  }

  function leaveHouse() {
    if (game.state !== 'interior' || !game.interior) return;
    const h = game.interior.house;
    closeMasterModal();
    SFX.door(false);
    const ex = h.door.x;
    const ey = h.door.y + (h.doorSide === 'south' ? 10 : -10);
    if (walkable(ex, ey, 6, false, false)) {
      game.player.x = ex;
      game.player.y = ey;
    } else {
      game.player.x = h.door.x;
      game.player.y = h.door.y;
    }
    game.player.direction = h.doorSide === 'south' ? 'down' : 'up';
    game.player.encounterImmunity = Math.max(game.player.encounterImmunity || 0, 1.3);
    game.interior = null;
    game.state = 'world';
    SFX.setMusic('overworld');
    $('#lumaDialog').hidden = true;
    resetInput();
    updateHUD();
  }

  function openLumaDialog(text) {
    SFX.talk();
    $('#lumaText').textContent = text;
    $('#lumaDialog').hidden = false;
  }

  function closeLumaDialog() {
    $('#lumaDialog').hidden = true;
  }

  function tickTruce(dt) {
    if (game.truceRemaining <= 0) return false;
    game.truceRemaining = Math.max(0, game.truceRemaining - dt);
    const truceElapsed = TRUCE_DURATION - game.truceRemaining;
    // Guided micro-onboarding for brand-new players during the first 25s of Truce (v5.0 flow!)
    if (game.onboardingStep === 0 && truceElapsed >= 4.2) {
      game.onboardingStep = 1;
      showNotice('💡 1/3 · Apri un Baule (E) o raccogli Gemme elementali (♦) a terra!', 3400);
    } else if (game.onboardingStep === 1 && truceElapsed >= 12.0) {
      game.onboardingStep = 2;
      showNotice('💡 2/3 · Entra in una Casa libera per imparare una mossa dal Maestro (2♦)!', 3400);
    } else if (game.onboardingStep === 2 && truceElapsed >= 20.0) {
      game.onboardingStep = 3;
      showNotice('💡 3/3 · Porta un Uovo all\'Obelisco per evocare uno dei 5 Draghi unici!', 3400);
    }
    const secLeft = Math.ceil(game.truceRemaining);
    if (secLeft < game.truceLastSec && secLeft > 0 && secLeft <= 5) {
      game.truceLastSec = secLeft;
      SFX.truceTick(secLeft <= 2);
    }
    if (game.truceRemaining <= 0) {
      game.truceLastSec = 0;
      SFX.truceEnd();
      showNotice('⚔ FINE TREGUA! Ora i duelli e il Cerchio di Luce sono attivi!', 2800);
    }
    return game.truceRemaining > 0;
  }

  function botPowerScore(bot) {
    return (bot.level || 1) * 20
      + (bot.weaponTier || 0) * 12
      + (bot.dragon ? 22 + (bot.dragon.level || 1) * 5 : 0)
      + clamp(bot.hp / Math.max(1, bot.maxHp), 0, 1) * 15;
  }

  function stepNpcDuels(dt, requireFar = false) {
    game.npcDuelClock -= dt;
    if (game.npcDuelClock > 0) return;
    const alive = aliveBots();
    const suddenDeath = isSuddenDeath();
    // Preserve true final duels: pause offscreen NPC kills once <= 6 bots remain (unless Sudden Death!)
    const minAlive = suddenDeath ? 1 : 6;
    if (alive.length > minAlive) {
      let pool = requireFar
        ? alive.filter((b) => !b.duelTargetId && !b.inHouseId && dist(b, game.player) > 165)
        : alive.filter((b) => !b.duelTargetId && !b.inHouseId);
      if (suddenDeath && pool.length < 2 && alive.length >= 2) {
        const stuckPair = alive.filter((b) => !b.inHouseId && (dist(b, CENTER) > Math.max(40, game.zoneRadius) || dist(b, game.player) > 95));
        if (stuckPair.length >= 2) pool = stuckPair;
      }
      if (pool.length > 1) {
        const idxA = randInt(pool.length);
        let idxB = randInt(pool.length - 1);
        if (idxB >= idxA) idxB++;
        const a = pool[idxA], b = pool[idxB];
        const scoreA = botPowerScore(a) + randBetween(0, 28) + (a.moves?.length || 0) * 8;
        const scoreB = botPowerScore(b) + randBetween(0, 28) + (b.moves?.length || 0) * 8;
        const winner = scoreA >= scoreB ? a : b;
        const loser = winner === a ? b : a;

        loser.alive = false;
        setEntityBush(loser, null);
        // Zero-inflation gem transfer & 5-unique-dragon inheritance/freeing!
        transferGems(loser, winner);
        handleDragonOnDefeat(loser, winner);

        winner.kills = (winner.kills || 0) + 1;
        levelUpBot(winner, 16);
        if ((loser.weaponTier || 0) > (winner.weaponTier || 0)) {
          winner.weaponTier = loser.weaponTier;
        }
        if (winner.dragon?.state === 'hatched') {
          winner.dragon.hp = Math.min(winner.dragon.maxHp, winner.dragon.hp + 15);
        }
      }
    }
    // Improved Bot Pacing: gentler eliminations in the first 60s post-truce!
    const paceScale = clamp(game.matchLength / 180, 0.65, 1.5);
    let interval;
    if (suddenDeath) interval = randBetween(1.3, 2.2);
    else if (game.elapsed < 60) interval = randBetween(3.6, 5.2);
    else if (alive.length <= 14) interval = randBetween(3.0, 4.4);
    else interval = randBetween(2.0, 3.2);
    game.npcDuelClock = interval * paceScale;
  }

  function updateInterior(dt) {
    const inTruce = tickTruce(dt);
    tickDragon(dt);
    // Keep match clock and storm zone advancing fairly after truce ends (NO free NPC eliminations while camping inside!)
    if (!inTruce) {
      game.elapsed += dt;
      game.zoneRadius = computeZoneRadius();
      if (isSuddenDeath() && !game.suddenDeathAnnounced) {
        game.suddenDeathAnnounced = true;
        SFX.alert();
        showNotice('⚡ MORTE IMPROVVISA! Esci dal rifugio: l\'anello si chiude sull\'Obelisco!', 3000);
      }
    }

    // Check if the storm passed the house!
    const h = game.interior.house;
    if (dist(h, CENTER) > game.zoneRadius) {
      game.nextZoneDamage -= dt;
      if (game.nextZoneDamage <= 0) {
        const sdExtra = isSuddenDeath() ? 4 : 0;
        game.player.hp -= (5 + sdExtra);
        game.nextZoneDamage = 1.0;
        showNotice('Il Cerchio di Luce ha raggiunto il rifugio! Esci verso il centro!', 1500);
      }
    }

    // Move inside the cozy room
    const ip = game.interior.player;
    if (ip.jumpBuffer > 0) ip.jumpBuffer = Math.max(0, ip.jumpBuffer - dt);
    if (ip.jumpT > 0) {
      ip.jumpT = Math.max(0, ip.jumpT - dt);
      const jp = 1 - ip.jumpT / JUMP_DURATION;
      ip.jumpZ = Math.sin(jp * Math.PI) * 24;
      if (ip.jumpT <= 0) { ip.jumpZ = 0; SFX.land(); }
    }
    if (ip.jumpBuffer > 0 && ip.jumpT <= 0) {
      ip.jumpBuffer = 0;
      ip.jumpT = JUMP_DURATION;
      ip.jumpZ = 1;
      SFX.jump();
    }
    const modalOpen = !$('#bagOverlay').hidden || anyBlockingOverlay();
    let xd = modalOpen ? 0 : (keyInput.right ? 1 : 0) - (keyInput.left ? 1 : 0);
    let yd = modalOpen ? 0 : (keyInput.down ? 1 : 0) - (keyInput.up ? 1 : 0);
    if (!modalOpen && joyInput.active && Math.hypot(joyInput.vx, joyInput.vy) > 0.12) { xd = joyInput.vx; yd = joyInput.vy; }
    const mag = Math.hypot(xd, yd);
    if (mag > 0.08) {
      closeLumaDialog();
      const nx = xd / Math.max(1, mag), ny = yd / Math.max(1, mag);
      ip.x = clamp(ip.x + nx * 120 * dt, ROOM.left, ROOM.right);
      ip.y = clamp(ip.y + ny * 120 * dt, ROOM.top, ROOM.bottom);
      ip.direction = Math.abs(nx) > Math.abs(ny) ? (nx < 0 ? 'left' : 'right') : (ny < 0 ? 'up' : 'down');
      ip.bob += dt * 13;
    } else {
      ip.bob += dt * 3;
    }

    updateParticles(dt);
    if (game.player.hp <= 0) {
      game.stats.defeatedBy = 'Cerchio di Luce';
      finishGame(false, 'Il Cerchio di Luce ti ha raggiunto nel rifugio.');
    } else if (aliveBots().length === 0) finishGame(true, 'Sei rimasto l\'ultimo mago dell\'Arcipelago!');
    tickHUD(dt);
  }

  function interactContext() {
    if (!game.player) return;
    closeEmotePicker();

    // Inside a Village Refuge! (Priority matches HUD prompt 100%)
    if (game.state === 'interior' && game.interior) {
      if (!$('#lumaDialog').hidden) { closeLumaDialog(); return; }
      const ip = game.interior.player;
      const h = game.interior.house;
      if (dist(ip, ROOM.exit) < 42) { leaveHouse(); return; }
      if (dist(ip, ROOM.chest) < 52 && !h.chestOpened) {
        h.chestOpened = true;
        openChestLoot(h.chestLoot || 'wand_star', ROOM.chest.x, ROOM.chest.y, false, h.chestTier || 'normal', h);
        return;
      }
      if (dist(ip, ROOM.fountain) < 60) {
        if (h.healed) {
          SFX.uiClick();
          showNotice('La fontana di questo rifugio è già stata usata.', 1600);
          return;
        }
        const before = game.player.hp;
        game.player.hp = Math.min(game.player.maxHp, game.player.hp + 35);
        game.player.charge = 3;
        const rec = Math.round(game.player.hp - before);
        const drHeal = healPlayerDragon(0, true);
        h.healed = true;
        SFX.fountain();
        game.waterFx = { startedAt: performance.now(), until: performance.now() + 1400, recovered: rec || 35 };
        showNotice(`Fontana di Vigore: +${rec} HP, Super MAX${drHeal > 0 ? ' e 🐉 100% HP' : ''}!`, 2300);
        updateHUD();
        return;
      }
      if (dist(ip, ROOM.luma) < 68) {
        openMasterModal();
        return;
      }
      if (dist(ip, ROOM.chest) < 52 && h.chestOpened) {
        SFX.uiClick();
        showNotice('Hai già aperto il baule di questo rifugio.', 1400);
      }
      return;
    }

    if (game.state !== 'world') return;

    // Outside: Bush Ambush / Obelisk Dragon Summon / Free Dragon / Open Chest / Enter House / Enter Bush
    if (game.player.hidden) {
      const rival = game.truceRemaining <= 0 ? nearestRival(125) : null;
      game.player.hidden = false;
      setEntityBush(game.player, null);
      resetInput();
      if (rival) beginEncounter(rival, true);
      else { SFX.bush(); showNotice(game.truceRemaining > 0 ? 'Esci dal cespuglio (Tregua attiva).' : 'Esci dal cespuglio.', 1200); }
      updateHUD();
      return;
    }

    // 1. Obelisk Dragon Summon if holding an egg near Central Obelisk!
    if (game.player.dragon?.state === 'egg' && dist(game.player, CENTER) < 78) {
      const cost = getObeliskSummonCost();
      if (!summonDragonAtObelisk(game.player)) {
        SFX.cantBuild();
        showNotice(`Servono ${cost}♦ per evocare il Drago all'Obelisco! Ne hai ${totalGems(game.player.gems)}♦.`, 2300);
      }
      return;
    }

    // 2. Capture or Slay a nearby Free Dragon!
    const freeDrg = nearestFreeDragon(58);
    if (freeDrg) {
      interactFreeDragon(freeDrg);
      return;
    }

    const chest = nearestChest(36);
    if (chest) {
      chest.opened = true;
      openChestLoot(chest.loot, chest.x, chest.y, true, chest.tier || 'normal', chest);
      return;
    }

    const house = nearestHouse(42);
    if (house) { enterHouse(house); return; }

    const bush = nearestBush(38);
    if (bush && !game.player.dragon?.riding) {
      SFX.bush();
      game.player.swimming = false;
      game.player.x = bush.x; game.player.y = bush.y - 4;
      game.player.hidden = true; setEntityBush(game.player, bush.id);
      spawnParticles(bush.x, bush.y - 12, '#9ce06c', 8, 36, 3.2, true);
      resetInput();
      showNotice('Sei nascosto! Premi E quando un rivale si avvicina per l\'imboscata.', 2300);
      updateHUD();
    }
  }

  // ---- CONTEXTUAL HUD UPDATE ----
  function setCtxButton(visible, label, iconHtml, extraClass = '') {
    const btn = $('#contextAction');
    btn.hidden = !visible;
    btn.className = `ctx-action bush-action ${extraClass}`.trim();
    if (!visible) return;
    $('#contextIcon').innerHTML = iconHtml;
    $('#contextActionText').textContent = label;
  }

  // Per-frame HUD refresh throttled to ~12 Hz (key events still call updateHUD() immediately)
  function tickHUD(dt) {
    game.hudAccum += dt;
    if (game.hudAccum >= 0.08) {
      game.hudAccum = 0;
      updateHUD();
    }
  }

  function updateHUD() {
    if (!game.player) return;
    const alive = aliveBots().length;
    $('#aliveCount').textContent = String(alive + 1).padStart(2, '0');
    $('#killCount').textContent = String(game.player.kills);
    $('#matchClock').textContent = formatTime(Math.max(0, game.matchLength - game.elapsed));

    const p = powerById(game.player.power || game.player.affinity);
    const learnedCount = (game.player.moves || []).length;
    $('#powerBadgeImg').src = p.badge;
    $('#powerName').textContent = learnedCount > 0 ? `${p.name} · ${learnedCount}/4` : `Aff. ${p.name} (0 Mosse)`;
    $('#powerSubLabel').textContent = learnedCount > 0 ? '+15% AFF.' : 'CERCA CASA';

    const ownedEl = $('#ownedElements');
    const ownedKey = (game.player.moves || []).map((m) => `${m.elem}${m.level}`).join(',') + ':' + game.player.power;
    if (ownedEl.dataset.key !== ownedKey) {
      ownedEl.dataset.key = ownedKey;
      ownedEl.innerHTML = game.player.powers.map((id) => {
        const pw = powerById(id);
        return `<button type="button" class="owned-btn ${id === game.player.power ? 'active' : ''}" data-owned="${id}" title="${pw.name}"><img src="${pw.badge}" alt="${pw.name}" /></button>`;
      }).join('');
    }

    const hpRatio = clamp(game.player.hp / game.player.maxHp, 0, 1);
    $('#healthText').textContent = `${Math.ceil(game.player.hp)} / ${game.player.maxHp}`;
    setHpVisual($('#healthFill'), null, hpRatio);

    $('#chargeText').textContent = game.dashCooldown > 0 ? `${game.dashCooldown.toFixed(1)}s` : 'PRONTO';
    $('#dashButton').classList.toggle('cooldown', game.dashCooldown > 0 || game.state === 'interior');
    const jBtn = $('#jumpButton');
    if (jBtn) {
      const air = game.state === 'interior' ? (game.interior?.player?.jumpT > 0) : (game.player.jumpT > 0 || game.player.jumpCooldown > 0);
      jBtn.disabled = air;
    }

    // Update Truce Banner
    const inTruce = game.truceRemaining > 0 && (game.state === 'world' || game.state === 'interior');
    const tb = $('#truceBanner');
    tb.hidden = !inTruce;
    if (inTruce) {
      $('#truceClock').textContent = formatTime(game.truceRemaining);
      tb.classList.toggle('ending', game.truceRemaining <= 5);
    }

    // Compact 5-Element Finite Gem Bar (with 2K cel-shaded gem icons) + Living Unique Dragons Counter (X/5)
    const gemBar = $('#gemBar');
    if (gemBar) {
      const g = game.player.gems || emptyGems();
      const gKey = ELEM_IDS.map((k) => g[k] || 0).join(',') + ':' + (game.player.affinity || '');
      if (gemBar.dataset.key !== gKey) {
        gemBar.dataset.key = gKey;
        gemBar.innerHTML = ELEM_IDS.map((k) => {
          const pw = powerById(k);
          const n = g[k] || 0;
          const isAff = game.player.affinity === k;
          return `<span class="gem-chip ${n > 0 ? 'has-gems' : 'no-gems'} ${isAff ? 'is-aff' : ''}" style="--gem-bg:${pw.cardBg}" title="${pw.name}${isAff ? ' (+15% Affinità)' : ''}"><img class="gem-ico" src="assets/ui/gem_${k}.png" alt="" /><b>${n}</b><small>${pw.name.slice(0, 2).toUpperCase()}${isAff ? '★' : ''}</small></span>`;
        }).join('');
      }
    }
    const dcPill = $('#dragonCountPill');
    if (dcPill) {
      const dCount = String(countLivingDragons());
      if (dcPill.dataset.cnt !== dCount) {
        dcPill.dataset.cnt = dCount;
        dcPill.innerHTML = `<img class="ui-ico" src="assets/ui/ui_wing.png" alt="" /><span>${dCount}/5</span>`;
      }
    }

    // Update Zaino & Dragon Quick Strip
    const bagBtn = $('#bagButton');
    bagBtn.classList.toggle('locked', !game.player.hasBackpack);
    $('#bagLabel').textContent = game.player.hasBackpack ? 'ZAINO' : 'CERCA BAULE';
    const dr = game.player.dragon;
    const dragonItems = dr ? 1 : 0;
    const itemCount = game.player.weapons.length + dragonItems;
    $('#bagCount').textContent = String(itemCount);
    const synEl = $('#synergyCount');
    if (synEl) synEl.textContent = `${totalGems(game.player.gems)}♦`;

    const dBtn = $('#dragonRideBtn');
    const dIco = $('#dragonPillIcon');
    if (!dr) {
      dBtn.hidden = true;
    } else if (dr.state === 'egg') {
      dBtn.hidden = false;
      dBtn.className = 'gear-pill dragon-pill';
      if (dIco.dataset.ico !== 'egg') {
        dIco.dataset.ico = 'egg';
        dIco.innerHTML = '<img class="ui-ico" src="assets/ui/ui_egg.png" alt="" />';
      }
      $('#dragonPillText').textContent = `UOVO (${getObeliskSummonCost()}♦)`;
    } else {
      dBtn.hidden = false;
      dBtn.className = `gear-pill dragon-pill ${dr.riding ? 'riding' : 'hatched'}`;
      if (dIco.dataset.ico !== 'wing') {
        dIco.dataset.ico = 'wing';
        dIco.innerHTML = '<img class="ui-ico" src="assets/ui/ui_wing.png" alt="" />';
      }
      const hpTag = dr.hp < dr.maxHp ? ` ${Math.ceil(dr.hp)}/${dr.maxHp}` : '';
      $('#dragonPillText').textContent = dr.riding ? `SCENDI (R)${hpTag}` : `CAVALCA (R)${hpTag}`;
    }

    // Dedicated Obelisk Dragon Summon Contextual Button
    const obBtn = $('#obeliskSummonBtn');
    const showObBtn = game.state === 'world' && dr?.state === 'egg' && dist(game.player, CENTER) < 78;
    if (obBtn) {
      obBtn.hidden = !showObBtn;
      if (showObBtn) {
        const cost = getObeliskSummonCost();
        const have = totalGems(game.player.gems);
        const obTxt = $('#obeliskSummonText');
        if (obTxt) obTxt.textContent = have >= cost ? `EVOCA DRAGO (${cost}♦)` : `OBELISCO (${have}/${cost}♦)`;
        obBtn.disabled = have < cost;
      }
    }

    // Interior HUD vs World HUD
    const suddenDeath = isSuddenDeath();
    if (game.state === 'interior' && game.interior) {
      const ip = game.interior.player;
      const h = game.interior.house;
      const houseOut = dist(h, CENTER) > game.zoneRadius;
      $('#phaseLabel').textContent = suddenDeath ? 'MORTE IMPROVVISA!' : 'RIFUGIO SICURO';
      $('#livePip').classList.toggle('warn', houseOut || suddenDeath);
      $('#biomeTag').textContent = h.name.toUpperCase();
      $('#zoneHint').classList.toggle('danger', houseOut || suddenDeath);
      $('#zoneHint').textContent = houseOut ? '! ANELLO VICINO' : (suddenDeath ? '⚡ ANELLO A ZERO!' : '🏡 AL RIPARO');
      $('#waterActions').hidden = true;

      if (dist(ip, ROOM.exit) < 42) {
        setCtxButton(true, 'ESCI ALL\'APERTO', '🚪', 'house-ready');
      } else if (dist(ip, ROOM.chest) < 52 && !h.chestOpened) {
        const chestLabel = h.chestTier === 'mythic' ? 'APRI BAULE MITICO!' : (h.chestTier === 'legendary' ? 'APRI LEGGENDARIO!' : 'APRI BAULE');
        const chestIcon = h.chestTier === 'mythic' ? '🌟' : (h.chestTier === 'legendary' ? '👑' : '🧰');
        setCtxButton(true, chestLabel, chestIcon, 'house-ready');
      } else if (dist(ip, ROOM.fountain) < 60) {
        setCtxButton(true, h.healed ? 'FONTANA USATA' : 'BEVI FONTANA +35', '<img src="assets/ui/icon_drink.png" alt="" />', 'fountain-ready');
      } else if (dist(ip, ROOM.luma) < 68) {
        setCtxButton(true, `MAESTRO · IMPARA (2♦)`, '📖', 'house-ready');
      } else {
        setCtxButton(false);
      }
      return;
    }

    const outside = dist(game.player, CENTER) > game.zoneRadius;
    $('#livePip').classList.toggle('warn', outside || suddenDeath);
    $('#phaseLabel').textContent = game.truceRemaining > 0
      ? `TREGUA ${Math.ceil(game.truceRemaining)}s`
      : suddenDeath ? 'MORTE IMPROVVISA!'
      : outside ? 'FUORI CERCHIO!'
      : game.player.hidden ? 'NASCOSTO'
      : (game.elapsed > game.matchLength * 0.52 ? 'ANELLO IN CHIUSURA' : 'ESPLORAZIONE');

    const zHint = $('#zoneHint');
    zHint.classList.toggle('danger', outside || suddenDeath);
    zHint.textContent = outside ? '! RIENTRA NELLA LUCE' : (suddenDeath ? '⚡ ANELLO A ZERO!' : (game.player.hidden ? '✿ NASCONDIGLIO' : (game.truceRemaining > 0 ? '🕊 NESSUN DUELLO' : '◉ CERCHIO SICURO')));

    // Live Island Style + Biome Indicator (matches the exact battle arena that will trigger here!)
    const arenaId = determineBattleArena();
    const styleName = game.islandStyle?.name || 'ARCIPELAGO';
    $('#biomeTag').textContent = `${styleName} · ${ARENAS[arenaId].short}`;

    if (game.state !== 'world') {
      setCtxButton(false);
      $('#waterActions').hidden = true;
      return;
    }

    if (game.player.hidden) {
      const rival = game.truceRemaining <= 0 ? nearestRival(125) : null;
      setCtxButton(true, rival ? `IMBOSCATA (${rival.name})` : 'ESCI DAL CESPUGLIO', '<img src="assets/ui/icon_bush.png" alt="" />', rival ? 'ambush-ready' : '');
    } else {
      const freeDrg = nearestFreeDragon(58);
      const chest = nearestChest(36);
      const house = nearestHouse(42);
      const bush = nearestBush(38);
      if (freeDrg) {
        setCtxButton(true, game.player.dragon ? 'ABBATTI DRAGO' : 'CATTURA DRAGO', '🐉', 'ambush-ready');
      } else if (chest) {
        const cLabel = chest.tier === 'mythic' ? 'APRI BAULE MITICO!' : (chest.tier === 'legendary' ? 'APRI LEGGENDARIO!' : 'APRI BAULE');
        const cIcon = chest.tier === 'mythic' ? '🌟' : (chest.tier === 'legendary' ? '👑' : '🧰');
        setCtxButton(true, cLabel, cIcon, 'house-ready');
      } else if (house) {
        if (house.occupantId) setCtxButton(true, '🔒 OCCUPATA', '🔒', 'ambush-ready');
        else setCtxButton(true, `ENTRA · ${house.name.split(' ').pop().toUpperCase()}`, '🏡', 'house-ready');
      } else if (bush && !game.player.dragon?.riding) setCtxButton(true, 'NASCONDITI', '<img src="assets/ui/icon_bush.png" alt="" />');
      else setCtxButton(false);
    }

    const canWater = game.player.swimming || Boolean(nearestWater(44));
    $('#waterActions').hidden = !canWater;
    if (canWater) {
      const shore = game.player.swimming ? nearestDryPosition(56) : null;
      $('#swimButton').querySelector('b').textContent = game.player.swimming ? (shore ? 'RIVA' : 'NUOTO') : 'NUOTA';
      $('#swimButton').disabled = Boolean(game.player.swimming && !shore);
      $('#drinkButton').disabled = game.player.drinkCooldown > 0 || game.player.hp >= game.player.maxHp;
      $('#drinkButton').querySelector('b').textContent = game.player.drinkCooldown > 0 ? `${Math.ceil(game.player.drinkCooldown)}s` : 'BEVI +24';
    }
  }

  // ---- LOCATION-AWARE 5-ARENA SELECTOR ----
  function determineBattleArena() {
    const pl = game.player;
    if (!pl) return 'meadow';
    const cell = cellAt(pl.x, pl.y);
    // 1. Coastal Cove: swimming, sand, bridge, or near water
    if (pl.swimming || cell?.kind === 'sand' || cell?.kind === 'bridge' || nearestWater(82)) return 'shore';
    // 2. Ancient Rune Sanctuary: central plaza OR near any of the 5 Rune Waystones
    if (cell?.kind === 'plaza' || game.landmarks.some((lm) => dist(pl, lm) < 88)) return 'sanctuary';
    // 3. Sunset Village: near any of the 4 Village Refuges
    if (game.houses.some((h) => dist(pl, h) < 125)) return 'village';
    // 4. Emerald Forest: inside tall ambush grass OR surrounded by nearby trees
    const nearbyTrees = game.trees.reduce((acc, tr) => acc + (dist(pl, tr) < 95 ? 1 : 0), 0);
    if (cell?.tallGrass || nearbyTrees >= 2) return 'forest';
    // 5. Default Sunlit Rune Meadow
    return 'meadow';
  }

  // ---- WORLD ACTIONS ----
  function closeEmotePicker() {
    $('#emotePicker').hidden = true;
    $('#emoteButton').setAttribute('aria-expanded', 'false');
  }

  function sendEmote(key) {
    if ((game.state !== 'world' && game.state !== 'interior') || game.player.hidden) return;
    SFX.uiClick();
    game.emote = { key, startedAt: performance.now(), until: performance.now() + 2300 };
    $('#emoteBtnImg').src = `assets/ui/emote_${key}.png`;
    closeEmotePicker();
  }

  function toggleSwim() {
    if (game.state !== 'world' || !game.player) return;
    const pl = game.player;
    if (pl.hidden) { pl.hidden = false; setEntityBush(pl, null); }
    if (pl.dragon?.riding) pl.dragon.riding = false;
    if (pl.swimming) {
      const shore = nearestDryPosition(56);
      if (!shore) return;
      pl.x = shore.x; pl.y = shore.y; pl.swimming = false;
      SFX.splash(); spawnParticles(pl.x, pl.y, '#c7f5ff', 8, 42, 3, true);
    } else {
      const w = nearestWater(44);
      if (!w) return;
      pl.x = w.x; pl.y = w.y; pl.swimming = true;
      SFX.splash(); spawnParticles(pl.x, pl.y, '#9beeff', 12, 48, 3.4, true);
    }
    resetInput(); updateHUD();
  }

  function drinkWater() {
    if (game.state !== 'world' || !game.player) return;
    const pl = game.player;
    if ((!pl.swimming && !nearestWater(44)) || pl.drinkCooldown > 0 || pl.hp >= pl.maxHp) return;
    const before = pl.hp;
    pl.hp = Math.min(pl.maxHp, pl.hp + 24);
    pl.drinkCooldown = 14;
    const rec = Math.round(pl.hp - before);
    SFX.spell('cura');
    game.waterFx = { startedAt: performance.now(), until: performance.now() + 1300, recovered: rec };
    spawnParticles(pl.x, pl.y - 14, '#7bf5b2', 12, 35, 3, true);
    showNotice(`Acqua pura: +${rec} HP!`, 1500);
    updateHUD();
  }

  const JUMP_DURATION = 0.44;
  const JUMP_HEIGHT = 28;
  const JUMP_BUFFER_TIME = 0.16;

  function executeWorldJump(pl) {
    if (pl.hidden) { pl.hidden = false; setEntityBush(pl, null); }
    pl.jumpBuffer = 0;
    pl.jumpT = JUMP_DURATION;
    pl.jumpZ = 1;
    if (pl.dragon?.riding) {
      SFX.dragonWing();
      spawnParticles(pl.x, pl.y - 10, '#ffe37a', 9, 44, 2.8, true);
    } else {
      SFX.jump();
      SFX.voice('jump', heroVoicePitch(), 0.72);
      spawnParticles(pl.x, pl.y - 2, pl.swimming ? '#b5f3ff' : '#f2edd5', 8, 38, 2.8, true);
    }
    updateHUD();
  }

  function triggerJump() {
    if (game.state === 'interior' && game.interior) {
      const ip = game.interior.player;
      if (ip.jumpT > 0) {
        ip.jumpBuffer = JUMP_BUFFER_TIME;
        return;
      }
      ip.jumpBuffer = 0;
      ip.jumpT = JUMP_DURATION;
      ip.jumpZ = 1;
      SFX.jump();
      return;
    }
    if (game.state !== 'world' || !game.player) return;
    const pl = game.player;
    if (pl.jumpT > 0 || pl.jumpCooldown > 0) {
      pl.jumpBuffer = JUMP_BUFFER_TIME;
      return;
    }
    executeWorldJump(pl);
  }

  function nudgeOutOfBlockedSpot(pl) {
    const pref = pl.direction === 'up' ? [0, -1]
      : pl.direction === 'down' ? [0, 1]
      : pl.direction === 'left' ? [-1, 0] : [1, 0];
    const dirs = [
      pref, [-pref[0], -pref[1]], [pref[1], pref[0]], [-pref[1], -pref[0]],
      [1, 1], [-1, 1], [1, -1], [-1, -1]
    ];
    // Multi-ring spiral search (dry ground first, then water fallback) so player can NEVER soft-lock!
    for (const allowWater of [false, true]) {
      for (const rad of [16, 24, 34, 46]) {
        for (const [dx, dy] of dirs) {
          const len = Math.hypot(dx, dy) || 1;
          const tx = clamp(pl.x + (dx / len) * rad, TILE * 2, WORLD_W - TILE * 2);
          const ty = clamp(pl.y + (dy / len) * rad, TILE * 2, WORLD_H - TILE * 2);
          if (walkable(tx, ty, 6, allowWater, false)) {
            pl.x = tx;
            pl.y = ty;
            pl.swimming = allowWater && cellAt(tx, ty)?.kind === 'water';
            return true;
          }
        }
      }
    }
    const dry = nearestDryPosition(80);
    if (dry) {
      pl.x = dry.x;
      pl.y = dry.y;
      pl.swimming = false;
      return true;
    }
    return false;
  }

  function resolveLanding(pl) {
    pl.jumpZ = 0;
    pl.jumpCooldown = 0.13;
    // Never force water swimming or ground thud if player is flying on the Dragon!
    if (pl.dragon?.riding) return;
    const cell = cellAt(pl.x, pl.y);
    if (cell?.kind === 'water') {
      pl.swimming = true;
      SFX.splash();
      spawnParticles(pl.x, pl.y, '#9beeff', 12, 46, 3.2, true);
      return;
    }
    pl.swimming = false;
    // If player lands inside a built wall or blocked spot, nudge cleanly to nearest open tile!
    if (!walkable(pl.x, pl.y, 6, false, false)) {
      nudgeOutOfBlockedSpot(pl);
    }
    SFX.land();
    spawnParticles(pl.x, pl.y - 1, '#f0ead0', 8, 34, 2.7, true);
    spawnParticles(pl.x, pl.y + 1, '#fffdf4', 3, 20, 2.0, true);
  }

  function triggerDash() {
    if (game.state !== 'world' || game.dashCooldown > 0) return;
    SFX.dash();
    game.dash = 0.72;
    game.dashCooldown = 3.8;
    spawnParticles(game.player.x, game.player.y - 6, '#b5f3ff', 10, 55, 3.5, true);
    updateHUD();
  }

  // ---- WORLD UPDATE ----
  function moveEntity(e, vx, vy, dt, allowRam = true) {
    if (e.bumpCooldown > 0) e.bumpCooldown = Math.max(0, e.bumpCooldown - dt);
    const nx = e.x + vx * dt;
    const ny = e.y + vy * dt;
    const swim = Boolean(e.swimming);
    const isPlayer = e === game.player;
    const ridingDragon = Boolean(isPlayer && e.dragon?.riding);
    const airborne = Boolean((e.jumpZ && e.jumpZ > 5) || ridingDragon);

    let hitWall = null;
    let movedX = false;
    let movedY = false;

    if (walkable(nx, e.y, 6, swim, airborne)) {
      e.x = nx;
      movedX = true;
    } else if (vx !== 0 && !airborne) {
      hitWall = structureAtPoint(nx, e.y, 7);
      // Smooth corner-sliding around trees, houses & shore edges when moving mostly horizontally!
      if (!hitWall && Math.abs(vy) < Math.abs(vx) * 0.45) {
        const slideStep = Math.min(Math.abs(vx) * dt * 0.9, 3.2);
        for (const probe of [5, 10]) {
          const canDown = walkable(nx, e.y + probe, 6, swim, airborne) && walkable(e.x, e.y + slideStep, 6, swim, airborne);
          const canUp = walkable(nx, e.y - probe, 6, swim, airborne) && walkable(e.x, e.y - slideStep, 6, swim, airborne);
          if (canDown && !canUp) { e.y += slideStep; movedY = true; break; }
          if (canUp && !canDown) { e.y -= slideStep; movedY = true; break; }
        }
      }
    }

    if (walkable(e.x, ny, 6, swim, airborne)) {
      e.y = ny;
      movedY = true;
    } else if (vy !== 0 && !airborne) {
      const yWall = structureAtPoint(e.x, ny, 7);
      if (!hitWall) hitWall = yWall;
      // Smooth corner-sliding around trees, houses & shore edges when moving mostly vertically!
      if (!yWall && Math.abs(vx) < Math.abs(vy) * 0.45) {
        const slideStep = Math.min(Math.abs(vy) * dt * 0.9, 3.2);
        for (const probe of [5, 10]) {
          const canRight = walkable(e.x + probe, ny, 6, swim, airborne) && walkable(e.x + slideStep, e.y, 6, swim, airborne);
          const canLeft = walkable(e.x - probe, ny, 6, swim, airborne) && walkable(e.x - slideStep, e.y, 6, swim, airborne);
          if (canRight && !canLeft) { e.x += slideStep; movedX = true; break; }
          if (canLeft && !canRight) { e.x -= slideStep; movedX = true; break; }
        }
      }
    }

    // Slam / bump into a built wall -> damages and breaks it!
    if (allowRam && hitWall && (e.bumpCooldown || 0) <= 0) {
      const isPlayerDash = isPlayer && game.dash > 0;
      e.bumpCooldown = isPlayer ? (isPlayerDash ? 0.22 : 0.30) : 0.68;
      damageStructure(hitWall, isPlayerDash ? 2 : 1, e, vx, vy);
    }
    return { movedX, movedY, blocked: !movedX && !movedY, hitWall };
  }

  function updateParticles(dt) {
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const p = game.particles[i];
      p.life -= dt;
      if (p.life <= 0) { game.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.94; p.vy *= 0.94;
    }
    for (let i = game.worldFloats.length - 1; i >= 0; i--) {
      const wf = game.worldFloats[i];
      wf.life -= dt;
      wf.y -= dt * 22;
      if (wf.life <= 0) game.worldFloats.splice(i, 1);
    }
    for (let i = game.worldBursts.length - 1; i >= 0; i--) {
      const wb = game.worldBursts[i];
      wb.life -= dt;
      if (wb.life <= 0) game.worldBursts.splice(i, 1);
    }
  }

  function findBotNearbyLoot(bot, inTruce) {
    let best = null;
    let bestScore = Infinity;
    const needHeal = bot.hp < bot.maxHp * 0.78 || (bot.dragon && bot.dragon.hp < bot.dragon.maxHp * 0.75);
    for (const pk of game.pickups) {
      if (pk.taken) continue;
      if (inTruce && dist(pk, game.player) < 280) continue;
      if (pk.kind === 'potion' && !needHeal) continue;
      const d = dist(bot, pk);
      if (d > 165) continue;
      const weight = pk.kind === 'potion' ? d * 0.65 : (pk.power === bot.power ? d * 0.8 : d);
      if (weight < bestScore) { bestScore = weight; best = pk; }
    }
    // Opportunistic bots also seek unopened chests (post-truce or far from player!)
    for (const ch of game.chests) {
      if (ch.opened) continue;
      if (inTruce && dist(ch, game.player) < 300) continue;
      const d = dist(bot, ch);
      if (d > 185) continue;
      const weight = (ch.tier === 'legendary' || ch.tier === 'mythic') ? d * 0.62 : d * 0.82;
      if (weight < bestScore) { bestScore = weight; best = ch; }
    }
    return best;
  }

  function findFreeBushForBot(bot, maxD = 120) {
    let best = null;
    let bestD = Infinity;
    for (const bu of game.bushes) {
      if (game.bushOccupant.has(bu.id)) continue;
      const d = dist(bot, bu);
      if (d > maxD || d >= bestD) continue;
      bestD = d;
      best = bu;
    }
    return best;
  }

  function waterAhead(fromX, fromY, toX, toY) {
    const dx = toX - fromX, dy = toY - fromY;
    const d = Math.hypot(dx, dy);
    if (d < 20) return false;
    const ux = dx / d, uy = dy / d;
    for (const step of [24, 48, 78]) {
      if (step >= d) break;
      if (cellAt(fromX + ux * step, fromY + uy * step)?.kind === 'water') return true;
    }
    return false;
  }

  function pickBridgeForBot(bot, dest) {
    const wps = game.bridgeWaypoints;
    if (!wps || !wps.length) return null;
    const dDirect = dist(bot, dest);
    let best = null;
    let bestScore = Infinity;
    for (const wp of wps) {
      const dA = dist(bot, wp.a), dB = dist(bot, wp.b);
      const entry = dA <= dB ? wp.a : wp.b;
      const exit = entry === wp.a ? wp.b : wp.a;
      const dExitDest = dist(exit, dest);
      // Prefer bridges that bring the bot closer to dest (or across a fjord/lagoon)
      if (dExitDest > dDirect + 120) continue;
      const score = dist(bot, entry) + dExitDest * 1.12;
      if (score < bestScore) {
        bestScore = score;
        best = { wp, entry, exit, stage: 0, timer: 6.5 };
      }
    }
    return best;
  }

  function openChestForBot(bot, ch, dPlayer) {
    ch.opened = true;
    const grantsWeapon = ch.loot && ch.loot !== 'egg';
    if (grantsWeapon) {
      bot.weaponTier = Math.min(2, (bot.weaponTier || 0) + (ch.tier === 'normal' ? 1 : 2));
    }
    if (ch.gems) {
      addGems(bot, ch.gems);
      ch.gems = null;
    }
    let gotEgg = false;
    if (ch.eggSpecies) {
      const sp = ch.eggSpecies;
      ch.eggSpecies = null;
      if (!bot.dragon) {
        bot.dragon = {
          species: sp, elem: DRAGON_SPECIES_ELEM[sp] || 'lampo',
          state: 'egg', count: 0, level: 1,
          resonant: sp === game.islandStyle?.id,
          hp: 0, maxHp: 0, riding: false, inBag: false
        };
        setDragonRegistryStatus(sp, 'egg_held', bot.id);
        gotEgg = true;
      } else {
        dropDragonEggOnGround(sp, ch.x, ch.y);
      }
    }
    if (dPlayer < 260) {
      spawnParticles(ch.x, ch.y - 8, ch.tier === 'mythic' ? '#d68fff' : '#ffe066', 10, 44, 2.8, true);
      spawnWorldFloat(bot.x, bot.y - 28, gotEgg ? '🥚' : '♦', '#ffe875', 0.75);
    }
  }

  function botStudyInHouse(bot, h) {
    if (!bot || !bot.alive) return;
    // Bot spends its own real gems to learn (2♦) or upgrade (3♦) a move!
    const counts = ELEM_IDS.map((k) => ({ k, n: bot.gems?.[k] || 0 })).sort((a, b) => b.n - a.n);
    for (const c of counts) {
      if (c.n >= 3 && bot.moves.some((m) => m.elem === c.k && m.level < 3)) {
        if (learnOrUpgradeMove(bot, c.k, true)) break;
      } else if (c.n >= 2 && bot.moves.length < 4 && !bot.moves.some((m) => m.elem === c.k)) {
        if (learnOrUpgradeMove(bot, c.k, false)) break;
      }
    }
    if (h && !h.healed && bot.hp < bot.maxHp * 0.85) {
      bot.hp = Math.min(bot.maxHp, bot.hp + 35);
      if (bot.dragon?.state === 'hatched') bot.dragon.hp = bot.dragon.maxHp;
    }
  }

  function fireBotProjectile(shooter, target) {
    // Pick best learned move (or affinity base magic if bot hasn't studied yet), spending 1 gem if owned!
    const bestMove = (shooter.moves || []).find((m) => (shooter.gems?.[m.elem] || 0) >= moveGemCost(m.level)) || shooter.moves?.[0] || null;
    const elem = bestMove ? bestMove.elem : (shooter.power || shooter.affinity || 'lampo');
    if (bestMove && (shooter.gems?.[elem] || 0) >= 1) {
      shooter.gems[elem] -= 1;
      game.gemPool.spent += 1;
    }
    const pw = powerById(elem);
    const mod = typeModifier(elem, target.power);
    const crit = game.rng() < 0.16;
    const affMult = elem === shooter.affinity ? 1.15 : 1.0;
    const drgMult = shooter.dragon?.state === 'hatched' ? (shooter.dragon.resonant ? 1.15 : 1.0) : 1.0;
    const baseDmg = 13 + (bestMove ? bestMove.level * 4 : 0) + (shooter.level || 1) * 2 + (shooter.weaponTier || 0) * 3 + (shooter.dragon?.state === 'hatched' ? Math.round(6 * drgMult) : 0);
    const dmg = Math.max(7, Math.round(baseDmg * affMult * mod.factor * (crit ? 1.32 : 1) * randBetween(0.88, 1.12)));
    shooter.castGlow = 0.68;
    game.botProjectiles.push({
      x: shooter.x, y: shooter.y - 16,
      startX: shooter.x, startY: shooter.y - 16,
      targetId: target.id, targetIdx: target.idx,
      shooterId: shooter.id, shooterIdx: shooter.idx,
      power: elem, color: pw.color,
      dmg, crit, superEff: mod.factor > 1.1,
      speed: 205, life: 1.25, age: 0, phase: game.rng() * 6,
      trail: [{ x: shooter.x, y: shooter.y - 16 }]
    });
    if (dist(shooter, game.player) < 280) {
      spawnParticles(shooter.x, shooter.y - 16, pw.color, 6, 40, 2.6, true);
    }
  }

  function updateBotProjectiles(dt) {
    const pl = game.player;
    for (let i = game.botProjectiles.length - 1; i >= 0; i--) {
      const pr = game.botProjectiles[i];
      pr.life -= dt;
      pr.age = (pr.age || 0) + dt;
      const target = game.bots[pr.targetIdx];
      const shooter = game.bots[pr.shooterIdx];
      if (!target || !target.alive || target.inHouseId || pr.life <= 0) {
        game.botProjectiles.splice(i, 1);
        continue;
      }
      const tx = target.x, ty = target.y - 16;
      const dx = tx - pr.x, dy = ty - pr.y;
      const d = Math.hypot(dx, dy);
      const step = pr.speed * dt;
      if (d <= Math.max(14, step)) {
        game.botProjectiles.splice(i, 1);
        target.hp -= pr.dmg;
        target.combatShowTimer = 3.8;
        target.hitFlash = 0.22;
        if (shooter && shooter.alive) shooter.combatShowTimer = 3.8;
        if (target.dragon?.state === 'hatched') {
          target.dragon.hp -= Math.max(3, Math.round(pr.dmg * 0.3));
          if (target.dragon.hp <= 0) {
            slayDragonPermanently(target.dragon.species);
            target.dragon = null;
          }
        }
        const nearCam = pl && dist(target, pl) < 340;
        if (nearCam) {
          spawnWorldBurst(target.x, target.y - 14, pr.color, '#fffdf4', 'spell_impact', true, 0.44, pr.power);
          spawnParticles(target.x, target.y - 14, pr.color, pr.crit ? 14 : 9, 62, 3.2, true);
          spawnWorldFloat(
            target.x, target.y - 34,
            pr.crit ? `-${pr.dmg} CRIT!` : `-${pr.dmg}`,
            pr.crit ? '#ffe875' : (pr.superEff ? '#ff9f68' : '#ffffff'),
            0.72
          );
        }
        if (target.hp <= 0) {
          target.alive = false;
          setEntityBush(target, null);
          target.duelTargetId = null;
          target.duelTargetIdx = -1;
          target.bridgeNav = null;
          if (nearCam) {
            spawnWorldBurst(target.x, target.y - 10, pr.color, '#ffe875', 'chest_normal', true, 0.62);
            spawnParticles(target.x, target.y - 10, pr.color, 16, 70, 3.6, true);
          }
          const aliveWinner = (shooter && shooter.alive) ? shooter : null;
          // Zero-inflation gem transfer (or ground drop if shooter died) + 5-Unique-Dragon handoff!
          if (aliveWinner) transferGems(target, aliveWinner);
          else dropEntityGems(target);
          handleDragonOnDefeat(target, aliveWinner);
          if (aliveWinner) {
            aliveWinner.duelTargetId = null;
            aliveWinner.duelTargetIdx = -1;
            aliveWinner.kills = (aliveWinner.kills || 0) + 1;
            levelUpBot(aliveWinner, 18);
            if ((target.weaponTier || 0) > (aliveWinner.weaponTier || 0)) aliveWinner.weaponTier = target.weaponTier;
            if (pl && dist(target, pl) < 360) {
              pushKillFeed(`⚔ ${aliveWinner.name} ha battuto ${target.name}!`);
            }
          }
        }
      } else {
        pr.x += (dx / d) * step;
        pr.y += (dy / d) * step;
        pr.trail.push({ x: pr.x, y: pr.y });
        if (pr.trail.length > 6) pr.trail.shift();
      }
    }
  }

  function updateWorld(dt) {
    const pl = game.player;
    const isDropping = Boolean(pl && pl.dropTimer > 0);
    const inTruce = isDropping ? (game.truceRemaining > 0) : tickTruce(dt);
    if (!isDropping) tickDragon(dt);
    let prog = 0;
    let sdProg = 0;
    if (!inTruce && !isDropping) {
      game.elapsed += dt;
      prog = clamp(game.elapsed / Math.max(1, game.matchLength), 0, 1);
      sdProg = game.elapsed > game.matchLength ? clamp((game.elapsed - game.matchLength) / SUDDEN_DEATH_DURATION, 0, 1) : 0;
      game.zoneRadius = computeZoneRadius();
      if (isSuddenDeath() && !game.suddenDeathAnnounced) {
        game.suddenDeathAnnounced = true;
        SFX.alert();
        showNotice('⚡ MORTE IMPROVVISA! L\'anello si chiude a zero sull\'Obelisco!', 3000);
      }
    }

    // 2.5D Fortnite Sky-Drop descent animation + golden touchdown burst!
    if (isDropping) {
      pl.dropTimer = Math.max(0, pl.dropTimer - dt);
      const t = pl.dropTimer / Math.max(0.01, pl.dropDuration || 1.05);
      pl.dropZ = 240 * (t * t);
      if (Math.random() < 0.72) {
        spawnParticles(pl.x + randBetween(-14, 14), pl.y - pl.dropZ - 8, Math.random() < 0.5 ? '#ffe875' : '#9ffef5', 1, 30, 2.6, true);
      }
      if (pl.dropTimer <= 0) {
        pl.dropZ = 0;
        SFX.land();
        SFX.voice('start', heroVoicePitch());
        spawnWorldBurst(pl.x, pl.y - 2, '#ffe875', '#8efbf2', 'chest_legendary', true, 0.75);
        spawnParticles(pl.x, pl.y, '#ffe875', 22, 95, 4.0, true);
        const obSec = game.obelisk?.sector || 'Centro';
        showNotice(`${game.islandStyle.name} · ✦ Obelisco a ${obSec} · 🕊 Tregua 35s!`, 3400);
      }
    }

    // Decay wall hit animations
    for (const w of game.structures) {
      if (w.hitShake > 0) w.hitShake = Math.max(0, w.hitShake - dt * 6);
      if (w.flash > 0) w.flash = Math.max(0, w.flash - dt);
    }

    if (pl.encounterImmunity > 0) pl.encounterImmunity = Math.max(0, pl.encounterImmunity - dt);
    if (pl.stormGrace > 0) pl.stormGrace = Math.max(0, pl.stormGrace - dt);

    // Tick House Occupancy timers for bots studying inside Refuges (6-9s max, no camping!)
    for (const h of game.houses) {
      if (!h.occupantId) continue;
      const occBot = game.bots.find((b) => b.id === h.occupantId);
      h.occupantTimer -= dt;
      const stormAtHouse = !inTruce && dist(h, CENTER) > game.zoneRadius - 35;
      if (!occBot || !occBot.alive || h.occupantTimer <= 0 || stormAtHouse) {
        if (occBot && occBot.alive) {
          botStudyInHouse(occBot, h);
          occBot.inHouseId = null;
          occBot.houseCooldown = randBetween(14, 24);
          occBot.x = h.door.x;
          occBot.y = h.door.y + (h.doorSide === 'south' ? 12 : -12);
          occBot.nextThink = 0;
        }
        h.occupantId = null;
        h.occupantTimer = 0;
      }
    }

    game.botTick = (game.botTick + 1) & 1023;
    const tickSlot = game.botTick & 3;
    const aliveNowCount = aliveBots().length;
    const lateGameConverge = !inTruce && aliveNowCount <= 12;

    // Live Bot-vs-Bot Combat Pairing (post-truce, visible & nearby bots within 115px; gentle cadence in first 60s!)
    const pairStride = game.elapsed < 60 ? 7 : 1;
    if (!inTruce && !isDropping && (game.botTick & pairStride) === 0) {
      const nearCandidates = [];
      for (const b of game.bots) {
        if (!b.alive || b.hiddenBushId || b.inHouseId) continue;
        if (dist(b, pl) < 520 && dist(b, CENTER) <= game.zoneRadius + 24) nearCandidates.push(b);
      }
      for (let i = 0; i < nearCandidates.length; i++) {
        const a = nearCandidates[i];
        if (a.duelTargetId) continue;
        for (let j = i + 1; j < nearCandidates.length; j++) {
          const b = nearCandidates[j];
          if (b.duelTargetId) continue;
          if (dist(a, b) <= 115) {
            a.duelTargetId = b.id; a.duelTargetIdx = b.idx; a.duelCd = randBetween(0.35, 0.85); a.combatShowTimer = 3.5;
            b.duelTargetId = a.id; b.duelTargetIdx = a.idx; b.duelCd = randBetween(0.55, 1.05); b.combatShowTimer = 3.5;
            break;
          }
        }
      }
    }

    for (let bi = 0; bi < game.bots.length; bi++) {
      const bot = game.bots[bi];
      if (!bot.alive) continue;
      if (bot.inHouseId) continue; // Bot is safely studying inside a Refuge!
      const scanFrame = (bi & 3) === tickSlot;
      if (bot.escapeImmunity > 0) bot.escapeImmunity = Math.max(0, bot.escapeImmunity - dt);
      if (bot.wallSteerTimer > 0) bot.wallSteerTimer = Math.max(0, bot.wallSteerTimer - dt);
      if (bot.ambushCooldown > 0) bot.ambushCooldown = Math.max(0, bot.ambushCooldown - dt);
      if (bot.houseCooldown > 0) bot.houseCooldown = Math.max(0, bot.houseCooldown - dt);
      if (bot.combatShowTimer > 0) bot.combatShowTimer = Math.max(0, bot.combatShowTimer - dt);
      if (bot.hitFlash > 0) bot.hitFlash = Math.max(0, bot.hitFlash - dt);
      if (bot.castGlow > 0) bot.castGlow = Math.max(0, bot.castGlow - dt);
      const dCenter = dist(bot, CENTER);
      const dPlayer = dist(bot, pl);

      // 0. Bot Hiding in Bush & Springing Fair Telegraphed Ambush (64px trigger + 0.65s red warning)!
      if (bot.hiddenBushId) {
        bot.ambushTimer -= dt;
        const canAmbushPlayer = !inTruce && !isDropping && !pl.hidden && !pl.dragon?.riding && (pl.encounterImmunity || 0) <= 0 && (bot.escapeImmunity || 0) <= 0;
        if (bot.ambushTelegraph > 0) {
          bot.ambushTelegraph -= dt;
          if (bot.ambushTelegraph <= 0) {
            setEntityBush(bot, null);
            bot.ambushTimer = 0;
            bot.ambushCooldown = 18;
            SFX.bush();
            spawnParticles(bot.x, bot.y - 10, '#9ce06c', 12, 48, 3.2, true);
            if (canAmbushPlayer && dPlayer < 88 && (pl.jumpZ || 0) <= 14) {
              showNotice(`⚠️ AGGUATO! ${bot.name} salta fuori dal cespuglio!`, 2300);
              beginEncounter(bot, false, true);
              return;
            }
            spawnWorldFloat(bot.x, bot.y - 26, '!', '#ff9b7d', 0.55);
            bot.nextThink = 0;
          }
          continue;
        } else if (canAmbushPlayer && dPlayer < 64) {
          bot.ambushTelegraph = 0.65;
          SFX.alert();
          spawnWorldFloat(bot.x, bot.y - 26, '⚠ AGGUATO!', '#ff5a4a', 0.72);
          spawnParticles(bot.x, bot.y - 12, '#ff5a4a', 8, 38, 2.8, true);
          continue;
        }
        // Leave bush if timer expires or storm approaches!
        if (bot.ambushTimer <= 0 || (!inTruce && dCenter > game.zoneRadius - (lateGameConverge ? 140 : 75))) {
          setEntityBush(bot, null);
          bot.ambushTimer = 0;
          bot.ambushTelegraph = 0;
          bot.ambushCooldown = randBetween(12, 24);
          bot.nextThink = 0;
        }
        if (!inTruce && dCenter > game.zoneRadius) {
          bot.hp -= (12 + prog * 8 + sdProg * 14) * dt;
          if (bot.hp <= 0) {
            bot.alive = false; setEntityBush(bot, null); bot.ambushTelegraph = 0;
            dropEntityGems(bot); handleDragonOnDefeat(bot, null);
          }
        }
        continue;
      }

      // 0A. Bot Holding Dragon Egg & Enough Gems -> Summon at Central Obelisk!
      if (bot.dragon?.state === 'egg' && totalGems(bot.gems) >= getObeliskSummonCost()) {
        if (dCenter < 76) {
          summonDragonAtObelisk(bot);
        }
      }

      bot.nextThink -= dt;
      let speedMult = bot.dragon?.riding ? 1.22 : 1.0;

      // 0B. Active Live Bot-vs-Bot Duel!
      let inLiveDuel = false;
      if (!inTruce && bot.duelTargetId) {
        const opp = game.bots[bot.duelTargetIdx];
        if (!opp || !opp.alive || opp.hiddenBushId || opp.inHouseId || dist(bot, opp) > 165 || dCenter > game.zoneRadius - (lateGameConverge ? 40 : -10)) {
          bot.duelTargetId = null;
          bot.duelTargetIdx = -1;
        } else {
          inLiveDuel = true;
          bot.combatShowTimer = Math.max(bot.combatShowTimer, 1.5);
          const dOpp = dist(bot, opp);
          const angOpp = Math.atan2(opp.y - bot.y, opp.x - bot.x);
          const desiredDist = dOpp < 52 ? -32 : (dOpp > 88 ? 42 : 0);
          const strafeAng = angOpp + (Math.PI / 2) * bot.wallSteerDir;
          bot.targetX = clamp(bot.x + Math.cos(angOpp) * desiredDist + Math.cos(strafeAng) * 28, TILE * 2, WORLD_W - TILE * 2);
          bot.targetY = clamp(bot.y + Math.sin(angOpp) * desiredDist + Math.sin(strafeAng) * 28, TILE * 2, WORLD_H - TILE * 2);
          bot.nextThink = 0.35;
          speedMult *= 0.82;
          bot.duelCd -= dt;
          if (bot.duelCd <= 0) {
            bot.duelCd = randBetween(1.05, 1.65);
            fireBotProjectile(bot, opp);
          }
        }
      }

      // 1. High-Priority Storm Escape & Late-Game Final-Duel Convergence (<=12 alive)!
      const stormMargin = lateGameConverge ? Math.min(game.zoneRadius * 0.45, 140) : 60;
      const escapingStorm = !inTruce && dCenter > Math.max(24, game.zoneRadius - stormMargin);
      if (bot.bridgeNav) {
        const nav = bot.bridgeNav;
        nav.timer -= dt;
        if (nav.stage === 0 && (dist(bot, nav.entry) < 30 || dist(bot, nav.wp) < dist(bot, nav.entry))) nav.stage = 1;
        if (nav.stage === 1 && dist(bot, nav.wp) < 26) nav.stage = 2;
        if (nav.stage === 2 && dist(bot, nav.exit) < 30) bot.bridgeNav = null;
        else if (nav.timer <= 0) bot.bridgeNav = null;
      }
      if (escapingStorm && !bot.bridgeNav && waterAhead(bot.x, bot.y, CENTER.x, CENTER.y)) {
        bot.bridgeNav = pickBridgeForBot(bot, CENTER);
      }

      if (inLiveDuel) {
        // Already steered & firing in Section 0B above
      } else if (bot.bridgeNav) {
        const nav = bot.bridgeNav;
        const wpTarget = nav.stage === 0 ? nav.entry : (nav.stage === 1 ? nav.wp : nav.exit);
        bot.targetX = wpTarget.x;
        bot.targetY = wpTarget.y;
        bot.nextThink = 0.5;
        speedMult *= lateGameConverge ? 1.38 : 1.24;
      } else if (escapingStorm) {
        const angIn = Math.atan2(CENTER.y - bot.y, CENTER.x - bot.x);
        const safeR = Math.max(18, Math.min(game.zoneRadius * 0.45, dCenter - 120));
        bot.targetX = CENTER.x + Math.cos(angIn + Math.PI) * safeR * 0.30 + randBetween(-32, 32);
        bot.targetY = CENTER.y + Math.sin(angIn + Math.PI) * safeR * 0.30 + randBetween(-32, 32);
        bot.nextThink = 0.9;
        speedMult *= lateGameConverge ? 1.35 : 1.20;
      } else if (bot.dragon?.state === 'egg' && totalGems(bot.gems) >= getObeliskSummonCost()) {
        // Seek Central Obelisk to summon Dragon!
        bot.targetX = CENTER.x + randBetween(-26, 26);
        bot.targetY = CENTER.y + randBetween(-26, 26);
        bot.nextThink = 0.9;
        speedMult *= 1.14;
      } else if (!inTruce && !pl.hidden && (bot.escapeImmunity || 0) <= 0 && (pl.encounterImmunity || 0) <= 0 && dPlayer < 155) {
        // 2. Smart Rival Reaction to Player: wounded rivals retreat, confident rivals close in!
        if (bot.hp < bot.maxHp * 0.36) {
          const fleeAng = Math.atan2(bot.y - pl.y, bot.x - pl.x);
          bot.targetX = clamp(bot.x + Math.cos(fleeAng) * 110, TILE * 2, WORLD_W - TILE * 2);
          bot.targetY = clamp(bot.y + Math.sin(fleeAng) * 110, TILE * 2, WORLD_H - TILE * 2);
          bot.nextThink = 0.65;
          speedMult *= 1.12;
        } else if (!pl.dragon?.riding && dPlayer < 125 && (bot.aggro || bot.dragon || (SUPER_EFFECTIVE[bot.power] || []).includes(pl.power))) {
          bot.targetX = pl.x;
          bot.targetY = pl.y;
          bot.nextThink = 0.45;
          speedMult *= 1.08;
        }
      }

      // 3. Regular Thinking (staggered every 4 frames for smooth 60fps with 99 bots!): Bush Ambush, Loot/Chest Seeking, or Patrol!
      if (!inLiveDuel && !bot.bridgeNav && scanFrame && (bot.nextThink <= 0 || dist(bot, { x: bot.targetX, y: bot.targetY }) < 18)) {
        let pickedGoal = false;
        // Opportunistic Bush Stealth (post-truce, not riding dragon, safe inside zone)
        if (!inTruce && !bot.dragon?.riding && bot.ambushCooldown <= 0 && dCenter < game.zoneRadius - 115 && game.rng() < 0.19) {
          const freeBush = findFreeBushForBot(bot, 125);
          if (freeBush) {
            if (dist(bot, freeBush) < 24) {
              bot.x = freeBush.x;
              bot.y = freeBush.y - 4;
              setEntityBush(bot, freeBush.id);
              bot.ambushTelegraph = 0;
              bot.ambushTimer = randBetween(6, 13);
              if (dPlayer < 220) spawnParticles(freeBush.x, freeBush.y - 10, '#9ce06c', 5, 26, 2.2, true);
              continue;
            }
            bot.targetX = freeBush.x;
            bot.targetY = freeBush.y - 4;
            bot.nextThink = 2.0;
            pickedGoal = true;
          }
        }
        if (!pickedGoal) {
          const nearLoot = findBotNearbyLoot(bot, inTruce);
          if (nearLoot) {
            bot.targetX = nearLoot.x;
            bot.targetY = nearLoot.y;
            bot.nextThink = randBetween(1.4, 2.4);
          } else {
            const bias = game.elapsed > 35 ? 0.68 : 0.30;
            let pt = findOpenPosition(null, 0);
            if (game.rng() < bias && game.reachableLand.length) {
              for (let tries = 0; tries < 10; tries++) {
                const cand = game.reachableLand[randInt(game.reachableLand.length)];
                if (dist(cand, CENTER) <= Math.max(40, game.zoneRadius * 0.72)) { pt = cand; break; }
              }
            }
            bot.targetX = pt.x; bot.targetY = pt.y;
            bot.nextThink = randBetween(2.0, 4.4);
          }
        }
      }

      // Check if bot just arrived at a free bush to hide (staggered scan)!
      if (scanFrame && !inLiveDuel && !bot.bridgeNav && !inTruce && !bot.dragon?.riding && bot.ambushCooldown <= 0 && dCenter < game.zoneRadius - 115) {
        const bHere = findFreeBushForBot(bot, 18);
        if (bHere && dist({ x: bot.targetX, y: bot.targetY }, bHere) < 16) {
          bot.x = bHere.x;
          bot.y = bHere.y - 4;
          setEntityBush(bot, bHere.id);
          bot.ambushTelegraph = 0;
          bot.ambushTimer = randBetween(6, 13);
          continue;
        }
      }

      // 4. Movement + Smart Built-Wall Handling (Steer around Concrete/Iron, Ram Wood!)
      const dx = bot.targetX - bot.x, dy = bot.targetY - bot.y, len = Math.hypot(dx, dy);
      if (len > 1) {
        let vx = (dx / len) * bot.speed * speedMult;
        let vy = (dy / len) * bot.speed * speedMult;
        if (bot.wallSteerTimer > 0) {
          const perpX = (-dy / len) * bot.wallSteerDir;
          const perpY = (dx / len) * bot.wallSteerDir;
          vx = (vx * 0.35) + perpX * bot.speed * speedMult * 0.92;
          vy = (vy * 0.35) + perpY * bot.speed * speedMult * 0.92;
        }
        const aheadWall = structureAtPoint(bot.x + (dx / len) * 14, bot.y + (dy / len) * 14, 7);
        const preferSteer = Boolean(aheadWall && aheadWall.hp > 3 && bot.stuckTime < 1.15);
        const res = moveEntity(bot, vx, vy, dt, !preferSteer);

        if (preferSteer && (res.hitWall || res.blocked)) {
          bot.wallSteerTimer = 0.75;
          bot.stuckTime += dt;
        } else if (res.blocked && !res.hitWall) {
          bot.stuckTime += dt;
          if (!bot.bridgeNav && escapingStorm && bot.stuckTime > 0.25) {
            const nav = pickBridgeForBot(bot, CENTER);
            if (nav) { bot.bridgeNav = nav; bot.stuckTime = 0; }
          }
          if (bot.stuckTime > 0.55) {
            bot.wallSteerDir = -bot.wallSteerDir;
            bot.nextThink = 0;
            if (bot.bridgeNav && bot.stuckTime > 1.35) bot.bridgeNav = null;
            bot.stuckTime = 0;
          }
        } else {
          bot.stuckTime = Math.max(0, bot.stuckTime - dt * 0.8);
        }
      }

      // 5. Opportunistic Loot Collection, House Study Visits & Free Dragon Claim by Rivals (staggered every 4 frames!)
      if (scanFrame) {
        // Enter a nearby FREE Refuge House for 6-9s to study moves (2♦/3♦) or heal!
        const hasStudyGems = ELEM_IDS.some((k) => (bot.gems?.[k] || 0) >= 2);
        if ((bot.houseCooldown || 0) <= 0 && !bot.duelTargetId && (hasStudyGems || bot.hp < bot.maxHp * 0.65)) {
          for (const h of game.houses) {
            if (h.occupantId || (game.state === 'interior' && game.interior?.house === h)) continue;
            if (!inTruce && dist(h, CENTER) > game.zoneRadius - 50) continue;
            if (dist(bot, h.door) < 34) {
              h.occupantId = bot.id;
              h.occupantTimer = randBetween(6, 9);
              bot.inHouseId = h.id;
              setEntityBush(bot, null);
              break;
            }
          }
          if (bot.inHouseId) continue;
        }
        // Claim a nearby Free Dragon if bot has none!
        if (!bot.dragon && game.freeDragons.length) {
          for (let fi = game.freeDragons.length - 1; fi >= 0; fi--) {
            const fd = game.freeDragons[fi];
            if (dist(bot, fd) < 30) {
              game.freeDragons.splice(fi, 1);
              bot.dragon = {
                species: fd.species, elem: fd.elem, state: 'hatched', count: 1,
                level: fd.level, resonant: fd.resonant, hp: fd.hp, maxHp: fd.maxHp,
                riding: game.rng() < 0.5, inBag: false
              };
              setDragonRegistryStatus(fd.species, 'hatched', bot.id);
              break;
            }
          }
        }
        if (!inTruce || dPlayer > 280) {
          for (const ch of game.chests) {
            if (ch.opened || dist(bot, ch) > 22) continue;
            openChestForBot(bot, ch, dPlayer);
            break;
          }
          for (const pk of game.pickups) {
            if (pk.taken || dist(bot, pk) > 20) continue;
            if (pk.kind === 'potion') {
              if (bot.hp >= bot.maxHp * 0.86 && (!bot.dragon || bot.dragon.hp >= bot.dragon.maxHp * 0.85)) continue;
              pk.taken = true;
              bot.hp = Math.min(bot.maxHp, bot.hp + 25);
              if (bot.dragon?.state === 'hatched') bot.dragon.hp = Math.min(bot.dragon.maxHp, bot.dragon.hp + 25);
              if (dPlayer < 260) {
                spawnParticles(pk.x, pk.y - 8, '#7df7c5', 8, 34, 2.5, true);
                spawnWorldFloat(bot.x, bot.y - 26, '+25', '#8ef5a8', 0.65);
              }
              break;
            } else if (pk.kind === 'egg') {
              if (bot.dragon) continue;
              pk.taken = true;
              bot.dragon = {
                species: pk.species, elem: DRAGON_SPECIES_ELEM[pk.species] || 'lampo',
                state: 'egg', count: 0, level: 1, resonant: pk.species === game.islandStyle?.id,
                hp: 0, maxHp: 0, riding: false, inBag: false
              };
              setDragonRegistryStatus(pk.species, 'egg_held', bot.id);
              break;
            } else if (pk.kind === 'gem') {
              pk.taken = true;
              bot.gems[pk.power] = (bot.gems[pk.power] || 0) + (pk.amount || 1);
              if (dPlayer < 260) spawnParticles(pk.x, pk.y - 8, powerById(pk.power).color, 6, 32, 2.3, true);
              break;
            }
          }
        }
      }

      bot.wobble += dt * 5.2;
      if (!inTruce && dCenter > game.zoneRadius) {
        const finalDamp = (aliveNowCount <= 4 && !isSuddenDeath()) ? 0.55 : 1.0;
        bot.hp -= (11 + prog * 7 + sdProg * 15) * finalDamp * dt;
        if (bot.hp <= 0) {
          bot.alive = false;
          setEntityBush(bot, null);
          bot.bridgeNav = null;
          dropEntityGems(bot);
          handleDragonOnDefeat(bot, null);
        }
      }
    }

    if (!inTruce && !isDropping) {
      updateBotProjectiles(dt);
      stepNpcDuels(dt, true);
    }

    // Update parabolic jump arc & snappy jump buffer
    if (pl.jumpBuffer > 0) pl.jumpBuffer = Math.max(0, pl.jumpBuffer - dt);
    if (pl.jumpCooldown > 0) pl.jumpCooldown = Math.max(0, pl.jumpCooldown - dt);
    if (pl.jumpT > 0) {
      pl.jumpT = Math.max(0, pl.jumpT - dt);
      const jp = 1 - pl.jumpT / JUMP_DURATION;
      pl.jumpZ = Math.sin(jp * Math.PI) * (pl.dragon?.riding ? 16 : JUMP_HEIGHT);
      if (pl.jumpT <= 0) resolveLanding(pl);
    }
    if (!isDropping && pl.jumpBuffer > 0 && pl.jumpT <= 0 && pl.jumpCooldown <= 0) {
      executeWorldJump(pl);
    }

    const modalOpen = isDropping || !$('#bagOverlay').hidden || anyBlockingOverlay();
    let xd = modalOpen ? 0 : (keyInput.right ? 1 : 0) - (keyInput.left ? 1 : 0);
    let yd = modalOpen ? 0 : (keyInput.down ? 1 : 0) - (keyInput.up ? 1 : 0);
    if (!modalOpen && joyInput.active && Math.hypot(joyInput.vx, joyInput.vy) > 0.12) { xd = joyInput.vx; yd = joyInput.vy; }
    const mag = Math.hypot(xd, yd);
    if (pl.hidden && mag > 0.15) { pl.hidden = false; setEntityBush(pl, null); SFX.bush(); }
    if (mag > 0.08) {
      const nx = xd / Math.max(1, mag), ny = yd / Math.max(1, mag);
      const ridingDragon = Boolean(pl.dragon?.riding);
      const jumpBoost = pl.jumpT > 0 ? 1.18 : 1;
      const baseSpeed = ridingDragon ? 192 : (pl.swimming && pl.jumpT <= 0 ? 82 : 124);
      const pace = baseSpeed * (game.dash > 0 ? 1.85 : 1) * jumpBoost;
      moveEntity(pl, nx * pace, ny * pace, dt);
      if (pl.swimming && !ridingDragon && pl.jumpT <= 0 && cellAt(pl.x, pl.y)?.kind !== 'water') { pl.swimming = false; SFX.splash(); }
      pl.direction = Math.abs(nx) > Math.abs(ny) ? (nx < 0 ? 'left' : 'right') : (ny < 0 ? 'up' : 'down');
      pl.bob += dt * (game.dash > 0 ? 18 : 13);
      if (game.dash > 0 && Math.random() < 0.52) {
        spawnParticles(pl.x, pl.y - 3, '#c9f6ff', 1, 20, 2.9, true);
        if (Math.random() < 0.45) spawnParticles(pl.x, pl.y - 8, '#fffdf4', 1, 14, 1.9, true);
      } else if (ridingDragon && Math.random() < 0.44) {
        const dTheme = islandDragonTheme();
        spawnParticles(pl.x - nx * 10, pl.y - 10, Math.random() < 0.58 ? dTheme.primary : dTheme.secondary, 1, 20, 2.6, true);
      } else if (pl.swimming && pl.jumpT <= 0 && Math.random() < 0.24) {
        spawnParticles(pl.x - nx * 6, pl.y - 1, '#d8fcff', 1, 12, 2.1, true);
      } else if (pl.jumpT <= 0 && Math.random() < 0.16) {
        const underfoot = cellAt(pl.x, pl.y)?.kind;
        const dustCol = (underfoot === 'sand' || underfoot === 'road') ? '#efe4c0' : '#d8efbe';
        spawnParticles(pl.x - nx * 5, pl.y - 1, dustCol, 1, 10, 2.0, true);
      }
    } else pl.bob += dt * 3;

    game.dash = Math.max(0, game.dash - dt);
    game.dashCooldown = Math.max(0, game.dashCooldown - dt);
    pl.drinkCooldown = Math.max(0, pl.drinkCooldown - dt);

    if (dist(pl, CENTER) > game.zoneRadius) {
      if ((pl.stormGrace || 0) <= 0) {
        game.nextZoneDamage -= dt;
        if (game.nextZoneDamage <= 0) {
          pl.hp -= 7 + prog * 4 + sdProg * 5;
          game.nextZoneDamage = 0.85;
          SFX.hit(0.7, false);
          showNotice('Fuori dal Cerchio di Luce! Segui la freccia dorata!', 1100);
        }
      }
    } else game.nextZoneDamage = 0;

    // Collect Pickups (Finite Elemental Gems, Unique Eggs, AND Vigore Potions — NO auto-learned moves!)
    for (const pk of game.pickups) {
      if (pk.taken || dist(pl, pk) > 25) continue;
      if (pk.kind === 'potion') {
        pk.taken = true;
        const before = pl.hp;
        pl.hp = Math.min(pl.maxHp, pl.hp + 25);
        const rec = Math.round(pl.hp - before);
        const drHeal = healPlayerDragon(25, false);
        game.stats.potionsTaken++;
        SFX.potion();
        spawnParticles(pk.x, pk.y - 10, '#7df7c5', 14, 48, 3.2, true);
        showNotice(
          rec > 0 || drHeal > 0
            ? `🧪 Pozione di Vigore: +${rec} HP${drHeal > 0 ? ` · 🐉+${drHeal}` : ''}!`
            : `🧪 Pozione raccolta! Vigore già al massimo.`,
          2000
        );
        continue;
      }
      if (pk.kind === 'egg') {
        if (pl.dragon) continue; // Max 1 Dragon/Egg
        pk.taken = true;
        SFX.legendary();
        const msg = grantUniqueEggToPlayer(pk.species, pk.x, pk.y);
        spawnParticles(pk.x, pk.y - 10, '#ffe875', 16, 56, 3.6, true);
        showNotice(`Raccolto ${msg}!`, 2600);
        updateHUD();
        continue;
      }
      if (pk.kind === 'gem') {
        pk.taken = true;
        const amt = pk.amount || 1;
        const pw = powerById(pk.power);
        pl.gems[pw.id] = (pl.gems[pw.id] || 0) + amt;
        SFX.pickup(false);
        spawnParticles(pk.x, pk.y - 10, pw.color, 12, 46, 3.2, true);
        spawnWorldFloat(pk.x, pk.y - 16, `+${amt}♦`, pw.color, 0.7);
        const hint = !pl.moves.length && pl.gems[pw.id] >= 2 ? ' · Entra in una Casa per imparare una mossa!' : '';
        showNotice(`♦ +${amt} Gemma ${pw.name} (hai ${pl.gems[pw.id]}♦)${hint}`, 1800);
        progressMission('gems', amt);
        updateHUD();
      }
    }

    // Rival duels only start AFTER the 35s Truce ends (hidden bots trigger via 64px telegraphed bush ambush above!)
    if (!inTruce && !isDropping && !pl.hidden && pl.jumpZ <= 11 && (pl.encounterImmunity || 0) <= 0) {
      const rival = aliveBots().find((b) => !b.hiddenBushId && !b.inHouseId && (b.escapeImmunity || 0) <= 0 && dist(b, pl) < 30);
      if (rival) beginEncounter(rival, false, false);
    }

    updateParticles(dt);
    if (pl.hp <= 0) {
      game.stats.defeatedBy = 'Cerchio di Luce';
      finishGame(false, 'Il Cerchio di Luce ti ha travolto.');
    } else if (aliveBots().length === 0) finishGame(true, 'Hai conquistato l\'intero Arcipelago delle Rune!');
    tickHUD(dt);
  }

  // ---- POKÉMON "!" ENCOUNTER TRANSITION ----
  function beginEncounter(bot, ambush = false, enemyAmbush = false) {
    if (game.state !== 'world') return;
    resetInput();
    closeEmotePicker();
    closeBagModal();
    game.state = 'encounter';
    game.encounter = { bot, ambush, enemyAmbush, timer: 0, flashed: false };
    SFX.alert();
    setTimeout(() => { if (game.state === 'encounter') SFX.encounter(ambush || enemyAmbush); }, 140);
  }

  function updateEncounter(dt) {
    if (!game.encounter) return;
    game.encounter.timer += dt;
    if (game.encounter.timer >= 0.36 && !game.encounter.flashed) {
      game.encounter.flashed = true;
      $('#encounterWipe').classList.add('flash');
    }
    if (game.encounter.timer >= 0.52) {
      const { bot, ambush, enemyAmbush } = game.encounter;
      game.encounter = null;
      startBattle(bot, ambush, Boolean(enemyAmbush));
      setTimeout(() => $('#encounterWipe').classList.remove('flash'), 120);
    }
  }

  // ---- BATTLE SYSTEM ----
  // Battle timers run on GAME time (advanced in frame()), so Pause truly freezes every pending attack/animation
  function clearBattleTimers(b) {
    if (!b || !b.timers) return;
    b.timers.length = 0;
  }

  function scheduleBattle(b, fn, ms) {
    if (!b) return null;
    if (!b.timers) b.timers = [];
    const entry = { at: (b.timerClock || 0) + ms / 1000, fn };
    b.timers.push(entry);
    return entry;
  }

  function tickBattleTimers(b, dt) {
    if (!b || !b.timers) return;
    b.timerClock = (b.timerClock || 0) + dt;
    if (!b.timers.length) return;
    const due = [];
    for (let i = b.timers.length - 1; i >= 0; i--) {
      if (b.timers[i].at <= b.timerClock) { due.push(b.timers[i]); b.timers.splice(i, 1); }
    }
    if (!due.length) return;
    due.sort((x, y) => x.at - y.at);
    for (const t of due) {
      if (game.battle !== b || game.state !== 'battle') return;
      t.fn();
    }
  }

  function typeModifier(moveType, defType) {
    if ((SUPER_EFFECTIVE[moveType] || []).includes(defType)) return { factor: 1.4, badge: 'SUPER', cls: 'eff-super', text: ' È superefficace!' };
    if ((WEAK_TO[moveType] || []).includes(defType)) return { factor: 0.75, badge: 'POCO', cls: 'eff-weak', text: ' Poco efficace...' };
    return { factor: 1.0, badge: '', cls: '', text: '' };
  }

  function hasPlayableAttack(entity) {
    if (!entity || !entity.moves || !entity.moves.length) return false;
    return entity.moves.some((m) => (entity.gems?.[m.elem] || 0) >= moveGemCost(m.level));
  }

  function calcExpectedMoveDamage(move, enemy, isUltOverride = null) {
    if (!move || move.heal || move.empty) return { base: 0, dragon: 0, total: 0, mod: { factor: 1, badge: '', cls: '', text: '' }, affinity: false };
    const pl = game.player;
    const eqWep = weaponById(pl?.equippedWeapon);
    const wepAtk = eqWep ? eqWep.atk : 0;
    const mod = typeModifier(move.type, enemy?.power || 'lampo');
    const isUlt = isUltOverride !== null ? isUltOverride : Boolean(move.isUltimate);
    const affinity = move.type === pl?.affinity;
    const affMult = affinity ? 1.15 : 1.0;
    const shieldMult = game.battle?.enemyShield ? 0.7 : 1.0;
    const ultMult = isUlt ? 1.5 : 1.0;
    const baseP = move.power + wepAtk;
    const base = Math.max(8, Math.round(baseP * affMult * mod.factor * ultMult * shieldMult));
    const dr = pl?.dragon;
    let dragon = 0;
    if (dr?.state === 'hatched') {
      dragon += Math.round((12 + (dr.level || 1) * 4) * (dr.resonant ? 1.15 : 1.0));
    }
    if (eqWep?.summonDragons) dragon += 18;
    return { base, dragon, total: base + dragon, mod, affinity };
  }

  function startBattle(bot, ambush = false, enemyAmbush = false) {
    clearBattleTimers(game.battle);
    game.state = 'battle';
    SFX.setMusic('battle');
    game.lastFx = null;
    game.particles = [];
    game.player.hidden = false;
    setEntityBush(game.player, null);
    setEntityBush(bot, null);
    bot.ambushTelegraph = 0;

    const arenaId = determineBattleArena();
    const arenaMeta = ARENAS[arenaId];
    const eqWep = weaponById(game.player.equippedWeapon);
    if (eqWep && eqWep.charge > 0) game.player.charge = Math.min(3, game.player.charge + eqWep.charge);

    game.battle = {
      enemy: bot,
      busy: Boolean(enemyAmbush),
      busyElapsed: 0,
      timers: [],
      attackedOnce: false,
      dragonSwoop: 0,
      enemyDragonSwoop: 0,
      mythicSummon: 0,
      arenaKey: arenaMeta.key,
      arenaPill: arenaMeta.pill,
      message: enemyAmbush
        ? `⚠️ AGGUATO! ${bot.name} ti sorprende dal cespuglio!`
        : (!hasPlayableAttack(game.player)
          ? `Senza gemme o mosse contro ${bot.name}! Usa Difesa (0♦) o SCAPPA subito!`
          : (ambush ? `Imboscata su ${bot.name}! Primo turno critico gratis!` : `Duello (${arenaMeta.label}) contro ${bot.name}!`)),
      introT: 0, playerLunge: 0, enemyLunge: 0,
      flash: 0, enemyFlash: 0, shake: 0,
      damageFloat: null, ambushAvailable: ambush, enemyAmbush: Boolean(enemyAmbush),
      defendSlotMode: false,
      playerShield: false, enemyShield: false, enemyCharge: 0, enemyHealed: false,
      enemyBurn: 0, enemyStunned: ambush
    };

    closeBagModal();
    closeCodexModal();
    closeMasterModal();
    if ($('#obeliskSummonBtn')) $('#obeliskSummonBtn').hidden = true;
    $('#exploreHud').hidden = true;
    $('#exploreControls').hidden = true;
    $('#biomeTag').hidden = true;
    $('#zoneHint').hidden = true;
    $('#contextAction').hidden = true;
    $('#waterActions').hidden = true;
    $('#lumaDialog').hidden = true;
    $('#truceBanner').hidden = true;
    $('#battlePanel').hidden = false;
    $('#arenaBiomePill').textContent = arenaMeta.pill;

    updateBattleHUD(true);
    buildMoveButtons();

    // If rival sprang a bush ambush: rival delivers a quick 75%-scaled surprise opening strike, then immediately your turn!
    if (enemyAmbush) {
      const b = game.battle;
      scheduleBattle(b, () => {
        const ep = powerById(bot.power);
        const em = ep.moves[0];
        const mod = typeModifier(bot.power, game.player.power);
        const lvMult = 1 + Math.max(0, (bot.level || 1) - 1) * 0.08;
        const wepBonus = (bot.weaponTier || 0) * 3;
        const dmg = Math.max(4, Math.round((em.power + wepBonus) * 0.56 * 0.75 * lvMult * mod.factor));
        game.player.hp = Math.max(1, game.player.hp - dmg);
        // Opening surprise ambush can NEVER kill the player's Dragon (leaves at least 1 HP)!
        if (game.player.dragon?.state === 'hatched') {
          const drDmg = Math.max(3, Math.round(dmg * 0.35));
          game.player.dragon.hp = Math.max(1, game.player.dragon.hp - drDmg);
        }
        b.enemyLunge = 1.0;
        b.message = `⚠️ Agguato! ${bot.name} colpisce con ${em.name}: −${dmg} HP!`;
        SFX.spell(bot.power);
        scheduleBattle(b, () => SFX.hit(mod.factor, false), 260);
        game.lastFx = { color: ep.color, element: bot.power, type: 'enemy', time: 0, burstDone: false };
        b.damageFloat = { text: `−${dmg}`, sub: 'AGGUATO!', element: bot.power, side: 'player', color: '#ffad7d', time: 0 };
        scheduleBattle(b, () => { b.flash = 0.25; b.shake = 3.5; }, 240);
        updateBattleHUD();
        scheduleBattle(b, () => {
          b.busy = false;
          b.busyElapsed = 0;
          b.message = `Contrattacca ${bot.name}!`;
          updateBattleHUD();
          buildMoveButtons();
        }, 820);
      }, 480);
    }
  }

  function escapeBattle() {
    if (game.state !== 'battle' || !game.battle || game.battle.busy) return;
    const freeEscapeNoGems = !hasPlayableAttack(game.player);
    if (!game.battle.attackedOnce && !freeEscapeNoGems) {
      SFX.uiClick();
      game.battle.message = 'Devi tirare almeno un attacco prima di poter scappare!';
      updateBattleHUD();
      return;
    }
    const b = game.battle;
    const enemy = b.enemy;
    clearBattleTimers(b);
    SFX.escape();
    // Guaranteed walkable knockback across angles/distances + clean post-escape immunity!
    const baseAng = Math.atan2(enemy.y - game.player.y, enemy.x - game.player.x) || 0;
    let pushed = false;
    for (const dPush of [80, 58, 38]) {
      for (const delta of [0, 0.5, -0.5, 1.05, -1.05, 1.7, -1.7, Math.PI]) {
        const a = baseAng + delta;
        const tx = clamp(enemy.x + Math.cos(a) * dPush, TILE * 2, WORLD_W - TILE * 2);
        const ty = clamp(enemy.y + Math.sin(a) * dPush, TILE * 2, WORLD_H - TILE * 2);
        if (walkable(tx, ty, 6)) {
          enemy.x = tx;
          enemy.y = ty;
          enemy.targetX = clamp(tx + Math.cos(a) * 70, TILE * 2, WORLD_W - TILE * 2);
          enemy.targetY = clamp(ty + Math.sin(a) * 70, TILE * 2, WORLD_H - TILE * 2);
          enemy.nextThink = 2.2;
          pushed = true;
          break;
        }
      }
      if (pushed) break;
    }
    enemy.escapeImmunity = 4.2;
    game.player.encounterImmunity = 2.0;
    game.player.stormGrace = 1.8;

    game.battle = null;
    game.lastFx = null;
    game.state = 'world';
    SFX.setMusic('overworld');
    $('#battlePanel').hidden = true;
    $('#exploreHud').hidden = false;
    $('#exploreControls').hidden = false;
    $('#biomeTag').hidden = false;
    $('#zoneHint').hidden = false;
    showNotice(`🏃 Sei scappato dal duello con ${enemy.name}!`, 2100);
    updateHUD();
  }

  function getBestCounterElement(enemyType) {
    const others = game.player.powers.filter((id) => id !== game.player.power);
    if (!others.length) return null;
    // Prefer a SUPER EFFECTIVE secondary element if owned!
    const superEl = others.find((id) => (SUPER_EFFECTIVE[id] || []).includes(enemyType));
    if (superEl) return superEl;
    // Otherwise only replace Slot 3 if active element is WEAK and another element is neutral
    const activeWeak = (WEAK_TO[game.player.power] || []).includes(enemyType);
    if (activeWeak) {
      const neutral = others.filter((id) => !(WEAK_TO[id] || []).includes(enemyType));
      if (neutral.length) {
        return neutral.sort((a, b) => (game.player.moveLevels[b] || 0) - (game.player.moveLevels[a] || 0))[0];
      }
    }
    // Keep active element's Tactical move (Burn / Drain / Shield / +2 Charge) available!
    return null;
  }

  function getBattleMoves() {
    const pl = game.player;
    const learned = pl?.moves || [];
    const ultReady = (pl?.charge || 0) >= 3;
    const canAnyAttack = hasPlayableAttack(pl);

    const makeLearnedCard = (entry) => {
      const pw = powerById(entry.elem);
      const tierIdx = clamp((entry.level || 1) - 1, 0, 2);
      const m = pw.moves[tierIdx];
      const cost = moveGemCost(entry.level);
      const have = pl.gems?.[entry.elem] || 0;
      return {
        ...m,
        power: MOVE_TIER_POWER[tierIdx],
        type: pw.id,
        color: pw.color,
        cardBg: pw.cardBg,
        badge: pw.badge,
        level: entry.level,
        gemCost: cost,
        gemsHave: have,
        canAfford: have >= cost,
        isUltimate: ultReady && have >= cost
      };
    };

    const defendMove = {
      name: 'Difesa · Respiro', power: 0, type: 'cura', color: '#30c26b', cardBg: '#c8f6da',
      badge: 'assets/ui/icon_drink.png', heal: 18, shield: true, gemCost: 0, canAfford: true
    };
    const emptySlot = {
      name: 'Slot Vuoto', power: 0, type: 'cura', color: '#9aa4b2', cardBg: '#e4dfd0',
      badge: 'assets/ui/ui_lock.png', empty: true, gemCost: 0, canAfford: false
    };

    // Always fixed 4 cards (2×2 grid, zero scroll!):
    // If <4 moves learned OR out of gems OR defendSlotMode active -> Slot 3 is ALWAYS Difesa · Respiro (0♦)!
    const showFourthMove = learned.length >= 4 && canAnyAttack && !game.battle?.defendSlotMode;
    const slots = [];
    for (let i = 0; i < 3; i++) {
      slots.push(learned[i] ? makeLearnedCard(learned[i]) : emptySlot);
    }
    slots.push(showFourthMove ? makeLearnedCard(learned[3]) : defendMove);
    return slots;
  }

  function buildMoveButtons() {
    if (!game.battle) return;
    const pl = game.player;
    const moves = getBattleMoves();
    const enemy = game.battle.enemy;
    const canAnyAttack = hasPlayableAttack(pl);

    // When player owns 4 learned moves, #switchElemBtn toggles Slot 4 between Move #4 and Difesa (0♦)!
    const swBtn = $('#switchElemBtn');
    const canToggleDefend = (pl.moves?.length || 0) >= 4 && canAnyAttack && !game.battle.busy;
    swBtn.hidden = !canToggleDefend;
    if (canToggleDefend) {
      swBtn.innerHTML = game.battle.defendSlotMode ? '⚔ <span>4ª MOSSA</span>' : '🛡 <span>DIFESA 0♦</span>';
    }

    // Escape unlocked on Turn 0 if out of gems / no learned moves; otherwise after 1 attack!
    const escBtn = $('#escapeBtn');
    const freeEscape = !canAnyAttack;
    const canEsc = Boolean((game.battle.attackedOnce || freeEscape) && !game.battle.busy);
    escBtn.disabled = !canEsc;
    escBtn.title = freeEscape ? 'Senza gemme o mosse: puoi scappare subito!' : (game.battle.attackedOnce ? 'Scappa dal duello' : 'Tira prima un attacco per poter scappare');
    escBtn.innerHTML = (game.battle.attackedOnce || freeEscape)
      ? '<img class="ui-ico" src="assets/ui/ui_wing.png" alt="" /> <span>SCAPPA</span>'
      : '<img class="ui-ico" src="assets/ui/ui_lock.png" alt="" /> <span>SCAPPA</span>';

    $('#moveGrid').innerHTML = moves.map((m, idx) => {
      if (m.empty) {
        return `
          <button class="move-button" data-move="${idx}" style="--move-bg:#e5e0cf;opacity:0.55;" disabled>
            <img class="move-icon" src="${m.badge}" alt="" />
            <div class="move-text">
              <strong>SLOT VUOTO</strong>
              <div class="move-meta"><span class="move-pts">Impara in Casa (2♦)</span></div>
            </div>
          </button>`;
      }
      if (m.heal) {
        return `
          <button class="move-button" data-move="${idx}" style="--move-bg:${m.cardBg}" ${game.battle.busy ? 'disabled' : ''}>
            <img class="move-icon" src="${m.badge}" alt="" />
            <div class="move-text">
              <strong>DIFESA · 0♦</strong>
              <div class="move-meta"><span class="move-pts">+${m.heal} HP · Scudo -55%</span></div>
            </div>
          </button>`;
      }
      const preview = calcExpectedMoveDamage(m, enemy);
      const pw = powerById(m.type);
      const disabled = game.battle.busy || !m.canAfford;
      const dmgLabel = m.canAfford
        ? `<span class="move-cost-pill"><img class="gem-ico" src="assets/ui/gem_${m.type}.png" alt="" />${m.gemCost}</span> · ~${preview.total} DMG`
        : `<span class="move-cost-pill low"><img class="gem-ico" src="assets/ui/gem_${m.type}.png" alt="" />${m.gemsHave}/${m.gemCost}</span>`;
      let pill = '';
      if (!m.canAfford) pill = `<span class="eff-pill eff-weak">0♦</span>`;
      else if (m.isUltimate) pill = `<span class="eff-pill eff-ult">MAX ×1.5</span>`;
      else if (preview.mod.badge) pill = `<span class="eff-pill ${preview.mod.cls}">${preview.mod.badge}</span>`;
      else if (preview.affinity) pill = `<span class="eff-pill eff-super">+15%</span>`;

      return `
        <button class="move-button ${m.isUltimate ? 'ultimate-ready' : ''} ${!m.canAfford ? 'move-unaffordable' : ''}" data-move="${idx}" style="--move-bg:${m.cardBg}" ${disabled ? 'disabled' : ''}>
          <img class="move-icon" src="${m.badge}" alt="" />
          <div class="move-text">
            <strong>${m.name.toUpperCase()} <small>LV.${m.level}</small></strong>
            <div class="move-meta"><span class="move-pts">${dmgLabel}</span>${pill}</div>
          </div>
        </button>`;
    }).join('');
  }

  function updateBattleHUD(snapGhost = false) {
    if (!game.battle) return;
    const e = game.battle.enemy;
    const p = game.player;
    const ep = powerById(e.power);
    const pp = powerById(p.power);

    $('#enemyName').textContent = e.name.toUpperCase();
    $('#enemyLvTag').textContent = `${ep.name.toUpperCase()} · LV.${e.level}`;
    $('#enemyBadgeImg').src = ep.badge;
    $('#playerBadgeImg').src = pp.badge;

    const eRatio = clamp(e.hp / e.maxHp, 0, 1);
    const pRatio = clamp(p.hp / p.maxHp, 0, 1);
    if (snapGhost) {
      $('#enemyHealthGhost').style.transition = 'none';
      $('#playerHealthGhost').style.transition = 'none';
    }
    setHpVisual($('#enemyHealthFill'), $('#enemyHealthGhost'), eRatio);
    setHpVisual($('#playerHealthFill'), $('#playerHealthGhost'), pRatio);
    if (snapGhost) {
      requestAnimationFrame(() => {
        $('#enemyHealthGhost').style.transition = '';
        $('#playerHealthGhost').style.transition = '';
      });
    }

    $('#enemyHpText').textContent = `${Math.max(0, Math.ceil(e.hp))} / ${e.maxHp}`;
    $('#playerHpText').textContent = `${Math.max(0, Math.ceil(p.hp))} / ${p.maxHp}`;

    const pips = $('#chargePips');
    pips.classList.toggle('full', p.charge >= 3);
    pips.querySelectorAll('i').forEach((el, i) => el.classList.toggle('lit', i < p.charge));

    const eChip = $('#enemyStatusChip');
    const eHasDrg = e.dragon?.state === 'hatched';
    if (game.battle.enemyStunned) { eChip.hidden = false; eChip.className = 'status-chip stun'; eChip.textContent = 'STORDITO'; }
    else if (game.battle.enemyShield) { eChip.hidden = false; eChip.className = 'status-chip'; eChip.textContent = 'SCUDO'; }
    else if (game.battle.enemyCharge >= 3) { eChip.hidden = false; eChip.className = 'status-chip burn'; eChip.textContent = 'CARICO!'; }
    else if (game.battle.enemyBurn > 0) { eChip.hidden = false; eChip.className = 'status-chip burn'; eChip.textContent = 'BRUCIATO'; }
    else if (eHasDrg || (e.weaponTier || 0) > 0) {
      eChip.hidden = false; eChip.className = 'status-chip';
      const eTags = [
        (e.weaponTier || 0) > 0 ? `⚔️+${e.weaponTier * 4}` : '',
        eHasDrg ? `🐉${Math.max(0, Math.ceil(e.dragon.hp))}/${e.dragon.maxHp}` : ''
      ].filter(Boolean).join(' ');
      eChip.textContent = eTags;
    } else eChip.hidden = true;

    const pChip = $('#playerStatusChip');
    const eqWep = weaponById(p.equippedWeapon);
    const hasDrg = p.dragon?.state === 'hatched';
    if (game.battle.playerShield) { pChip.hidden = false; pChip.className = 'status-chip'; pChip.textContent = 'SCUDO'; }
    else if (hasDrg || eqWep) {
      pChip.hidden = false; pChip.className = 'status-chip';
      const dTag = hasDrg ? `🐉${Math.max(0, Math.ceil(p.dragon.hp))}/${p.dragon.maxHp}` : '';
      pChip.textContent = [eqWep ? `${eqWep.icon}+${eqWep.atk}` : '', dTag].filter(Boolean).join(' ');
    } else pChip.hidden = true;

    $('#battleMessage').textContent = game.battle.message;
  }

  function chooseEnemyMove(enemy, b) {
    const ep = powerById(enemy.power);
    const [fastM, tacticM, heavyM] = ep.moves;
    const mod = typeModifier(enemy.power, game.player.power);
    const hpRatio = enemy.hp / enemy.maxHp;

    // 1. Tactical survival heal (once per battle when low HP!)
    if (hpRatio < 0.34 && !b.enemyHealed && game.rng() < 0.52) {
      return { name: 'Respiro', power: 0, heal: 16, shield: true };
    }
    // 2. If player has Shield active, avoid wasting Heavy/Super into it!
    if (b.playerShield && game.rng() < 0.72) {
      return game.rng() < 0.55 ? tacticM : fastM;
    }
    // 3. Full Charge Super Strike when player isn't shielded!
    if (b.enemyCharge >= 3) {
      return { ...heavyM, isSuper: true };
    }
    // 4. Finish wounded player or capitalize on super-effective matchup
    if ((game.player.hp <= 34 || mod.factor > 1.1) && game.rng() < 0.52) {
      return heavyM;
    }
    // 5. Balanced mix of fast (+charge), tactic (drain/shield/charge/burn), and heavy
    const roll = game.rng();
    if (roll < 0.36) return fastM;
    if (roll < 0.72) return tacticM;
    return heavyM;
  }

  function useMove(idx) {
    if (!game.battle || game.battle.busy) return;
    const move = getBattleMoves()[idx];
    if (!move || move.empty) return;
    if (!move.heal && !move.canAfford) {
      SFX.cantBuild();
      game.battle.message = `Servono ${move.gemCost}♦ ${powerById(move.type).name}! Usa Difesa (0♦) o SCAPPA!`;
      updateBattleHUD();
      return;
    }
    const b = game.battle;
    const enemy = b.enemy;
    const surprise = b.ambushAvailable;
    b.ambushAvailable = false;
    b.busy = true;
    b.busyElapsed = 0;
    b.playerShield = false;

    if (move.heal) {
      const before = game.player.hp;
      game.player.hp = Math.min(game.player.maxHp, game.player.hp + move.heal);
      const rec = Math.round(game.player.hp - before);
      game.player.charge = Math.min(3, game.player.charge + 1);
      b.playerShield = true;
      b.message = `Difesa · Respiro (0♦): +${rec} HP e Scudo -55%!`;
      SFX.spell('cura');
      SFX.shield();
      SFX.voice('cast_cura', heroVoicePitch());
      game.lastFx = { color: '#64e69a', element: 'cura', type: 'heal', time: 0, burstDone: false };
      b.damageFloat = { text: `+${rec} HP`, side: 'player', color: '#74f5a3', time: 0 };
    } else {
      // Spend finite gems for this move!
      const cost = move.gemCost || 1;
      game.player.gems[move.type] = Math.max(0, (game.player.gems[move.type] || 0) - cost);
      game.gemPool.spent += cost;
      game.player.power = move.type;

      b.attackedOnce = true;
      const eqWep = weaponById(game.player.equippedWeapon);
      const wepCrit = eqWep ? eqWep.crit : 0;
      const isUlt = Boolean(move.isUltimate);
      const crit = surprise || game.rng() < (0.12 + wepCrit);
      const preview = calcExpectedMoveDamage(move, enemy, isUlt);
      const mod = preview.mod;
      const critMult = crit ? (isUlt ? 1.20 : 1.28) : 1;
      const dmg = Math.max(8, Math.round(preview.base * critMult + randBetween(-2, 2)));
      if (crit || isUlt || mod.badge === 'SUPER') b.speedlines = 0.55;
      const blockedByEnemyShield = b.enemyShield;
      b.enemyShield = false;

      if (isUlt) game.player.charge = 0;
      else game.player.charge = Math.min(3, game.player.charge + (move.bonus === 'charge' ? 2 : 1));
      if (move.bonus === 'burn') b.enemyBurn = 2;
      if (move.bonus === 'shield') { b.playerShield = true; SFX.shield(); }
      if (move.bonus === 'drain') game.player.hp = Math.min(game.player.maxHp, game.player.hp + 10);

      enemy.hp -= dmg;
      game.stats.damage += dmg;
      b.playerLunge = 1.0;

      // Single Hatched Unique Dragon (+15% Resonance if native to current planet!) & Mythic Scepter bonus!
      const hasDrg = game.player.dragon?.state === 'hatched';
      const mythicSummon = Boolean(eqWep?.summonDragons);
      let dragonBonus = 0;
      if (hasDrg && enemy.hp > 0) {
        dragonBonus += Math.round((12 + (game.player.dragon.level || 1) * 4) * (game.player.dragon.resonant ? 1.15 : 1.0));
      }
      if (mythicSummon && enemy.hp > 0) {
        dragonBonus += 18;
      }
      if (dragonBonus > 0 && enemy.hp > 0) {
        enemy.hp -= dragonBonus;
        game.stats.damage += dragonBonus;
        scheduleBattle(b, () => {
          if (hasDrg) b.dragonSwoop = 1.0;
          if (mythicSummon) { b.mythicSummon = 1.0; SFX.dragonSummon(); }
          else SFX.dragonRoar();
          spawnParticles(VIEW_W * 0.72, VIEW_H * 0.45 - 66, mythicSummon ? '#e0aaff' : '#ff9c3b', mythicSummon ? 22 : 14, 92, 4.2, false);
        }, 380);
      }

      // Your attack also damages the Rival's Dragon; if HP <= 0 it is slain permanently!
      let enemyDragonFell = false;
      if (enemy.dragon?.state === 'hatched') {
        const dHit = Math.max(5, Math.round((dmg + dragonBonus) * 0.45));
        enemy.dragon.hp -= dHit;
        if (enemy.dragon.hp <= 0) {
          slayDragonPermanently(enemy.dragon.species);
          enemy.dragon = null;
          enemyDragonFell = true;
          scheduleBattle(b, () => {
            spawnParticles(VIEW_W * 0.72 + 46, VIEW_H * 0.45 - 92, '#ff8e53', 16, 76, 3.6, false);
          }, 320);
        }
      }

      const tags = [
        mod.text,
        preview.affinity ? ' (Aff.+15%!)' : '',
        blockedByEnemyShield ? ' (Scudo!)' : '',
        isUlt ? ' MAX ×1.5!' : (crit ? ' Critico!' : ''),
        mythicSummon ? ` 🌟+${dragonBonus}!` : (dragonBonus ? ` +🐉${dragonBonus}!` : ''),
        enemyDragonFell ? ' 💥Drago rivale KO!' : ''
      ].join('');
      b.message = `Usi ${move.name} (−${cost}♦): −${dmg} HP!${tags}`;
      SFX.spell(move.type);
      SFX.voice(mythicSummon ? 'dragon' : (isUlt ? 'ult' : `cast_${move.type}`), heroVoicePitch());
      scheduleBattle(b, () => SFX.hit(mod.factor, crit || isUlt), 280);

      game.lastFx = { color: move.color, element: move.type, type: 'attack', time: 0, burstDone: false };
      const mangaWord = (dragonBonus > 0 || mythicSummon)
        ? MANGA_SFX.dragon
        : (isUlt ? 'ドーン!!' : (MANGA_SFX[move.type] || 'ドーン!!'));
      b.damageFloat = {
        text: `−${dmg + dragonBonus}`, sub: mythicSummon ? `🌟🐉 +${dragonBonus}` : (dragonBonus ? `🐉 +${dragonBonus}` : (isUlt ? 'MAX!' : (mod.badge === 'SUPER' ? 'SUPER!' : (crit ? 'CRIT!' : '')))),
        sfxWord: (crit || isUlt || mod.badge === 'SUPER' || dragonBonus > 0 || mythicSummon) ? mangaWord : '',
        element: move.type,
        side: 'enemy', color: isUlt || crit || dragonBonus ? '#ffe875' : '#ffffff', time: 0, critical: crit || isUlt || mythicSummon
      };
      scheduleBattle(b, () => {
        b.enemyFlash = 0.28;
        b.shake = (crit || isUlt) ? 6 : 3.5;
        b.impactFlash = (crit || isUlt || mod.badge === 'SUPER' || mythicSummon) ? 0.12 : 0.08;
        b.impactSide = 'enemy';
        b.impactColor = move.color;
      }, 270);
    }

    updateBattleHUD();
    buildMoveButtons();

    if (enemy.hp <= 0) { scheduleBattle(b, () => winBattle(enemy), 900); return; }

    if (surprise) {
      b.enemyStunned = false;
      scheduleBattle(b, () => {
        b.message = `${enemy.name} è ancora stordito! Tocca di nuovo a te!`;
        b.busy = false; b.busyElapsed = 0; updateBattleHUD(); buildMoveButtons();
      }, 860);
      return;
    }

    scheduleBattle(b, () => {
      if (b.enemyBurn > 0) {
        b.enemyBurn--;
        enemy.hp -= 7;
        if (enemy.hp <= 0) {
          b.message = `La bruciatura mette KO ${enemy.name}!`;
          updateBattleHUD();
          scheduleBattle(b, () => winBattle(enemy), 760);
          return;
        }
      }
      const ep = powerById(enemy.power);
      const em = chooseEnemyMove(enemy, b);
      b.enemyShield = false;

      if (em.heal) {
        b.enemyHealed = true;
        const beforeE = enemy.hp;
        enemy.hp = Math.min(enemy.maxHp, enemy.hp + em.heal);
        const recE = Math.round(enemy.hp - beforeE);
        b.enemyShield = true;
        b.enemyCharge = Math.min(3, b.enemyCharge + 1);
        b.message = `${enemy.name} usa Difesa: +${recE} HP e Scudo!`;
        SFX.spell('cura');
        SFX.shield();
        b.damageFloat = { text: `+${recE} HP`, side: 'enemy', color: '#74f5a3', time: 0 };
        updateBattleHUD();
      } else {
        if ((enemy.gems?.[enemy.power] || 0) >= 1) {
          enemy.gems[enemy.power] -= 1;
          game.gemPool.spent += 1;
        }
        const mod = typeModifier(enemy.power, game.player.power || game.player.affinity);
        const lvMult = 1 + Math.max(0, (enemy.level || 1) - 1) * 0.08;
        const wepBonus = (enemy.weaponTier || 0) * 4;
        const superMult = em.isSuper ? 1.25 : 1;
        const burnBonus = em.bonus === 'burn' ? 4 : 0;
        const raw = (em.power + wepBonus + burnBonus) * randBetween(0.54, 0.74) * lvMult * mod.factor * superMult;
        const shieldOn = Boolean(b.playerShield);
        const dmg = Math.max(4, Math.round(raw * (shieldOn ? 0.45 : 1)));

        // Fair Rival Dragon bonus strike (+15% if resonant with current planet!)
        const enemyHasDrg = enemy.dragon?.state === 'hatched';
        const enemyDrgDmg = enemyHasDrg
          ? Math.max(4, Math.round((8 + (enemy.dragon.level || 1) * 3) * (enemy.dragon.resonant ? 1.15 : 1) * (shieldOn ? 0.45 : 1)))
          : 0;

        if (em.isSuper) b.enemyCharge = 0;
        else b.enemyCharge = Math.min(3, b.enemyCharge + (em.bonus === 'charge' ? 2 : 1));
        if (em.bonus === 'shield') b.enemyShield = true;
        if (em.bonus === 'drain') enemy.hp = Math.min(enemy.maxHp, enemy.hp + 8);

        game.player.hp -= (dmg + enemyDrgDmg);
        b.enemyLunge = 1.0;
        if (enemyHasDrg) {
          scheduleBattle(b, () => {
            b.enemyDragonSwoop = 1.0;
            SFX.dragonRoar();
            spawnParticles(VIEW_W * 0.28, VIEW_H * 0.65 - 82, '#ff9c3b', 12, 74, 3.6, false);
          }, 340);
        }

        // Player's Dragon takes ~35% of enemy move damage + rival dragon impact; if HP <= 0 it is slain permanently!
        let playerDragonFell = false;
        if (game.player.dragon?.state === 'hatched') {
          const drDmg = Math.max(4, Math.round(dmg * 0.35)) + enemyDrgDmg;
          game.player.dragon.hp -= drDmg;
          if (game.player.dragon.hp <= 0) {
            slayDragonPermanently(game.player.dragon.species);
            game.player.dragon = null;
            playerDragonFell = true;
            scheduleBattle(b, () => {
              spawnParticles(VIEW_W * 0.28 + 56, VIEW_H * 0.65 - 110, '#ff6b57', 20, 82, 4.0, false);
              showNotice(`💔 Il tuo Drago è caduto per sempre! Rimangono ${countLivingDragons()}/5 Draghi.`, 3400);
            }, 360);
          }
        }

        const eTag = [
          em.isSuper ? ' ⚡SUPER!' : '',
          shieldOn ? ' (Attutito!)' : '',
          enemyDrgDmg > 0 ? ` +🐉${enemyDrgDmg}!` : '',
          em.bonus === 'shield' ? ' +Scudo!' : (em.bonus === 'drain' ? ' (+8 HP)' : ''),
          playerDragonFell ? ' 💔Drago caduto!' : ''
        ].join('');
        b.message = `${enemy.name} usa ${em.name}: −${dmg + enemyDrgDmg} HP!${eTag}`;
        if (shieldOn) SFX.shield();
        b.playerShield = false;
        SFX.spell(enemy.power);
        SFX.voice(`cast_${enemy.power}`, rivalVoicePitch(enemy), 0.78);
        scheduleBattle(b, () => { SFX.hit(mod.factor, Boolean(em.isSuper)); SFX.voice('hit', heroVoicePitch(), 0.74); }, 280);
        game.lastFx = { color: ep.color, element: enemy.power, type: 'enemy', time: 0, burstDone: false };
        b.damageFloat = {
          text: `−${dmg + enemyDrgDmg}`, sub: enemyDrgDmg > 0 ? `🐉 +${enemyDrgDmg}` : (em.isSuper ? 'SUPER!' : ''),
          sfxWord: (em.isSuper || enemyDrgDmg > 0) ? (enemyDrgDmg > 0 ? MANGA_SFX.dragon : (MANGA_SFX[enemy.power] || 'ドーン!!')) : '',
          element: enemy.power,
          side: 'player', color: (em.isSuper || enemyDrgDmg > 0) ? '#ffe875' : '#ff9b7d', time: 0, critical: Boolean(em.isSuper || enemyDrgDmg > 0)
        };
        scheduleBattle(b, () => {
          b.flash = 0.28;
          b.shake = (em.isSuper || enemyDrgDmg > 0) ? 5.5 : 3.5;
          b.impactFlash = em.isSuper ? 0.12 : 0.07;
          b.impactSide = 'player';
          b.impactColor = ep.color;
        }, 270);
        updateBattleHUD();
      }

      if (game.player.hp <= 0) {
        game.stats.defeatedBy = enemy.name;
        scheduleBattle(b, () => finishGame(false, `${enemy.name} ha avuto la meglio nel duello.`), 760);
        return;
      }
      scheduleBattle(b, () => {
        b.busy = false; b.busyElapsed = 0;
        b.message = !hasPlayableAttack(game.player)
          ? 'Senza gemme! Usa Difesa (0♦) o SCAPPA subito!'
          : `Scegli una mossa contro ${enemy.name}!`;
        updateBattleHUD(); buildMoveButtons();
      }, 900);
    }, 920);
  }

  function winBattle(enemy) {
    if (game.state !== 'battle') return;
    clearBattleTimers(game.battle);
    SFX.victory();
    SFX.voice('victory', heroVoicePitch());
    enemy.alive = false;
    setEntityBush(enemy, null);
    enemy.bridgeNav = null;
    game.player.kills++;
    game.player.hp = Math.min(game.player.maxHp, game.player.hp + 20);
    healPlayerDragon(15, false);
    game.player.encounterImmunity = 1.45;
    game.player.stormGrace = 1.8;

    // Zero-inflation gem loot transfer + 5-unique-dragon inheritance/freeing!
    const lootedGems = transferGems(enemy, game.player);
    handleDragonOnDefeat(enemy, game.player);
    if (lootedGems > 0) progressMission('gems', lootedGems);
    const rewardMsg = lootedGems > 0
      ? `Vittoria su ${enemy.name}! +20 HP · Bottino +${lootedGems}♦ Gemme!`
      : `Vittoria su ${enemy.name}! +20 HP!`;

    game.battle = null;
    game.state = 'world';
    SFX.setMusic('overworld');
    $('#battlePanel').hidden = true;
    $('#exploreHud').hidden = false;
    $('#exploreControls').hidden = false;
    $('#biomeTag').hidden = false;
    $('#zoneHint').hidden = false;
    showNotice(rewardMsg, 2600);
    progressMission('duels', 1);
    updateHUD();
    if (aliveBots().length === 0) finishGame(true, 'Sei rimasto l\'ultimo mago dell\'Arcipelago!');
  }

  function finishGame(won, msg) {
    if (game.state === 'end') return;
    clearBattleTimers(game.battle);
    game.state = 'end';
    game.mode = 'end';
    SFX.setMusic('none');
    if (won) SFX.victory(); else SFX.defeat();

    const placement = won ? 1 : aliveBots().length + 1;
    const result = recordMatchResult(won, placement);
    game.paused = false;
    $('#pauseOverlay').hidden = true;
    $('#settingsOverlay').hidden = true;
    $('#dropOverlay').hidden = true;
    $('#battlePanel').hidden = true;
    $('#exploreControls').hidden = true;
    $('#contextAction').hidden = true;
    $('#waterActions').hidden = true;
    $('#lumaDialog').hidden = true;
    $('#truceBanner').hidden = true;
    $('#bagOverlay').hidden = true;
    $('#codexOverlay').hidden = true;
    if ($('#masterOverlay')) $('#masterOverlay').hidden = true;
    if ($('#customizeDrawer')) $('#customizeDrawer').hidden = true;
    if ($('#obeliskSummonBtn')) $('#obeliskSummonBtn').hidden = true;
    if ($('#killFeed')) $('#killFeed').hidden = true;
    $('#endOverlay').hidden = false;

    const endIconEl = $('#endIcon');
    endIconEl.src = won ? 'assets/ui/emblem_victory.png' : 'assets/ui/emote_wave.png';
    endIconEl.classList.toggle('victory-emblem', Boolean(won));
    $('#endKicker').textContent = won ? 'CAMPIONE DELL\'ARCIPELAGO' : `CLASSIFICATO #${placement} SU 100`;
    $('#endTitle').textContent = won ? 'Vittoria!' : 'Fine Partita';
    const defeatedLabel = !won && game.stats.defeatedBy ? `Sconfitto da ${game.stats.defeatedBy}. ` : '';
    $('#endText').textContent = (!won && game.stats.defeatedBy && !msg.includes(game.stats.defeatedBy)) ? `${defeatedLabel}${msg}` : msg;
    const totalDmg = Math.round(game.stats.damage || 0);
    const xpSub = [
      result.missionXp > 0 ? `+${result.missionXp} MISSIONI` : '',
      result.rankUp ? `NUOVO GRADO: ${result.rankUp.toUpperCase()}!` : `GRADO: ${result.rank.toUpperCase()}`
    ].filter(Boolean).join(' · ');
    $('#endStats').innerHTML = `
      <div class="end-stat"><strong>#${placement}</strong><span>POSIZIONE</span></div>
      <div class="end-stat"><strong>${game.player.kills}</strong><span>DUELLI VINTI</span></div>
      <div class="end-stat"><strong>${totalDmg}</strong><span>DANNO TOTALE</span></div>
      <div class="end-stat"><strong>${result.missionsDone} / ${result.missionsTotal}</strong><span>MISSIONI (+${result.missionXp} XP)</span></div>
      <div class="end-stat"><strong>${game.player.powers.length} / 5</strong><span>ELEMENTI · ${game.stats.refugesVisited}/4 RIFUGI</span></div>
      <div class="end-stat"><strong>${won ? '🏆 RE' : (game.stats.defeatedBy || 'ANELLO')}</strong><span>${won ? 'ESITO' : 'SCONFITTO DA'}</span></div>
      <div class="end-stat end-xp"><strong>+${result.xp} XP</strong><span>${xpSub}</span></div>
    `;
  }

  // ---- RENDERING HELPERS: CACHED GLOW STAMPS, SCREEN GRADIENTS, SPARKLES & RUNIC SHIELDS ----
  const GLOW_STAMP_CACHE = new Map();
  function getGlowStamp(key, c0, c1, c2 = 'rgba(255,255,255,0)') {
    let stamp = GLOW_STAMP_CACHE.get(key);
    if (stamp) return stamp;
    stamp = document.createElement('canvas');
    stamp.width = 48;
    stamp.height = 48;
    const gctx = stamp.getContext('2d');
    const g = gctx.createRadialGradient(24, 24, 1.5, 24, 24, 24);
    g.addColorStop(0, c0);
    g.addColorStop(0.55, c1);
    g.addColorStop(1, c2);
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, 48, 48);
    GLOW_STAMP_CACHE.set(key, stamp);
    return stamp;
  }
  function drawGlowStamp(key, c0, c1, cx, cy, rx, ry = rx, alpha = 1) {
    if (alpha <= 0.01) return;
    const stamp = getGlowStamp(key, c0, c1);
    const prevA = ctx.globalAlpha;
    ctx.globalAlpha = prevA * clamp(alpha, 0, 1);
    ctx.drawImage(stamp, cx - rx, cy - ry, rx * 2, ry * 2);
    ctx.globalAlpha = prevA;
  }

  const SCREEN_SUN_CACHE = new Map();
  function getScreenSunWash(styleId, outsideZone) {
    const k = outsideZone ? 'storm' : (styleId || 'emerald');
    let g = SCREEN_SUN_CACHE.get(k);
    if (g) return g;
    g = ctx.createRadialGradient(VIEW_W * 0.12, VIEW_H * 0.06, 12, VIEW_W * 0.2, VIEW_H * 0.16, VIEW_W * 0.85);
    const sunCol = outsideZone ? 'rgba(130, 178, 255, 0.10)'
      : styleId === 'amber' ? 'rgba(255, 208, 122, 0.22)'
      : styleId === 'sakura' ? 'rgba(255, 224, 210, 0.16)'
      : styleId === 'moonfjord' ? 'rgba(164, 242, 244, 0.14)'
      : 'rgba(255, 245, 190, 0.15)';
    g.addColorStop(0, sunCol);
    g.addColorStop(1, 'rgba(255, 245, 190, 0)');
    SCREEN_SUN_CACHE.set(k, g);
    return g;
  }
  let CACHED_VIG_NORMAL = null;
  let CACHED_VIG_STORM = null;
  function getScreenVignette(outsideZone) {
    if (outsideZone) {
      if (!CACHED_VIG_STORM) {
        CACHED_VIG_STORM = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.34, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.62);
        CACHED_VIG_STORM.addColorStop(0, 'rgba(16, 30, 56, 0)');
        CACHED_VIG_STORM.addColorStop(1, 'rgba(22, 46, 118, 1)');
      }
      return CACHED_VIG_STORM;
    }
    if (!CACHED_VIG_NORMAL) {
      CACHED_VIG_NORMAL = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.34, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.62);
      CACHED_VIG_NORMAL.addColorStop(0, 'rgba(16, 30, 56, 0)');
      CACHED_VIG_NORMAL.addColorStop(1, 'rgba(14, 28, 46, 0.17)');
    }
    return CACHED_VIG_NORMAL;
  }

  function drawSparkleStar(x, y, r, color, alpha = 0.9) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawRunicShield(cx, cy, rx, ry, now, isEnemy = false) {
    const pulse = 0.5 + Math.sin(now / 220) * 0.5;
    const baseHue = isEnemy ? '160, 224, 255' : '118, 238, 255';
    ctx.save();
    // Soft luminous dome fill
    const g = ctx.createRadialGradient(cx - rx * 0.18, cy - ry * 0.24, 6, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, `rgba(255, 255, 255, ${0.24 + pulse * 0.08})`);
    g.addColorStop(0.55, `rgba(${baseHue}, ${0.14 + pulse * 0.06})`);
    g.addColorStop(1, `rgba(${baseHue}, ${0.34 + pulse * 0.12})`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();

    // Subtle hexagonal crystal facet lattice inside shield
    ctx.save();
    ctx.beginPath(); ctx.ellipse(cx, cy, rx - 2, ry - 2, 0, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = `rgba(235, 252, 255, ${0.22 + pulse * 0.1})`;
    ctx.lineWidth = 1.1;
    const hexR = 14;
    for (let row = -3; row <= 3; row++) {
      for (let col = -3; col <= 3; col++) {
        const hx = cx + col * hexR * 1.55 + (row % 2 ? hexR * 0.78 : 0);
        const hy = cy + row * hexR * 1.32;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k + Math.PI / 6;
          const px = hx + Math.cos(a) * (hexR * 0.62);
          const py = hy + Math.sin(a) * (hexR * 0.62);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.stroke();
      }
    }
    ctx.restore();

    // Crisp outer rim + rotating dashed runic ring
    ctx.strokeStyle = `rgba(230, 252, 255, ${0.84 + pulse * 0.14})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = `rgba(${baseHue}, 0.78)`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -(now / 38) * (isEnemy ? -1 : 1);
    ctx.beginPath(); ctx.ellipse(cx, cy, rx + 4, ry + 4, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);

    // Top specular crescent glint
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.84, ry * 0.84, 0, -Math.PI * 0.78, -Math.PI * 0.34); ctx.stroke();
    ctx.restore();
  }

  // ---- RENDERING: VILLAGE HOUSES & HD-2D INTERIOR ----
  function drawSpriteGrounded(im, x, footY, drawH, bob = 0, shadowRx = 12, jumpZ = 0, flipX = false) {
    const shScale = clamp(1 - jumpZ / 72, 0.52, 1);
    const shAlpha = clamp(0.28 - jumpZ / 180, 0.12, 0.28);
    ctx.fillStyle = `rgba(18, 36, 48, ${shAlpha})`;
    ctx.beginPath(); ctx.ellipse(x, footY - 1, shadowRx * shScale, shadowRx * 0.34 * shScale, 0, 0, Math.PI * 2); ctx.fill();
    if (!ready(im)) return;
    const drawW = drawH * (im.naturalWidth / im.naturalHeight);
    if (flipX) {
      ctx.save();
      ctx.translate(x, footY - drawH + bob - jumpZ);
      ctx.scale(-1, 1);
      ctx.drawImage(im, -drawW / 2, 0, drawW, drawH);
      ctx.restore();
    } else {
      ctx.drawImage(im, x - drawW / 2, footY - drawH + bob - jumpZ, drawW, drawH);
    }
  }

  function drawAnimSpriteGrounded(staticImg, stripImg, frameIdx, frames, x, footY, drawH, bob = 0, shadowRx = 12, jumpZ = 0, flipX = false, lean = 0) {
    const shScale = clamp(1 - jumpZ / 72, 0.52, 1);
    const shAlpha = clamp(0.28 - jumpZ / 180, 0.12, 0.28);
    ctx.fillStyle = `rgba(18, 36, 48, ${shAlpha})`;
    ctx.beginPath(); ctx.ellipse(x, footY - 1, shadowRx * shScale, shadowRx * 0.34 * shScale, 0, 0, Math.PI * 2); ctx.fill();
    const useStrip = ready(stripImg) && stripImg.naturalWidth >= frames * 16;
    const im = useStrip ? stripImg : staticImg;
    if (!ready(im)) return;
    const srcW = useStrip ? im.naturalWidth / frames : im.naturalWidth;
    const srcH = im.naturalHeight;
    const sx = useStrip ? ((frameIdx % frames + frames) % frames) * srcW : 0;
    const drawW = drawH * (srcW / srcH);
    ctx.save();
    ctx.translate(x, footY + bob - jumpZ);
    if (lean) ctx.rotate(lean);
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(im, sx, 0, srcW, srcH, -drawW / 2, -drawH, drawW, drawH);
    ctx.restore();
  }

  function drawHouse(h, now) {
    const { x, y, w, h: hh } = h;
    ctx.save();
    // Soft grounded Studio Ghibli shadow (cached stamp)
    drawGlowStamp('house_shadow', 'rgba(16, 34, 48, 0.38)', 'rgba(16, 34, 48, 0.16)', x + 2, y + hh / 2 + 5, w * 0.78, 17, 1);

    // Gentle Studio Ghibli chimney smoke wisps drifting up-right
    for (let si = 0; si < 3; si++) {
      const cyc = ((now / 2600) + si * 0.33 + x * 0.01) % 1;
      const sx = x + w * 0.27 + cyc * 14 + Math.sin(cyc * 5 + si) * 3;
      const sy = y - hh / 2 - 28 - cyc * 26;
      const sr = 3.2 + cyc * 5.8;
      ctx.fillStyle = `rgba(255, 252, 240, ${(1 - cyc) * 0.32})`;
      ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    }

    const im = IMG[h.spriteKey];
    if (ready(im)) {
      const drawH = 106;
      const drawW = drawH * (im.naturalWidth / im.naturalHeight);
      ctx.drawImage(im, x - drawW / 2, y + hh / 2 + 9 - drawH, drawW, drawH);
    } else {
      ctx.fillStyle = '#fff3d4'; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.roundRect(x - w / 2, y - hh / 2, w, hh, 7); ctx.fill(); ctx.stroke();
    }

    // Warm cozy lantern/fountain radial beacon cleanly anchored at visible doorway threshold (never on roof!)
    if (!h.healed || !h.chestOpened) {
      const pulse = 0.55 + Math.sin(now / 260) * 0.25;
      const isAqua = !h.healed;
      const bx = h.door.x;
      const by = h.doorSide === 'north' ? (y + hh / 2 + 10) : h.door.y;
      drawGlowStamp(
        isAqua ? 'beacon_aqua' : 'beacon_gold',
        isAqua ? 'rgba(190, 255, 244, 0.92)' : 'rgba(255, 244, 170, 0.92)',
        isAqua ? 'rgba(110, 240, 222, 0.48)' : 'rgba(255, 212, 86, 0.48)',
        bx, by, 18, 18, pulse + 0.15
      );

      ctx.fillStyle = isAqua ? '#c9fff6' : '#fff2a6';
      ctx.strokeStyle = '#242c44'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(bx, by, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(bx, by, 7.5 + Math.sin(now / 260) * 2.2, 0, Math.PI * 2); ctx.stroke();
    }

    // Real 1-Mage House Occupancy Lock Badge ("🔒 OCCUPATA") when a rival bot is inside!
    if (h.occupantId) {
      const ly = y - hh / 2 - 14;
      ctx.fillStyle = '#d9363e';
      ctx.strokeStyle = '#242c44';
      ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.roundRect(x - 36, ly - 9, 72, 18, 9); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fffdf4';
      ctx.font = '900 8.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🔒 OCCUPATA', x, ly + 0.5);
    }
    ctx.restore();
  }

  function drawChest(x, y, opened, now, tier = 'normal') {
    ctx.save();
    ctx.fillStyle = 'rgba(18, 36, 48, 0.30)';
    ctx.beginPath(); ctx.ellipse(x, y + 5.5, tier === 'normal' ? 13 : 16, 5.0, 0, 0, Math.PI * 2); ctx.fill();
    if (!opened) {
      const pulse = 0.5 + Math.sin(now / 230 + x * 0.1) * 0.5;
      const rad = tier === 'mythic' ? 27 : (tier === 'legendary' ? 24 : 18.5);
      const g = ctx.createRadialGradient(x, y - 5, 3, x, y - 5, rad);
      if (tier === 'mythic') {
        g.addColorStop(0, `rgba(255, 236, 178, ${0.58 + pulse * 0.16})`);
        g.addColorStop(0.5, `rgba(196, 126, 255, ${0.38 + pulse * 0.16})`);
        g.addColorStop(1, 'rgba(168, 85, 247, 0)');
      } else if (tier === 'legendary') {
        g.addColorStop(0, `rgba(255, 244, 166, ${0.56 + pulse * 0.16})`);
        g.addColorStop(0.52, `rgba(255, 178, 52, ${0.36 + pulse * 0.14})`);
        g.addColorStop(1, 'rgba(255, 178, 52, 0)');
      } else {
        g.addColorStop(0, `rgba(255, 245, 176, ${0.44 + pulse * 0.14})`);
        g.addColorStop(0.55, `rgba(255, 214, 92, ${0.22 + pulse * 0.1})`);
        g.addColorStop(1, 'rgba(255, 214, 92, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y - 5, rad, 0, Math.PI * 2); ctx.fill();

      // Subtle radiant halo ring for Legendary & Mythic chests
      if (tier !== 'normal') {
        ctx.strokeStyle = tier === 'mythic' ? `rgba(232, 184, 255, ${0.45 + pulse * 0.3})` : `rgba(255, 224, 118, ${0.45 + pulse * 0.3})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(x, y + 3.5, 16 + pulse * 2.5, 5.8 + pulse, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }
    const key = tier === 'mythic' ? 'prop_chest_mythic'
      : tier === 'legendary' ? 'prop_chest_legendary'
      : 'prop_chest_normal';
    const im = IMG[key];
    if (ready(im)) {
      const drawH = tier === 'normal' ? 27 : 32;
      const drawW = drawH * (im.naturalWidth / im.naturalHeight);
      if (opened) {
        ctx.globalAlpha = 0.54;
        setCtxFilter('grayscale(0.55) brightness(0.85)');
      }
      ctx.drawImage(im, x - drawW / 2, y + 6.5 - drawH, drawW, drawH);
    }
    // Rising cel-shaded treasure sparkles above unopened chests
    if (!opened) {
      const count = tier === 'mythic' ? 4 : (tier === 'legendary' ? 3 : 2);
      for (let i = 0; i < count; i++) {
        const cyc = ((now / 1500) + i / count + x * 0.017) % 1;
        const sx = x + Math.sin(cyc * 6 + i * 2.1) * (tier === 'normal' ? 9 : 13);
        const sy = y - 5 - cyc * (tier === 'normal' ? 16 : 23);
        const spCol = tier === 'mythic' ? (i % 2 ? '#ffe994' : '#e6b8ff') : '#fff3a8';
        drawSparkleStar(sx, sy, (tier === 'normal' ? 3.0 : 3.9) * Math.sin(cyc * Math.PI), spCol, Math.sin(cyc * Math.PI));
      }
    }
    ctx.restore();
  }

  function drawWorldBursts(worldSpace, now) {
    for (const wb of game.worldBursts) {
      if (Boolean(wb.worldSpace) !== worldSpace) continue;
      const p = clamp(1 - wb.life / wb.maxLife, 0, 1);
      const fade = clamp((1 - p) * 1.25, 0, 1);
      ctx.save();
      if (wb.kind === 'spell_impact') {
        ctx.globalAlpha = fade;
        const vfxIm = wb.element ? IMG[`vfx_${wb.element}`] : null;
        if (ready(vfxIm)) {
          const sz = 24 + p * 30;
          ctx.save();
          ctx.translate(wb.x, wb.y);
          ctx.rotate(p * 1.4);
          ctx.drawImage(vfxIm, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.strokeStyle = wb.color;
        ctx.lineWidth = 3.0 * (1 - p);
        ctx.beginPath(); ctx.arc(wb.x, wb.y, 7 + p * 26, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = wb.accent;
        ctx.lineWidth = 1.6 * (1 - p);
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.arc(wb.x, wb.y, 12 + p * 18, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        if (p < 0.55) drawSparkleStar(wb.x, wb.y, 14 * (1 - p / 0.55), wb.accent, fade);
        ctx.restore();
        continue;
      }
      if (wb.kind === 'wall_break') {
        ctx.globalAlpha = fade;
        ctx.strokeStyle = wb.color;
        ctx.lineWidth = 3.2 * (1 - p);
        ctx.beginPath(); ctx.arc(wb.x, wb.y, 6 + p * 26, 0, Math.PI * 2); ctx.stroke();
        if (p < 0.45) drawSparkleStar(wb.x, wb.y, 16 * (1 - p / 0.45), wb.accent, fade);
        ctx.restore();
        continue;
      }

      const isMythic = wb.kind === 'chest_mythic';
      const isLeg = wb.kind === 'chest_legendary';
      const isHatch = wb.kind === 'dragon_hatch';
      const pillarH = isMythic ? 150 : (isLeg || isHatch ? 115 : 74);
      const pillarW = isMythic ? 38 : (isLeg || isHatch ? 28 : 20);

      // Vertical ascending pillar of light
      ctx.globalAlpha = fade * (isMythic ? 0.72 : 0.56);
      const pg = ctx.createLinearGradient(wb.x, wb.y + 8, wb.x, wb.y - pillarH);
      pg.addColorStop(0, wb.accent);
      pg.addColorStop(0.42, wb.color);
      pg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = pg;
      const curW = pillarW * (0.45 + Math.sin(p * Math.PI) * 0.7);
      ctx.beginPath();
      ctx.moveTo(wb.x - curW / 2, wb.y + 6);
      ctx.lineTo(wb.x + curW / 2, wb.y + 6);
      ctx.lineTo(wb.x + curW * 0.85, wb.y - pillarH * (0.5 + p * 0.5));
      ctx.lineTo(wb.x - curW * 0.85, wb.y - pillarH * (0.5 + p * 0.5));
      ctx.closePath();
      ctx.fill();

      // Concentric expanding ground shockwave rings
      ctx.globalAlpha = fade;
      const rings = isMythic ? 3 : (isLeg || isHatch ? 2 : 1);
      for (let ri = 0; ri < rings; ri++) {
        const rp = clamp((p - ri * 0.14) / (1 - ri * 0.14), 0, 1);
        if (rp <= 0) continue;
        ctx.strokeStyle = ri % 2 === 0 ? wb.color : wb.accent;
        ctx.lineWidth = (3.4 - ri * 0.7) * (1 - rp);
        ctx.beginPath();
        ctx.ellipse(wb.x, wb.y + 4, 8 + rp * (isMythic ? 54 : 40), 4 + rp * (isMythic ? 22 : 16), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Orbiting rising cel-shaded stars
      const stars = isMythic ? 6 : (isLeg || isHatch ? 5 : 4);
      for (let si = 0; si < stars; si++) {
        const ang = (si / stars) * Math.PI * 2 + p * 3.8 + now * 0.002;
        const rad = 10 + p * (isMythic ? 34 : 24);
        const sx = wb.x + Math.cos(ang) * rad;
        const sy = wb.y - 6 - p * (isMythic ? 48 : 34) + Math.sin(ang) * 6;
        drawSparkleStar(sx, sy, (isMythic ? 5.6 : 4.2) * (1 - p * 0.6), si % 2 ? wb.accent : wb.color, fade);
      }
      ctx.restore();
    }
  }

  function drawDragon(x, y, scale, facingLeft, now, withSaddle = false, isMythic = false, species = null) {
    // 4-frame articulated wing-flap cycle (~9.3 FPS: Upstroke -> Glide -> Power Downstroke -> Recovery)
    const flapFrame = Math.floor(now / 108) % 4;
    const frameHover = [2.6, 0.4, -3.2, -0.8][flapFrame] + Math.sin(now / 260) * 1.6;
    const tilt = Math.sin(now / 240) * 0.035;
    const sp = species || game.islandStyle?.id || 'emerald';
    const dTheme = dragonThemeBySpecies(sp);
    const rawFly = IMG[isMythic ? 'dragon_mythic_fly' : `dragon_${sp}_fly`];
    const flyStrip = ready(rawFly) ? rawFly : (sp === 'aether' ? IMG.dragon_mythic_fly : IMG.dragon_emerald_fly);
    const speciesImg = IMG[`dragon_${sp}`];
    const fallbackIm = isMythic
      ? IMG.dragon_mythic
      : (ready(speciesImg) ? speciesImg : (sp === 'aether' ? IMG.dragon_mythic : IMG.dragon_mount));
    const useStrip = ready(flyStrip) && flyStrip.naturalWidth >= 128;

    ctx.save();
    ctx.translate(x, y + frameHover);
    if (isMythic) {
      const aura = 0.34 + Math.sin(now / 140) * 0.12;
      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 44 * scale);
      grad.addColorStop(0, `rgba(255, 232, 138, ${aura})`);
      grad.addColorStop(0.55, `rgba(196, 132, 255, ${aura * 0.7})`);
      grad.addColorStop(1, 'rgba(196, 132, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, 0, 44 * scale, 0, Math.PI * 2); ctx.fill();
    } else if (withSaddle) {
      const aura = 0.18 + Math.sin(now / 200) * 0.06;
      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 34 * scale);
      grad.addColorStop(0, `rgba(${dTheme.glow}, ${aura})`);
      grad.addColorStop(1, `rgba(${dTheme.glow}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, 0, 34 * scale, 0, Math.PI * 2); ctx.fill();
    }

    // Subtle crisp anime air-gust arc right on Power Downstroke (Frame 2)!
    if (flapFrame === 2) {
      ctx.save();
      ctx.strokeStyle = isMythic ? 'rgba(255, 240, 176, 0.52)' : `rgba(${dTheme.glow}, 0.42)`;
      ctx.lineWidth = 2.0 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 14 * scale, 18 * scale, 0.25, Math.PI - 0.25);
      ctx.stroke();
      ctx.restore();
    }

    ctx.scale(facingLeft ? -scale : scale, scale);
    ctx.rotate(tilt);

    if (useStrip) {
      const srcW = flyStrip.naturalWidth / 4;
      const srcH = flyStrip.naturalHeight;
      const drawH = isMythic ? 72 : 62;
      const drawW = drawH * (srcW / srcH);
      ctx.drawImage(flyStrip, flapFrame * srcW, 0, srcW, srcH, -drawW / 2, -drawH / 2, drawW, drawH);
    } else if (ready(fallbackIm)) {
      const drawH = isMythic ? 68 : 58;
      const drawW = drawH * (fallbackIm.naturalWidth / fallbackIm.naturalHeight);
      ctx.drawImage(fallbackIm, -drawW / 2, -drawH / 2, drawW, drawH);
    }
    ctx.restore();
  }

  function drawInteriorScene(now) {
    if (!game.interior) return;
    const { house, player } = game.interior;

    // Warm timber cabin backdrop with cozy depth gradient
    const bgGrad = ctx.createRadialGradient(VIEW_W / 2, VIEW_H * 0.45, 40, VIEW_W / 2, VIEW_H * 0.45, VIEW_H * 0.65);
    bgGrad.addColorStop(0, '#223b56');
    bgGrad.addColorStop(1, '#122133');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Outer wooden wall shell with warm timber trim
    ctx.fillStyle = '#2e4661';
    ctx.strokeStyle = '#142030'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(18, 108, VIEW_W - 36, VIEW_H - 252, 22); ctx.fill(); ctx.stroke();

    // Warm plank floor
    const floor = ctx.createLinearGradient(0, 120, VIEW_W, VIEW_H - 140);
    floor.addColorStop(0, '#f3e1b8');
    floor.addColorStop(0.55, '#e2c48c');
    floor.addColorStop(1, '#caa26d');
    ctx.fillStyle = floor; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(28, 120, VIEW_W - 56, VIEW_H - 274, 16); ctx.fill(); ctx.stroke();

    // Floor plank lines + staggered timber joints + warm wall drop shadow
    ctx.save();
    ctx.beginPath(); ctx.roundRect(28, 120, VIEW_W - 56, VIEW_H - 274, 16); ctx.clip();
    ctx.strokeStyle = 'rgba(116, 82, 48, 0.16)'; ctx.lineWidth = 1.2;
    let rowIdx = 0;
    for (let y = 166; y < VIEW_H - 154; y += 26) {
      ctx.beginPath(); ctx.moveTo(28, y); ctx.lineTo(VIEW_W - 28, y); ctx.stroke();
      const offset = (rowIdx % 2) * 34;
      for (let px = 72 + offset; px < VIEW_W - 44; px += 76) {
        ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px, y + 26); ctx.stroke();
      }
      rowIdx++;
    }
    // Soft shadow cast below upper wall
    const wallShadow = ctx.createLinearGradient(0, 166, 0, 194);
    wallShadow.addColorStop(0, 'rgba(36, 44, 68, 0.22)');
    wallShadow.addColorStop(1, 'rgba(36, 44, 68, 0)');
    ctx.fillStyle = wallShadow;
    ctx.fillRect(28, 166, VIEW_W - 56, 28);

    // Warm golden ambient glow in center of refuge
    const hearthGlow = ctx.createRadialGradient(VIEW_W / 2, 318, 16, VIEW_W / 2, 318, 175);
    hearthGlow.addColorStop(0, 'rgba(255, 245, 200, 0.24)');
    hearthGlow.addColorStop(1, 'rgba(255, 245, 200, 0)');
    ctx.fillStyle = hearthGlow;
    ctx.fillRect(28, 120, VIEW_W - 56, VIEW_H - 274);
    ctx.restore();

    // Upper interior cream wall + wooden wainscoting + sunlit windows
    const wallGrad = ctx.createLinearGradient(0, 120, 0, 166);
    wallGrad.addColorStop(0, '#fcf3db');
    wallGrad.addColorStop(1, '#eddcb6');
    ctx.fillStyle = wallGrad; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.roundRect(28, 120, VIEW_W - 56, 46, 12); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#cfa36e';
    ctx.fillRect(30, 158, VIEW_W - 60, 7);
    ctx.strokeStyle = '#242c44'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(29, 158); ctx.lineTo(VIEW_W - 29, 158); ctx.stroke();

    for (const wx of [64, VIEW_W - 114]) {
      const skyG = ctx.createLinearGradient(wx, 129, wx, 154);
      skyG.addColorStop(0, '#7edcff');
      skyG.addColorStop(0.65, '#c4f4ff');
      skyG.addColorStop(1, '#fff6c8');
      ctx.fillStyle = skyG; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(wx, 129, 50, 24, 6); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#fffdf4'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(wx + 25, 131); ctx.lineTo(wx + 25, 151);
      ctx.moveTo(wx + 2, 141); ctx.lineTo(wx + 48, 141);
      ctx.stroke();
      // Wooden window sill
      ctx.fillStyle = '#d9b17b'; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.roundRect(wx - 4, 151, 58, 6, 3); ctx.fill(); ctx.stroke();
    }

    // Woven central rug with drop shadow, side fringes & center rune diamond
    ctx.save();
    ctx.fillStyle = 'rgba(36, 44, 68, 0.18)';
    ctx.beginPath(); ctx.roundRect(84, 276, VIEW_W - 164, 138, 18); ctx.fill();
    // Side woven fringes
    ctx.strokeStyle = '#f5e7c4'; ctx.lineWidth = 2.4;
    for (let fy = 286; fy <= 396; fy += 10) {
      ctx.beginPath();
      ctx.moveTo(75, fy); ctx.lineTo(83, fy);
      ctx.moveTo(VIEW_W - 83, fy); ctx.lineTo(VIEW_W - 75, fy);
      ctx.stroke();
    }
    ctx.fillStyle = house.roof; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(82, 272, VIEW_W - 164, 138, 18); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = house.trim; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(92, 282, VIEW_W - 184, 118, 12); ctx.stroke();
    // Center diamond crest on rug
    ctx.strokeStyle = house.trim; ctx.lineWidth = 2; ctx.globalAlpha = 0.78;
    const rcx = VIEW_W / 2, rcy = 341;
    ctx.beginPath();
    ctx.moveTo(rcx, rcy - 22); ctx.lineTo(rcx + 26, rcy); ctx.lineTo(rcx, rcy + 22); ctx.lineTo(rcx - 26, rcy);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.arc(rcx, rcy, 5, 0, Math.PI * 2); ctx.fillStyle = house.trim; ctx.fill();
    ctx.restore();

    // Exit Mat at south
    ctx.fillStyle = '#e5be6a'; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(ROOM.exit.x - 34, ROOM.exit.y - 10, 68, 24, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#242c44'; ctx.font = '900 9px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('USCITA ▼', ROOM.exit.x, ROOM.exit.y + 5);

    // Treasure Chest inside the Village Refuge (Normal, Legendary, or Mythic!)
    const cTier = house.chestTier || 'normal';
    drawChest(ROOM.chest.x, ROOM.chest.y, house.chestOpened, now, cTier);
    const labelW = cTier === 'normal' ? 60 : 88;
    ctx.fillStyle = cTier === 'mythic' ? '#4c1d95' : (cTier === 'legendary' ? '#8c2230' : '#242c44');
    ctx.beginPath(); ctx.roundRect(ROOM.chest.x - labelW / 2, ROOM.chest.y - 36, labelW, 17, 6); ctx.fill();
    ctx.fillStyle = house.chestOpened ? '#b7c7c4' : (cTier === 'mythic' ? '#f0d6ff' : '#ffe58f');
    ctx.font = '900 8px system-ui, sans-serif'; ctx.textAlign = 'center';
    const cText = house.chestOpened ? 'APERTO' : (cTier === 'mythic' ? '🌟 MITICO' : (cTier === 'legendary' ? '👑 LEGGENDARIO' : 'BAULE'));
    ctx.fillText(cText, ROOM.chest.x, ROOM.chest.y - 25);

    // Fontana di Vigore (left — HD-2D carved stone basin + radial healing aqua aura & sparkles!)
    const fx = ROOM.fountain.x, fy = ROOM.fountain.y;
    ctx.fillStyle = 'rgba(18, 42, 54, 0.26)';
    ctx.beginPath(); ctx.ellipse(fx, fy + 10, 38, 15, 0, 0, Math.PI * 2); ctx.fill();
    if (!house.healed) {
      const fg = 0.28 + Math.sin(now / 240) * 0.1;
      const radF = ctx.createRadialGradient(fx, fy - 4, 4, fx, fy - 4, 48);
      radF.addColorStop(0, `rgba(170, 255, 245, ${fg + 0.14})`);
      radF.addColorStop(0.55, `rgba(104, 242, 226, ${fg})`);
      radF.addColorStop(1, 'rgba(104, 242, 226, 0)');
      ctx.fillStyle = radF;
      ctx.beginPath(); ctx.arc(fx, fy - 4, 48, 0, Math.PI * 2); ctx.fill();
    }
    const fImg = IMG.prop_prop_fountain;
    if (ready(fImg)) {
      ctx.save();
      if (house.healed) setCtxFilter('grayscale(0.75) brightness(0.85)');
      const fh = 60, fw = fh * (fImg.naturalWidth / fImg.naturalHeight);
      ctx.drawImage(fImg, fx - fw / 2, fy + 18 - fh, fw, fh);
      ctx.restore();
    }
    if (!house.healed) {
      for (let ri = 0; ri < 2; ri++) {
        const rp = ((now / 1200) + ri * 0.5) % 1;
        ctx.strokeStyle = `rgba(235, 255, 252, ${(1 - rp) * 0.72})`; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.ellipse(fx, fy - 8, 6 + rp * 14, 2.4 + rp * 4.5, 0, 0, Math.PI * 2); ctx.stroke();
      }
      for (let si = 0; si < 3; si++) {
        const cyc = ((now / 1600) + si * 0.33) % 1;
        drawSparkleStar(fx + Math.sin(cyc * 5 + si * 2) * 14, fy - 12 - cyc * 26, 3.6 * Math.sin(cyc * Math.PI), '#c4fff6', Math.sin(cyc * Math.PI));
      }
    }
    ctx.fillStyle = '#242c44'; ctx.beginPath(); ctx.roundRect(fx - 42, fy - 52, 84, 18, 6); ctx.fill();
    ctx.fillStyle = house.healed ? '#b7c7c4' : '#9fffe8';
    ctx.font = '800 8.5px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(house.healed ? 'USATA' : 'FONTANA +35', fx, fy - 40);

    // NPC Luma (right — rendered with crisp HD-2D sprite!)
    const lx = ROOM.luma.x, ly = ROOM.luma.y;
    drawSpriteGrounded(IMG.rival_ow_rovo, lx, ly + 18, 48, Math.sin(now / 380) * 1.4, 14);
    ctx.fillStyle = '#242c44'; ctx.beginPath(); ctx.roundRect(lx - 28, ly - 46, 56, 18, 6); ctx.fill();
    ctx.fillStyle = '#ffe58f'; ctx.font = '900 9px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('LUMA', lx, ly - 34);

    // Player inside room (4-frame directional walk animation with full custom cloak preservation!)
    const inHero = getHeroSpriteSet(game.player.skin, player.direction, false);
    const inMoving = (keyInput.up || keyInput.down || keyInput.left || keyInput.right || (joyInput.active && Math.hypot(joyInput.vx, joyInput.vy) > 0.12)) && (player.jumpZ || 0) <= 0;
    const inFrame = inMoving ? Math.floor(player.bob * 0.65) % 4 : 1;
    drawAnimSpriteGrounded(inHero.staticImg, inHero.walkImg, inFrame, 4, player.x, player.y, 48 * game.player.heightFactor, inMoving ? Math.sin(player.bob) * 0.9 : 0, 14, player.jumpZ || 0);

    // Oblique warm golden Studio Ghibli sunbeams slanting from both windows + sunlit indoor dust motes!
    ctx.save();
    ctx.beginPath(); ctx.roundRect(28, 120, VIEW_W - 56, VIEW_H - 274, 16); ctx.clip();
    for (let wi = 0; wi < 2; wi++) {
      const wx = wi === 0 ? 64 : VIEW_W - 114;
      const beam = ctx.createLinearGradient(wx + 24, 152, wx + 86, 330);
      beam.addColorStop(0, 'rgba(255, 248, 198, 0.25)');
      beam.addColorStop(0.6, 'rgba(255, 244, 178, 0.10)');
      beam.addColorStop(1, 'rgba(255, 244, 178, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(wx + 2, 154);
      ctx.lineTo(wx + 48, 154);
      ctx.lineTo(wx + 106, 336);
      ctx.lineTo(wx + 32, 336);
      ctx.closePath();
      ctx.fill();

      // Slowly floating golden dust specks inside each sunbeam
      for (let di = 0; di < 4; di++) {
        const cyc = ((now / 4200) + di * 0.25 + wi * 0.4) % 1;
        const dx = wx + 18 + cyc * 46 + Math.sin(now / 900 + di * 2.1 + wi) * 6;
        const dy = 166 + cyc * 138;
        ctx.fillStyle = `rgba(255, 250, 212, ${Math.sin(cyc * Math.PI) * 0.65})`;
        ctx.beginPath(); ctx.arc(dx, dy, 1.4 + (di % 2) * 0.6, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    drawWorldBursts(false, now);
    for (const pt of game.particles) {
      if (pt.worldSpace) continue;
      ctx.save(); ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    if (game.waterFx && now < game.waterFx.until) {
      const pr = (now - game.waterFx.startedAt) / (game.waterFx.until - game.waterFx.startedAt);
      ctx.save(); ctx.globalAlpha = clamp(1 - pr, 0, 1);
      ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#242c44'; ctx.strokeText(`+${game.waterFx.recovered} HP`, fx, fy - 24 - pr * 22);
      ctx.fillStyle = '#8ef5a8'; ctx.fillText(`+${game.waterFx.recovered} HP`, fx, fy - 24 - pr * 22);
      ctx.restore();
    }
  }

  function drawMaterialNode(node, now) {
    const bob = Math.sin(now / 300 + node.phase) * 2.2;
    const x = node.x, y = node.y + bob;
    const mat = MATERIALS[node.kind];
    ctx.save();
    // Soft grounded shadow (compact 17px HD-2D collectible proportion)
    ctx.fillStyle = 'rgba(18, 36, 48, 0.28)';
    ctx.beginPath(); ctx.ellipse(node.x, node.y + 3.5, 10, 3.6, 0, 0, Math.PI * 2); ctx.fill();

    // Multi-stop radial collectible aura (cached glow stamp)
    drawGlowStamp(`mat_${node.kind}`, `${mat.top}78`, `${mat.top}2e`, x, y - 4, 14, 14, 1);

    ctx.translate(x, y);
    ctx.scale(0.86, 0.86);
    ctx.translate(-x, -y);
    ctx.strokeStyle = '#242c44';
    ctx.lineWidth = 2.0;
    if (node.kind === 'wood') {
      // Cel-shaded timber logs with bark highlight & concentric end-grain rings
      for (const [ox, oy] of [[-4.5, -2], [4.5, -2], [0, -7.5]]) {
        const lg = ctx.createLinearGradient(x + ox, y + oy - 4, x + ox, y + oy + 4);
        lg.addColorStop(0, '#d9995a');
        lg.addColorStop(0.55, mat.fill);
        lg.addColorStop(1, mat.dark);
        ctx.fillStyle = lg;
        ctx.beginPath(); ctx.roundRect(x + ox - 6.5, y + oy - 3.2, 13, 6.4, 3); ctx.fill(); ctx.stroke();
        // End-grain ring
        ctx.fillStyle = '#f5d7a3';
        ctx.beginPath(); ctx.arc(x + ox + 4.2, y + oy, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = mat.dark;
        ctx.beginPath(); ctx.arc(x + ox + 4.2, y + oy, 0.9, 0, Math.PI * 2); ctx.fill();
      }
    } else if (node.kind === 'concrete') {
      // Beveled cel-shaded masonry blocks with crisp top bevel & mortar joint
      ctx.fillStyle = mat.fill;
      ctx.beginPath(); ctx.roundRect(x - 10, y - 5, 20, 7.5, 2.2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e7edf0';
      ctx.fillRect(x - 8.5, y - 3.8, 17, 2);
      ctx.fillStyle = mat.top;
      ctx.beginPath(); ctx.roundRect(x - 7.5, y - 11.5, 15, 7, 2.2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f4f8fa';
      ctx.fillRect(x - 6, y - 10.3, 12, 2);
      ctx.strokeStyle = mat.dark; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(x, y - 4.5); ctx.lineTo(x, y + 2); ctx.stroke();
    } else {
      // Gleaming cel-shaded steel ingot with metallic diagonal sheen & rivets
      const ig = ctx.createLinearGradient(x - 9, y - 10, x + 9, y + 2);
      ig.addColorStop(0, '#b5dcff');
      ig.addColorStop(0.45, mat.fill);
      ig.addColorStop(1, mat.dark);
      ctx.fillStyle = ig;
      ctx.beginPath();
      ctx.moveTo(x - 10, y + 1.5); ctx.lineTo(x - 6.5, y - 9.5); ctx.lineTo(x + 6.5, y - 9.5); ctx.lineTo(x + 10, y + 1.5);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Top polished facet
      ctx.fillStyle = '#dcf0ff';
      ctx.beginPath();
      ctx.moveTo(x - 5.5, y - 7.8); ctx.lineTo(x + 5.5, y - 7.8); ctx.lineTo(x + 3.8, y - 4.4); ctx.lineTo(x - 4.2, y - 4.4);
      ctx.closePath(); ctx.fill();
      // Diagonal metallic glint
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x - 4, y - 8); ctx.lineTo(x - 0.5, y - 1.5); ctx.stroke();
    }
    // Subtle orbiting gleam sparkle
    const gleam = Math.max(0, Math.sin(now / 420 + node.phase * 2));
    if (gleam > 0.35) {
      drawSparkleStar(x + 6, y - 11, 3.2 * gleam, '#fffdf4', gleam);
    }
    ctx.restore();
  }

  function drawStructure(wall, now) {
    const shakeX = wall.hitShake > 0 ? Math.sin(now * 0.09) * wall.hitShake * 2.8 : 0;
    const x = wall.tx * TILE + shakeX;
    const y = wall.ty * TILE;
    const ratio = wall.hp / wall.maxHp;

    ctx.save();
    // Ground drop shadow
    ctx.fillStyle = 'rgba(18, 36, 48, 0.30)';
    ctx.beginPath(); ctx.ellipse(x + TILE / 2, y + TILE - 1, TILE * 0.56, 6, 0, 0, Math.PI * 2); ctx.fill();

    // HD-2D wall block sprite (Wood / Concrete / Iron)
    const wImg = IMG[`prop_wall_${wall.kind}`];
    if (ready(wImg)) {
      ctx.save();
      if (wall.flash > 0) setCtxFilter('brightness(2.1)');
      const drawH = TILE + 9;
      const drawW = drawH * (wImg.naturalWidth / wImg.naturalHeight);
      ctx.drawImage(wImg, x + TILE / 2 - drawW / 2, y + TILE + 2 - drawH, drawW, drawH);
      ctx.restore();
    } else {
      const mat = MATERIALS[wall.kind];
      ctx.fillStyle = wall.flash > 0 ? '#ffffff' : mat.fill;
      ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(x + 1, y - 3, TILE - 2, TILE + 2, 5); ctx.fill(); ctx.stroke();
    }

    // Progressive fracture cracks as wall gets rammed!
    if (ratio < 0.75) {
      ctx.strokeStyle = '#1f2538'; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x + 7, y - 1); ctx.lineTo(x + 11, y + 5); ctx.lineTo(x + 9, y + 12);
      if (ratio <= 0.42) {
        ctx.moveTo(x + 17, y + 1); ctx.lineTo(x + 13, y + 7); ctx.lineTo(x + 16, y + 14);
        ctx.moveTo(x + 11, y + 5); ctx.lineTo(x + 18, y + 7);
      }
      ctx.stroke();
    }

    // Mini durability bar when damaged
    if (wall.hp < wall.maxHp) {
      ctx.fillStyle = '#242c44';
      ctx.fillRect(x + 2, y - 11, TILE - 4, 4);
      ctx.fillStyle = ratio > 0.5 ? '#7ef09b' : (ratio > 0.25 ? '#ffe066' : '#ff6b57');
      ctx.fillRect(x + 3, y - 10, Math.max(2, (TILE - 6) * ratio), 2);
    }
    ctx.restore();
  }

  function drawBuildPreview(now) {
    const pl = game.player;
    if (game.state !== 'world' || !pl || pl.hidden || pl.swimming) return;
    const mats = pl.materials;
    if (!mats || (mats[game.selectedMaterial] || 0) <= 0) return;
    const target = getBuildTargetTile();
    if (!target) return;
    const ok = canPlaceStructure(target.tx, target.ty);
    const x = target.tx * TILE, y = target.ty * TILE;
    ctx.save();
    ctx.fillStyle = ok ? 'rgba(255, 240, 148, 0.22)' : 'rgba(235, 86, 72, 0.22)';
    ctx.strokeStyle = ok ? 'rgba(255, 240, 148, 0.85)' : 'rgba(255, 118, 102, 0.78)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.lineDashOffset = -(now / 60);
    ctx.beginPath(); ctx.roundRect(x + 2, y + 2, TILE - 4, TILE - 4, 4); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // ---- RENDERING: ORGANIC NON-SQUARE TERRAIN OFFSCREEN COMPOSITOR ----
  function scalePattern(pat, scale) {
    if (pat && typeof pat.setTransform === 'function' && typeof DOMMatrix === 'function') {
      pat.setTransform(new DOMMatrix().scale(scale, scale));
    }
    return pat;
  }

  function buildTerrainCanvas() {
    const style = game.islandStyle || ISLAND_STYLES[0];
    const themeMeadow = IMG[`meadow_${style.id}`];
    const fallbackMeadow = style.id === 'aether' && ready(IMG.meadow_moonfjord) ? IMG.meadow_moonfjord : IMG.meadow_seamless;
    const meadowImg = ready(themeMeadow) ? themeMeadow : (themeMeadow && !themeMeadow.complete && style.id !== 'aether' ? null : fallbackMeadow);
    if (!ready(meadowImg) || !ready(IMG.sand_seamless) || !ready(IMG.water_shallow_seamless)) return null;
    const tc = document.createElement('canvas');
    tc.width = WORLD_W;
    tc.height = WORLD_H;
    const tctx = tc.getContext('2d');

    const tmp = document.createElement('canvas');
    tmp.width = WORLD_W;
    tmp.height = WORLD_H;
    const lctx = tmp.getContext('2d');

    // Tiny grid canvas used to generate buttery-smooth organic contours (zero tile squares, zero scalloped bumps!)
    const gridC = document.createElement('canvas');
    gridC.width = COLS;
    gridC.height = ROWS;
    const gctx = gridC.getContext('2d');

    // ONE shared mask canvas at 1/4 resolution (768×576 ≈ 1.7 MB instead of 4× 28 MB full-res masks).
    // Each mask is consumed by stampContour() before the next makeSmoothContour() call, so reuse is safe.
    const MASK_W = Math.round(WORLD_W / 4);
    const MASK_H = Math.round(WORLD_H / 4);
    const maskC = document.createElement('canvas');
    maskC.width = MASK_W;
    maskC.height = MASK_H;
    const mctx = maskC.getContext('2d', { willReadFrequently: true });

    const makeSmoothContour = (predicate, lowThr = 104, highThr = 132) => {
      gctx.clearRect(0, 0, COLS, ROWS);
      gctx.fillStyle = '#fff';
      for (let ty = 0; ty < ROWS; ty++) {
        for (let tx = 0; tx < COLS; tx++) {
          if (predicate(game.map[ty][tx], tx, ty)) gctx.fillRect(tx, ty, 1, 1);
        }
      }
      mctx.clearRect(0, 0, MASK_W, MASK_H);
      mctx.imageSmoothingEnabled = true;
      mctx.imageSmoothingQuality = 'high';
      mctx.drawImage(gridC, 0, 0, MASK_W, MASK_H);
      const id = mctx.getImageData(0, 0, MASK_W, MASK_H);
      const d = id.data;
      const span = Math.max(1, highThr - lowThr);
      for (let i = 3; i < d.length; i += 4) {
        const a = d[i];
        if (a <= lowThr) d[i] = 0;
        else if (a >= highThr) d[i] = 255;
        else d[i] = Math.round(((a - lowThr) / span) * 255);
      }
      mctx.putImageData(id, 0, 0);
      return maskC;
    };

    const stampContour = (maskCanvas, fillStyle, tint = null, alpha = 1, offsetY = 0) => {
      lctx.save();
      lctx.globalCompositeOperation = 'source-over';
      lctx.clearRect(0, 0, WORLD_W, WORLD_H);
      lctx.imageSmoothingEnabled = true;
      lctx.imageSmoothingQuality = 'high';
      lctx.drawImage(maskCanvas, 0, offsetY, WORLD_W, WORLD_H);
      lctx.globalCompositeOperation = 'source-in';
      lctx.fillStyle = fillStyle;
      lctx.fillRect(0, 0, WORLD_W, WORLD_H);
      if (tint) {
        lctx.globalCompositeOperation = 'source-atop';
        lctx.fillStyle = tint;
        lctx.fillRect(0, 0, WORLD_W, WORLD_H);
      }
      lctx.restore();
      tctx.save();
      tctx.globalAlpha = alpha;
      tctx.drawImage(tmp, 0, 0);
      tctx.restore();
    };

    const isLand = (c) => Boolean(c && c.kind !== 'water' && c.kind !== 'bridge');
    const isGrassLike = (c) => Boolean(c && (c.kind === 'grass' || c.kind === 'road' || c.kind === 'plaza'));
    const isRoadLike = (c) => Boolean(c && (c.kind === 'road' || c.kind === 'plaza'));

    // PASS A: Translucent Feathered Shallow Coastal Lagoon (lets live animated ocean caustics shine through!)
    const shallowMask = makeSmoothContour((c) => Boolean(c && (c.shallow || isLand(c))), 32, 168);
    const shallowPat = scalePattern(lctx.createPattern(IMG.water_shallow_seamless, 'repeat'), 0.44);
    stampContour(shallowMask, shallowPat, null, 0.46, 0);

    // PASS B: Smooth Organic Curved Sandy Beaches (scaled down 0.42x for crisp grain + wet-sand shoreline rim!)
    const landMask = makeSmoothContour((c) => isLand(c), 94, 122);
    stampContour(landMask, 'rgba(68, 52, 28, 0.25)', null, 1, 2.5);
    const sandPat = scalePattern(lctx.createPattern(IMG.sand_seamless, 'repeat'), 0.42);
    stampContour(landMask, sandPat, null, 1, 0);

    // PASS C: Smooth Organic Hand-Painted Island Meadow (scaled 0.38x for razor-sharp Studio Ghibli grass blades!)
    const grassMask = makeSmoothContour((c) => isGrassLike(c), 112, 140);
    stampContour(grassMask, 'rgba(34, 72, 42, 0.24)', null, 1, 2.5);
    const meadowPat = scalePattern(lctx.createPattern(meadowImg, 'repeat'), 0.38);
    stampContour(grassMask, meadowPat, style.grassTint, 1, 0);

    // PASS D: Soft Organic Curved Dirt Roads & Cohesive Carved Stone Sanctuary Plaza
    const roadMask = makeSmoothContour((c) => isRoadLike(c), 114, 138);
    stampContour(roadMask, 'rgba(110, 82, 46, 0.28)', null, 1, 1.6);
    const roadTex = ready(IMG.tile_road_dirt) ? scalePattern(lctx.createPattern(IMG.tile_road_dirt, 'repeat'), 0.82) : '#d2b47c';
    stampContour(roadMask, roadTex, 'rgba(244, 224, 174, 0.14)', 0.96, 0);

    // Central Rune Sanctuary Medallion (cohesive circular carved limestone sanctuary — zero 24x24 grid seams!)
    const plazaPalettes = {
      emerald:   { center: '#e5efe4', mid: '#c3d7c9', edge: '#97b2a4', rune: '#5eead4', ink: 'rgba(36, 44, 68, 0.30)' },
      sakura:    { center: '#f5ecee', mid: '#dccbd1', edge: '#b59fa9', rune: '#ff9ec7', ink: 'rgba(54, 38, 56, 0.28)' },
      amber:     { center: '#f5ebd2', mid: '#dbca9d', edge: '#b59d6d', rune: '#ffd166', ink: 'rgba(58, 42, 26, 0.30)' },
      moonfjord: { center: '#dcecf0', mid: '#b0cbd6', edge: '#819faf', rune: '#80f5ff', ink: 'rgba(24, 42, 64, 0.34)' }
    };
    const ppal = plazaPalettes[style.id] || plazaPalettes.emerald;
    const pR = TILE * 2.94;
    tctx.save();
    // 1. Soft feathered meadow-contact grounding halo
    const outerHalo = tctx.createRadialGradient(CENTER.x, CENTER.y, pR * 0.88, CENTER.x, CENTER.y, pR * 1.18);
    outerHalo.addColorStop(0, 'rgba(30, 56, 48, 0.30)');
    outerHalo.addColorStop(0.55, 'rgba(30, 56, 48, 0.12)');
    outerHalo.addColorStop(1, 'rgba(30, 56, 48, 0)');
    tctx.fillStyle = outerHalo;
    tctx.beginPath(); tctx.arc(CENTER.x, CENTER.y, pR * 1.18, 0, Math.PI * 2); tctx.fill();

    // 2. Main sunlit carved limestone medallion disc
    const slabGrad = tctx.createRadialGradient(CENTER.x - pR * 0.22, CENTER.y - pR * 0.22, 6, CENTER.x, CENTER.y, pR);
    slabGrad.addColorStop(0, ppal.center);
    slabGrad.addColorStop(0.68, ppal.mid);
    slabGrad.addColorStop(1, ppal.edge);
    tctx.fillStyle = slabGrad;
    tctx.beginPath(); tctx.arc(CENTER.x, CENTER.y, pR, 0, Math.PI * 2); tctx.fill();

    // 3. Concentric stepped carved stone rings & radial flagstone joints (no rectangular tiling!)
    const ringOuter = pR * 0.90;
    const ringMid = pR * 0.66;
    const ringInner = pR * 0.38;
    tctx.strokeStyle = ppal.ink;
    tctx.lineWidth = 1.4;
    for (const rr of [ringOuter, ringMid, ringInner]) {
      tctx.beginPath(); tctx.arc(CENTER.x, CENTER.y, rr, 0, Math.PI * 2); tctx.stroke();
    }
    tctx.strokeStyle = 'rgba(255, 252, 238, 0.52)';
    tctx.lineWidth = 1.1;
    for (const rr of [ringOuter - 1.5, ringMid - 1.5, ringInner - 1.4]) {
      tctx.beginPath(); tctx.arc(CENTER.x, CENTER.y, rr, Math.PI * 0.95, Math.PI * 1.95); tctx.stroke();
    }
    tctx.strokeStyle = ppal.ink;
    tctx.lineWidth = 1.1;
    for (let i = 0; i < 16; i++) {
      const ang = (i * Math.PI) / 8;
      tctx.beginPath();
      tctx.moveTo(CENTER.x + Math.cos(ang) * ringMid, CENTER.y + Math.sin(ang) * ringMid);
      tctx.lineTo(CENTER.x + Math.cos(ang) * ringOuter, CENTER.y + Math.sin(ang) * ringOuter);
      tctx.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      tctx.beginPath();
      tctx.moveTo(CENTER.x + Math.cos(ang) * ringInner, CENTER.y + Math.sin(ang) * ringInner);
      tctx.lineTo(CENTER.x + Math.cos(ang) * ringMid, CENTER.y + Math.sin(ang) * ringMid);
      tctx.stroke();
    }

    // 4. Engraved glowing runic diamonds around the sanctuary compass band
    const runeBand = (ringOuter + ringMid) * 0.5;
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const rx = CENTER.x + Math.cos(ang) * runeBand;
      const ry = CENTER.y + Math.sin(ang) * runeBand;
      tctx.save();
      tctx.translate(rx, ry);
      tctx.rotate(ang);
      tctx.fillStyle = ppal.rune;
      tctx.globalAlpha = 0.62;
      tctx.beginPath();
      tctx.moveTo(4.2, 0); tctx.lineTo(0, 2.7); tctx.lineTo(-4.2, 0); tctx.lineTo(0, -2.7);
      tctx.closePath(); tctx.fill();
      tctx.strokeStyle = ppal.ink;
      tctx.globalAlpha = 0.55;
      tctx.lineWidth = 0.9;
      tctx.stroke();
      tctx.restore();
    }

    // 5. Crisp warm-cream & cel-ink outer stone curb rim
    tctx.strokeStyle = 'rgba(255, 250, 226, 0.58)';
    tctx.lineWidth = 2.2;
    tctx.beginPath(); tctx.arc(CENTER.x, CENTER.y, pR - 1.4, 0, Math.PI * 2); tctx.stroke();
    tctx.strokeStyle = ppal.ink;
    tctx.lineWidth = 1.6;
    tctx.beginPath(); tctx.arc(CENTER.x, CENTER.y, pR, 0, Math.PI * 2); tctx.stroke();
    tctx.restore();

    // PASS E: Seamless Cel-Shaded Studio Ghibli Wooden Bridges & Mossy Stepping Stones (ZERO opaque water tile borders!)
    const isBridgeAt = (x, y) => game.map[y]?.[x]?.kind === 'bridge';
    for (let ty = 1; ty < ROWS - 1; ty++) {
      for (let tx = 1; tx < COLS - 1; tx++) {
        const cell = game.map[ty][tx];
        if (cell.kind !== 'bridge') continue;
        const px = tx * TILE, py = ty * TILE;
        const bL = isBridgeAt(tx - 1, ty);
        const bR = isBridgeAt(tx + 1, ty);
        const bU = isBridgeAt(tx, ty - 1);
        const bD = isBridgeAt(tx, ty + 1);

        if (cell.tileKey === 'tile_stepping_stones') {
          // Organic cel-shaded mossy stepping stones right over crystal water!
          const stones = [
            { x: px + 8,  y: py + 8,  rx: 6.8, ry: 5.2, rot: -0.25 },
            { x: px + 17, y: py + 14, rx: 6.4, ry: 5.0, rot: 0.22 },
            { x: px + 9,  y: py + 19, rx: 5.0, ry: 3.8, rot: 0.12 }
          ];
          for (const st of stones) {
            tctx.save();
            tctx.translate(st.x, st.y);
            tctx.rotate(st.rot);
            tctx.fillStyle = 'rgba(14, 54, 72, 0.34)';
            tctx.beginPath(); tctx.ellipse(0.8, 2.2, st.rx + 1, st.ry + 0.8, 0, 0, Math.PI * 2); tctx.fill();
            const sg = tctx.createLinearGradient(0, -st.ry, 0, st.ry);
            sg.addColorStop(0, '#dedbd0');
            sg.addColorStop(0.7, '#b5b1a4');
            sg.addColorStop(1, '#8c897d');
            tctx.fillStyle = sg;
            tctx.strokeStyle = '#242c44'; tctx.lineWidth = 1.6;
            tctx.beginPath(); tctx.ellipse(0, 0, st.rx, st.ry, 0, 0, Math.PI * 2); tctx.fill(); tctx.stroke();
            // Tiny sunlit moss cap
            tctx.fillStyle = '#73b862';
            tctx.beginPath(); tctx.ellipse(-st.rx * 0.25, -st.ry * 0.28, st.rx * 0.42, st.ry * 0.28, -0.2, 0, Math.PI * 2); tctx.fill();
            tctx.restore();
          }
          continue;
        }

        // Unified cel-shaded Oak Wooden Bridge (strictly aligned with tile_bridge_h / tile_bridge_v + anchored stone piers!)
        const horizSpan = cell.tileKey === 'tile_bridge_h';
        tctx.save();
        // Soft water shadow beneath bridge deck
        tctx.fillStyle = 'rgba(14, 52, 72, 0.34)';
        tctx.fillRect(px + (bL ? 0 : 2), py + (bU ? 0 : 2) + 4, TILE - (bL ? 0 : 2) - (bR ? 0 : 2), TILE - (bU ? 0 : 2) - (bD ? 0 : 2));

        // Warm oak deck base (cleanly spans full width across 2-3 tile wide straight bridges)
        const x0 = bL ? px : px + (horizSpan ? 0 : 1.5);
        const w0 = TILE - (bL ? 0 : (horizSpan ? 0 : 1.5)) - (bR ? 0 : (horizSpan ? 0 : 1.5));
        const y0 = bU ? py : py + (horizSpan ? 1.5 : 0);
        const h0 = TILE - (bU ? 0 : (horizSpan ? 1.5 : 0)) - (bD ? 0 : (horizSpan ? 1.5 : 0));
        const dg = horizSpan
          ? tctx.createLinearGradient(px, py, px, py + TILE)
          : tctx.createLinearGradient(px, py, px + TILE, py);
        dg.addColorStop(0, '#c88c52');
        dg.addColorStop(0.5, '#b67840');
        dg.addColorStop(1, '#996030');
        tctx.fillStyle = dg;
        tctx.fillRect(x0, y0, w0, h0);

        // Crisp wooden planks + subtle highlight & nail dots
        tctx.strokeStyle = 'rgba(54, 34, 20, 0.65)';
        tctx.lineWidth = 1.25;
        if (horizSpan) {
          for (let sx = px + 6; sx < px + TILE; sx += 6) {
            tctx.beginPath(); tctx.moveTo(sx, y0); tctx.lineTo(sx, y0 + h0); tctx.stroke();
            tctx.strokeStyle = 'rgba(255, 224, 174, 0.25)';
            tctx.beginPath(); tctx.moveTo(sx + 1.2, y0); tctx.lineTo(sx + 1.2, y0 + h0); tctx.stroke();
            tctx.strokeStyle = 'rgba(54, 34, 20, 0.65)';
          }
        } else {
          for (let sy = py + 6; sy < py + TILE; sy += 6) {
            tctx.beginPath(); tctx.moveTo(x0, sy); tctx.lineTo(x0 + w0, sy); tctx.stroke();
            tctx.strokeStyle = 'rgba(255, 224, 174, 0.25)';
            tctx.beginPath(); tctx.moveTo(x0, sy + 1.2); tctx.lineTo(x0 + w0, sy + 1.2); tctx.stroke();
            tctx.strokeStyle = 'rgba(54, 34, 20, 0.65)';
          }
        }

        // Sturdy Studio Ghibli side railings ONLY on the outer edges facing water/empty space!
        const drawRail = (rx, ry, rw, rh, posts) => {
          tctx.fillStyle = '#7e4e28';
          tctx.strokeStyle = '#242c44';
          tctx.lineWidth = 1.5;
          tctx.beginPath(); tctx.roundRect(rx, ry, rw, rh, 1.5); tctx.fill(); tctx.stroke();
          tctx.fillStyle = '#dfaa6c';
          for (const [cx, cy] of posts) {
            tctx.beginPath(); tctx.roundRect(cx - 2.2, cy - 2.2, 4.4, 4.4, 1.2); tctx.fill(); tctx.stroke();
          }
        };
        if (!horizSpan) {
          if (!bL) drawRail(px + 0.5, py, 4, TILE, [[px + 2.5, py + 4], [px + 2.5, py + TILE - 4]]);
          if (!bR) drawRail(px + TILE - 4.5, py, 4, TILE, [[px + TILE - 2.5, py + 4], [px + TILE - 2.5, py + TILE - 4]]);
        } else {
          if (!bU) drawRail(px, py + 0.5, TILE, 4, [[px + 4, py + 2.5], [px + TILE - 4, py + 2.5]]);
          if (!bD) drawRail(px, py + TILE - 4.5, TILE, 4, [[px + 4, py + TILE - 2.5], [px + TILE - 4, py + TILE - 2.5]]);
        }
        tctx.restore();
      }
    }

    // Release scratch canvases immediately (frees ~30 MB of GPU/RAM on iPhone Safari)
    tmp.width = 0; tmp.height = 0;
    gridC.width = 0; gridC.height = 0;
    maskC.width = 0; maskC.height = 0;
    return tc;
  }

  // ---- RENDERING: OVERWORLD ----
  function drawWorld(now) {
    const pl = game.player;
    const style = game.islandStyle || ISLAND_STYLES[0];
    const targetCamX = clamp(pl.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    const targetCamY = clamp(pl.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
    game.cameraX += (targetCamX - game.cameraX) * 0.22;
    game.cameraY += (targetCamY - game.cameraY) * 0.22;
    const camX = Math.round(game.cameraX);
    const camY = Math.round(game.cameraY);

    ctx.fillStyle = style.minimap?.waterDeep || '#247ea3';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    ctx.save();
    ctx.translate(-camX, -camY);

    // 1. 2-Layer Animated Crystal-Clear Seamless Ocean (scaled 0.42x for crisp Ghibli caustics!)
    if (!game.waterPattern && ready(IMG.water_seamless)) {
      game.waterPattern = scalePattern(ctx.createPattern(IMG.water_seamless, 'repeat'), 0.42);
    }
    if (!game.causticsPattern && ready(IMG.water_caustics_seamless)) {
      game.causticsPattern = scalePattern(ctx.createPattern(IMG.water_caustics_seamless, 'repeat'), 0.42);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(camX, camY, VIEW_W, VIEW_H);
    ctx.clip();

    const wPeriod = 384 * 0.42;
    if (game.waterPattern) {
      // Base ocean swell scrolling gently diagonally
      const ox1 = (now * 0.008) % wPeriod;
      const oy1 = (now * 0.004) % wPeriod;
      ctx.save();
      ctx.translate(ox1, oy1);
      ctx.fillStyle = game.waterPattern;
      ctx.fillRect(camX - wPeriod, camY - wPeriod, VIEW_W + wPeriod * 2, VIEW_H + wPeriod * 2);
      ctx.restore();
    }
    if (game.causticsPattern) {
      // Counter-drifting transparent animated water caustics web!
      const ox2 = -((now * 0.006) % wPeriod);
      const oy2 = (now * 0.005) % wPeriod;
      ctx.save();
      ctx.globalAlpha = style.id === 'moonfjord' ? 0.42 : 0.56;
      ctx.translate(ox2, oy2);
      ctx.fillStyle = game.causticsPattern;
      ctx.fillRect(camX - wPeriod, camY - wPeriod, VIEW_W + wPeriod * 2, VIEW_H + wPeriod * 2);
      ctx.restore();
    }
    if (style.waterTint) {
      ctx.fillStyle = style.waterTint;
      ctx.fillRect(camX, camY, VIEW_W, VIEW_H);
    }

    // Subtle sunlit ocean sparkle glints on visible water tiles
    const l = Math.max(0, Math.floor(camX / TILE) - 1);
    const r = Math.min(COLS - 1, Math.ceil((camX + VIEW_W) / TILE) + 1);
    const t = Math.max(0, Math.floor(camY / TILE) - 1);
    const b = Math.min(ROWS - 1, Math.ceil((camY + VIEW_H) / TILE) + 1);
    const glintCol = style.id === 'amber' ? '255, 240, 178' : '238, 255, 255';
    for (let ty = t; ty <= b; ty += 2) {
      for (let tx = l; tx <= r; tx += 2) {
        const cell = game.map[ty]?.[tx];
        if (!cell || cell.kind !== 'water') continue;
        const gVal = Math.sin(now / 620 + cell.wave * 15 + tx * 0.65 + ty * 0.45);
        if (gVal > 0.78) {
          const ga = clamp((gVal - 0.78) / 0.22, 0, 1) * 0.56;
          ctx.strokeStyle = `rgba(${glintCol}, ${ga})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(tx * TILE + 12 + Math.sin(now / 900 + tx) * 3, ty * TILE + 12, 4.5, Math.PI * 1.15, Math.PI * 1.85);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // 2. Curved Organic Non-Square Island Surface (Built ONCE into game.terrainCanvas when seamless textures decode!)
    if (!game.terrainCanvas) {
      game.terrainCanvas = buildTerrainCanvas();
    }
    if (game.terrainCanvas) {
      const sx = clamp(camX, 0, WORLD_W);
      const sy = clamp(camY, 0, WORLD_H);
      const sw = Math.min(VIEW_W, WORLD_W - sx);
      const sh = Math.min(VIEW_H, WORLD_H - sy);
      if (sw > 0 && sh > 0) ctx.drawImage(game.terrainCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
    } else {
      // Graceful non-square fallback while seamless PNGs decode on frame 1
      const mp = style.minimap || { sand: '#ead28b', grass: '#6cb45e' };
      for (let ty = t; ty <= b; ty++) {
        for (let tx = l; tx <= r; tx++) {
          const c = game.map[ty][tx];
          if (c.kind === 'water') continue;
          ctx.fillStyle = c.kind === 'sand' ? mp.sand : (c.kind === 'road' ? '#c8aa74' : (c.kind === 'bridge' ? '#9c6e46' : mp.grass));
          ctx.beginPath();
          ctx.arc(tx * TILE + TILE / 2, ty * TILE + TILE / 2, TILE * 0.72, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. Animated Organic Shoreline Surf Foam lapping rhythmically along curved game.coastPoints!
    ctx.save();
    ctx.lineCap = 'round';
    for (const cp of game.coastPoints) {
      if (cp.x < camX - 24 || cp.x > camX + VIEW_W + 24 || cp.y < camY - 24 || cp.y > camY + VIEW_H + 24) continue;
      const wave = Math.sin(now / 540 + cp.phase);
      const out = 6.2 + wave * 2.5;
      const fx = cp.x + cp.nx * out;
      const fy = cp.y + cp.ny * out;
      const ang = Math.atan2(cp.ny, cp.nx);
      const tx = -cp.ny * 7.2, ty = cp.nx * 7.2;
      ctx.strokeStyle = `rgba(246, 255, 255, ${0.38 + (wave + 1) * 0.20})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(fx - tx, fy - ty);
      ctx.quadraticCurveTo(fx + cp.nx * 2.4, fy + cp.ny * 2.4, fx + tx, fy + ty);
      ctx.stroke();

      // Secondary gentle outer ripple crest when wave recedes
      const out2 = 12.2 - wave * 1.8;
      const fx2 = cp.x + cp.nx * out2;
      const fy2 = cp.y + cp.ny * out2;
      ctx.strokeStyle = `rgba(232, 254, 255, ${0.14 + (1 - wave) * 0.12})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(fx2, fy2, 4.5, ang - 0.7, ang + 0.7);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Soft Sunlit Dappled Light Pools across the Island (cached glow stamps)
    for (const pool of game.sunPools) {
      if (pool.x + pool.rx < camX || pool.x - pool.rx > camX + VIEW_W ||
          pool.y + pool.ry < camY || pool.y - pool.ry > camY + VIEW_H) continue;
      const drift = Math.sin(now / 2600 + pool.phase) * 7;
      if (pool.warm) {
        const isAmber = style.id === 'amber';
        drawGlowStamp(
          isAmber ? 'sunpool_amber' : 'sunpool_warm',
          isAmber ? 'rgba(255, 224, 136, 0.22)' : 'rgba(255, 248, 178, 0.18)',
          isAmber ? 'rgba(255, 224, 136, 0.08)' : 'rgba(255, 248, 178, 0.07)',
          pool.x + drift, pool.y, pool.rx, pool.ry, 1
        );
      } else {
        const isMoon = style.id === 'moonfjord';
        drawGlowStamp(
          isMoon ? 'sunpool_cool_moon' : 'sunpool_cool',
          isMoon ? 'rgba(42, 128, 134, 0.14)' : 'rgba(32, 92, 52, 0.12)',
          isMoon ? 'rgba(42, 128, 134, 0.05)' : 'rgba(32, 92, 52, 0.04)',
          pool.x + drift, pool.y, pool.rx, pool.ry, 1
        );
      }
    }

    // 5. Layered Naturally-Proportioned Studio Ghibli Meadow Flora
    for (const d of game.meadowDecor) {
      if (d.x < camX - 24 || d.x > camX + VIEW_W + 24 ||
          d.y < camY - 24 || d.y > camY + VIEW_H + 24) continue;
      const im = ready(IMG[d.key]) ? IMG[d.key] : (d.key === 'prop_island_aether' ? IMG.prop_island_moonfjord : IMG[d.key]);
      if (!ready(im)) continue;
      ctx.save();
      ctx.translate(d.x, d.y);
      if (d.glow) {
        const ga = 0.24 + Math.sin(now / 380 + d.phase) * 0.12;
        const rad = d.size * 0.78;
        if (d.glow === 'moon') {
          drawGlowStamp('flora_moon', 'rgba(176, 244, 255, 0.92)', 'rgba(196, 146, 255, 0.56)', 0, -d.size * 0.35, rad, rad, ga + 0.18);
        } else if (d.glow === 'soft') {
          drawGlowStamp('flora_soft', 'rgba(218, 255, 198, 0.88)', 'rgba(155, 240, 180, 0.40)', 0, -d.size * 0.35, rad, rad, ga);
        } else {
          const isMoon = style.id === 'moonfjord';
          drawGlowStamp(
            isMoon ? 'flora_def_moon' : 'flora_def',
            isMoon ? 'rgba(155, 255, 232, 0.90)' : 'rgba(165, 238, 255, 0.88)',
            'rgba(155, 240, 255, 0.42)',
            0, -d.size * 0.35, rad, rad, isMoon ? ga + 0.15 : ga
          );
        }
      }
      if (d.sway) {
        const skew = Math.sin(now / 680 + d.phase) * 0.08;
        ctx.transform(1, 0, skew, 1, 0, 0);
      }
      if (d.flip) ctx.scale(-1, 1);
      const dh = d.size;
      const dw = dh * (im.naturalWidth / im.naturalHeight);
      ctx.drawImage(im, -dw / 2, -dh, dw, dh);
      ctx.restore();
    }

    // Safe Zone Storm Barrier
    ctx.save();
    ctx.beginPath();
    ctx.rect(game.cameraX, game.cameraY, VIEW_W, VIEW_H);
    ctx.arc(CENTER.x, CENTER.y, game.zoneRadius, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(24, 42, 108, 0.34)';
    try { ctx.fill('evenodd'); } catch { ctx.fill(); }
    ctx.restore();

    ctx.save();
    ctx.beginPath(); ctx.arc(CENTER.x, CENTER.y, game.zoneRadius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 240, 148, 0.9)'; ctx.lineWidth = 3.5;
    ctx.shadowColor = '#ffe46b'; ctx.shadowBlur = 10;
    ctx.setLineDash([10, 7]); ctx.lineDashOffset = -(now / 45);
    ctx.stroke();
    ctx.restore();

    const ambushTarget = pl.hidden ? nearestRival(125) : null;
    if (ambushTarget) {
      ctx.save();
      ctx.strokeStyle = '#ff9843'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(ambushTarget.x, ambushTarget.y - 14, 18 + Math.sin(now / 110) * 3, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // Depth-sorted entities (houses, waystones, trees, bushes, chests, gems/pickups, free dragons, bots, player)
    const items = [];
    for (const lm of game.landmarks) {
      if (lm.x > game.cameraX - 40 && lm.x < game.cameraX + VIEW_W + 40 && lm.y > game.cameraY - 60 && lm.y < game.cameraY + VIEW_H + 30)
        items.push({ y: lm.y, type: 'waystone', ref: lm });
    }
    for (const sp of game.signposts) {
      if (sp.x > game.cameraX - 36 && sp.x < game.cameraX + VIEW_W + 36 && sp.y > game.cameraY - 44 && sp.y < game.cameraY + VIEW_H + 24)
        items.push({ y: sp.y, type: 'signpost', ref: sp });
    }
    for (const h of game.houses) {
      if (h.x > game.cameraX - 96 && h.x < game.cameraX + VIEW_W + 96 && h.y > game.cameraY - 96 && h.y < game.cameraY + VIEW_H + 115)
        items.push({ y: h.y + h.h / 2, type: 'house', ref: h });
    }
    for (const st of game.structures) {
      if (st.x > game.cameraX - 32 && st.x < game.cameraX + VIEW_W + 32 && st.y > game.cameraY - 32 && st.y < game.cameraY + VIEW_H + 32)
        items.push({ y: st.y + TILE / 2, type: 'structure', ref: st });
    }
    for (const tr of game.trees) {
      if (tr.x > game.cameraX - 68 && tr.x < game.cameraX + VIEW_W + 68 && tr.y > game.cameraY - 40 && tr.y < game.cameraY + VIEW_H + 98)
        items.push({ y: tr.y, type: 'tree', ref: tr });
    }
    for (const bu of game.bushes) {
      if (bu.x > game.cameraX - 40 && bu.x < game.cameraX + VIEW_W + 40 && bu.y > game.cameraY - 40 && bu.y < game.cameraY + VIEW_H + 26)
        items.push({ y: bu.y, type: 'bush', ref: bu });
    }
    for (const mn of game.materialNodes) {
      if (!mn.taken && mn.x > game.cameraX - 28 && mn.x < game.cameraX + VIEW_W + 28 && mn.y > game.cameraY - 28 && mn.y < game.cameraY + VIEW_H + 28)
        items.push({ y: mn.y, type: 'material', ref: mn });
    }
    for (const ch of game.chests) {
      if (ch.x > game.cameraX - 28 && ch.x < game.cameraX + VIEW_W + 28 && ch.y > game.cameraY - 28 && ch.y < game.cameraY + VIEW_H + 28)
        items.push({ y: ch.y, type: 'chest', ref: ch });
    }
    for (const pk of game.pickups) {
      if (!pk.taken && pk.x > game.cameraX - 30 && pk.x < game.cameraX + VIEW_W + 30 && pk.y > game.cameraY - 30 && pk.y < game.cameraY + VIEW_H + 30)
        items.push({ y: pk.y, type: 'pickup', ref: pk });
    }
    for (const fd of game.freeDragons || []) {
      if (fd.x > game.cameraX - 50 && fd.x < game.cameraX + VIEW_W + 50 && fd.y > game.cameraY - 50 && fd.y < game.cameraY + VIEW_H + 50)
        items.push({ y: fd.y, type: 'freeDragon', ref: fd });
    }
    for (const bot of game.bots) {
      if (bot.alive && !bot.hiddenBushId && !bot.inHouseId && bot.x > game.cameraX - 42 && bot.x < game.cameraX + VIEW_W + 42 && bot.y > game.cameraY - 54 && bot.y < game.cameraY + VIEW_H + 24)
        items.push({ y: bot.y, type: 'bot', ref: bot });
    }
    if (!pl.hidden) items.push({ y: pl.y, type: 'player', ref: pl });
    items.sort((a, b2) => a.y - b2.y);

    for (const it of items) {
      if (it.type === 'waystone') {
        const isOb = Boolean(it.ref.isObelisk);
        const pulse = 0.5 + Math.sin(now / 340 + it.ref.x * 0.05) * 0.5;
        ctx.save();
        if (isOb) {
          // Iconic Central Obelisk: rotating turquoise-gold double runic ring at base + soft vertical sky beacon!
          const bx = it.ref.x, by = it.ref.y;
          const beam = ctx.createLinearGradient(bx, by, bx, by - 140);
          beam.addColorStop(0, `rgba(130, 252, 240, ${0.26 + pulse * 0.10})`);
          beam.addColorStop(0.45, `rgba(255, 238, 152, ${0.14 + pulse * 0.06})`);
          beam.addColorStop(1, 'rgba(130, 252, 240, 0)');
          ctx.fillStyle = beam;
          ctx.beginPath();
          ctx.moveTo(bx - 16, by - 4);
          ctx.lineTo(bx + 16, by - 4);
          ctx.lineTo(bx + 26, by - 140);
          ctx.lineTo(bx - 26, by - 140);
          ctx.closePath();
          ctx.fill();

          // Rotating double runic circle at the Obelisk base
          ctx.strokeStyle = `rgba(126, 248, 238, ${0.58 + pulse * 0.25})`;
          ctx.lineWidth = 2.0;
          ctx.setLineDash([8, 5]);
          ctx.lineDashOffset = -(now / 38);
          ctx.beginPath(); ctx.ellipse(bx, by + 1, 29, 11, 0, 0, Math.PI * 2); ctx.stroke();

          ctx.strokeStyle = `rgba(255, 232, 128, ${0.55 + pulse * 0.25})`;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 7]);
          ctx.lineDashOffset = now / 46;
          ctx.beginPath(); ctx.ellipse(bx, by + 1, 22, 8.2, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);

          for (let oi = 0; oi < 4; oi++) {
            const oa = (now / 1200) + (oi * Math.PI) / 2;
            const ox = bx + Math.cos(oa) * 29;
            const oy = by + 1 + Math.sin(oa) * 11;
            drawSparkleStar(ox, oy, 3.2, oi % 2 ? '#ffe875' : '#9ffef5', 0.85);
          }
        }
        const auraR = isOb ? 38 : 28;
        const wg = ctx.createRadialGradient(it.ref.x, it.ref.y - (isOb ? 26 : 18), 3, it.ref.x, it.ref.y - (isOb ? 26 : 18), auraR);
        if (isOb) {
          wg.addColorStop(0, `rgba(255, 242, 162, ${0.48 + pulse * 0.20})`);
          wg.addColorStop(0.5, `rgba(104, 242, 232, ${0.28 + pulse * 0.14})`);
          wg.addColorStop(1, 'rgba(104, 232, 224, 0)');
        } else {
          wg.addColorStop(0, `rgba(182, 255, 248, ${0.34 + pulse * 0.16})`);
          wg.addColorStop(0.55, `rgba(104, 232, 224, ${0.18 + pulse * 0.1})`);
          wg.addColorStop(1, 'rgba(104, 232, 224, 0)');
        }
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.ellipse(it.ref.x, it.ref.y - (isOb ? 26 : 18), isOb ? 34 : 26, isOb ? 38 : 30, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        const obKey = `prop_obelisk_${style.id}`;
        const obImg = isOb
          ? (ready(IMG[obKey]) ? IMG[obKey] : (style.id === 'aether' && ready(IMG.prop_obelisk_moonfjord) ? IMG.prop_obelisk_moonfjord : IMG.prop_rune_waystone))
          : IMG.prop_rune_waystone;
        drawSpriteGrounded(obImg, it.ref.x, it.ref.y + (isOb ? 4 : 0), isOb ? 86 : 52, 0, isOb ? 26 : 16);
        const wc = ((now / 1900) + it.ref.x * 0.01) % 1;
        drawSparkleStar(it.ref.x + Math.sin(wc * 6) * 10, it.ref.y - 14 - wc * (isOb ? 46 : 32), (isOb ? 4.4 : 3.4) * Math.sin(wc * Math.PI), isOb ? '#ffe875' : '#c6fff9', Math.sin(wc * Math.PI));
        if (isOb) {
          const wc2 = ((now / 1500) + 0.5) % 1;
          drawSparkleStar(it.ref.x - Math.sin(wc2 * 5) * 12, it.ref.y - 18 - wc2 * 58, 3.8 * Math.sin(wc2 * Math.PI), '#9ffef5', Math.sin(wc2 * Math.PI));
        }
      } else if (it.type === 'signpost') {
        drawSpriteGrounded(IMG.prop_flora_signpost, it.ref.x, it.ref.y, 31, 0, 9.5);
      } else if (it.type === 'house') {
        drawHouse(it.ref, now);
      } else if (it.type === 'structure') {
        drawStructure(it.ref, now);
      } else if (it.type === 'material') {
        drawMaterialNode(it.ref, now);
      } else if (it.type === 'chest') {
        drawChest(it.ref.x, it.ref.y, it.ref.opened, now, it.ref.tier || 'normal');
      } else if (it.type === 'tree') {
        const tr = it.ref;
        const sc = tr.scale || 1;
        const playerBehind = !pl.hidden && pl.y < tr.y && Math.abs(pl.x - tr.x) < 28 && (tr.y - pl.y) < 68;
        ctx.save();
        if (playerBehind) ctx.globalAlpha = 0.56;
        drawSpriteGrounded(IMG[tr.sprite], tr.x, tr.y, 74 * sc, 0, 22 * sc, 0, Boolean(tr.flip));
        ctx.restore();
      } else if (it.type === 'bush') {
        const isHiding = pl.hiddenBushId === it.ref.id;
        const occ = game.bushOccupant.get(it.ref.id);
        const botHiding = Boolean(!isHiding && occ && occ !== pl && occ.alive && dist(pl, it.ref) < 145);
        const telegraphing = Boolean(botHiding && occ.ambushTelegraph > 0);
        const im = isHiding ? IMG.prop_bush_ambush : IMG.prop_bush_normal;
        const rustle = telegraphing ? Math.sin(now / 28) * 3.0 : (isHiding ? Math.sin(now / 100) * 1.6 : (botHiding ? Math.sin(now / 70) * 1.4 : 0));
        const bx = it.ref.x + rustle, by = it.ref.y;
        if (telegraphing) {
          // Highly legible 0.65s pulsing red warning ring + "⚠ AGGUATO!" tag!
          const tp = 0.55 + Math.sin(now / 42) * 0.45;
          ctx.save();
          ctx.strokeStyle = `rgba(255, 72, 62, ${0.75 + tp * 0.25})`;
          ctx.lineWidth = 3.0;
          ctx.beginPath(); ctx.ellipse(it.ref.x, it.ref.y - 2, 24 + tp * 6, 11 + tp * 3, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#d9363e';
          ctx.strokeStyle = '#242c44';
          ctx.lineWidth = 2.0;
          ctx.beginPath(); ctx.roundRect(it.ref.x - 35, it.ref.y - 44, 70, 15, 7); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ffe875';
          ctx.font = '900 8.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⚠ AGGUATO!', it.ref.x, it.ref.y - 36.2);
          ctx.restore();
        }
        drawSpriteGrounded(im, bx, by, 37, 0, 16);
        if (botHiding) {
          // Subtle anime glowing eyes peeking through the ambush bush (bright red-orange during 0.4s telegraph)!
          const blink = telegraphing || Math.sin(now / 520 + it.ref.sway) > -0.82;
          if (blink) {
            ctx.save();
            const ey = by - 16;
            ctx.fillStyle = 'rgba(20, 26, 42, 0.85)';
            ctx.beginPath(); ctx.roundRect(bx - 7.5, ey - 3.2, 15, 6.2, 3); ctx.fill();
            ctx.fillStyle = telegraphing ? '#ff5a4a' : '#ffe46b';
            ctx.beginPath();
            ctx.ellipse(bx - 3.4, ey, 2.2, 1.8, 0, 0, Math.PI * 2);
            ctx.ellipse(bx + 3.4, ey, 2.2, 1.8, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(bx - 3.9, ey - 0.5, 0.7, 0, Math.PI * 2);
            ctx.arc(bx + 2.9, ey - 0.5, 0.7, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      } else if (it.type === 'freeDragon') {
        const fd = it.ref;
        const dTheme = dragonThemeBySpecies(fd.species);
        const pulse = 0.55 + Math.sin(now / 220 + fd.phase) * 0.35;
        ctx.save();
        ctx.strokeStyle = `rgba(${dTheme.glow}, ${0.75 * pulse})`;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -(now / 32);
        ctx.beginPath(); ctx.ellipse(fd.x, fd.y + 4, 24, 9, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        drawDragon(fd.x, fd.y - 18, 1.0, Math.sin(now / 700 + fd.phase) < 0, now + fd.phase * 90, false, false, fd.species);
        ctx.save();
        ctx.fillStyle = '#242c44';
        ctx.strokeStyle = dTheme.primary;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.roundRect(fd.x - 32, fd.y - 56, 64, 15, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffe875';
        ctx.font = '900 8px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(pl.dragon ? '⚔ LIBERO' : '🐉 LIBERO', fd.x, fd.y - 48.2);
        ctx.restore();
      } else if (it.type === 'pickup') {
        const bob = Math.sin(now / 250 + it.ref.phase) * 3.2;
        if (it.ref.kind === 'potion') {
          drawGlowStamp('pickup_potion', 'rgba(182, 255, 224, 0.56)', 'rgba(104, 240, 192, 0.24)', it.ref.x, it.ref.y - 11 + bob, 15, 15, 1);
          drawSpriteGrounded(IMG.icon_drink, it.ref.x, it.ref.y - 3, 21, bob, 8);
        } else if (it.ref.kind === 'egg') {
          const dTheme = dragonThemeBySpecies(it.ref.species);
          drawGlowStamp(`egg_${it.ref.species}`, `rgba(${dTheme.glow}, 0.72)`, `rgba(${dTheme.glow}, 0.24)`, it.ref.x, it.ref.y - 12 + bob, 18, 18, 1);
          const eggIm = ready(IMG[`dragon_egg_${it.ref.species}`]) ? IMG[`dragon_egg_${it.ref.species}`] : IMG.dragon_egg;
          drawSpriteGrounded(eggIm, it.ref.x, it.ref.y - 2, 25, bob, 9);
        } else if (it.ref.kind === 'gem') {
          const pw = powerById(it.ref.power);
          const gx = it.ref.x, gy = it.ref.y - 10 + bob;
          drawGlowStamp(`pickup_${pw.id}`, `${pw.color}99`, `${pw.color}30`, gx, gy, 14, 14, 1);
          const gemIm = IMG[`gem_${pw.id}`];
          if (ready(gemIm)) {
            drawSpriteGrounded(gemIm, it.ref.x, it.ref.y - 2, 21, bob, 7.5);
          } else {
            // Crisp cel-shaded faceted elemental diamond gem vector fallback
            ctx.save();
            ctx.fillStyle = 'rgba(18, 36, 48, 0.24)';
            ctx.beginPath(); ctx.ellipse(it.ref.x, it.ref.y + 1, 7, 2.8, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = pw.color;
            ctx.strokeStyle = '#242c44';
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(gx, gy - 9); ctx.lineTo(gx + 7.5, gy); ctx.lineTo(gx, gy + 9); ctx.lineTo(gx - 7.5, gy);
            ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
            ctx.beginPath();
            ctx.moveTo(gx, gy - 6.5); ctx.lineTo(gx + 3.5, gy - 1); ctx.lineTo(gx, gy + 1.5); ctx.lineTo(gx - 3.5, gy - 1);
            ctx.closePath();
            ctx.fill();
            if ((it.ref.amount || 1) > 1) {
              ctx.fillStyle = '#fffdf4'; ctx.font = '900 8px system-ui, sans-serif'; ctx.textAlign = 'center';
              ctx.lineWidth = 2.4; ctx.strokeStyle = '#242c44';
              ctx.strokeText(`×${it.ref.amount}`, gx + 9, gy - 5);
              ctx.fillText(`×${it.ref.amount}`, gx + 9, gy - 5);
            }
            ctx.restore();
          }
        } else {
          const pw = powerById(it.ref.power);
          drawGlowStamp(`pickup_${pw.id}`, `${pw.color}88`, `${pw.color}30`, it.ref.x, it.ref.y - 11 + bob, 15, 15, 1);
          const key = it.ref.kind === 'scroll' ? `scroll_${it.ref.power}` : `rune_${it.ref.power}`;
          drawSpriteGrounded(IMG[key], it.ref.x, it.ref.y - 3, 22, bob, 8);
        }
      } else if (it.type === 'bot') {
        const bot = it.ref;
        const botKey = `rival_ow_${bot.power}`;
        const botFrame = Math.floor(bot.wobble * 0.65) % 4;
        const botFacingLeft = (bot.targetX - bot.x) < -2;
        const botRiding = Boolean(bot.dragon?.state === 'hatched' && bot.dragon.riding);
        const isChamp = (bot.level || 1) >= 4;

        // Glowing Rotating Arcane Runic Magic Circle beneath bots channeling or dueling!
        if ((bot.castGlow || 0) > 0 || bot.duelTargetId) {
          const pwCol = powerById(bot.power).color;
          const cPulse = (bot.castGlow || 0) > 0 ? clamp(bot.castGlow / 0.68, 0.35, 1) : 0.42;
          const rX = (bot.castGlow || 0) > 0 ? 21 : 16;
          const rY = (bot.castGlow || 0) > 0 ? 8.5 : 6.4;
          ctx.save();
          ctx.globalAlpha = cPulse;
          drawGlowStamp(`cast_${bot.power}`, `${pwCol}cc`, `${pwCol}38`, bot.x, bot.y + 1, rX * 1.35, rY * 1.45, cPulse * 0.8);
          ctx.strokeStyle = pwCol;
          ctx.lineWidth = (bot.castGlow || 0) > 0 ? 2.1 : 1.4;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = -(now / 26);
          ctx.beginPath(); ctx.ellipse(bot.x, bot.y + 1, rX, rY, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = '#fffdf4';
          ctx.lineWidth = 1.1;
          ctx.setLineDash([3, 5]);
          ctx.lineDashOffset = now / 32;
          ctx.beginPath(); ctx.ellipse(bot.x, bot.y + 1, rX * 0.68, rY * 0.68, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
          if ((bot.castGlow || 0) > 0.15) {
            for (let ri = 0; ri < 3; ri++) {
              const ra = (now / 220) + ri * ((Math.PI * 2) / 3);
              drawSparkleStar(bot.x + Math.cos(ra) * rX, bot.y + 1 + Math.sin(ra) * rY, 3.2, '#fffdf4', cPulse);
            }
          }
          ctx.restore();
        }

        // Subtle golden champion aura beneath LV.4-5 elite rivals!
        if (isChamp) {
          const cp = 0.55 + Math.sin(now / 220 + bot.wobble) * 0.35;
          ctx.save();
          drawGlowStamp('champ_aura', 'rgba(255, 232, 118, 0.48)', 'rgba(255, 198, 64, 0.16)', bot.x, bot.y, 20, 8, cp);
          ctx.strokeStyle = `rgba(255, 224, 102, ${0.78 * cp})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.ellipse(bot.x, bot.y, 15, 5.8, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }

        if (botRiding) {
          ctx.fillStyle = 'rgba(18, 36, 48, 0.22)';
          ctx.beginPath(); ctx.ellipse(bot.x, bot.y + 4, 20, 7, 0, 0, Math.PI * 2); ctx.fill();
          drawDragon(bot.x, bot.y - 16, 1.02, botFacingLeft, now + bot.wobble * 40, true, false, bot.dragon?.species);
          const bim = IMG[botKey];
          if (ready(bim)) {
            const dh = 33;
            const dw = dh * (bim.naturalWidth / bim.naturalHeight);
            ctx.drawImage(bim, bot.x - dw / 2, bot.y - 23 - dh + Math.sin((now + bot.wobble * 40) / 210) * 3, dw, dh);
          }
        } else {
          if (bot.dragon?.state === 'hatched') {
            drawDragon(bot.x + (botFacingLeft ? 22 : -22), bot.y - 22, 0.66, botFacingLeft, now + bot.wobble * 40, false, false, bot.dragon.species);
          }
          drawAnimSpriteGrounded(IMG[botKey], IMG[`${botKey}_walk`], botFrame, 4, bot.x, bot.y, 39, Math.sin(bot.wobble) * 0.9, 10.5);
        }

        // Crisp Level micro-badge above LV.2..5 rivals (golden highlight on LV.4-5 champions!)
        if ((bot.level || 1) >= 2 && !(game.encounter && game.encounter.bot === bot)) {
          const ly = botRiding ? bot.y - 66 : bot.y - 46;
          ctx.save();
          ctx.fillStyle = isChamp ? '#3b2452' : 'rgba(24, 34, 54, 0.88)';
          ctx.strokeStyle = isChamp ? '#ffe36b' : 'rgba(255, 253, 244, 0.72)';
          ctx.lineWidth = isChamp ? 1.5 : 1.1;
          ctx.beginPath(); ctx.roundRect(bot.x - 14, ly - 7, 28, 13, 5); ctx.fill(); ctx.stroke();
          ctx.fillStyle = isChamp ? '#ffe875' : '#fffdf4';
          ctx.font = '900 8px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`LV.${bot.level}`, bot.x, ly - 0.3);
          ctx.restore();
        }
        // Crisp mini HP bar above bots actively fighting in a visible Bot-vs-Bot duel!
        if ((bot.combatShowTimer > 0 || bot.duelTargetId) && !(game.encounter && game.encounter.bot === bot)) {
          const ratio = clamp(bot.hp / Math.max(1, bot.maxHp), 0, 1);
          const barW = 30, barH = 4.6;
          const bx = bot.x - barW / 2;
          const by = (botRiding ? bot.y - 62 : bot.y - 42) - ((bot.level || 1) >= 2 ? 12 : 2);
          ctx.save();
          ctx.fillStyle = '#242c44';
          ctx.beginPath(); ctx.roundRect(bx - 1.5, by - 1.5, barW + 3, barH + 3, 3); ctx.fill();
          ctx.fillStyle = ratio > 0.5 ? '#5be07d' : (ratio > 0.25 ? '#f5c344' : '#ff5a4a');
          ctx.beginPath(); ctx.roundRect(bx, by, barW * ratio, barH, 2); ctx.fill();
          ctx.restore();
        }
        if ((bot.hitFlash || 0) > 0) {
          ctx.save();
          ctx.globalAlpha = clamp(bot.hitFlash / 0.22, 0, 1) * 0.55;
          ctx.fillStyle = '#fffdf4';
          ctx.beginPath(); ctx.ellipse(bot.x, bot.y - 18, 13, 17, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        if (game.encounter && game.encounter.bot === bot) {
          ctx.save();
          ctx.fillStyle = '#fffdf4'; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.roundRect(bot.x - 11, bot.y - 58, 22, 22, 7); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#e0352b'; ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('!', bot.x, bot.y - 47);
          ctx.restore();
        }
      } else {
        const dr = pl.dragon;
        const riding = Boolean(dr?.state === 'hatched' && dr.riding);
        const dropZ = pl.dropZ || 0;
        const isSwimming = Boolean(pl.swimming && pl.jumpZ <= 0 && dropZ <= 0 && !riding);
        const bob = (pl.jumpZ > 0 || dropZ > 0 || riding) ? 0 : Math.sin(pl.bob) * (isSwimming ? 2.2 : 1.7);
        const heroSet = getHeroSpriteSet(pl.skin, pl.direction, isSwimming);

        if (dropZ > 0) {
          // 2.5D Fortnite Sky-Drop descent: expanding ground shadow + glowing slipstream speedlines + airborne hero!
          const dropFrac = clamp(1 - dropZ / 240, 0, 1);
          ctx.save();
          // Ground landing ring + expanding shadow
          ctx.strokeStyle = `rgba(255, 232, 117, ${0.85 * (1 - dropFrac * 0.5)})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.ellipse(pl.x, pl.y, 26 - dropFrac * 12, 10 - dropFrac * 4.5, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = `rgba(18, 36, 48, ${0.14 + dropFrac * 0.26})`;
          ctx.beginPath(); ctx.ellipse(pl.x, pl.y, 4 + dropFrac * 11, 2 + dropFrac * 4.2, 0, 0, Math.PI * 2); ctx.fill();
          // Glowing anime descent slipstream & wind streaks
          const trailH = 54 + (1 - dropFrac) * 44;
          const sg = ctx.createLinearGradient(pl.x, pl.y - dropZ - 12, pl.x, pl.y - dropZ - 12 - trailH);
          sg.addColorStop(0, 'rgba(255, 238, 148, 0.72)');
          sg.addColorStop(0.45, 'rgba(130, 252, 240, 0.38)');
          sg.addColorStop(1, 'rgba(130, 252, 240, 0)');
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.moveTo(pl.x - 13, pl.y - dropZ - 14);
          ctx.lineTo(pl.x + 13, pl.y - dropZ - 14);
          ctx.lineTo(pl.x + 4, pl.y - dropZ - 14 - trailH);
          ctx.lineTo(pl.x - 4, pl.y - dropZ - 14 - trailH);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 253, 244, 0.75)';
          ctx.lineWidth = 1.6;
          for (let li = -1; li <= 1; li++) {
            const lx = pl.x + li * 11;
            const ly = pl.y - dropZ - 18 - ((now * 0.25 + li * 17) % 28);
            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx, ly - 22); ctx.stroke();
          }
          ctx.restore();
          drawAnimSpriteGrounded(heroSet.staticImg, heroSet.walkImg, 1, 4, pl.x, pl.y, 42 * pl.heightFactor, 0, 0, dropZ, false, 0);
        } else if (riding) {
          // Floating ground shadow + Single Flying Dragon Mount (MAX 1!) + Player seated proudly on top
          ctx.fillStyle = 'rgba(18, 36, 48, 0.22)';
          ctx.beginPath(); ctx.ellipse(pl.x, pl.y + 4, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
          drawDragon(pl.x, pl.y - 16, 1.15, pl.direction === 'left', now, true, false, dr?.species);
          const im = heroSet.staticImg;
          if (ready(im)) {
            const dh = 36 * pl.heightFactor;
            const dw = dh * (im.naturalWidth / im.naturalHeight);
            ctx.drawImage(im, pl.x - dw / 2, pl.y - 24 - dh + Math.sin(now / 210) * 3, dw, dh);
          }
        } else {
          // Animated concentric swimming water ripples around the hero when swimming!
          if (isSwimming) {
            ctx.save();
            for (let ri = 0; ri < 2; ri++) {
              const rp = ((now / 1150) + ri * 0.5) % 1;
              ctx.strokeStyle = `rgba(232, 254, 255, ${(1 - rp) * 0.72})`;
              ctx.lineWidth = 1.7;
              ctx.beginPath();
              ctx.ellipse(pl.x, pl.y - 1, 10 + rp * 15, 4 + rp * 6, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.restore();
          }
          const anyMoveInput = keyInput.up || keyInput.down || keyInput.left || keyInput.right || (joyInput.active && Math.hypot(joyInput.vx, joyInput.vy) > 0.12);
          const plMoving = anyMoveInput && !isSwimming && pl.jumpZ <= 0;
          const plFrame = isSwimming
            ? (anyMoveInput ? Math.floor(pl.bob * 0.72) % 4 : Math.floor(now / 280) % 4)
            : (plMoving ? Math.floor(pl.bob * 0.72) % 4 : 1);
          const dashLean = game.dash > 0 ? (pl.direction === 'left' ? -0.10 : (pl.direction === 'right' ? 0.10 : 0)) : 0;
          drawAnimSpriteGrounded(heroSet.staticImg, heroSet.walkImg, plFrame, 4, pl.x, pl.y, 42 * pl.heightFactor, plMoving ? bob * 0.55 : bob, isSwimming ? 15 : 11.5, pl.jumpZ || 0, false, dashLean);
          // Single Hatched Island Dragon hovering beside player when not riding and not tucked in backpack!
          if (dr?.state === 'hatched' && !dr.inBag) {
            const side = pl.direction === 'left' ? 1 : -1;
            drawDragon(pl.x + side * 24, pl.y - 24, 0.74, pl.direction === 'left', now, false, false, dr.species);
          }
        }

        if ((pl.encounterImmunity || 0) > 0) {
          ctx.save();
          const pulse = 0.45 + Math.sin(now / 90) * 0.25;
          ctx.strokeStyle = `rgba(255, 232, 128, ${pulse})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.ellipse(pl.x, pl.y - 4, 18, 9, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
        if (game.emote && now < game.emote.until) {
          const eImg = IMG[`emote_${game.emote.key}`];
          const by = pl.y - 55 - Math.sin((now - game.emote.startedAt) / 100) * 2;
          ctx.save();
          ctx.fillStyle = '#fffdf4'; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.roundRect(pl.x - 19, by - 22, 38, 32, 10); ctx.fill(); ctx.stroke();
          if (ready(eImg)) ctx.drawImage(eImg, pl.x - 13, by - 19, 26, 26);
          ctx.restore();
        }
        if (game.waterFx && now < game.waterFx.until) {
          const pr = (now - game.waterFx.startedAt) / (game.waterFx.until - game.waterFx.startedAt);
          ctx.save(); ctx.globalAlpha = clamp(1 - pr, 0, 1);
          ctx.font = '900 14px system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.lineWidth = 3.5; ctx.strokeStyle = '#242c44'; ctx.strokeText(`+${game.waterFx.recovered} HP`, pl.x, pl.y - 46 - pr * 20);
          ctx.fillStyle = '#8ef5a8'; ctx.fillText(`+${game.waterFx.recovered} HP`, pl.x, pl.y - 46 - pr * 20);
          ctx.restore();
        }
      }
    }

    // Live Bot-vs-Bot Anime Elemental Magic Spells (ZERO bullets — arcane energy arcs, fire waves, earth roots, wind vortices, water crescents + real VFX sprites!)
    for (const pr of game.botProjectiles) {
      if (pr.x < game.cameraX - 70 || pr.x > game.cameraX + VIEW_W + 70 || pr.y < game.cameraY - 70 || pr.y > game.cameraY + VIEW_H + 70) continue;
      const vfxIm = IMG[`vfx_${pr.power}`];
      const target = game.bots[pr.targetIdx];
      const ang = target ? Math.atan2((target.y - 16) - pr.y, target.x - pr.x) : 0;
      ctx.save();
      if (pr.power === 'lampo') {
        // ETERE: Crackling zigzag arcane lightning arc from caster to spell head!
        const sx = pr.startX ?? pr.x, sy = pr.startY ?? pr.y;
        const steps = 6;
        ctx.strokeStyle = 'rgba(255, 232, 128, 0.92)';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const jx = Math.sin(now / 32 + s * 2.4 + (pr.phase || 0)) * 7;
          const jy = Math.cos(now / 28 + s * 1.9 + (pr.phase || 0)) * 7;
          ctx.lineTo(sx + (pr.x - sx) * t + jx, sy + (pr.y - sy) * t + jy);
        }
        ctx.lineTo(pr.x, pr.y);
        ctx.stroke();
        ctx.strokeStyle = '#fffdf4';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        drawSparkleStar(pr.x, pr.y, 9.5, '#ffe875', 0.95);
      } else if (pr.power === 'braci') {
        // FUOCO: Blazing elemental fire wave with dancing flames & ember ribbon
        if (pr.trail && pr.trail.length > 1) {
          for (let ti = 0; ti < pr.trail.length; ti++) {
            const tp = pr.trail[ti];
            const frac = (ti + 1) / pr.trail.length;
            ctx.fillStyle = ti % 2 === 0 ? `rgba(255, 118, 56, ${frac * 0.72})` : `rgba(255, 224, 102, ${frac * 0.65})`;
            ctx.beginPath();
            ctx.arc(tp.x + Math.sin(now / 55 + ti) * 2.5, tp.y - frac * 3, 4 + frac * 6.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.translate(pr.x, pr.y);
        ctx.rotate(ang);
        ctx.fillStyle = '#ff6b3d';
        ctx.beginPath();
        ctx.moveTo(13, 0); ctx.quadraticCurveTo(2, -11, -11, -4); ctx.quadraticCurveTo(-5, 0, -11, 4); ctx.quadraticCurveTo(2, 11, 13, 0);
        ctx.fill();
        ctx.fillStyle = '#fff4a8';
        ctx.beginPath(); ctx.arc(2, 0, 4.5, 0, Math.PI * 2); ctx.fill();
      } else if (pr.power === 'rovo') {
        // TERRA: Surging earth roots & levitating runic stones skimming the ground!
        const gy = pr.y + 10;
        if (pr.trail && pr.trail.length > 1) {
          ctx.strokeStyle = '#4e9e54';
          ctx.lineWidth = 4.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          pr.trail.forEach((tp, ti) => {
            const wy = tp.y + 10 + Math.sin(ti * 1.7 + now / 70) * 3;
            if (ti === 0) ctx.moveTo(tp.x, wy); else ctx.lineTo(tp.x, wy);
          });
          ctx.stroke();
        }
        for (let ri = -1; ri <= 1; ri++) {
          const rx = pr.x + ri * 6;
          const ry = gy - 4 - Math.abs(Math.sin(now / 80 + ri)) * 6;
          ctx.fillStyle = ri === 0 ? '#796754' : '#58b867';
          ctx.strokeStyle = '#242c44';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(rx, ry - 6); ctx.lineTo(rx + 5, ry); ctx.lineTo(rx, ry + 4); ctx.lineTo(rx - 5, ry);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
        }
      } else if (pr.power === 'brina') {
        // ARIA: Swirling celestial wind vortex & spiral gale blades!
        ctx.translate(pr.x, pr.y);
        const spin = now / 95 + (pr.phase || 0);
        for (let wi = 0; wi < 3; wi++) {
          ctx.save();
          ctx.rotate(spin + (wi * Math.PI * 2) / 3);
          ctx.strokeStyle = wi % 2 === 0 ? 'rgba(184, 244, 255, 0.92)' : 'rgba(255, 253, 244, 0.85)';
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 0, 8 + wi * 3.5, 0, Math.PI * 0.85);
          ctx.stroke();
          ctx.restore();
        }
      } else {
        // ACQUA: Cresting curved tidal wave crescent + foam sparkles!
        ctx.translate(pr.x, pr.y);
        ctx.rotate(ang);
        ctx.strokeStyle = 'rgba(56, 181, 204, 0.92)';
        ctx.lineWidth = 5.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(-4, 0, 13, -1.05, 1.05);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(224, 252, 255, 0.95)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(-2, 0, 12.5, -0.85, 0.85);
        ctx.stroke();
      }
      ctx.restore();

      // Layer the real elemental VFX sprite over the traveling magic spell!
      if (ready(vfxIm)) {
        ctx.save();
        ctx.translate(pr.x, pr.y);
        ctx.rotate(now / 160 + (pr.phase || 0));
        ctx.globalAlpha = 0.88;
        ctx.drawImage(vfxIm, -15, -15, 30, 30);
        ctx.restore();
      }
    }

    drawWorldBursts(true, now);
    for (const pt of game.particles) {
      if (!pt.worldSpace) continue;
      ctx.save(); ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    for (const wf of game.worldFloats) {
      ctx.save();
      ctx.globalAlpha = clamp(wf.life / Math.min(0.28, wf.maxLife), 0, 1);
      ctx.font = '900 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#242c44';
      ctx.strokeText(wf.text, wf.x, wf.y);
      ctx.fillStyle = wf.color;
      ctx.fillText(wf.text, wf.x, wf.y);
      ctx.restore();
    }
    ctx.restore();

    // Theme-dedicated Atmospheric Particles for all 4 Island Styles (meadow / sakura / amber / firefly)!
    const pMode = style.particleMode || 'meadow';
    ctx.save();
    for (let mi = 0, mLen = ambientMoteLimit(game.ambientMotes.length); mi < mLen; mi++) {
      const m = game.ambientMotes[mi];
      if (pMode === 'sakura') {
        const mx = (((m.x + now * 0.014 * (m.sp * 0.1 + 0.6) + Math.sin(now / 650 + m.ph) * 14) % VIEW_W) + VIEW_W) % VIEW_W;
        const my = ((m.y + now * 0.019 * (m.sp * 0.08 + 0.7)) % VIEW_H + VIEW_H) % VIEW_H;
        const col = mi % 3 === 0 ? '#ffc4dc' : (mi % 3 === 1 ? '#ffe3ee' : '#fff5f9');
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(now / 520 + m.ph * 2);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(0, 0, 3.6 + (mi % 2), 1.9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (pMode === 'amber') {
        const mx = (((m.x + now * 0.011 * m.sp) % VIEW_W) + VIEW_W) % VIEW_W;
        const my = (((m.y - now * 0.008 * m.sp + Math.sin(now / 780 + m.ph) * 10) % VIEW_H) + VIEW_H) % VIEW_H;
        const tw = 0.45 + Math.sin(now / 300 + m.ph * 2) * 0.4;
        if (mi < 7) {
          drawSparkleStar(mx, my, 3.4 * tw + 1.4, mi % 2 ? '#ffe482' : '#ffbb5c', tw);
        } else {
          ctx.fillStyle = mi % 2 ? `rgba(255, 224, 126, ${tw * 0.65})` : `rgba(255, 186, 92, ${tw * 0.58})`;
          ctx.beginPath(); ctx.arc(mx, my, m.r * 1.15, 0, Math.PI * 2); ctx.fill();
        }
      } else if (pMode === 'firefly') {
        const mx = (((m.x + Math.sin(now / 1200 + m.ph) * 26 + now * 0.003 * m.sp) % VIEW_W) + VIEW_W) % VIEW_W;
        const my = (((m.y + Math.cos(now / 1050 + m.ph * 1.4) * 22) % VIEW_H) + VIEW_H) % VIEW_H;
        const glow = 0.35 + (Math.sin(now / 380 + m.ph * 2.5) + 1) * 0.32;
        const fIdx = mi % 3;
        const fCol = fIdx === 0 ? '168, 255, 216' : (fIdx === 1 ? '184, 244, 255' : '255, 245, 168');
        drawGlowStamp(`firefly_${fIdx}`, `rgba(${fCol}, 1)`, `rgba(${fCol}, 0.36)`, mx, my, 8.5, 8.5, glow);
        ctx.fillStyle = `rgba(255, 255, 255, ${glow})`;
        ctx.beginPath(); ctx.arc(mx, my, 1.4, 0, Math.PI * 2); ctx.fill();
      } else {
        // meadow: sunlit golden pollen motes + fluttering pastel meadow butterflies
        const mx = (m.x + now * 0.008 * m.sp) % VIEW_W;
        const my = (m.y + Math.sin(now / 900 + m.ph) * 14 + VIEW_H) % VIEW_H;
        if (mi < 5) {
          const flap = Math.abs(Math.sin(now / 105 + m.ph * 2));
          const bCol = mi % 3 === 0 ? '#fff4b8' : (mi % 3 === 1 ? '#ffd6e6' : '#c6f2ff');
          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(Math.sin(now / 420 + m.ph) * 0.35);
          ctx.fillStyle = bCol;
          ctx.strokeStyle = 'rgba(36, 44, 68, 0.45)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.ellipse(-2.2, 0, 2.7 * (0.45 + flap * 0.55), 1.9, -0.3, 0, Math.PI * 2);
          ctx.ellipse(2.2, 0, 2.7 * (0.45 + flap * 0.55), 1.9, 0.3, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
          ctx.restore();
        } else {
          ctx.fillStyle = 'rgba(255, 248, 200, 0.44)';
          ctx.beginPath(); ctx.arc(mx, my, m.r, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // Subtle Studio Ghibli directional light wash themed to Island Style + atmospheric vignette (cached static gradients!)
    const outsideZone = dist(pl, CENTER) > game.zoneRadius;
    ctx.fillStyle = getScreenSunWash(style.id, outsideZone);
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    ctx.fillStyle = getScreenVignette(outsideZone);
    if (outsideZone) {
      ctx.globalAlpha = 0.28 + Math.sin(now / 260) * 0.07;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    ctx.restore();

    // Directional safe-zone compass arrow when outside
    if (outsideZone) {
      const angle = Math.atan2(CENTER.y - pl.y, CENTER.x - pl.x);
      const ax = VIEW_W / 2 + Math.cos(angle) * 115;
      const ay = VIEW_H / 2 + Math.sin(angle) * 155;
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(angle);
      ctx.fillStyle = '#ffe15c'; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -9); ctx.lineTo(-4, 0); ctx.lineTo(-8, 9);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    drawMinimap(now);
  }

  function drawMinimap(now = performance.now()) {
    const w = 88, h = 66, x = VIEW_W - w - 10, y = 158;
    ctx.save();
    // Soft tactical frame drop shadow + Studio Ghibli double border (#242c44 + #fffdf4 hairline)
    ctx.fillStyle = 'rgba(10, 20, 34, 0.42)';
    ctx.beginPath(); ctx.roundRect(x - 4, y - 1.5, w + 8, h + 8, 10); ctx.fill();

    ctx.fillStyle = '#242c44';
    ctx.beginPath(); ctx.roundRect(x - 4, y - 4, w + 8, h + 8, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 253, 244, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(x - 2, y - 2, w + 4, h + 4, 8); ctx.stroke();

    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.clip();
    if (game.minimapCanvas) ctx.drawImage(game.minimapCanvas, x, y, w, h);
    else { ctx.fillStyle = '#6db364'; ctx.fillRect(x, y, w, h); }

    const sx = w / WORLD_W, sy = h / WORLD_H;
    // Subtle dark outside-storm shading on minimap for instant safe-zone clarity
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.arc(x + CENTER.x * sx, y + CENTER.y * sy, game.zoneRadius * sx, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(18, 34, 88, 0.32)';
    try { ctx.fill('evenodd'); } catch { /* noop */ }

    ctx.strokeStyle = '#ffe58f'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x + CENTER.x * sx, y + CENTER.y * sy, game.zoneRadius * sx, 0, Math.PI * 2); ctx.stroke();

    for (const ch of game.chests) {
      if (ch.opened) continue;
      const isSpecial = ch.tier === 'mythic' || ch.tier === 'legendary';
      ctx.fillStyle = ch.tier === 'mythic' ? '#d68fff' : (ch.tier === 'legendary' ? '#ff9f40' : '#ffe066');
      const sz = isSpecial ? 3.4 : 2.4;
      ctx.fillRect(x + ch.x * sx - sz / 2, y + ch.y * sy - sz / 2, sz, sz);
    }
    ctx.fillStyle = '#e8c47a';
    for (const st of game.structures) ctx.fillRect(x + st.x * sx - 1, y + st.y * sy - 1, 2.2, 2.2);
    ctx.fillStyle = '#ff7252';
    for (const bot of game.bots) if (bot.alive && !bot.hiddenBushId) ctx.fillRect(x + bot.x * sx, y + bot.y * sy, 1.7, 1.7);

    // Dynamic Obelisk / Safe-Zone Convergence Diamond Marker (turquoise-gold beacon)
    const ox = x + CENTER.x * sx, oy = y + CENTER.y * sy;
    const obPulse = 0.65 + Math.sin(now / 260) * 0.35;
    ctx.save();
    ctx.fillStyle = `rgba(116, 248, 238, ${0.32 * obPulse})`;
    ctx.beginPath(); ctx.arc(ox, oy, 5.2, 0, Math.PI * 2); ctx.fill();
    ctx.translate(ox, oy);
    ctx.fillStyle = '#7bf8ec';
    ctx.strokeStyle = '#ffe58f';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, -3.8); ctx.lineTo(3.2, 0); ctx.lineTo(0, 3.8); ctx.lineTo(-3.2, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Pulsing player locator halo + crisp white-ink beacon dot
    const px = x + game.player.x * sx, py = y + game.player.y * sy;
    const halo = ((now / 1100) % 1);
    ctx.strokeStyle = `rgba(255, 253, 244, ${(1 - halo) * 0.85})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(px, py, 3.2 + halo * 5.2, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = '#fffdf4'; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(px, py, 3.1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  // ---- BATTLE VFX HELPERS: 6 BESPOKE ELEMENTAL SPELLS + ISLAND DRAGON BREATH ----
  function drawDragonBattleBreath(ox, oy, tx, ty, sw, styleId, now) {
    if (sw <= 0.12) return;
    const dTheme = ISLAND_DRAGON_THEME[styleId] || ISLAND_DRAGON_THEME.emerald;
    ctx.save();
    ctx.globalAlpha = clamp(sw * 1.15, 0, 1);
    const beamG = ctx.createLinearGradient(ox, oy, tx, ty);
    beamG.addColorStop(0, dTheme.secondary);
    beamG.addColorStop(0.45, dTheme.primary);
    beamG.addColorStop(1, 'rgba(255, 255, 255, 0.92)');

    // Outer luminous breath cone + crisp bright inner core
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(${dTheme.glow}, ${0.42 * sw})`;
    ctx.lineWidth = 20 * sw;
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(tx, ty); ctx.stroke();

    ctx.strokeStyle = beamG;
    ctx.lineWidth = 9 * sw;
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(tx, ty); ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 254, 244, 0.88)';
    ctx.lineWidth = 3.2 * sw;
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(tx, ty); ctx.stroke();

    // Style-specific flourishes traveling along the breath stream
    for (let i = 0; i < 6; i++) {
      const frac = ((i / 6) + (now / 360)) % 1;
      const bx = ox + (tx - ox) * frac + Math.sin(now / 70 + i * 2.1) * 8 * sw;
      const by = oy + (ty - oy) * frac + Math.cos(now / 80 + i * 1.7) * 7 * sw;
      if (styleId === 'sakura') {
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(now / 140 + i);
        ctx.fillStyle = i % 2 ? '#ffc0dc' : '#fff2f8';
        ctx.beginPath(); ctx.ellipse(0, 0, 5.2, 2.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (styleId === 'moonfjord') {
        drawSparkleStar(bx, by, 5.4 * sw, i % 2 ? '#9efcf8' : '#dcaeff', 0.95);
      } else {
        ctx.fillStyle = i % 2 ? dTheme.secondary : dTheme.primary;
        ctx.beginPath(); ctx.arc(bx, by, (3.2 + (i % 2) * 1.8) * sw, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Impact flare burst on rival
    drawSparkleStar(tx, ty, 28 * sw, dTheme.secondary, 0.9);
    ctx.strokeStyle = dTheme.primary; ctx.lineWidth = 2.6 * sw;
    ctx.beginPath(); ctx.arc(tx, ty, 14 + (1 - sw) * 28, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  function drawElementalBattleVfx(fx, from, to, fxX, fxY, t, f, now) {
    const el = fx.element;
    const imp = t > 0.42 ? clamp((t - 0.42) / 0.54, 0, 1) : 0;
    ctx.save();

    if (el === 'cura') {
      // Twin emerald-gold ascending light helices + glowing halo + rotating healing stars!
      const cx = to.x, baseY = to.y + 52;
      const haloG = ctx.createRadialGradient(cx, to.y, 8, cx, to.y, 74);
      haloG.addColorStop(0, `rgba(170, 255, 206, ${0.42 * (1 - t * 0.5)})`);
      haloG.addColorStop(0.6, `rgba(82, 232, 145, ${0.20 * (1 - t * 0.6)})`);
      haloG.addColorStop(1, 'rgba(82, 232, 145, 0)');
      ctx.fillStyle = haloG;
      ctx.beginPath(); ctx.arc(cx, to.y, 74, 0, Math.PI * 2); ctx.fill();

      for (let strand = 0; strand < 2; strand++) {
        ctx.strokeStyle = strand === 0 ? '#74f5a3' : '#ffe885';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        for (let s = 0; s <= 18; s++) {
          const frac = s / 18;
          const ang = frac * Math.PI * 3 + t * 8 + strand * Math.PI;
          const hx = cx + Math.cos(ang) * (36 * (1 - frac * 0.35));
          const hy = baseY - frac * 116 * clamp(t * 1.6, 0.25, 1);
          if (s === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
        }
        ctx.stroke();
      }
      for (let si = 0; si < 6; si++) {
        const a = (si / 6) * Math.PI * 2 + t * 5;
        const rx = cx + Math.cos(a) * (32 + t * 18);
        const ry = baseY - 22 - ((t * 95 + si * 18) % 105);
        drawSparkleStar(rx, ry, 5.2 * (1 - t * 0.5), si % 2 ? '#ffe985' : '#96ffbe', 0.92);
      }
      ctx.restore();
      return;
    }

    if (el === 'lampo') {
      // Jagged animated lightning bolts from sky + caster to target + orbiting electric arcs!
      const drawBolt = (x0, y0, x1, y1, jitter, lw, col) => {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(x0, y0);
        const segs = 6;
        for (let s = 1; s < segs; s++) {
          const u = s / segs;
          const j = Math.sin(now * 0.08 + s * 4.7 + x0) * jitter;
          const k = Math.cos(now * 0.07 + s * 3.3) * jitter * 0.6;
          ctx.lineTo(x0 + (x1 - x0) * u + j, y0 + (y1 - y0) * u + k);
        }
        ctx.lineTo(x1, y1);
        ctx.stroke();
      };
      if (t < 0.62) {
        drawBolt(from.x, from.y, fxX, fxY, 13, 6.5, 'rgba(255, 224, 82, 0.45)');
        drawBolt(from.x, from.y, fxX, fxY, 12, 2.8, '#fffdf4');
      }
      if (t > 0.36 && t < 0.82) {
        // Sky strike bolt descending onto target!
        drawBolt(to.x + 14, to.y - 165, to.x, to.y, 16, 8, 'rgba(255, 224, 82, 0.46)');
        drawBolt(to.x + 14, to.y - 165, to.x, to.y, 14, 3.2, '#ffffff');
      }
      if (imp > 0) {
        for (let ai = 0; ai < 3; ai++) {
          const a0 = now / 90 + ai * 2.1;
          const r = 18 + imp * 42;
          drawBolt(to.x + Math.cos(a0) * r, to.y + Math.sin(a0) * r, to.x + Math.cos(a0 + 1.1) * r, to.y + Math.sin(a0 + 1.1) * r, 7, 2.2, '#ffe975');
        }
      }
    } else if (el === 'braci') {
      // Swirling fire-vortex comet + rising cel-shaded flame tongues + dual heat shockwaves!
      if (t < 0.48) {
        for (let i = 0; i < 6; i++) {
          const bf = Math.max(0, f - i * 0.045);
          const bx = from.x + (to.x - from.x) * bf + Math.sin(now / 45 + i) * 6;
          const by = from.y + (to.y - from.y) * bf - Math.sin(bf * Math.PI) * 32 + Math.cos(now / 50 + i) * 5;
          ctx.fillStyle = i < 2 ? '#fff099' : (i < 4 ? '#ff9438' : '#e8492a');
          ctx.beginPath(); ctx.arc(bx, by, (11 - i * 1.4), 0, Math.PI * 2); ctx.fill();
        }
      }
      if (imp > 0) {
        // Rising cel-shaded flame tongues around target
        for (let fi = 0; fi < 5; fi++) {
          const fx0 = to.x + (fi - 2) * 15;
          const fh = (26 + (fi % 2) * 14) * Math.sin(imp * Math.PI);
          const fy0 = to.y + 18 - imp * 26;
          ctx.fillStyle = fi % 2 ? '#ff6f3c' : '#ffd24c';
          ctx.strokeStyle = '#242c44'; ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(fx0 - 7, fy0);
          ctx.quadraticCurveTo(fx0 - 4, fy0 - fh * 0.7, fx0, fy0 - fh);
          ctx.quadraticCurveTo(fx0 + 4, fy0 - fh * 0.7, fx0 + 7, fy0);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
    } else if (el === 'rovo') {
      // Lashing curved emerald thorny vines + fluttering green leaves + floral pollen ring!
      const reach = t < 0.5 ? f : 1;
      const tipX = from.x + (to.x - from.x) * reach;
      const tipY = from.y + (to.y - from.y) * reach - Math.sin(reach * Math.PI) * 28;
      for (let v = -1; v <= 1; v += 2) {
        ctx.strokeStyle = '#242c44'; ctx.lineWidth = 6.2; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.quadraticCurveTo((from.x + tipX) / 2 + v * 28, (from.y + tipY) / 2 - 22 + v * 16, tipX, tipY);
        ctx.stroke();
        ctx.strokeStyle = v > 0 ? '#3fd172' : '#7ef296'; ctx.lineWidth = 3.2;
        ctx.stroke();
      }
      // Fluttering leaves & pollen ring on impact
      for (let li = 0; li < 6; li++) {
        const la = (li / 6) * Math.PI * 2 + t * 5;
        const rad = imp > 0 ? 12 + imp * 52 : 16;
        const lx = (imp > 0 ? to.x : fxX) + Math.cos(la) * rad;
        const ly = (imp > 0 ? to.y : fxY) + Math.sin(la) * rad;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(la + 0.6);
        ctx.fillStyle = li % 2 ? '#59db7a' : '#ffe875';
        ctx.strokeStyle = '#242c44'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(0, 0, 5.5, 2.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    } else if (el === 'brina') {
      // Rotating faceted ice crystals & 6-point snowflakes + jagged frost shockwave!
      const drawSnowflake = (sx, sy, r, rot, col) => {
        ctx.save();
        ctx.translate(sx, sy); ctx.rotate(rot);
        ctx.strokeStyle = col; ctx.lineWidth = 2.0; ctx.lineCap = 'round';
        for (let k = 0; k < 3; k++) {
          ctx.rotate(Math.PI / 3);
          ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke();
        }
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      };
      if (t < 0.5) {
        drawSnowflake(fxX, fxY, 18, now / 120, '#d6f9ff');
        drawSnowflake(fxX - 16, fxY + 8, 10, -now / 95, '#7de0ff');
      }
      if (imp > 0) {
        // Jagged crystalline frost ring + flying ice shards
        ctx.strokeStyle = `rgba(182, 246, 255, ${1 - imp})`;
        ctx.lineWidth = 3.2 * (1 - imp);
        ctx.beginPath();
        for (let k = 0; k <= 12; k++) {
          const a = (k / 12) * Math.PI * 2 + imp * 0.8;
          const rr = (14 + imp * 58) * (k % 2 ? 1.16 : 0.84);
          const px = to.x + Math.cos(a) * rr, py = to.y + Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.stroke();
        for (let si = 0; si < 5; si++) {
          const a = (si / 5) * Math.PI * 2 + imp * 2.4;
          drawSnowflake(to.x + Math.cos(a) * (16 + imp * 46), to.y + Math.sin(a) * (16 + imp * 46), 8 * (1 - imp * 0.4), now / 100 + si, '#c9f8ff');
        }
      }
    } else if (el === 'onda') {
      // Spiraling turquoise water stream with white foam crest + arcing splashes + concentric aqua ripples!
      if (t < 0.52) {
        ctx.strokeStyle = 'rgba(46, 188, 214, 0.65)'; ctx.lineWidth = 11; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let s = 0; s <= 12; s++) {
          const u = (s / 12) * f;
          const wx = from.x + (to.x - from.x) * u;
          const wy = from.y + (to.y - from.y) * u - Math.sin(u * Math.PI) * 32 + Math.sin(u * 14 - now / 60) * 7;
          if (s === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
        }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(235, 254, 255, 0.88)'; ctx.lineWidth = 3.2;
        ctx.stroke();
      }
      if (imp > 0) {
        for (let ri = 0; ri < 2; ri++) {
          const r2 = clamp(imp - ri * 0.16, 0, 1);
          ctx.strokeStyle = ri === 0 ? `rgba(116, 238, 248, ${1 - r2})` : `rgba(235, 255, 255, ${(1 - r2) * 0.85})`;
          ctx.lineWidth = (3.4 - ri) * (1 - r2);
          ctx.beginPath(); ctx.ellipse(to.x, to.y + 8, 12 + r2 * 62, 6 + r2 * 26, 0, 0, Math.PI * 2); ctx.stroke();
        }
        // Arcing splash droplets
        for (let di = 0; di < 6; di++) {
          const side = (di - 2.5) * 14;
          const sx = to.x + side * (0.4 + imp * 1.1);
          const sy = to.y - Math.sin(imp * Math.PI) * (32 + (di % 3) * 12) + imp * 18;
          ctx.fillStyle = di % 2 ? '#e0fdff' : '#4ad2e6';
          ctx.beginPath(); ctx.arc(sx, sy, 3.8 * (1 - imp * 0.5), 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // ---- ANIME BATTLE AURAS, CAST GLYPHS & STATUS FX HELPERS ----
  function drawBattleElementAura(cx, cy, element, now, spreadX = 40, height = 118, count = 6) {
    ctx.save();
    for (let i = 0; i < count; i++) {
      const cyc = ((now / (1350 + (i % 3) * 260)) + i / count) % 1;
      const alpha = Math.sin(cyc * Math.PI) * 0.82;
      const px = cx + Math.sin(cyc * 5.2 + i * 2.3) * spreadX;
      const py = cy - 10 - cyc * height;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      if (element === 'lampo') {
        if (i % 2 === 0) {
          ctx.strokeStyle = '#ffe96b'; ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(px - 4, py + 4); ctx.lineTo(px + 1, py); ctx.lineTo(px - 2, py - 3); ctx.lineTo(px + 4, py - 7);
          ctx.stroke();
        } else {
          drawSparkleStar(px, py, 3.8, '#fff7ad', alpha);
        }
      } else if (element === 'braci') {
        ctx.fillStyle = i % 2 ? '#ff6c36' : '#ffd24c';
        ctx.beginPath(); ctx.arc(px, py, 2.2 + (1 - cyc) * 2.2, 0, Math.PI * 2); ctx.fill();
      } else if (element === 'rovo') {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(cyc * 4 + i);
        ctx.fillStyle = i % 2 ? '#59e37c' : '#b7ffa8';
        ctx.strokeStyle = 'rgba(36, 44, 68, 0.55)'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.ellipse(0, 0, 4.4, 2.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (element === 'brina') {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(now / 360 + i);
        ctx.strokeStyle = i % 2 ? '#c4f8ff' : '#ffffff'; ctx.lineWidth = 1.4;
        for (let k = 0; k < 3; k++) {
          ctx.rotate(Math.PI / 3);
          ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(4, 0); ctx.stroke();
        }
        ctx.restore();
      } else {
        // onda: shimmering aqua droplets
        ctx.fillStyle = i % 2 ? '#60e2f7' : '#dffeff';
        ctx.beginPath();
        ctx.moveTo(px, py - 4);
        ctx.quadraticCurveTo(px + 3.2, py + 1, px, py + 3.5);
        ctx.quadraticCurveTo(px - 3.2, py + 1, px, py - 4);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawCastGlyph(cx, cy, radius, color, isMythic, now) {
    ctx.save();
    ctx.translate(cx, cy);
    const pulse = 0.72 + Math.sin(now / 85) * 0.22;
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, radius * 1.15);
    g.addColorStop(0, isMythic ? `rgba(255, 240, 152, ${0.44 * pulse})` : `${color}55`);
    g.addColorStop(0.65, isMythic ? `rgba(196, 126, 255, ${0.28 * pulse})` : `${color}22`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2); ctx.fill();

    ctx.rotate(now / 260);
    ctx.strokeStyle = isMythic ? '#ffe875' : color;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, 0, radius * 0.88, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = isMythic ? '#e0aaff' : 'rgba(255, 253, 244, 0.82)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);

    // Inscribed arcane star polygon
    const pts = isMythic ? 6 : 4;
    ctx.strokeStyle = isMythic ? 'rgba(255, 244, 178, 0.85)' : 'rgba(255, 253, 244, 0.74)';
    ctx.lineWidth = 1.4;
    for (let s = 0; s < 2; s++) {
      ctx.beginPath();
      for (let k = 0; k < pts / 2 + 1; k++) {
        const a = (k * Math.PI * 2) / (pts / 2) + s * (Math.PI / (pts / 2));
        const px = Math.cos(a) * radius * 0.76, py = Math.sin(a) * radius * 0.76;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
    }
    ctx.restore();
  }

  // ---- RENDERING: POKÉMON-STYLE BATTLE SCENE ----
  function drawBattleScene(now) {
    const b = game.battle;
    const enemy = b?.enemy;
    const arenaKey = b?.arenaKey || 'arena_meadow';
    const bg = IMG[arenaKey];
    if (ready(bg)) ctx.drawImage(bg, 0, 0, VIEW_W, VIEW_H);
    else { ctx.fillStyle = '#6ec17a'; ctx.fillRect(0, 0, VIEW_W, VIEW_H); }

    // Subtle atmospheric framing + contextual ambient particles for all 5 battle arenas!
    ctx.save();
    const topFraming = ctx.createLinearGradient(0, 0, 0, 110);
    topFraming.addColorStop(0, 'rgba(14, 26, 44, 0.34)');
    topFraming.addColorStop(1, 'rgba(14, 26, 44, 0)');
    ctx.fillStyle = topFraming;
    ctx.fillRect(0, 0, VIEW_W, 110);

    for (let i = 0; i < 14; i++) {
      const seed = i * 47.3;
      const spd = arenaKey === 'arena_sanctuary' ? 0.012 : 0.018;
      let ax = (seed * 19 + now * spd * (i % 2 ? 1.15 : 0.78)) % (VIEW_W + 24) - 12;
      let ay = (seed * 31 + Math.sin(now / 850 + i) * 18) % (VIEW_H * 0.72);
      if (arenaKey === 'arena_sanctuary') {
        ay = VIEW_H * 0.72 - ((seed * 23 + now * 0.016) % (VIEW_H * 0.68));
        drawSparkleStar(ax, ay, 2.8 + (i % 3), i % 2 ? '#aefcf5' : '#ffe896', 0.65);
      } else if (arenaKey === 'arena_shore') {
        ctx.fillStyle = i % 2 ? 'rgba(225, 252, 255, 0.55)' : 'rgba(255, 250, 214, 0.48)';
        ctx.beginPath(); ctx.arc(ax, ay, 1.5 + (i % 3) * 0.7, 0, Math.PI * 2); ctx.fill();
      } else if (arenaKey === 'arena_forest') {
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(now / 900 + i);
        ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 245, 178, 0.45)' : 'rgba(148, 232, 134, 0.56)';
        ctx.beginPath(); ctx.ellipse(0, 0, 3.6, 1.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (arenaKey === 'arena_village') {
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(now / 700 + i);
        ctx.fillStyle = i % 2 ? 'rgba(255, 224, 140, 0.58)' : 'rgba(255, 206, 224, 0.56)';
        ctx.beginPath(); ctx.ellipse(0, 0, 3.2, 2.0, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else {
        // arena_meadow: sunlit pollen & pastel wildflower petals
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(now / 800 + i);
        ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 248, 190, 0.62)' : 'rgba(255, 216, 232, 0.56)';
        ctx.beginPath(); ctx.ellipse(0, 0, 3.1, 1.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();

    const intro = clamp((b?.introT || 0) / 0.45, 0, 1);
    const easeOut = 1 - (1 - intro) ** 3;
    const lungeP = Math.sin((b?.playerLunge || 0) * Math.PI) * 18;
    const lungeE = Math.sin((b?.enemyLunge || 0) * Math.PI) * 18;

    const enemySpot = { x: VIEW_W * 0.72 + (1 - easeOut) * 110 - lungeE, y: VIEW_H * 0.45 + lungeE * 0.5 };
    const playerSpot = { x: VIEW_W * 0.28 - (1 - easeOut) * 110 + lungeP, y: VIEW_H * 0.65 - lungeP * 0.4 };

    ctx.save();
    if (b?.shake > 0) ctx.translate(Math.sin(now * 0.16) * b.shake, Math.cos(now * 0.19) * b.shake * 0.65);

    if (enemy) {
      const idleE = Math.sin(now / 360) * 2.5;
      const idleP = Math.sin(now / 320 + 1.4) * 2.2;
      const ePow = powerById(enemy.power);
      const pPow = powerById(game.player.power);

      // Dual-ring radial elemental grounding pedestals under rival and player (+ Low-HP tension heartbeat!)
      const eLow = enemy.hp / enemy.maxHp < 0.30;
      const pLow = game.player.hp / game.player.maxHp < 0.30;
      const drawPedestal = (cx, cy, rx, ry, col, dir, isLow) => {
        ctx.save();
        if (isLow) {
          const hb = 0.45 + Math.sin(now / 150) * 0.45;
          const lg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx * 1.45);
          lg.addColorStop(0, `rgba(255, 76, 66, ${0.42 * hb})`);
          lg.addColorStop(0.65, `rgba(255, 196, 76, ${0.22 * hb})`);
          lg.addColorStop(1, 'rgba(255, 64, 64, 0)');
          ctx.fillStyle = lg;
          ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.45, ry * 1.55, 0, 0, Math.PI * 2); ctx.fill();
        }
        const pg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
        pg.addColorStop(0, `${col}52`);
        pg.addColorStop(0.68, `${col}24`);
        pg.addColorStop(1, `${col}00`);
        ctx.fillStyle = pg;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.15, ry * 1.25, 0, 0, Math.PI * 2); ctx.fill();

        ctx.strokeStyle = isLow ? 'rgba(255, 112, 84, 0.92)' : `${col}cc`; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 253, 244, 0.72)'; ctx.lineWidth = 1.4;
        ctx.setLineDash([7, 6]);
        ctx.lineDashOffset = (now / 42) * dir;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.8, ry * 0.76, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      };
      drawPedestal(enemySpot.x, enemySpot.y, 42, 13, ePow.color, 1, eLow);
      drawPedestal(playerSpot.x, playerSpot.y, 50, 15, pPow.color, -1, pLow);

      // Compute 4-frame battle animation states (0=Guard Idle, 1=Breath/Charge, 2=Spell Cast!, 3=Hit Recoil!)
      const enemyFrame = b.enemyFlash > 0
        ? 3
        : (b.enemyLunge > 0.15 || (game.lastFx?.type === 'enemy' && game.lastFx.time < 0.48))
          ? 2
          : (Math.floor(now / 420) % 2);
      const playerFrame = b.flash > 0
        ? 3
        : (b.playerLunge > 0.15 || (game.lastFx && game.lastFx.type !== 'enemy' && game.lastFx.time < 0.48))
          ? 2
          : (Math.floor((now + 210) / 420) % 2);
      const enemyLean = enemyFrame === 3 ? 0.08 : (enemyFrame === 2 ? -0.045 : 0);
      const playerLean = playerFrame === 3 ? -0.08 : (playerFrame === 2 ? 0.045 : 0);
      const hasMythicWep = weaponById(game.player.equippedWeapon)?.kind === 'mythic';

      // Arcane Cast Glyph behind Rival when casting (Frame 2) + Continuous Elemental Aura
      if (enemyFrame === 2) {
        drawCastGlyph(enemySpot.x - 4, enemySpot.y - 78, 52, ePow.color, false, now);
      }
      drawBattleElementAura(enemySpot.x, enemySpot.y, enemy.power, now, 38, 122, 5);

      ctx.save();
      if (b.enemyFlash > 0) setCtxFilter('brightness(2.4)');
      drawAnimSpriteGrounded(
        IMG[`rival_${enemy.power}`],
        IMG[`rival_${enemy.power}_battle`],
        enemyFrame, 4,
        enemySpot.x, enemySpot.y, 162, idleE, 28, 0, false, enemyLean
      );
      ctx.restore();

      // Animated Status FX on Rival: Burn Flames & Stun Orbiting Manga Stars!
      if (b.enemyBurn > 0) {
        ctx.save();
        for (let fi = 0; fi < 4; fi++) {
          const cyc = ((now / 650) + fi * 0.25) % 1;
          const fx0 = enemySpot.x + Math.sin(cyc * 6 + fi * 2) * 24;
          const fy0 = enemySpot.y - 18 - cyc * 72;
          const fh = (14 + (fi % 2) * 7) * Math.sin(cyc * Math.PI);
          ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.92;
          ctx.fillStyle = fi % 2 ? '#ff6a33' : '#ffd54a';
          ctx.strokeStyle = '#242c44'; ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(fx0 - 5, fy0);
          ctx.quadraticCurveTo(fx0 - 3, fy0 - fh * 0.7, fx0, fy0 - fh);
          ctx.quadraticCurveTo(fx0 + 3, fy0 - fh * 0.7, fx0 + 5, fy0);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
      if (b.enemyStunned) {
        ctx.save();
        for (let si = 0; si < 3; si++) {
          const ang = (now / 280) + (si * Math.PI * 2) / 3;
          const sx = enemySpot.x + Math.cos(ang) * 32;
          const sy = enemySpot.y - 146 + Math.sin(ang) * 9;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(ang * 1.4);
          ctx.fillStyle = '#ffe96b'; ctx.strokeStyle = '#242c44'; ctx.lineWidth = 1.6;
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const rr = k % 2 === 0 ? 7.5 : 3.4;
            const a = (k * Math.PI) / 5 - Math.PI / 2;
            if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
            else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }

      // MAX Charge Super Aura (charge >= 3) + Arcane Cast Glyph behind Hero on Frame 2!
      if (game.player.charge >= 3) {
        ctx.save();
        const mp = 0.6 + Math.sin(now / 120) * 0.35;
        const mg = ctx.createRadialGradient(playerSpot.x, playerSpot.y - 72, 12, playerSpot.x, playerSpot.y - 72, 92);
        mg.addColorStop(0, `rgba(255, 240, 140, ${0.42 * mp})`);
        mg.addColorStop(0.55, `${pPow.color}44`);
        mg.addColorStop(1, 'rgba(255, 224, 102, 0)');
        ctx.fillStyle = mg;
        ctx.beginPath(); ctx.ellipse(playerSpot.x, playerSpot.y - 72, 74, 96, 0, 0, Math.PI * 2); ctx.fill();

        // Rotating golden MAX super ring at Hero's feet
        ctx.strokeStyle = `rgba(255, 232, 118, ${0.88 * mp})`;
        ctx.lineWidth = 2.6;
        ctx.setLineDash([10, 5]);
        ctx.lineDashOffset = -(now / 24);
        ctx.beginPath(); ctx.ellipse(playerSpot.x, playerSpot.y + 1, 58, 18, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);

        // Rising golden-elemental Super Saiyan flames behind Hero
        for (let fi = 0; fi < 6; fi++) {
          const cyc = ((now / 520) + fi / 6) % 1;
          const fx0 = playerSpot.x + (fi - 2.5) * 18 + Math.sin(now / 110 + fi) * 4;
          const fy0 = playerSpot.y - 12 - cyc * 112;
          const r = (9 + (fi % 2) * 4) * Math.sin(cyc * Math.PI);
          ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.78;
          ctx.fillStyle = fi % 2 ? '#ffe975' : pPow.color;
          ctx.beginPath();
          ctx.moveTo(fx0 - r * 0.65, fy0 + r);
          ctx.quadraticCurveTo(fx0, fy0 - r * 1.4, fx0 + r * 0.65, fy0 + r);
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
      if (playerFrame === 2) {
        drawCastGlyph(playerSpot.x + 8, playerSpot.y - 96, hasMythicWep ? 64 : 56, pPow.color, hasMythicWep, now);
      }
      drawBattleElementAura(playerSpot.x, playerSpot.y, game.player.power, now + 300, 46, 138, 6);

      const heroIm = IMG[`hero_back_${game.player.gender}`] || IMG.hero_back_maschile;
      const heroStrip = IMG[`hero_back_${game.player.gender}_battle`] || IMG.hero_back_maschile_battle;
      ctx.save();
      if (b.flash > 0) setCtxFilter('brightness(2.2)');
      drawAnimSpriteGrounded(
        heroIm, heroStrip,
        playerFrame, 4,
        playerSpot.x, playerSpot.y, 192 * game.player.heightFactor, idleP, 35, 0, false, playerLean
      );
      ctx.restore();

      // Single Hatched Island Dragon hovering beside Hero in Battle (MAX 1! + Breath Beam + Crisp Mini HP Bar!)
      const drawDragonMiniHp = (cx, cy, hp, maxHp, isEnemyDrg = false) => {
        const ratio = clamp(hp / Math.max(1, maxHp), 0, 1);
        const bw = 48, bh = 8;
        ctx.save();
        ctx.fillStyle = '#242c44';
        ctx.beginPath(); ctx.roundRect(cx - bw / 2 - 1, cy - 1, bw + 2, bh + 2, 5); ctx.fill();
        ctx.fillStyle = '#182033';
        ctx.beginPath(); ctx.roundRect(cx - bw / 2, cy, bw, bh, 4); ctx.fill();
        const col = isEnemyDrg
          ? (ratio > 0.45 ? '#ffa447' : '#ff5a4f')
          : (ratio > 0.45 ? '#58e894' : (ratio > 0.25 ? '#ffe066' : '#ff6454'));
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.roundRect(cx - bw / 2 + 1, cy + 1, Math.max(2, (bw - 2) * ratio), bh - 2, 3); ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.fillRect(cx - bw / 2 + 2, cy + 1.5, Math.max(1, (bw - 4) * ratio), 2);
        ctx.font = '900 7.5px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 2.4; ctx.strokeStyle = '#242c44';
        const txt = `🐉 ${Math.max(0, Math.ceil(hp))}/${maxHp}`;
        ctx.strokeText(txt, cx, cy + bh + 9);
        ctx.fillStyle = '#fffdf4';
        ctx.fillText(txt, cx, cy + bh + 9);
        ctx.restore();
      };

      if (game.player.dragon?.state === 'hatched') {
        const pDr = game.player.dragon;
        const sw = Math.sin((b.dragonSwoop || 0) * Math.PI);
        const sp = pDr.species || game.islandStyle?.id || 'emerald';
        const dTheme = dragonThemeBySpecies(sp);
        const ox = 62, oy = -115;
        const dx = playerSpot.x + ox + sw * 68;
        const dy = playerSpot.y + oy - sw * 42;
        if (sw > 0.08) {
          ctx.save();
          ctx.strokeStyle = `rgba(${dTheme.glow}, ${sw * 0.78})`;
          ctx.lineWidth = 5.5 * sw;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(playerSpot.x + ox, playerSpot.y + oy);
          ctx.quadraticCurveTo(dx - 24, dy + 16, dx, dy);
          ctx.stroke();
          ctx.restore();
          drawDragonBattleBreath(dx + 16, dy - 4, enemySpot.x, enemySpot.y - 72, sw, sp, now);
        }
        drawDragon(dx, dy, 1.32, false, now, false, false, sp);
        drawDragonMiniHp(dx, dy + 34, pDr.hp, pDr.maxHp, false);
      }

      // Rival's Living Unique Dragon (MAX 1! + Enemy Swoop Trail & Breath Beam + Crisp Mini HP Bar!)
      if (enemy.dragon?.state === 'hatched') {
        const eDr = enemy.dragon;
        const esw = Math.sin((b.enemyDragonSwoop || 0) * Math.PI);
        const sp = eDr.species || game.islandStyle?.id || 'emerald';
        const dTheme = dragonThemeBySpecies(sp);
        const eox = enemySpot.x + 50, eoy = enemySpot.y - 102;
        const edx = eox - esw * 64;
        const edy = eoy + esw * 34;
        if (esw > 0.08) {
          ctx.save();
          ctx.strokeStyle = `rgba(${dTheme.glow}, ${esw * 0.78})`;
          ctx.lineWidth = 5 * esw;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(eox, eoy);
          ctx.quadraticCurveTo(edx + 22, edy - 14, edx, edy);
          ctx.stroke();
          ctx.restore();
          drawDragonBattleBreath(edx - 16, edy + 4, playerSpot.x, playerSpot.y - 78, esw, sp, now);
        }
        drawDragon(edx, edy, 1.06, true, now + 220, false, false, sp);
        drawDragonMiniHp(edx, edy + 28, eDr.hp, eDr.maxHp, true);
      }
      // Mythic Bastone-Bacchetta Draconico Summoned Celestial Golden Dragons + Rotating Gold-Amethyst Summoning Rune Circle!
      if ((b.mythicSummon || 0) > 0) {
        const pr = 1 - b.mythicSummon;
        const mAlpha = clamp(Math.sin(pr * Math.PI) * 1.4, 0, 1);
        ctx.save();
        ctx.globalAlpha = mAlpha;
        // Rotating gold-amethyst celestial summoning circle in the sky
        const rx = playerSpot.x + 56, ry = playerSpot.y - 118;
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(now / 360);
        const cg = ctx.createRadialGradient(0, 0, 4, 0, 0, 56);
        cg.addColorStop(0, 'rgba(255, 242, 168, 0.42)');
        cg.addColorStop(0.6, 'rgba(196, 126, 255, 0.24)');
        cg.addColorStop(1, 'rgba(196, 126, 255, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath(); ctx.arc(0, 0, 56, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffe875'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#e0aaff'; ctx.lineWidth = 1.8;
        ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        // Hexagram rune geometry inside circle
        ctx.strokeStyle = 'rgba(255, 240, 164, 0.72)'; ctx.lineWidth = 1.4;
        for (let t0 = 0; t0 < 2; t0++) {
          ctx.beginPath();
          for (let k = 0; k < 3; k++) {
            const a = (k * Math.PI * 2) / 3 + t0 * Math.PI;
            const px = Math.cos(a) * 38, py = Math.sin(a) * 38;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath(); ctx.stroke();
        }
        ctx.restore();

        // Celestial violet-gold starlight ribbons behind the twin mythic dragons
        const m1x = playerSpot.x + 20 + pr * 195, m1y = playerSpot.y - 125 - pr * 82;
        const m2x = playerSpot.x - 10 + pr * 210, m2y = playerSpot.y - 82 - pr * 105;
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(224, 170, 255, 0.65)'; ctx.lineWidth = 10;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(m1x, m1y); ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 236, 150, 0.85)'; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.moveTo(rx, ry + 12); ctx.lineTo(m2x, m2y); ctx.stroke();
        drawDragon(m1x, m1y, 1.45, false, now, false, true);
        drawDragon(m2x, m2y, 1.15, false, now + 140, false, true);

        // Golden celestial shockwave as the twin dragons sweep through the rival!
        if (pr > 0.42) {
          const impM = clamp((pr - 0.42) / 0.58, 0, 1);
          ctx.strokeStyle = '#ffe875'; ctx.lineWidth = 4.5 * (1 - impM);
          ctx.beginPath(); ctx.arc(enemySpot.x, enemySpot.y - 74, 14 + impM * 78, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = '#d68fff'; ctx.lineWidth = 2.6 * (1 - impM);
          ctx.beginPath(); ctx.arc(enemySpot.x, enemySpot.y - 74, 8 + impM * 56, 0, Math.PI * 2); ctx.stroke();
          if (impM < 0.45) drawSparkleStar(enemySpot.x, enemySpot.y - 74, 42 * (1 - impM / 0.45), '#fff6c2', 1);
        }
        ctx.restore();
      }

      if (b.enemyShield) {
        drawRunicShield(enemySpot.x, enemySpot.y - 68, 46, 60, now, true);
      }

      if (b.playerShield) {
        drawRunicShield(playerSpot.x, playerSpot.y - 82, 56, 72, now, false);
      }

      const fx = game.lastFx;
      if (fx && fx.time < 1.05) {
        const t = clamp(fx.time / 1.05, 0, 1);
        const vfxIm = IMG[`vfx_${fx.element}`];
        const parallelVfx = IMG.vfx_parallel;
        const isHeal = fx.type === 'heal';
        const from = fx.type === 'enemy' ? { x: enemySpot.x - 10, y: enemySpot.y - 75 } : { x: playerSpot.x + 28, y: playerSpot.y - 108 };
        const to = fx.type === 'enemy' ? { x: playerSpot.x, y: playerSpot.y - 80 } : { x: enemySpot.x, y: enemySpot.y - 72 };
        const f = clamp(t / 0.45, 0, 1);
        const fxX = isHeal ? playerSpot.x : from.x + (to.x - from.x) * f;
        const fxY = isHeal ? playerSpot.y - 85 : from.y + (to.y - from.y) * f - Math.sin(f * Math.PI) * 32;

        if (!isHeal && f >= 0.96 && !fx.burstDone) {
          fx.burstDone = true;
          spawnParticles(to.x, to.y, fx.color, 18, 95, 4.2, false);
          spawnParticles(to.x, to.y, '#fffdf4', 8, 65, 2.8, false);
        }

        const alpha = t > 0.72 ? clamp((1 - t) / 0.28, 0, 1) : 1;
        const sz = isHeal ? 124 + t * 50 : (t < 0.45 ? 76 : 122 + (t - 0.45) * 65);

        ctx.save(); ctx.globalAlpha = alpha;
        // Dedicated bespoke elemental spell VFX layered with vfx_parallel / vfx sprites!
        drawElementalBattleVfx(fx, from, to, fxX, fxY, t, f, now);

        // Luminous elemental comet trail while spell travels
        if (!isHeal && t < 0.46) {
          const prevF = Math.max(0, f - 0.16);
          const tx0 = from.x + (to.x - from.x) * prevF;
          const ty0 = from.y + (to.y - from.y) * prevF - Math.sin(prevF * Math.PI) * 32;
          const tg = ctx.createLinearGradient(tx0, ty0, fxX, fxY);
          tg.addColorStop(0, `${fx.color}00`);
          tg.addColorStop(1, `${fx.color}bb`);
          ctx.strokeStyle = tg; ctx.lineWidth = 10; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(tx0, ty0); ctx.lineTo(fxX, fxY); ctx.stroke();
        }
        // Dual shockwave + snappy cel-shaded starburst on impact!
        if (!isHeal && t > 0.42) {
          const imp = clamp((t - 0.42) / 0.5, 0, 1);
          ctx.strokeStyle = fx.color; ctx.lineWidth = 4.5 * (1 - imp);
          ctx.beginPath(); ctx.arc(to.x, to.y, 14 + imp * 72, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = `rgba(255, 253, 244, ${(1 - imp) * 0.9})`; ctx.lineWidth = 2.4 * (1 - imp);
          ctx.beginPath(); ctx.arc(to.x, to.y, 8 + imp * 52, 0, Math.PI * 2); ctx.stroke();
          if (imp < 0.36) {
            const flashP = 1 - imp / 0.36;
            drawSparkleStar(to.x, to.y, 38 * flashP + 12, '#fffdf4', flashP * 0.92);
          }
        }
        ctx.translate(fxX, fxY);
        ctx.rotate(isHeal ? t * 1.6 : Math.sin(now / 55) * 0.16);
        if (ready(parallelVfx)) {
          const index = IMPACT_ATLAS_INDEX[fx.element] ?? 0;
          const cellW = parallelVfx.naturalWidth / 3;
          const cellH = parallelVfx.naturalHeight / 2;
          const col = index % 3;
          const row = Math.floor(index / 3);
          ctx.drawImage(parallelVfx, col * cellW, row * cellH, cellW, cellH, -sz / 2, -sz / 2, sz, sz);
        } else if (ready(vfxIm)) ctx.drawImage(vfxIm, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }

      for (const pt of game.particles) {
        if (pt.worldSpace) continue;
        ctx.save(); ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
        ctx.fillStyle = pt.color; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }

      // 120ms High-Impact Radial Anime Flash centered on struck combatant!
      if ((b.impactFlash || 0) > 0) {
        const fp = clamp(b.impactFlash / 0.12, 0, 1);
        const fxC = b.impactSide === 'player' ? playerSpot.x : enemySpot.x;
        const fyC = b.impactSide === 'player' ? playerSpot.y - 84 : enemySpot.y - 72;
        ctx.save();
        const flg = ctx.createRadialGradient(fxC, fyC, 6, fxC, fyC, 210);
        flg.addColorStop(0, `rgba(255, 255, 255, ${0.72 * fp})`);
        flg.addColorStop(0.45, `${b.impactColor || '#ffe875'}${Math.round(fp * 110).toString(16).padStart(2, '0')}`);
        flg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = flg;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        ctx.restore();
      }

      const df = b.damageFloat;
      if (df && df.time < 1.05) {
        const isE = df.side === 'enemy';
        const dx = isE ? enemySpot.x : playerSpot.x;
        const dy = (isE ? enemySpot.y - 144 : playerSpot.y - 168) - df.time * 40;
        const pop = df.time < 0.14 ? 0.7 + (df.time / 0.14) * 0.45 : 1.0;
        const fade = clamp((1.05 - df.time) / 0.28, 0, 1);
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(dx, dy); ctx.scale(pop, pop); ctx.textAlign = 'center';
        ctx.font = df.critical ? '900 32px system-ui, sans-serif' : '900 25px system-ui, sans-serif';
        ctx.lineWidth = 5.5; ctx.strokeStyle = '#242c44';
        ctx.strokeText(df.text, 0, 0); ctx.fillStyle = df.color; ctx.fillText(df.text, 0, 0);
        if (df.sub) {
          ctx.font = '900 12px system-ui, sans-serif'; ctx.lineWidth = 3.5;
          ctx.strokeText(df.sub, 0, -24); ctx.fillStyle = '#ffe875'; ctx.fillText(df.sub, 0, -24);
        }
        ctx.restore();

        // Tilted Japanese Shonen Manga Onomatopoeia Callout on Critical / SUPER / MAX / Dragon hits!
        const sfxText = df.sfxWord || ((df.critical || df.sub) ? (MANGA_SFX[df.element] || 'ドーン!!') : '');
        if (sfxText && df.time < 0.78) {
          const spop = df.time < 0.12 ? 0.55 + (df.time / 0.12) * 0.62 : 1.05;
          const sfade = clamp((0.78 - df.time) / 0.22, 0, 1);
          const sx = isE ? clamp(enemySpot.x - 62, 68, VIEW_W - 68) : clamp(playerSpot.x + 68, 68, VIEW_W - 68);
          const sy = (isE ? enemySpot.y - 118 : playerSpot.y - 134) - df.time * 18;
          ctx.save();
          ctx.globalAlpha = sfade;
          ctx.translate(sx, sy);
          ctx.rotate(isE ? -0.19 : 0.16);
          ctx.scale(spop, spop);
          ctx.textAlign = 'center';
          ctx.font = '900 italic 22px "Hiragino Kaku Gothic ProN", "Yu Gothic", system-ui, sans-serif';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 6;
          ctx.strokeStyle = '#242c44';
          ctx.strokeText(sfxText, 0, 0);
          const tg = ctx.createLinearGradient(0, -18, 0, 4);
          tg.addColorStop(0, '#fff9c4');
          tg.addColorStop(0.55, '#ffd447');
          tg.addColorStop(1, '#ff7746');
          ctx.fillStyle = tg;
          ctx.fillText(sfxText, 0, 0);
          ctx.restore();
        }
      }

      // Shonen Manga radial impact speedlines on Critical, SUPER x1.4, and MAX x1.5 hits!
      if ((b.speedlines || 0) > 0) {
        const slAlpha = clamp(b.speedlines / 0.55, 0, 1) * 0.55;
        ctx.save();
        ctx.translate(VIEW_W * 0.52, VIEW_H * 0.48);
        for (let si = 0; si < 28; si++) {
          const ang = (si / 28) * Math.PI * 2 + Math.floor(now / 55) * 0.12;
          const rIn = 118 + (si % 3) * 18;
          const rOut = 340;
          ctx.fillStyle = si % 3 === 0 ? `rgba(255, 232, 128, ${slAlpha})` : `rgba(255, 253, 244, ${slAlpha * 0.8})`;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * rIn, Math.sin(ang) * rIn);
          ctx.lineTo(Math.cos(ang - 0.032) * rOut, Math.sin(ang - 0.032) * rOut);
          ctx.lineTo(Math.cos(ang + 0.032) * rOut, Math.sin(ang + 0.032) * rOut);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // ---- MAIN LOOP ----
  function frame(now) {
    if (game.paused) { game.loopRunning = false; return; }
    const dt = Math.min(0.04, Math.max(0, (now - game.lastFrame) / 1000 || 0));
    game.lastFrame = now;

    if (game.state === 'drop') updateDrop(dt);
    else if (game.state === 'world') updateWorld(dt);
    else if (game.state === 'interior') updateInterior(dt);
    else if (game.state === 'encounter') updateEncounter(dt);
    else if (game.state === 'battle') {
      updateParticles(dt);
      if (game.lastFx) game.lastFx.time += dt;
      if (game.battle) tickBattleTimers(game.battle, dt);
      if (game.battle) {
        game.battle.introT += dt;
        game.battle.playerLunge = Math.max(0, game.battle.playerLunge - dt * 3.8);
        game.battle.enemyLunge = Math.max(0, game.battle.enemyLunge - dt * 3.8);
        game.battle.dragonSwoop = Math.max(0, (game.battle.dragonSwoop || 0) - dt * 2.6);
        game.battle.enemyDragonSwoop = Math.max(0, (game.battle.enemyDragonSwoop || 0) - dt * 2.6);
        game.battle.mythicSummon = Math.max(0, (game.battle.mythicSummon || 0) - dt * 1.6);
        game.battle.speedlines = Math.max(0, (game.battle.speedlines || 0) - dt);
        game.battle.impactFlash = Math.max(0, (game.battle.impactFlash || 0) - dt);
        game.battle.flash = Math.max(0, game.battle.flash - dt);
        game.battle.enemyFlash = Math.max(0, game.battle.enemyFlash - dt);
        game.battle.shake = Math.max(0, game.battle.shake - dt * 18);
        if (game.battle.damageFloat) game.battle.damageFloat.time += dt;
        // Failsafe watchdog so battle turn lock (busy) can NEVER soft-lock!
        if (game.battle.busy) {
          game.battle.busyElapsed = (game.battle.busyElapsed || 0) + dt;
          if (game.battle.busyElapsed > 4.2) {
            clearBattleTimers(game.battle);
            game.battle.busy = false;
            game.battle.busyElapsed = 0;
            updateBattleHUD();
            buildMoveButtons();
          }
        } else {
          game.battle.busyElapsed = 0;
        }
        if (settings.reduceMotion) {
          // Riduci Animazioni: no screen shake, speedlines or full-screen impact flashes
          game.battle.shake = 0;
          game.battle.speedlines = 0;
          game.battle.impactFlash = 0;
        }
      }
    }

    if (game.state === 'drop') { drawWorld(now); drawDropMap(now); }
    else if (game.state === 'world' || game.state === 'encounter' || game.state === 'end') drawWorld(now);
    else if (game.state === 'interior') drawInteriorScene(now);
    else if (game.state === 'battle') drawBattleScene(now);

    if (now > game.noticeUntil) $('#notice').classList.remove('visible');
    if (now > game.killFeedUntil && $('#killFeed')) $('#killFeed').hidden = true;
    requestAnimationFrame(frame);
  }

  function startLoop() {
    if (game.loopRunning) return;
    game.loopRunning = true;
    requestAnimationFrame((t) => { game.lastFrame = t; requestAnimationFrame(frame); });
  }

  // ---- PAUSE & APP LIFECYCLE ----
  const PAUSABLE_STATES = ['world', 'interior', 'encounter', 'battle'];
  function pauseGame(showOverlay = true) {
    if (game.paused || !PAUSABLE_STATES.includes(game.state)) return false;
    game.paused = true;
    resetInput();
    closeEmotePicker();
    SFX.pauseAll?.();
    if (showOverlay) $('#pauseOverlay').hidden = false;
    return true;
  }
  function resumeGame() {
    if (!game.paused) return;
    $('#pauseOverlay').hidden = true;
    $('#settingsOverlay').hidden = true;
    game.paused = false;
    resetInput();
    SFX.resumeAll?.();
    startLoop();
  }
  function returnToLobby() {
    clearBattleTimers(game.battle);
    game.battle = null;
    game.encounter = null;
    game.drop = null;
    game.paused = false;
    SFX.resumeAll?.();
    SFX.setMusic('none');
    resetInput();
    ['#pauseOverlay', '#settingsOverlay', '#bagOverlay', '#codexOverlay', '#masterOverlay', '#endOverlay', '#dropOverlay', '#lumaDialog', '#battlePanel', '#killFeed', '#obeliskSummonBtn'].forEach((s) => { if ($(s)) $(s).hidden = true; });
    $('#encounterWipe').classList.remove('flash');
    game.state = 'setup';
    game.mode = 'setup';
    $('#gameShell').hidden = true;
    $('#setup').hidden = false;
    renderProfilePill();
    startLoop();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(true); });
  window.addEventListener('pagehide', () => { pauseGame(true); Store.save(); });

  // ---- SETTINGS MENU ----
  let settingsReturnToPause = false;
  function renderSettings() {
    $('#setMusic').value = String(Math.round(settings.music * 100));
    $('#setSfx').value = String(Math.round(settings.sfx * 100));
    $('#setVoice').value = String(Math.round(settings.voice * 100));
    $('#setMusicVal').textContent = `${Math.round(settings.music * 100)}%`;
    $('#setSfxVal').textContent = `${Math.round(settings.sfx * 100)}%`;
    $('#setVoiceVal').textContent = `${Math.round(settings.voice * 100)}%`;
    $('#qualityPicker').querySelectorAll('[data-quality]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.quality === settings.quality)));
    $('#setReduceMotion').checked = Boolean(settings.reduceMotion);
    const st = Store.data.stats;
    const rk = rankForXp(st.xp);
    $('#statsGrid').innerHTML = `
      <div class="set-stat"><strong>${st.games}</strong><span>PARTITE</span></div>
      <div class="set-stat"><strong>${st.wins}</strong><span>VITTORIE</span></div>
      <div class="set-stat"><strong>${st.best ? `#${st.best}` : '—'}</strong><span>MIGLIOR POSTO</span></div>
      <div class="set-stat"><strong>${st.kos}</strong><span>KO TOTALI</span></div>
      <div class="set-stat wide"><strong>${rk.name} · ${st.xp} XP</strong><span>${rk.next ? `PROSSIMO GRADO: ${rk.next.name.toUpperCase()} A ${rk.next.xp} XP` : 'GRADO MASSIMO RAGGIUNTO'}</span></div>`;
  }
  function openSettings() {
    SFX.uiClick();
    settingsReturnToPause = !$('#pauseOverlay').hidden;
    $('#pauseOverlay').hidden = true;
    resetInput();
    renderSettings();
    $('#settingsOverlay').hidden = false;
  }
  function closeSettings() {
    $('#settingsOverlay').hidden = true;
    Store.save();
    if (settingsReturnToPause && game.paused) $('#pauseOverlay').hidden = false;
    settingsReturnToPause = false;
    SFX.uiClick();
  }
  function onVolumeInput() {
    settings.music = clamp(Number($('#setMusic').value) / 100, 0, 1);
    settings.sfx = clamp(Number($('#setSfx').value) / 100, 0, 1);
    settings.voice = clamp(Number($('#setVoice').value) / 100, 0, 1);
    SFX.setVolumes?.({ music: settings.music, sfx: settings.sfx, voice: settings.voice });
    $('#setMusicVal').textContent = `${Math.round(settings.music * 100)}%`;
    $('#setSfxVal').textContent = `${Math.round(settings.sfx * 100)}%`;
    $('#setVoiceVal').textContent = `${Math.round(settings.voice * 100)}%`;
  }
  ['#setMusic', '#setSfx', '#setVoice'].forEach((s) => {
    $(s).addEventListener('input', onVolumeInput);
    $(s).addEventListener('change', () => { Store.save(); SFX.uiClick(); });
  });
  $('#qualityPicker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quality]');
    if (!btn || !QUALITY_LEVELS.includes(btn.dataset.quality)) return;
    settings.quality = btn.dataset.quality;
    applyQuality();
    Store.save();
    renderSettings();
    SFX.uiClick();
    // Redraw once so the new resolution is visible even while paused
    if (game.paused && game.state === 'battle') drawBattleScene(performance.now());
    else if (game.paused && game.state === 'interior') drawInteriorScene(performance.now());
    else if (game.paused && game.player) drawWorld(performance.now());
  });
  $('#setReduceMotion').addEventListener('change', (e) => {
    settings.reduceMotion = Boolean(e.target.checked);
    applyQuality();
    Store.save();
    SFX.uiClick();
  });
  $('#resetStatsBtn').addEventListener('click', () => {
    if (!window.confirm('Azzerare tutte le statistiche, XP e Grado Mago?')) return;
    Store.resetStats();
    renderSettings();
    renderProfilePill();
    SFX.uiClick();
  });
  $('#settingsCloseBtn').addEventListener('click', closeSettings);
  $('#setupSettingsBtn').addEventListener('click', openSettings);
  $('#hudSettingsBtn').addEventListener('click', () => { pauseGame(true); openSettings(); });
  $('#hudPauseBtn').addEventListener('click', () => { SFX.uiClick(); pauseGame(true); });
  $('#battlePauseBtn').addEventListener('click', () => { SFX.uiClick(); pauseGame(true); });
  $('#resumeBtn').addEventListener('click', () => { resumeGame(); SFX.uiClick(); });
  $('#pauseSettingsBtn').addEventListener('click', openSettings);
  $('#pauseLobbyBtn').addEventListener('click', () => { SFX.uiClick(); returnToLobby(); });

  // ---- PROFILE: LIFETIME STATS, XP & MAGE RANK ----
  function renderProfilePill() {
    const el = $('#profilePill');
    if (!el) return;
    const st = Store.data.stats;
    const rk = rankForXp(st.xp);
    el.innerHTML = `<img class="ui-ico" src="assets/ui/ui_star.png" alt="" />${rk.name.toUpperCase()} · ${st.xp} XP · <img class="ui-ico" src="assets/ui/ui_crown.png" alt="" />${st.wins}`;
  }
  function recordMatchResult(won, placement) {
    const st = Store.data.stats;
    const kos = game.player?.kills || 0;
    const missionsTotal = (game.missions || []).length || 3;
    const missionsDone = (game.missions || []).filter((m) => m.done).length;
    const missionXp = missionsDone * MISSION_XP;
    const xp = 20 + kos * 15 + Math.max(0, 101 - placement) + (won ? 100 : 0) + missionXp;
    const before = rankForXp(st.xp);
    st.games += 1;
    if (won) st.wins += 1;
    st.best = st.best ? Math.min(st.best, placement) : placement;
    st.kos += kos;
    st.xp += xp;
    Store.save();
    const after = rankForXp(st.xp);
    renderProfilePill();
    return { xp, missionXp, missionsDone, missionsTotal, rankUp: after.idx > before.idx ? after.name : null, rank: after.name };
  }

  // ---- ANALOG VIRTUAL JOYSTICK ----
  function initJoystick() {
    const zone = $('#joystickZone');
    const knob = $('#joystickKnob');
    const maxR = 28;
    let activeId = null;

    const updateFromPoint = (clientX, clientY) => {
      const rect = zone.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width / 2);
      const dy = clientY - (rect.top + rect.height / 2);
      const clamped = Math.min(Math.hypot(dx, dy), maxR);
      const ang = Math.atan2(dy, dx);
      const kx = Math.cos(ang) * clamped, ky = Math.sin(ang) * clamped;
      knob.style.transform = `translate(${kx}px, ${ky}px)`;
      joyInput.active = true; joyInput.vx = kx / maxR; joyInput.vy = ky / maxR;
    };

    const resetJoy = () => {
      activeId = null; joyInput.active = false; joyInput.vx = 0; joyInput.vy = 0;
      knob.style.transform = 'translate(0px, 0px)';
    };

    zone.addEventListener('pointerdown', (e) => {
      if (game.state !== 'world' && game.state !== 'interior') return;
      if (game.paused || anyBlockingOverlay()) return;
      SFX.init(); e.preventDefault(); activeId = e.pointerId;
      zone.setPointerCapture?.(e.pointerId);
      updateFromPoint(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => { if (activeId === e.pointerId) updateFromPoint(e.clientX, e.clientY); });
    zone.addEventListener('pointerup', (e) => { if (activeId === e.pointerId) resetJoy(); });
    zone.addEventListener('pointercancel', resetJoy);
    zone.addEventListener('lostpointercapture', resetJoy);
  }

  function resetInput() {
    Object.keys(keyInput).forEach((k) => { keyInput[k] = false; });
    joyInput.active = false; joyInput.vx = 0; joyInput.vy = 0;
    $('#joystickKnob').style.transform = 'translate(0px, 0px)';
  }

  // ---- EVENTS ----
  $('#startButton').addEventListener('click', startGame);
  $('#againButton').addEventListener('click', () => {
    resetInput();
    startGame();
  });
  $('#endLobbyBtn').addEventListener('click', () => {
    SFX.uiClick();
    returnToLobby();
  });
  $('#activePowerBtn').addEventListener('click', cycleActivePower);
  $('#ownedElements').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-owned]');
    if (btn) setActivePower(btn.dataset.owned);
  });
  $('#switchElemBtn').addEventListener('click', () => {
    if (game.state === 'battle' && game.battle && !game.battle.busy && (game.player?.moves?.length || 0) >= 4) {
      SFX.uiClick();
      game.battle.defendSlotMode = !game.battle.defendSlotMode;
      buildMoveButtons();
      return;
    }
    cycleActivePower();
  });
  $('#escapeBtn').addEventListener('click', escapeBattle);
  $('#bagButton').addEventListener('click', openBagModal);
  $('#bagCloseBtn').addEventListener('click', closeBagModal);
  $('#setupCodexBtn').addEventListener('click', openCodexModal);
  $('#codexButton').addEventListener('click', openCodexModal);
  $('#codexCloseBtn').addEventListener('click', closeCodexModal);
  if ($('#masterCloseBtn')) $('#masterCloseBtn').addEventListener('click', () => { SFX.uiClick(); closeMasterModal(); });
  if ($('#masterTipBtn')) $('#masterTipBtn').addEventListener('click', () => {
    closeMasterModal();
    const tip = LUMA_TIPS[game.lumaTipIdx % LUMA_TIPS.length];
    game.lumaTipIdx++;
    openLumaDialog(tip);
  });
  if ($('#masterLearnList')) $('#masterLearnList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-master-learn]');
    if (!btn || btn.disabled) return;
    const elem = btn.dataset.masterLearn;
    if ((game.player?.moves?.length || 0) >= 4) {
      masterPendingLearnElem = elem;
      SFX.uiClick();
      renderMasterModal();
      return;
    }
    if (learnOrUpgradeMove(game.player, elem, false)) {
      SFX.pickup(true);
      progressMission('learn', 1);
      showNotice(`📖 Hai imparato ${powerById(elem).moves[0].name} (${powerById(elem).name} LV.1) per 2♦!`, 2400);
      renderMasterModal();
      updateHUD();
    }
  });
  if ($('#masterLearnedList')) $('#masterLearnedList').addEventListener('click', (e) => {
    const repBtn = e.target.closest('[data-master-replace]');
    if (repBtn && masterPendingLearnElem) {
      const idx = Number(repBtn.dataset.masterReplace);
      const elem = masterPendingLearnElem;
      masterPendingLearnElem = null;
      if (learnOrUpgradeMove(game.player, elem, false, idx)) {
        SFX.pickup(true);
        progressMission('learn', 1);
        showNotice(`📖 Mossa sostituita con ${powerById(elem).moves[0].name} (2♦)!`, 2400);
      }
      renderMasterModal();
      updateHUD();
      return;
    }
    const upBtn = e.target.closest('[data-master-upgrade]');
    if (!upBtn || upBtn.disabled) return;
    const elem = upBtn.dataset.masterUpgrade;
    if (learnOrUpgradeMove(game.player, elem, true)) {
      const mv = game.player.moves.find((m) => m.elem === elem);
      SFX.pickup(true);
      showNotice(`✨ ${powerById(elem).name} evoluto a LV.${mv.level} ${MOVE_TIER_LABEL[mv.level - 1]} (3♦)!`, 2400);
      renderMasterModal();
      updateHUD();
    }
  });
  if ($('#obeliskSummonBtn')) $('#obeliskSummonBtn').addEventListener('click', () => {
    if (game.state !== 'world' || !game.player) return;
    const cost = getObeliskSummonCost();
    if (!summonDragonAtObelisk(game.player)) {
      SFX.cantBuild();
      showNotice(`Servono ${cost}♦ per evocare il Drago all'Obelisco! Ne hai ${totalGems(game.player.gems)}♦.`, 2200);
    }
  });
  $('#codexList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-codex-power]');
    if (!btn || btn.disabled) return;
    setActivePower(btn.dataset.codexPower);
    renderCodexModal();
  });
  $('#dragonRideBtn').addEventListener('click', toggleRideDragon);
  $('#weaponList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-weapon]');
    if (!btn) return;
    SFX.uiClick();
    game.player.equippedWeapon = btn.dataset.weapon;
    renderBagModal();
    updateHUD();
  });
  $('#dragonBox').addEventListener('click', (e) => {
    if (e.target.closest('#bagRideBtn')) toggleRideDragon();
    if (e.target.closest('#bagStoreBtn')) toggleDragonInBag();
  });
  $('#jumpButton').addEventListener('click', triggerJump);
  $('#dashButton').addEventListener('click', triggerDash);
  $('#contextAction').addEventListener('click', interactContext);
  $('#swimButton').addEventListener('click', toggleSwim);
  $('#drinkButton').addEventListener('click', drinkWater);
  $('#lumaCloseBtn').addEventListener('click', closeLumaDialog);
  $('#emoteButton').addEventListener('click', () => {
    if ((game.state !== 'world' && game.state !== 'interior') || game.player.hidden) return;
    SFX.uiClick();
    const pk = $('#emotePicker'); pk.hidden = !pk.hidden;
    $('#emoteButton').setAttribute('aria-expanded', String(!pk.hidden));
  });
  $('#emotePicker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-emote]');
    if (btn) sendEmote(btn.dataset.emote);
  });
  $('#moveGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-move]');
    if (btn) useMove(Number(btn.dataset.move));
  });

  window.addEventListener('blur', resetInput);
  const anyBlockingOverlay = () => !$('#codexOverlay').hidden || !$('#settingsOverlay').hidden || !$('#pauseOverlay').hidden || !$('#dropOverlay').hidden || Boolean($('#masterOverlay') && !$('#masterOverlay').hidden);
  window.addEventListener('keydown', (e) => {
    const lk = (e.key || '').toLowerCase();
    // Ignore OS key-repeat on one-shot actions (interact, jump, bag, codex, pause)
    if (e.repeat && (['e', 'i', 'g', 'p', ' '].includes(lk) || e.code === 'Space')) { e.preventDefault(); return; }
    if (game.state === 'drop' && !$('#dropOverlay').hidden) {
      if (e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); confirmDrop(); }
      return;
    }
    if ($('#customizeDrawer') && !$('#customizeDrawer').hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closeCustomizeDrawer(); }
      return;
    }
    if (game.state === 'setup' && $('#settingsOverlay').hidden && $('#codexOverlay').hidden) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); $('#heroPrevBtn')?.click(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); $('#heroNextBtn')?.click(); return; }
    }
    if ($('#masterOverlay') && !$('#masterOverlay').hidden) {
      if (e.key === 'Escape' || lk === 'e') { e.preventDefault(); closeMasterModal(); }
      return;
    }
    if (!$('#settingsOverlay').hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closeSettings(); }
      return;
    }
    if (!$('#pauseOverlay').hidden || game.paused) {
      if (e.key === 'Escape' || lk === 'p') { e.preventDefault(); resumeGame(); }
      return;
    }
    if (lk === 'p' && PAUSABLE_STATES.includes(game.state)) { e.preventDefault(); pauseGame(true); return; }
    const codexOpen = !$('#codexOverlay').hidden;
    if (codexOpen) {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'g') {
        e.preventDefault();
        closeCodexModal();
      }
      return;
    }
    const bagOpen = !$('#bagOverlay').hidden;
    if (bagOpen) {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'i') {
        e.preventDefault();
        closeBagModal();
      }
      return;
    }
    const km = { ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right' };
    if (km[e.key] && (game.state === 'world' || game.state === 'interior')) { e.preventDefault(); keyInput[km[e.key]] = true; }
    if (game.state === 'battle') {
      const mIdx = { '1': 0, '2': 1, '3': 2, '4': 3 }[e.key];
      if (mIdx !== undefined) { e.preventDefault(); useMove(mIdx); return; }
      if (e.key === 'Escape' && (game.battle?.attackedOnce || !hasPlayableAttack(game.player)) && !game.battle?.busy) { e.preventDefault(); escapeBattle(); return; }
    } else {
      const ek = { '1': 'wave', '2': 'cool', '3': 'laugh', '4': 'sparkle' };
      if (ek[e.key]) sendEmote(ek[e.key]);
    }
    if (e.key.toLowerCase() === 'e' && (game.state === 'world' || game.state === 'interior')) { e.preventDefault(); interactContext(); }
    if (e.key.toLowerCase() === 'q' && game.state === 'world') { e.preventDefault(); toggleSwim(); }
    if (e.key.toLowerCase() === 'f' && game.state === 'world') { e.preventDefault(); drinkWater(); }
    if (e.code === 'Space' && (game.state === 'world' || game.state === 'interior')) { e.preventDefault(); triggerJump(); }
    if (e.key.toLowerCase() === 'j' && (game.state === 'world' || game.state === 'interior')) { e.preventDefault(); triggerJump(); }
    if (e.key === 'Shift' && game.state === 'world') { e.preventDefault(); triggerDash(); }
    if (e.key.toLowerCase() === 'i' && (game.state === 'world' || game.state === 'interior')) {
      e.preventDefault();
      openBagModal();
    }
    if (e.key.toLowerCase() === 'g' && (game.state === 'world' || game.state === 'interior' || game.state === 'setup')) {
      e.preventDefault();
      openCodexModal();
    }
    if (e.key.toLowerCase() === 'r' && (game.state === 'world' || game.state === 'interior')) { e.preventDefault(); toggleRideDragon(); }
    if (e.key.toLowerCase() === 'c' && (game.state === 'world' || game.state === 'battle')) cycleActivePower();
  });
  window.addEventListener('keyup', (e) => {
    const km = { ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right' };
    if (km[e.key]) keyInput[km[e.key]] = false;
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {});
    });
  }

  buildSetupUI();
  initJoystick();
  initDropControls();
  startLoop();
})();
