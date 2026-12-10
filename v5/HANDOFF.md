# HANDOFF.md — Coordinamento Sinergia Antigravity × Codex

Questo repository (`edo-synergy/`) è la base unificata pensata per il lavoro cooperativo tra **Antigravity** e **Codex**.

## Stato attuale (v3.2 Synergy — App Vera: Fondamenta PWA, Sudden Death, Bot Ponti, Asset 2K Google Flow & Icone Cel-Shaded)
- **Architettura file**:
  - `index.html`, `styles.css`, `audio.js`, `game.js`, `manifest.json`, `service-worker.js` (`maghi-synergy-v3.2`, **Network-First** su HTML/JS/CSS + **Cache-First** su `/assets/`), `assets/` (**223 file, ridotti da 32.9 MB → 13.1 MB** + **13 file audio voci giapponesi** in `assets/audio/voices/` + 3 colonne sonore v2 *Game-Pop × Zelda × Minecraft* pronte su Google Flow Music).
- **Fase 1 — Fondamenta da App Vera**:
  - **Memoria & Preload**: `buildTerrainCanvas()` genera maschere a ¼-res (`768×576`) su canvas singolo riciclato e rilasciato (`~170 MB → ~58 MB` RAM di picco); `#loadingOverlay` con barra progresso, gestione `onerror` e fail-safe 15s; `MAX_PARTICLES = 180` (`90` su Qualità Bassa), `tickHUD()` throttled a ~12 Hz, preset `applyQuality()` (`low`/`medium`/`high`).
  - **Persistenza `Store` (`localStorage` `maghi_synergy_v1`)**: preferenze mago/isola/ritmo, impostazioni audio/qualità/moto ridotto, statistiche cumulative, **XP e 6 Gradi Mago** (`#profilePill` in Lobby + riepilogo XP a fine partita).
  - **Pausa & Impostazioni**: `#pauseOverlay` (`P`, `#hudPauseBtn`, `#battlePauseBtn`, `visibilitychange`/`pagehide`) che congela `rAF`, timer battaglia (`tickBattleTimers`) e `audio.js` (`pauseAll`/`resumeAll`); `#settingsOverlay` con slider separati **Musica / SFX / Voci**, Qualità Grafica, Moto Ridotto e Reset Statistiche.
  - **Mobile / PWA Polish**: safe-area iPhone (`env(safe-area-inset-*)`), `prefers-reduced-motion`, banner `#rotateHint` in landscape, zero sovrapposizioni HUD, `manifest.json` completo (`icon-192`, `icon-512`, `icon-maskable-512`, `apple-touch-icon`).
- **Fase 2 — Gioco Completo & Bilanciamento**:
  - **Endgame *Sudden Death* (`00:00`)**: l'anello scende da `125px → 0px` sull'Obelisco con danno crescente e risoluzione automatica degli ultimi bot (zero stalli); rimosso `stepNpcDuels()` da `updateInterior()` (niente camper nei Rifugi).
  - **Navigazione Ponti Bot & CPU**: `game.bridgeWaypoints` estratti automaticamente per attraversare i ponti su `moonfjord`, `sakura`, `emerald` e `amber`; mappa cespugli `O(1)` `game.bushOccupant` e scan bot scaglionati ogni 4 frame.
  - **Bilanciamento & Fairness**: *Bastone-Bacchetta Draconico* calibrato (`atk: 19`, `crit: 0.20`, `charge: 1`), campioni bot LV.4–5 scalati a `148–177 HP`, agguati cespuglio `64px` con preavviso `0.4s` (`?!` + tremolio, schivabili, Drago lascia ≥1 HP), grazia tempesta **`1.8s`** (`stormGrace`) all'uscita dai duelli.
  - **3 Mini-Missioni & Onboarding**: 3 sfide per partita (`+35 XP` ciascuna), 3 consigli non invasivi nei primi 25s di Tregua alla prima partita, riavvio istantaneo (`#againButton` "RIGIOCA SUBITO") + pulsante secondario `#endLobbyBtn` ("TORNA ALLA LOBBY").
- **Fase 3 — Nuovi Asset 2K Google Flow & Visual Polish**:
  - **Icone UI Cel-Shaded 2K**: 16 icone `96×96` RGBA in `assets/ui/ui_*.png` cablate in Topbar, Manga Locker, HUD, Controlli Azione e Modali + `emblem_victory.png` su schermo vittoria + kit icone PWA 2K.
  - **Nuova Onda Femminile 2K**: `rival_ow_onda.png` + `rival_ow_onda_walk.png` (4 frame) da Google Flow.
  - **Mantelli Direzionali Completi + Nuoto 4 Frame**: tutte le 4 varianti colore (`papavero`, `salvia`, `miele`, `lilla`) coprono `down`/`up`/`right`/`left` (statico + `_walk`) + `_swim_walk` a 4 frame (`getHeroSpriteSet()`).
  - **Piazza del Santuario & Performance**: sostituito il tiling 24×24 con medaglione circolare scolpito in pietra calcarea (zero griglia!), fissato il faro luminoso delle case con porta a nord (`drawHouse()`), aggiunte cache offscreen `GLOW_STAMP_CACHE` e gradienti schermo statici in `drawWorld()`.
- **Sistemi storici preservati al 100%**:
  - 4 Geografie `128×96` (`emerald`, `sakura`, `amber`, `moonfjord`) con 4 Obelischi 2K, 4 Draghi/Uova/Prati, 5 arene battaglia contestuali (`meadow`, `shore`, `sanctuary`, `forest`, `village`), griglia battaglia fissa 2×2 senza scroll con badge `SUPER`/`POCO`, 13 voci anime giapponesi (`assets/audio/voices/*.m4a`), 1-Drago-Max con HP reali, Tregua 35s, muri Legno/Cemento/Ferro distruttibili sbattendoci contro, Salto 2.5D, 4 Rifugi con Luma & Fontana, Grimorio Elementi (`G`).

## Idee pronte per il prossimo passaggio (Codex o Antigravity)
1. **Modularizzazione ES Modules (Fase 4 opzionale)**: dividere `game.js` in `src/config.js`, `src/store.js`, `src/world.js`, `src/ai.js`, `src/battle.js`, `src/render.js`, `src/ui.js`.
2. **File MP3 Colonne Sonore v2**: scaricare i 3 brani v2 generati in Google Flow Music in `assets/audio/` (`overworld_theme.mp3`, `battle_theme.mp3`, `refuge_theme.mp3` — `audio.js` li aggancia in automatico).
3. **Classifica Locale / Achievement Permanenti**: badge sbloccabili legati ai 6 Gradi Mago e alle 4 Isole.

## Regola d'oro per lavorare insieme senza conflitti
- Non rimuovere nessuna delle 5 arene in `ARENAS` (`meadow`, `shore`, `sanctuary`, `forest`, `village`).
- Mantenere sempre la griglia battaglia fissa **2×2 senza scroll** e i badge `SUPER`/`POCO` ad alta leggibilità.
- Aggiornare questo `HANDOFF.md` alla fine di ogni modifica importante.
