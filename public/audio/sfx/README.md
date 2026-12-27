# Efeitos sonoros do Road to Major

Todos os efeitos desta pasta são **gravações reais**, cada uma em dois arquivos de mesmo nome: `.ogg` (Vorbis, 44,1 kHz, mono) e `.mp3` (LAME VBR `-q:a 5`, 44,1 kHz, mono). Chrome, Firefox e Edge tocam o `.ogg`; Safari e iPhone, que não abrem Vorbis no Web Audio, tocam o `.mp3`. O jogo escolhe sozinho (`canPlayType`) e, se um `.ogg` baixar e não abrir, passa para o `.mp3`. Para trocar qualquer som, substitua **os dois arquivos** por outros com **o mesmo nome**. Não precisa mexer no código.

O primeiro clique baixa só os sons de menu (veto, celular, cápsulas). Os da partida descem quando ela abre, cinco de cada vez.

Se um arquivo não carregar, aquele efeito simplesmente fica em silêncio. O jogo não volta a apitar com som sintetizado.

O site baixa estes arquivos do Cloudflare R2, e não da Vercel; o launcher leva os dele no pacote. **Trocou, criou ou apagou um `.ogg` ou `.mp3`? Rode `npm run r2:sync` antes do deploy** (regras e credenciais no `CLAUDE.md` da raiz). Sem isso, o som novo não chega ao jogo.

## Como trocar um som

1. Escolha a gravação nova (de preferência CC0 ou com licença que permita uso comercial).
2. Converta para os dois formatos:

   ```bash
   ffmpeg -i novo-som.wav -ac 1 -ar 44100 -c:a libvorbis -q:a 4 ui_tick.ogg
   ffmpeg -i ui_tick.ogg -map_metadata -1 -ac 1 -ar 44100 -c:a libmp3lame -q:a 5 ui_tick.mp3
   ```

3. Substitua os dois arquivos em `public/audio/sfx/` mantendo o nome. O teste de `soundEngine` falha se faltar o par de algum.
4. Anote a fonte e a licença na tabela abaixo e em `CREDITS.txt`.
5. Rode `npm run r2:sync -- --dry-run` para conferir e `npm run r2:sync` para enviar, antes do deploy.

## Mapa dos arquivos

| Arquivo | Onde toca no jogo | Fonte | Licença |
|---|---|---|---|
| `ui_tick.ogg` | Clique de interface / navegação | Kenney UI Audio, `mouseclick1.wav` (kenney.nl) | CC0 |
| `whiteboard_click.ogg` | Caneta/marcador na prancheta do veto | Freesound 403185, "marker_open_and_close.wav", MrFossy | CC0 |
| `map_ban.ogg` | Mapa banido no veto | Freesound 861044, "Hard Glass Break 3", ElevatorFan2020 | CC0 |
| `map_decided.ogg` | Mapa da partida definido | Freesound 611113, "bell ding 1.wav", 5ro4 | CC0 |
| `wipe.ogg` | Vinheta de entrada/saída do replay | Freesound 486234, "Whoosh For Whip Zoom", BennettFilmTeacher | CC0 |
| `phone_ring.ogg` | Celular tocando | Freesound 619063, "Cell Phone Ring 2 High Tones", mrrap4food | CC0 |
| `call_good.ogg` | Resposta boa na ligação | Freesound 782969, "Good Phone Notification Sound", qubodup | CC0 |
| `call_bad.ogg` | Resposta ruim na ligação | Freesound 879801, "Celesta Chime Descending", Qvantor | CC0 |
| `call_flat.ogg` | Resposta neutra / espera na ligação | Freesound 413691, "Phone Notification", PearceWilsonKing | CC0 |
| `pack_reveal.ogg` | Abertura de cápsula no Ultimate Team | Kenney Casino Audio, `cards-pack-open-2.ogg` (OpenGameArt / kenney.nl) | CC0 |
| `round_start.ogg` | Início do round | Freesound 218318, "Referee whistle blow, gymnasium.wav", SpliceSound | CC0 |
| `round_end_win.ogg` | Fim de round vencido | Freesound 221567, "cheering and clapping crowd 2", AlaskaRobotics | CC0 |
| `round_end_loss.ogg` | Fim de round perdido | Freesound 353925, "boo.wav", dr_skitz | CC0 |
| `kill_hit.ogg` | Abate no corpo | Freesound 276600, "body_hit.wav", insanity54 | CC0 |
| `kill_headshot.ogg` | Abate com headshot | Freesound 660769, "Headshot sound", MadPanCake | CC0 |
| `climax_hit.ogg` | Lance decisivo em câmera lenta | Freesound 511194, "Headshot.wav", Pablobd | CC0 |
| `slow_in.ogg` | Entrada da câmera lenta | Freesound 423799, "Little Whoosh 2", ch_ase | CC0 |
| `c4_beep.ogg` | Bipe da C4 plantada | Freesound 630500, "Microwave Beep.wav", jimbo555 | CC0 |
| `crowd_roar.ogg` | Torcida reagindo | Freesound 130568, "RoaringCrowd.wav", benfree | CC0 |
| `crowd_cheer.ogg` | Torcida no auge (ace, clutch, entrada do time) | Freesound 397434, "Crowd Cheer", FoolBoyMedia | CC0 |
| `arena_ambience.ogg` | Fundo contínuo da arena (loop) | Freesound 706497, "Rogers Arena - NHL game atmosphere", SEF7 | CC0 |
| `radio_click.ogg` | Rádio do time e entrada da fala do narrador | Freesound 321906, "Walkie Talkie - Roger Beep", bruce965 | CC0 |
| `reload.ogg` | Recarga | Freesound 674742, "AK-47 Assault Rifle being unloaded and reloaded", serøutōnin--deprivəd | CC0 |
| `smoke_pop.ogg` | Smoke | Freesound 551429, "Gas Grenade.wav", Themiwa100 | CC0 |
| `molotov_burn.ogg` | Molotov | Freesound 622890, "Molotovin_koktaili.mp3", ertzsi | CC0 |
| `flashbang.ogg` | Flashbang (estouro) | Freesound 752628, "Flashbang Open Field High Quality", modusmogulus | CC0 |
| `flashbang_ring.ogg` | Zumbido depois da flash | Freesound 456698, "Ear Ringing Long (Extended Falloff)", deleted_user_9482149 | CC0 |
| `heartbeat.ogg` | Batida do coração no clutch | Freesound 323714, "heartbeat.wav", Reitanna | CC0 |
| `shot_ak47.ogg` | Tiro de AK-47 | Freesound 520934, "ak 47 - single shot.mp3", ninebilly | CC0 |
| `shot_rifle.ogg` | Tiro de M4A4 | Freesound 855654, "An automatic rifle being shot once", serøutōnin--deprivəd | CC0 |
| `shot_rifle_b.ogg` | Tiro de FAMAS / Galil | Freesound 404560, "AssaultRifle3.wav", SuperPhat | CC0 |
| `shot_pistol.ogg` | Reserva de pistola (hoje não toca) | Freesound 163456, "Pistol Shot", LeMudCrab | CC0 |
| `shot_glock.ogg` | Tiro de Glock-18 | Freesound 855652, "A Glock handgun being shot 3x", serøutōnin--deprivəd | CC0 |
| `shot_deagle.ogg` | Tiro de Desert Eagle | Freesound 330634, "Desert Eagle Gunshot", elliotlp | CC0 |
| `shot_silenced.ogg` | Tiro de USP-S | Freesound 369781, "Silenced Gunshot.wav", morganpurkis | CC0 |
| `shot_silenced_b.ogg` | Tiro de M4A1-S | Freesound 100465, "Silenced shot.wav", hoot_avi | CC0 |
| `shot_smg.ogg` | Tiro de MP9 | Freesound 258198, "Thompson SMG Shot", wadaltmon | CC0 |
| `shot_sniper.ogg` | Reserva da AWP (hoje não toca) | Freesound 514228, "Sniper Rifle", SuperPhat | CC0 |
| `shot_scout.ogg` | Tiro de SSG 08 | Freesound 163460, "Sniper Shot", LeMudCrab | CC0 |
| `shot_knife.ogg` | Golpe de faca | Freesound 389690, "Small Knife Whoosh.wav", Shamewap | CC0 |
| `bolt_cycle.ogg` | Ferrolho da AWP / SSG depois do tiro | Freesound 267895, "Mosin Nagant Bolt (fast).wav", rammbostein | CC0 |
| `awp_fire.ogg` | Tiro de AWP | já existia; ver `CREDITS.txt` | CC0 |
| `ak47_distant_b.ogg` | AK-47, M4A4, FAMAS, Galil, Desert Eagle e SSG 08 de longe | já existia; ver `CREDITS.txt` | CC0 |
| `c4_explode.ogg` | Explosão da C4 | já existia; ver `CREDITS.txt` | CC0 |
| `step_concrete_1.ogg` | Passo no concreto | já existia; ver `CREDITS.txt` | CC0 |
| `step_stone_2.ogg` | Passo na pedra | já existia; ver `CREDITS.txt` | CC0 |
| `impact_concrete_1.ogg` | Bala na parede | já existia; ver `CREDITS.txt` | CC0 |
| `ricochet_1.ogg` | Ricochete | já existia; ver `CREDITS.txt` | CC0 |
| `whiz.ogg` | Reserva: bala passando perto (hoje não toca) | já existia; ver `CREDITS.txt` | CC0 |
| `knife_wall.ogg` | Reserva: faca na parede (hoje não toca) | já existia; ver `CREDITS.txt` | CC0 |

Os arquivos novos foram cortados, convertidos para mono 44,1 kHz e nivelados perto de -16 a -14 LUFS (sons muito curtos, abaixo de 0,4 s, foram nivelados pelo pico, porque a medição integrada não vale para eles), com pico abaixo de -1 dBFS.
