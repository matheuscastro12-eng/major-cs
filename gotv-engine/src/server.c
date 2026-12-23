// Servidor mínimo: só abre o mapa e deixa um espectador parado. Quem joga é a simulação do Road to Major.
#include "const.h"
#include "xash3d_types.h"
#include "progdefs.h"
#include "edict.h"
#include "eiface.h"
#include "entity_state.h"
#include "q_client.h"
struct playermove_s; struct netadr_s; struct mstudioevent_s;
#include "weaponinfo.h"
#include <string.h>

#undef EXPORT
#define EXPORT __attribute__((visibility("default")))
static enginefuncs_t eng;
static globalvars_t *world;

EXPORT void worldspawn(entvars_t *pev) { (void)pev; }
EXPORT void player(entvars_t *pev) { (void)pev; }
EXPORT void info_player_start(entvars_t *pev) { (void)pev; }
EXPORT void light_environment(entvars_t *pev) { (void)pev; }

static void GameInit(void) {}
static int Spawn(edict_t *e) {
	if (!strcmp(world->pStringBase + e->v.classname, "worldspawn")) {
		e->v.solid = SOLID_BSP;
		e->v.movetype = MOVETYPE_PUSH;
	}
	return 0;
}
static void Ent(edict_t *e) { (void)e; }
static void Ent2(edict_t *a, edict_t *b) { (void)a; (void)b; }
static void KeyValue(edict_t *e, KeyValueData *d) {
	if (d->szKeyName && !strcmp(d->szKeyName, "classname")) {
		e->v.classname = eng.pfnAllocString(d->szValue);
		d->fHandled = 1;
		return;
	}
	if (d->szKeyName && !strcmp(d->szKeyName, "skyname")) {
		eng.pfnCVarSetString("sv_skyname", d->szValue);
		d->fHandled = 1;
		return;
	}
	if (d->szKeyName && !strcmp(d->szKeyName, "MaxRange")) {
		eng.pfnCVarSetString("sv_zmax", d->szValue);
		d->fHandled = 1;
		return;
	}
	if (d->szKeyName && !strcmp(d->szKeyName, "origin")) {
		float *o = e->v.origin; const char *s = d->szValue; int i;
		for (i = 0; i < 3; i++) {
			float sign = 1, v = 0, k = 0.1f;
			while (*s == ' ') s++;
			if (*s == '-') { sign = -1; s++; }
			while (*s >= '0' && *s <= '9') v = v * 10 + (*s++ - '0');
			if (*s == '.') for (s++; *s >= '0' && *s <= '9'; s++, k *= 0.1f) v += (*s - '0') * k;
			o[i] = v * sign;
		}
		d->fHandled = 1;
	}
}
static void Save(edict_t *e, SAVERESTOREDATA *s) { (void)e; (void)s; }
static int Restore(edict_t *e, SAVERESTOREDATA *s, int g) { (void)e; (void)s; (void)g; return 0; }
static void Fields(SAVERESTOREDATA *s, const char *n, void *b, TYPEDESCRIPTION *t, int c) { (void)s; (void)n; (void)b; (void)t; (void)c; }
static void Global(SAVERESTOREDATA *s) { (void)s; }
static void Nothing(void) {}
static qboolean Connect(edict_t *e, const char *n, const char *a, char r[128]) { (void)e; (void)n; (void)a; (void)r; return 1; }
static void PutInServer(edict_t *e) {
	edict_t *spot = eng.pfnFindEntityByString(0, "classname", "info_player_start");
	e->v.movetype = MOVETYPE_NOCLIP;
	e->v.solid = SOLID_NOT;
	e->v.health = 100;
	e->v.effects |= EF_NODRAW;
	e->v.flags |= FL_CLIENT | FL_SPECTATOR;
	if (spot) memcpy(e->v.origin, spot->v.origin, sizeof(e->v.origin));
}
static void UserInfo(edict_t *e, char *i) { (void)e; (void)i; }
static void Activate(edict_t *l, int c, int m) { (void)l; (void)c; (void)m; }
static const char *Description(void) { return "Road to Major GOTV"; }
static void Customization(edict_t *e, customization_t *c) { (void)e; (void)c; }
static void SysError(const char *e) { (void)e; }
static void Move(struct playermove_s *p, qboolean s) { (void)p; (void)s; }
static void MoveInit(struct playermove_s *p) { (void)p; }
static char TextureType(char *n) { (void)n; return 'C'; }
static void Visibility(struct edict_s *v, struct edict_s *c, unsigned char **pvs, unsigned char **pas) { (void)v; (void)c; *pvs = 0; *pas = 0; }
static void ClientData(const struct edict_s *e, int w, struct clientdata_s *cd) {
	(void)w;
	memcpy(cd->origin, e->v.origin, sizeof(cd->origin));
	cd->health = e->v.health;
	cd->flags = e->v.flags;
}
static int FullPack(struct entity_state_s *s, int e, edict_t *ent, edict_t *host, int f, int p, unsigned char *set) { (void)s; (void)e; (void)ent; (void)host; (void)f; (void)p; (void)set; return 0; }
static void Baseline(int p, int i, struct entity_state_s *b, struct edict_s *e, int m, vec3_t lo, vec3_t hi) { (void)p; (void)i; (void)b; (void)e; (void)m; (void)lo; (void)hi; }
static int WeaponData(struct edict_s *p, struct weapon_data_s *w) { (void)p; (void)w; return 0; }
static void CmdStart(const edict_t *p, const struct usercmd_s *c, unsigned int s) { (void)p; (void)c; (void)s; }
static void CmdEnd(const edict_t *p) { (void)p; }
static int Packet(const struct netadr_s *n, const char *a, char *b, int *s) { (void)n; (void)a; (void)b; *s = 0; return 0; }
static int Hull(int n, float *lo, float *hi) {
	int i;
	if (n < 0 || n > 2) return 0;
	for (i = 0; i < 3; i++) { lo[i] = n == 2 ? 0 : -16; hi[i] = n == 2 ? 0 : 16; }
	return 1;
}
static int Inconsistent(const struct edict_s *p, const char *f, char *m) { (void)p; (void)f; (void)m; return 0; }
static int Zero(void) { return 0; }

EXPORT void GiveFnptrsToDll(enginefuncs_t *e, globalvars_t *g) { memcpy(&eng, e, sizeof(eng)); world = g; }

EXPORT int GetEntityAPI(DLL_FUNCTIONS *t, int version) {
	static const DLL_FUNCTIONS f = {
		.pfnGameInit = GameInit, .pfnSpawn = Spawn, .pfnThink = Ent, .pfnUse = Ent2, .pfnTouch = Ent2, .pfnBlocked = Ent2,
		.pfnKeyValue = KeyValue, .pfnSave = Save, .pfnRestore = Restore, .pfnSetAbsBox = Ent, .pfnSaveWriteFields = Fields,
		.pfnSaveReadFields = Fields, .pfnSaveGlobalState = Global, .pfnRestoreGlobalState = Global, .pfnResetGlobalState = Nothing,
		.pfnClientConnect = Connect, .pfnClientDisconnect = Ent, .pfnClientKill = Ent, .pfnClientPutInServer = PutInServer,
		.pfnClientCommand = Ent, .pfnClientUserInfoChanged = UserInfo, .pfnServerActivate = Activate, .pfnServerDeactivate = Nothing,
		.pfnPlayerPreThink = Ent, .pfnPlayerPostThink = Ent, .pfnStartFrame = Nothing, .pfnParmsNewLevel = Nothing,
		.pfnParmsChangeLevel = Nothing, .pfnGetGameDescription = Description, .pfnPlayerCustomization = Customization,
		.pfnSpectatorConnect = Ent, .pfnSpectatorDisconnect = Ent, .pfnSpectatorThink = Ent, .pfnSys_Error = SysError,
		.pfnPM_Move = Move, .pfnPM_Init = MoveInit, .pfnPM_FindTextureType = TextureType, .pfnSetupVisibility = Visibility,
		.pfnUpdateClientData = ClientData, .pfnAddToFullPack = FullPack, .pfnCreateBaseline = Baseline, .pfnRegisterEncoders = Nothing,
		.pfnGetWeaponData = WeaponData, .pfnCmdStart = CmdStart, .pfnCmdEnd = CmdEnd, .pfnConnectionlessPacket = Packet,
		.pfnGetHullBounds = Hull, .pfnCreateInstancedBaselines = Nothing, .pfnInconsistentFile = Inconsistent, .pfnAllowLagCompensation = Zero,
	};
	if (!t || version != INTERFACE_VERSION) return 0;
	memcpy(t, &f, sizeof(f));
	return 1;
}
