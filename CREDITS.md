# Créditos e origem dos arquivos

O que o jogo carrega de terceiros, de onde veio e sob qual licença. Atualizado em 25/12/2026.

## Assets abertos

| O quê | Arquivos | Fonte | Licença |
|---|---|---|---|
| Texturas PBR (cor, normal, rugosidade, oclusão), empacotadas por `scripts/build-surface-textures.mjs` | `public/textures/pbr/*/` | [Poly Haven](https://polyhaven.com) | CC0 |
| Céu HDR | `public/textures/pbr/sky_puresky_1k.hdr` | [Poly Haven](https://polyhaven.com) | CC0 |
| Céu da Dust2 (reflexo e foto) | `public/textures/sky/dust2_1k.hdr`, `public/textures/sky/dust2.webp` | [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky), Poly Haven | CC0 |
| Operadores CT e TR | `public/models/characters/operators.glb` | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (Police_Male_02, Military_Male_04, Male_Adult_05 e Male_Adult_20), com roupa e equipamento montados por `scripts/build-operators.mjs` | MIT, © Microsoft |
| Esqueleto de base dos operadores e referência das curvas da passada. Lido só na montagem do `operators.glb` | `public/models/characters/Soldier.glb` | Exemplos do [three.js](https://github.com/mrdoob/three.js); o personagem é o Vanguard, da Mixamo | MIT (three.js); o personagem segue os termos da Mixamo |
| C4 no chão | `public/models/props/c4.glb` | [StarKnightt/counter-strike-in-browser](https://github.com/StarKnightt/counter-strike-in-browser) | MIT, © 2026 StarKnightt |
| Tiros, passos, impactos, ricochete e explosão | `public/audio/sfx/*.ogg` | [StarKnightt/counter-strike-in-browser](https://github.com/StarKnightt/counter-strike-in-browser), com gravações do Freesound | CC0 (gravações) |
| Barris, containers e maletas | `public/models/props/k-*.glb` | [Kenney](https://kenney.nl) e [Quaternius](https://quaternius.com), via [Touhid-HZ/shooter-asset-library](https://github.com/Touhid-HZ/shooter-asset-library) | CC0 |
| Motor 3D | `three` (npm) | [three.js](https://github.com/mrdoob/three.js) | MIT |

Os `.glb` e `.ogg` acima foram conferidos por hash: são idênticos aos dos repositórios citados. A licença de cada um é a que o
repositório declara. As texturas e o céu têm os nomes do
catálogo da Poly Haven, mas não foram conferidos por hash. O [petroulacl/fps-asset-kit](https://github.com/petroulacl/fps-asset-kit) foi avaliado como fonte de texturas da Poly Haven.

## Feito no projeto

As armas (`public/models/weapons/*.glb`) saem do desenho em `src/v3/engine/render3d/arsenal/`, exportado por `scripts/generate-weapon-glbs.mjs`.
As mãos, as luvas e as mangas são geradas na hora, na mesma pasta. O relevo de metal, madeira, polímero e tecido
(`public/textures/arsenal/detail.webp`) vem de `scripts/bake-arsenal-textures.ts`, sem foto nem arquivo de terceiros.
Os vagões, trilhos e o tapume da Train saem de `trainYard.ts`, em `src/v3/engine/render3d/`, e a escolha dos materiais dos mapas, de `mapSkins.ts`.
Efeitos, letras dos bombsites, céu, horizonte e os sons sintetizados também são código próprio.

## Dados derivados do Counter-Strike 2

**Estes arquivos não são assets abertos.** Eles vêm dos dados do jogo da Valve, extraídos com a ferramenta awpy e convertidos por
`scripts/build-maps3d.py`:

- malha de colisão dos 7 mapas: `public/maps3d/*.bin`;
- imagens de radar: `public/maps3d/*_radar.png`;
- posições e nomes dos callouts: `public/maps3d/*_meta.json`;
- o que é calculado a partir da malha: `*_nav.json`, `*_solids.bin`, `*_light.bin`, `*_shape.bin`, `*_engine.bin`, `*_gi.*`,
  `*_wear.webp` e `*_dress.bin`.

Os ícones de armas, granadas e equipamentos do placar (`src/v3/components/weaponArt.ts`, montado por `scripts/build-weapon-icons.mjs`)
são os do CS2, da Valve.

O que os jogadores fazem no mapa foi medido em demos públicas do PGL Major Singapore 2026: posições, arremessos, lugares de plant,
compras e ritmo do round. Só entram números (`tactics/demoPlaybooks.ts` e os `*_engine.bin`), nunca o arquivo da demo.

`scripts/refine-maps3d.ts` corrige as posições dessa malha (paredes retas, cacos fora) sem trazer nada novo do jogo.

`scripts/optimize-source2-map.ts` sabe converter o export visual de um mapa do CS2 (`*_visual.glb`), mas nenhum arquivo desses está no
repositório. Um `*_visual.glb` feito do jogo leva malhas e texturas da Valve e muda a frase abaixo: decidir o jurídico antes de versionar.

Fora a malha, os radares e os ícones, nada do Counter-Strike é usado: nem textura, nem modelo de personagem ou de arma, nem som. Counter-Strike e CS2 são marcas da Valve Corporation,
que não tem relação com este projeto. Publicar comercialmente com essas malhas e radares pede uma decisão jurídica antes.

## Escudos dos clubes

São marcas de cada organização. Em 24/12/2026 entraram 34 em `public/logos/`, da arte cedida pelo CS Manager
(`public/cards/csm/teams`, na produção), ampliados:

- `betboom`, `fut`, `1win`, `nip`, `hotu`, `sinners`, `magic`, `sangal`, `jijiehao`, `k27`, `nrg`, `bountyhunters` e `shinden`;
- `innercircle`, `nemesis`, `betclic`, `alliance`, `nucleartigeres`, `bcgame`, `metizport`, `phantom`, `voca`, `forzereload`, `state`,
  `betm33`, `eyeballers`, `9ine`, `thehuns`, `astral`, `johnnyspeeds`, `marsborne`, `havu`, `genone` e `fireflux`.

Os que eram pretos ficaram claros para aparecer em fundo escuro (`hotu`, `phantom`, `voca`, `state`, `eyeballers`, `astral` e a parte
preta da `bountyhunters`).

Em 25/12/2026 entraram mais 31, da coleção [playliga/mods](https://github.com/playliga/mods) (repositório GPL-3.0, commit
`90a129c5f7`), recortados e reduzidos para 256 px. A licença cobre a coleção; cada marca continua sendo da organização:

- `100thieves`, `acend`, `aimclub`, `alterego`, `basementboys`, `brute`, `bushidowildcats`, `chinggiswarriors`, `eternalfire`,
  `famalicao`, `galorys`, `gremio`, `groundzero`, `honved`, `isurus`, `lag`, `lazercats`, `leo`, `lilmix`, `masonic`, `mindfreak`,
  `nexus`, `omega`, `prestige`, `procyon`, `regain`, `rooster`, `saw`, `sinqu`, `unity` e `ww`. O da `brute` era preto e ficou claro.

Os 64 clubes sem escudo no acervo usam um desenho do próprio jogo (`src/v3/data/crest.ts`), feito a partir do nome e das
cores do clube. Não é a marca da organização, e sai assim que o arquivo de verdade entrar em `public/logos/`. Os desenhos dos 31
de cima ficam no código de reserva: se uma organização pedir a retirada, basta apagar o arquivo e o `logo` da linha dela.

O crédito das fotos e dos escudos aparece no pé da entrada do jogo.

## Fotos de jogadores

**Não são assets abertos.** Os arquivos ficam em `public/players/`:

- `webp-*.webp` e `bo3-*.webp`: retratos do [bo3.gg](https://bo3.gg);
- `csm-*.webp`: 93 retratos de estúdio que já estavam no jogo em produção (`public/cards/csm/players`), da arte que o autor do
  CS Manager cedeu ao projeto. Não há registro da fonte de cada foto; as pendências estão em `docs/csmanager/arte-licenca.md`, na `master`;
- `liq-*.webp`: fotos do [Liquipedia Commons](https://liquipedia.net/commons), reduzidas para 480 px de largura. Nas 40 listadas
  abaixo a página do arquivo diz `license=permission`: o fotógrafo ou organizador autorizou a **Liquipedia**, não este projeto. As
  demais `liq-*` entraram antes e não foram conferidas.

- `cc-*.webp`: fotos do [Wikimedia Commons](https://commons.wikimedia.org) com licença livre, reduzidas para 480 px. Pedem crédito ao
  autor, que aparece também na entrada do jogo:
  - `cc-dev1ce.webp`: [Astralis dev1ce 2020 interview (cropped).jpg](https://commons.wikimedia.org/wiki/File:Astralis_dev1ce_2020_interview_(cropped).jpg), BLAST Premier, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/);
  - `cc-adren.webp`: [Dauren "AdreN" Kystaubayev (47926453707) (cropped).jpg](https://commons.wikimedia.org/wiki/File:Dauren_%22AdreN%22_Kystaubayev_(47926453707)_(cropped).jpg), Esports Kingdom, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/);
  - `cc-stewie2k.webp`: [Stewie2K (48353682702) (cropped).jpg](https://commons.wikimedia.org/wiki/File:Stewie2K_(48353682702)_(cropped).jpg), Esports Kingdom, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).

Fora as `cc-*`, uso comercial pede autorização dos donos ou a troca das fotos antes.

| Jogador | Arquivo | Original no Liquipedia Commons | Autor | Direitos |
|---|---|---|---|---|
| nin9 | `liq-8ec7a1a252d9e10d.webp` | Nin9 at IEM Beijing 2026.jpg | Enos Ku | ESL Gaming GmbH |
| Techno4K | `liq-7e7c29f92c75cb01.webp` | Techno4K at BLAST Open Spring 2026.jpg | Stephanie Lindgren | BLAST |
| Anlelele | `liq-30ef71f5979b8d2a.webp` | Anlelele at PGL Major Singapore 2026.jpg | Adela Sznajder | SC PGL Esports S.R.L. |
| kyxsan | `liq-4746e3b512b469a0.webp` | Kyxsan at StarLadder StarSeries Fall 2026.jpg | StarLadder | StarLadder |
| Jimpphat | `liq-f922b85d82a7f806.webp` | Jimpphat at StarLadder StarSeries Fall 2026.jpg | StarLadder | StarLadder |
| JBOEN | `liq-e6761c2305c48ba0.webp` | JBOEN at BLAST Bounty Summer 2026.jpg | João Ferreira | BLAST |
| r1nkle | `liq-41c6a835c0a72be4.webp` | R1nkle at BLAST Open Fall 2026.jpg | Sophie Barrowclough | BLAST |
| Jorko | `liq-4108dcbe1a1674ed.webp` | Jorko at BLAST Bounty Summer 2026.jpg | João Ferreira | BLAST |
| mir | `liq-9e9347e37d5cc6c6.webp` | Mir at Esports World Cup 2026 LCQ.jpg | Esports World Cup | Esports World Cup |
| AquaRS | `liq-0cd181943437d128.webp` | AquaRS at Stake Pulse Beat II.jpg | Stephanie Lindgren - Esports Photographer | Stephanie Lindgren |
| Patsi | `liq-1798aab2b2ecd73c.webp` | Patsi at Roman Imperium Cup VII.jpg | Roman Imperium Cup | Roman Imperium Cup |
| FL1T | `liq-d1ded9f4db24996b.webp` | FL1T at Esports World Cup 2026.jpg | Esports World Cup | Esports World Cup |
| HObbit | `liq-f88008a9624cf4f0.webp` | HObbit at ESL Pro League S24.jpg | Adela Sznajder | ESL Gaming GmbH |
| aliStair | `liq-fd16149558fa8762.webp` | AliStair at IEM Cologne 2026.jpg | Adela Sznajder | ESL Gaming GmbH |
| reck | `liq-9696ec14c1003d57.webp` | Reck at Stake Ranked Episode 3.jpg | StarLadder | StarLadder |
| shalfey | `liq-0598ac660b34da11.webp` | Shalfey at Stake Ranked Episode 6.jpg | StarLadder | StarLadder |
| Kursy | `liq-fb0945e8bdc6ff9d.webp` | Kursy at Journey Winter 2026.jpg | Luc Bouchon | Luc Bouchon |
| s1zzi | `liq-6a12d5cb82804c18.webp` | S1zzi at BLAST Open Spring 2026.jpg | Stephanie Lindgren | BLAST |
| teme | `liq-7235fe28f55ab054.webp` | Teme at Elisa Open Suomi S7.jpg | Janne Maljanen | Janne Maljanen |
| millert | `liq-67a80398a372d574.webp` | Millert at Elisa Open Suomi S7.jpg | Petri Leppävuori | Petri Leppävuori |
| L1haNg | `liq-16bad14aee906f71.webp` | L1haNg at PGL Bucharest 2025.jpg | Sebastian Pandelache | SC PGL Esports S.R.L. |
| robo | `liq-9703bdbd7038a3c5.webp` | Robo at Stake Ranked Episode 4.jpg | StarLadder | StarLadder |
| Ltz | `liq-21009074cb6edf2e.webp` | Ltz at Esports World Cup 2026 LCQ.jpg | Esports World Cup | Esports World Cup |
| realziN | `liq-dd5732cb7b8e7ec9.webp` | RealziN DH Rio 2019.jpg | Alex Maxwel | DreamHack |
| Topa | `liq-2ea4e9f8464e5451.webp` | Topa at IEM Rio Major 2022 EU RMR.png | VaKarM | VaKarM |
| Woro2k | `liq-93bcceaf7278261d.webp` | Woro2k at IEM Katowice 2024.jpg | Adela Sznajder | ESL Gaming GmbH |
| DemQQ | `liq-d74edce0b9917548.webp` | DemQQ at Roman Imperium Cup VIII.jpg | Roman Imperium Cup | Roman Imperium Cup |
| misfit | `liq-9efdbdfcde201240.webp` | Misfit at DBE 2024.jpg | uru6u | uru6u |
| ckzao | `liq-2a8123d40a918316.webp` | Ckzao @ PGL Antwerp 2022 Americas RMR.jpg | João Ferreira | SC PGL Esports S.R.L. |
| gut0 | `liq-fa7a1646189ffec2.webp` | Gut0 Fragadelphia 11.jpg | Ivan Roichman | Ivan Roichman |
| maxcel | `liq-d989174a5b240418.webp` | Maxcel paiN.jpg | paiN Gaming | paiN Gaming |
| Xamp | `liq-09eddfd01dadc5b7.webp` | Bravos Xamp.png | Bravos Gaming | Bravos Gaming |
| skullz | `liq-05c89a86053e3413.webp` | Skullz at SL Budapest Major 2025.jpg | StarLadder | StarLadder |
| KHTEX | `liq-20ea3206ffb678c4.webp` | KHTEX StarSeries & i-League CS-GO Season 8.jpg | StarLadder | StarLadder |
| land1n | `liq-b54232c7e0fb2ded.webp` | Land1n StarSeries i-League S 7.jpg | StarLadder | StarLadder |
| delboNi | `liq-3e28818531cbf11f.webp` | DelboNi @ PGL Antwerp 2022 Americas RMR.jpg | João Ferreira | SC PGL Esports S.R.L. |
| mlhzin | `liq-f50a7c98027dcb79.webp` | Mlhzin at BLAST Austin Major 2025.jpg | Stephanie Lindgren | BLAST |
| nicks | `liq-550879d0dd73e688.webp` | Nicks at DBE 2024.jpg | uru6u | uru6u |
| Juve | `liq-6174106907114fc0.webp` | Juve at Roman Imperium Cup VII.jpg | Roman Imperium Cup | Roman Imperium Cup |
| steel | `liq-fc97372fac255127.webp` | Steel @ PGL Antwerp 2022 Americas RMR.jpg | João Ferreira | SC PGL Esports S.R.L. |

## A conferir

- `public/maps/*` (fotos dos mapas nos menus): origem e licença não registradas no repositório.
- `public/audio/sfx/CREDITS.txt` lista 36 gravações em `.mp3`, mas a pasta tem `.ogg` com outros nomes. A lista cobre a mesma coleção,
  porém não diz qual gravação virou qual arquivo; a atribuição individual está em aberto.
