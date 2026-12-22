# Créditos e origem dos arquivos

O que o jogo carrega de terceiros, de onde veio e sob qual licença. Atualizado em 22/12/2026.

## Assets abertos

| O quê | Arquivos | Fonte | Licença |
|---|---|---|---|
| Texturas PBR (cor, normal, rugosidade, oclusão) | `public/textures/pbr/*/` | [Poly Haven](https://polyhaven.com) | CC0 |
| Céu HDR | `public/textures/pbr/sky_puresky_1k.hdr` | [Poly Haven](https://polyhaven.com) | CC0 |
| Céu da Dust2 (reflexo e foto) | `public/textures/sky/dust2_1k.hdr`, `public/textures/sky/dust2.webp` | [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky), Poly Haven | CC0 |
| Soldado animado (Idle, Walk, Run) | `public/models/characters/Soldier.glb` | Exemplos do [three.js](https://github.com/mrdoob/three.js); o personagem é o Vanguard, da Mixamo | MIT (three.js); o personagem segue os termos da Mixamo |
| Faca em 1ª pessoa e C4 | `public/models/weapons/knife.glb`, `public/models/props/c4.glb` | [StarKnightt/counter-strike-in-browser](https://github.com/StarKnightt/counter-strike-in-browser) | MIT, © 2026 StarKnightt |
| Tiros, passos, impactos, ricochete e explosão | `public/audio/sfx/*.ogg` | [StarKnightt/counter-strike-in-browser](https://github.com/StarKnightt/counter-strike-in-browser), com gravações do Freesound | CC0 (gravações) |
| Barris, containers e maletas | `public/models/props/k-*.glb` | [Kenney](https://kenney.nl) e [Quaternius](https://quaternius.com), via [Touhid-HZ/shooter-asset-library](https://github.com/Touhid-HZ/shooter-asset-library) | CC0 |
| Motor 3D | `three` (npm) | [three.js](https://github.com/mrdoob/three.js) | MIT |

Os `.glb` e `.ogg` acima foram conferidos por hash: são idênticos aos dos repositórios citados. A licença de cada um é a que o
repositório declara. As texturas e o céu têm os nomes do
catálogo da Poly Haven, mas não foram conferidos por hash. O [petroulacl/fps-asset-kit](https://github.com/petroulacl/fps-asset-kit) foi avaliado como fonte de texturas da Poly Haven.

## Feito no projeto

Armas e braços (`ak47`, `awp`, `m4a1s`, `pistol`, `arms_t`, `arms_ct`) saem do desenho em `src/v3/engine/render3d/weapons3d.ts`.
Efeitos, letras dos bombsites, céu, horizonte e os sons sintetizados também são código próprio.

## Dados derivados do Counter-Strike 2

**Estes arquivos não são assets abertos.** Eles vêm dos dados do jogo da Valve, extraídos com a ferramenta awpy e convertidos por
`scripts/build-maps3d.py`:

- malha de colisão dos 7 mapas: `public/maps3d/*.bin`;
- imagens de radar: `public/maps3d/*_radar.png`;
- posições e nomes dos callouts: `public/maps3d/*_meta.json`;
- o que é calculado a partir da malha: `*_nav.json`, `*_solids.bin` e `*_light.bin`.

`scripts/optimize-source2-map.ts` sabe converter o export visual de um mapa do CS2 (`*_visual.glb`), mas nenhum arquivo desses está no
repositório. Um `*_visual.glb` feito do jogo leva malhas e texturas da Valve e muda a frase abaixo: decidir o jurídico antes de versionar.

Nenhuma textura, modelo de personagem, arma ou som do Counter-Strike é usado. Counter-Strike e CS2 são marcas da Valve Corporation,
que não tem relação com este projeto. Publicar comercialmente com essas malhas e radares pede uma decisão jurídica antes.

## A conferir

- `public/maps/*` (fotos dos mapas nos menus): origem e licença não registradas no repositório.
- `public/audio/sfx/CREDITS.txt` lista 36 gravações em `.mp3`, mas a pasta tem `.ogg` com outros nomes. A lista cobre a mesma coleção,
  porém não diz qual gravação virou qual arquivo; a atribuição individual está em aberto.
