# Maghi in Fuga — Synergy Edition (Antigravity × Codex)

Edizione unificata che fonde la grafica HD-2D, la UI battaglia Pokémon ultra-leggibile e l'audio di **Antigravity** con i rifugi del villaggio, l'NPC Luma, le pozioni di vigore e la ricchezza di mondo di **Codex**, portando le arene di battaglia contestuali a **5 biomi distinti**. Include ora un atlas di impatti magici trasparenti per i cinque elementi e la cura.

## Avvio rapido
Apri `index.html` nel browser oppure avvia un server locale dalla cartella:
```sh
python3 -m http.server 8080
```
Poi apri `http://localhost:8080`.

## Caratteristiche Principali
- **5 Arene Battaglia Dinamiche in base a dove parte il duello**:
  1. `🌿 Prato delle Rune` (`battle_arena_meadow.png`)
  2. `🌊 Baia Costiera` (`battle_arena_shore.png`) — vicino a acqua, spiagge, ponti e isole
  3. `✦ Santuario Antico` (`battle_arena_sanctuary.png`) — piazza centrale o vicino ai 5 monoliti runici
  4. `🌲 Bosco Smeraldo` (`battle_arena_forest.png`) — tra gli alberi o nell'erba alta
  5. `🏡 Piazza del Villaggio` (`battle_arena_village.png`) — vicino ai 4 rifugi al tramonto
- **4 Rifugi del Villaggio visitabili** (*Rifugio della Luna*, *Casa del Corallo*, *Casa delle Erbe*, *Casa dell'Ambra*): interni HD-2D con **NPC Luma** (dialoghi strategici) e **Fontana di Vigore** (`+35 HP` e `+1 Carica` una volta per rifugio).
- **Esplorazione completa**: Pozioni di Vigore (`+25 HP`), Rune elementali, Pergamene potenziamento, isole del tesoro con pietre di guado, cespugli per imboscate stealth, joystick analogico 360° e bussola direzionale del Cerchio di Luce.
- **Duelli Stile Pokémon**: bolla `!` + flash di transizione, piastre HP crema/navy con *ghost bar*, barra Carica a 3 tacche (`MAX ×1.5`), griglia fissa 2×2 con badge `SUPER`/`POCO`, mosse tattiche (Bruciatura, Linfa, Scudo, Carica), cambio elemento al volo (`⇄ CAMBIA`) e audio Web Audio API (`audio.js`).
