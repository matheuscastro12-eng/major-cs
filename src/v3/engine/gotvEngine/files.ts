// Arquivos que a engine espera achar no disco dela. Texto próprio; nada vem do Half-Life nem do CS.

export const GAMEINFO = `title "Road to Major GOTV"
startmap "de_dust2"
gamedll "dlls/hl.dll"
dllpath "cl_dlls"
max_edicts 600
max_tempents 600
max_particles 8192
`;

const floats = (names: string[], bits = 20, scale = 8) => names.map((n) => `\tDEFINE_DELTA( ${n}, DT_SIGNED | DT_FLOAT, ${bits}, ${scale}.0 )`).join(',\n');
const table = (name: string, body: string) => `${name} none\n{\n${body}\n}\n`;

/** O que o servidor mínimo manda pela rede local. Os jogadores não passam por aqui, vão pela memória. */
export const DELTA = [
  table('clientdata_t', floats(['origin[0]', 'origin[1]', 'origin[2]', 'velocity[0]', 'velocity[1]', 'velocity[2]', 'view_ofs[2]', 'health'])),
  ...['entity_state_t', 'entity_state_player_t'].map((n) => table(n, `${floats(['origin[0]', 'origin[1]', 'origin[2]'])},\n\tDEFINE_DELTA( modelindex, DT_INTEGER, 13, 1.0 ),\n\tDEFINE_DELTA( effects, DT_INTEGER, 16, 1.0 ),\n\tDEFINE_DELTA( solid, DT_SHORT, 3, 1.0 )`)),
  table('custom_entity_state_t', '\tDEFINE_DELTA( rendermode, DT_INTEGER, 8, 1.0 )'),
  table('usercmd_t', `${floats(['forwardmove', 'sidemove', 'upmove'], 12, 1)},\n\tDEFINE_DELTA( lerp_msec, DT_SHORT, 9, 1.0 ),\n\tDEFINE_DELTA( msec, DT_BYTE, 8, 1.0 ),\n\tDEFINE_DELTA( buttons, DT_SHORT, 16, 1.0 )`),
  table('weapon_data_t', '\tDEFINE_DELTA( m_iId, DT_INTEGER, 5, 1.0 )'),
  table('event_t', '\tDEFINE_DELTA( entindex, DT_INTEGER, 13, 1.0 )'),
].join('\n');

/**
 * Qualidade e comportamento. Roda antes do mapa. Duas vagas porque o servidor de uma só nasce pausado, e pausado o motor não
 * desenha corpos; a voz fica desligada para ele nunca pedir o microfone. Com `gl_vsync 0` o motor troca o quadro do
 * navegador por um relógio só dele, e as duas camadas saem de compasso.
 */
export const CONFIG = [
  'fullscreen 0', 'maxplayers 2', 'sv_lan 1', 'sv_voiceenable 0', 'voice_enable 0', 'developer 0', 'con_notifytime 0', 'scr_drawversion 0', 'scr_conspeed 1000000', 'scr_centertime 0', 'crosshair 0', 'sv_cheats 1',
  'host_allow_materials 1', 'gl_anisotropy 16', 'gl_texture_nearest 0', 'gl_overbright 1', 'gl_vbo_overbrightmode 0', 'gamma 2.5', 'lightgamma 2.5', 'texgamma 2.5', 'brightness 0', 'direct 1', 'r_shadows 0', 'r_detailtextures 0', 'r_studio_sort_textures 1',
  'fps_max 0', 'fps_override 1', 'gl_vsync 1', 'sv_zmax 32768', 'cl_nopred 1', 'volume 0', 'cl_showfps 0', 'r_adjust_fov 0', 'r_dynamic 1',
].join('\n');
