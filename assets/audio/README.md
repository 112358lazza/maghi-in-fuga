# Colonne Sonore & Voci Giapponesi — Maghi in Fuga (v3.0)

## 1. Colonne Sonore v2 — Stile Japanese Game-Pop × Zelda × Minecraft (Google Flow Music)
Salva i 3 file MP3 scaricati da Google Flow Music direttamente dentro `/Users/lazza_mac/Documents/edo-synergy/assets/audio/` (il motore in `audio.js` riconosce automaticamente i nomi originali di Flow Music o `bgm_*.mp3` con crossfade fluido):

1. **Esplorazione Isola (Overworld Game-Pop × Zelda × Minecraft)** — `Maghi in Fuga v2 - Overworld GamePop.mp3` (o `bgm_overworld.mp3`)
   - Link Flow Music: https://www.flowmusic.app/song/4581505a-d31c-402d-b774-4ee47f8d3f90
2. **Battaglia (Battle Game-Pop × Pokémon × Zelda)** — `Maghi in Fuga v2 - Battle GamePop.mp3` (o `bgm_battle.mp3`)
   - Link Flow Music: https://www.flowmusic.app/song/e2a3ec07-3a6e-473c-bb84-61711a1755d6
3. **Rifugio (Refuge Zelda × Minecraft)** — `Maghi in Fuga v2 - Refuge Zelda Minecraft.mp3` (o `bgm_refuge.mp3`)
   - Link Flow Music: https://www.flowmusic.app/song/0639a5d5-266d-4521-97a2-2fde8370a1df

## 2. Versi & Urla Anime in Giapponese (`assets/audio/voices/`)
I 13 file audio base (`*.m4a`) sono già inclusi e attivi in `assets/audio/voices/`.
Per sostituirli con voci seiyuu create con **VOICEVOX** (app gratuita macOS), **ElevenLabs** o **Google AI Studio Gemini TTS**, salva file `.mp3` o `.wav` in `assets/audio/voices/` con questi nomi (`audio.js` dà priorità a `.mp3` → `.wav` → `.m4a`):
`start`, `jump`, `cast_lampo`, `cast_braci`, `cast_rovo`, `cast_brina`, `cast_onda`, `cast_cura`, `ult`, `dragon`, `hit`, `victory`, `ambush`.
