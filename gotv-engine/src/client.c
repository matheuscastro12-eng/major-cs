// Cliente mínimo: câmera, corpos já com a pose e luzes vêm prontos da página (shared.h).
#include "const.h"
#include "xash3d_types.h"
#include "wrect.h"
#include "cl_entity.h"
#include "q_client.h"
#include "ref_params.h"
#include "cdll_int.h"
#include "com_model.h"
#include "r_efx.h"
#include "event_api.h"
#include "entity_types.h"
struct playermove_s; struct netadr_s; struct mstudioevent_s;
#include "triangleapi.h"
#include <string.h>
#include <stdlib.h>
#include "studio.h"
#include "r_studioint.h"
#include "shared.h"

#undef EXPORT
#define EXPORT __attribute__((visibility("default")))
#define MODELS 32
static cl_enginefunc_t eng;
static engine_studio_api_t studio;
static rtm_state_t state;
static cl_entity_t ents[RTM_ITEMS];
static struct { struct model_s *model; } models[MODELS];

static void Address(void) { eng.Con_Printf("rtm_state %u %u\n", (unsigned)(size_t)&state, (unsigned)sizeof(state)); }
// rtm_model <número> <arquivo>
static void Model(void) {
	int at = eng.Cmd_Argc() == 3 ? atoi(eng.Cmd_Argv(1)) : -1;
	if (at < 0 || at >= MODELS) return;
	// CL_LoadModel só devolve o que o servidor anunciou, e o nosso não anuncia nada.
	models[at].model = studio.Mod_ForName(eng.Cmd_Argv(2), 0);
	eng.Con_Printf("rtm_model %d %s\n", at, models[at].model ? "ok" : "falhou");
}

EXPORT int Initialize(cl_enginefunc_t *e, int version) {
	if (version != CLDLL_INTERFACE_VERSION) return 0;
	memcpy(&eng, e, sizeof(eng));
	return 1;
}
EXPORT void HUD_Init(void) {
	state.version = RTM_VERSION;
	state.fov = 90;
	eng.pfnAddCommand("rtm_state", Address);
	eng.pfnAddCommand("rtm_model", Model);
}
// Roda ao abrir o mapa e também a cada troca de resolução: os modelos continuam valendo.
EXPORT int HUD_VidInit(void) { eng.Con_Printf("rtm_vidinit\n"); return 1; }
EXPORT void HUD_Shutdown(void) {}
EXPORT int HUD_Redraw(float t, int i) { (void)t; (void)i; return 1; }
EXPORT int HUD_UpdateClientData(client_data_t *c, float t) { (void)t; c->fov = state.fov; return 1; }
EXPORT void HUD_Reset(void) {}
EXPORT void HUD_PlayerMove(struct playermove_s *p, int s) { (void)p; (void)s; }
EXPORT void HUD_PlayerMoveInit(struct playermove_s *p) { (void)p; }
EXPORT char HUD_PlayerMoveTexture(char *n) { (void)n; return 'C'; }
EXPORT int HUD_ConnectionlessPacket(const struct netadr_s *n, const char *a, char *b, int *s) { (void)n; (void)a; (void)b; *s = 0; return 0; }
EXPORT int HUD_GetHullBounds(int n, float *lo, float *hi) { (void)n; (void)lo; (void)hi; return 0; }
EXPORT void HUD_Frame(double t) { (void)t; }
EXPORT void HUD_PostRunCmd(struct local_state_s *a, struct local_state_s *b, usercmd_t *c, int r, double t, unsigned int s) { (void)a; (void)b; (void)c; (void)r; (void)t; (void)s; }
EXPORT int HUD_Key_Event(int d, int k, const char *b) { (void)d; (void)k; (void)b; return 1; }
EXPORT int HUD_AddEntity(int t, cl_entity_t *e, const char *n) { (void)t; (void)e; (void)n; return 1; }
EXPORT void HUD_StudioEvent(const struct mstudioevent_s *v, const cl_entity_t *e) { (void)v; (void)e; }
EXPORT void HUD_TxferLocalOverrides(entity_state_t *s, const clientdata_t *c) { (void)s; (void)c; }
EXPORT void HUD_ProcessPlayerState(entity_state_t *d, const entity_state_t *s) { (void)d; (void)s; }
EXPORT void HUD_TxferPredictionData(entity_state_t *a, const entity_state_t *b, clientdata_t *c, const clientdata_t *d, weapon_data_t *e, const weapon_data_t *f) { (void)a; (void)b; (void)c; (void)d; (void)e; (void)f; }
EXPORT void HUD_DrawNormalTriangles(void) {}
EXPORT void HUD_DrawTransparentTriangles(void) {
	float c[3] = { state.fogColor[0], state.fogColor[1], state.fogColor[2] };
	eng.pTriAPI->FogParams(state.fogDensity, 0);
	// O motor só liga a neblina com fim maior que começo, e aí usa a densidade.
	eng.pTriAPI->Fog(c, 0, 1, state.fogDensity > 0);
}
EXPORT cl_entity_t *HUD_GetUserEntity(int i) { (void)i; return 0; }
EXPORT void Demo_ReadBuffer(int s, byte *b) { (void)s; (void)b; }
EXPORT void CAM_Think(void) {}
EXPORT int CL_IsThirdPerson(void) { return 0; }
EXPORT void CL_CameraOffset(float *o) { o[0] = o[1] = o[2] = 0; }
EXPORT void CL_CreateMove(float t, struct usercmd_s *c, int a) { (void)t; (void)c; (void)a; }
EXPORT void IN_ActivateMouse(void) {}
EXPORT void IN_DeactivateMouse(void) {}
EXPORT void IN_MouseEvent(int s) { (void)s; }
EXPORT void IN_Accumulate(void) {}
EXPORT void IN_ClearStates(void) {}
EXPORT void *KB_Find(const char *n) { (void)n; return 0; }

EXPORT void HUD_TempEntUpdate(double dt, double now, double gravity, struct tempent_s **freed, struct tempent_s **active, int (*add)(cl_entity_t *), void (*sound)(struct tempent_s *, float)) {
	// Física simples das partículas do motor: anda, cai e some no fim da vida.
	struct tempent_s *t = *active, *before = 0;
	(void)sound;
	while (t) {
		struct tempent_s *next = t->next;
		if (t->die < now) {
			t->next = *freed;
			*freed = t;
			if (before) before->next = next; else *active = next;
		} else {
			int i;
			before = t;
			VectorCopy(t->entity.origin, t->entity.prevstate.origin);
			for (i = 0; i < 3; i++) t->entity.origin[i] += t->entity.baseline.origin[i] * (float)dt;
			if (t->flags & FTENT_GRAVITY) t->entity.baseline.origin[2] -= (float)(dt * gravity);
			if (t->flags & FTENT_SPRANIMATE) {
				t->entity.curstate.frame += (float)dt * t->entity.curstate.framerate;
				if (t->entity.curstate.frame >= t->frameMax) t->entity.curstate.frame = t->frameMax;
			}
			if (!(t->flags & FTENT_NOMODEL)) add(&t->entity);
		}
		t = next;
	}
}

// Desenha com os ossos que a página mandou. O motor cuida da luz, do recorte e da textura.
static int DrawModel(int flags) {
	cl_entity_t *e = studio.GetCurrentEntity();
	int at = e->index - 100, i, count;
	studiohdr_t *head;
	alight_t light; vec3_t dir;
	float (*pose)[3][4], (*lit)[3][4];
	const rtm_item_t *item;
	if (at < 0 || at >= RTM_ITEMS || !(flags & STUDIO_RENDER)) return 0;
	item = &state.items[at];
	head = (studiohdr_t *)studio.Mod_Extradata(e->model);
	if (!head) return 0;
	studio.StudioSetHeader(head);
	studio.SetRenderModel(e->model);
	count = (int)item->bones < head->numbones ? (int)item->bones : head->numbones;
	if ((int)item->firstBone < 0 || (int)item->firstBone + count > RTM_BONES) return 0;
	pose = (float (*)[3][4])studio.StudioGetBoneTransform();
	lit = (float (*)[3][4])studio.StudioGetLightTransform();
	memcpy(pose, state.bones[(int)item->firstBone], count * sizeof(*pose));
	memcpy(lit, pose, count * sizeof(*pose));
	light.plightvec = dir;
	// A luz do corpo vem da página, do mesmo volume que ilumina o resto da cena.
	VectorCopy(state.sun, dir);
	VectorCopy(state.sunColor, light.color);
	light.ambientlight = (int)item->ambient;
	light.shadelight = (int)item->shade;
	studio.StudioEntityLight(&light);
	studio.StudioSetupLighting(&light);
	studio.SetChromeOrigin();
	studio.SetForceFaceFlags(0);
	studio.StudioSetRemapColors(0, 0);
	studio.SetupRenderer(e->curstate.rendermode);
	for (i = 0; i < head->numbodyparts; i++) {
		void *part, *sub;
		studio.StudioSetupModel(i, &part, &sub);
		studio.StudioDrawPoints();
	}
	studio.RestoreRenderer();
	return 1;
}
static int DrawPlayer(int flags, struct entity_state_s *p) { (void)flags; (void)p; return 0; }

EXPORT int HUD_GetStudioModelInterface(int version, struct r_studio_interface_s **out, struct engine_studio_api_s *api) {
	static r_studio_interface_t mine = { STUDIO_INTERFACE_VERSION, DrawModel, DrawPlayer };
	if (version != STUDIO_INTERFACE_VERSION) return 0;
	memcpy(&studio, api, sizeof(studio));
	*out = &mine;
	return 1;
}

EXPORT void HUD_CreateEntities(void) {
	static int live;
	int i, n = (int)state.itemCount;
	// A página só abre a partida depois desta linha: antes dela o motor ainda não aceita corpos.
	if (!live) { live = 1; eng.Con_Printf("rtm_live\n"); }
	for (i = 0; i < n && i < RTM_ITEMS; i++) {
		const rtm_item_t *item = &state.items[i];
		cl_entity_t *e = &ents[i];
		int m = (int)item->model;
		if (m < 0 || m >= MODELS || !models[m].model) continue;
		memset(e, 0, sizeof(*e));
		e->index = 100 + i;
		e->model = models[m].model;
		VectorCopy(item->origin, e->origin);
		VectorCopy(item->origin, e->curstate.origin);
		VectorCopy(item->origin, e->prevstate.origin);
		e->curstate.number = e->index;
		e->curstate.entityType = ENTITY_NORMAL;
		e->curstate.scale = 1;
		e->curstate.rendermode = kRenderNormal;
		e->curstate.renderamt = 255;
		e->curstate.animtime = eng.GetClientTime();
		eng.CL_CreateVisibleEntity(ET_NORMAL, e);
	}
	for (i = 0; i < (int)state.lightCount && i < RTM_LIGHTS; i++) {
		const rtm_light_t *l = &state.lights[i];
		dlight_t *d = eng.pEfxAPI->CL_AllocDlight(900 + i);
		VectorCopy(l->origin, d->origin);
		d->radius = l->radius;
		d->color.r = (byte)l->color[0]; d->color.g = (byte)l->color[1]; d->color.b = (byte)l->color[2];
		d->die = eng.GetClientTime() + 0.02f;
	}
}

EXPORT void V_CalcRefdef(struct ref_params_s *p) {
	cl_entity_t *hand = eng.GetViewModel();
	VectorCopy(state.camera, p->vieworg);
	VectorCopy(state.angles, p->viewangles);
	p->onlyClientDraw = 0;
	if (hand) hand->model = 0;
}
