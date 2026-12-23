// Memória que a página escreve e o cliente lê a cada quadro. Tudo em float de 32 bits, sem ponteiros.
// O outro lado está em src/v3/engine/gotvEngine/protocol.ts: mudou aqui, muda lá.
#pragma once
#define RTM_VERSION 3
#define RTM_ITEMS 24
#define RTM_LIGHTS 8
#define RTM_BONES 1280

typedef struct {
	float model;       // número que o comando rtm_model deu ao arquivo
	float firstBone, bones;
	float origin[3];
	float ambient, shade; // 0..255: lado da sombra, e quanto o lado do sol soma
} rtm_item_t;

typedef struct {
	float origin[3], radius, color[3];
} rtm_light_t;

typedef struct {
	float version;
	float camera[3], angles[3], fov;
	float fogColor[3], fogDensity;
	float sun[3], sunColor[3]; // para onde a luz vai, e a cor dela (0..1)
	float itemCount, lightCount;
	rtm_item_t items[RTM_ITEMS];
	rtm_light_t lights[RTM_LIGHTS];
	float bones[RTM_BONES][3][4]; // do espaço do modelo para o mundo da engine, já com a pose
} rtm_state_t;
