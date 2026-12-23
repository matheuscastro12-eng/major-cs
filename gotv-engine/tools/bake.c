// Assa a luz do mapa: sol com sombra, céu e dois rebatimentos. build-map.ts compila, chama e lê a resposta.
// Entrada e saída são binárias, em float32/int32, na ordem em que aparecem em main().
#include <math.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define RAYS 64
#define FAR 400.0f
typedef struct { float x, y, z; } v3;
typedef struct { float lo[3], hi[3]; int32_t a, n; } node_t; // folha: a = primeiro, n > 0. nó: filhos em a e n = -direita
typedef struct { int32_t first, count, skin, w, h, x0, y0, at; float n[3], side[3], up[3], c[3]; } poly_t;

static int nt, np, threads;
static float *P, *M; static int32_t *order, *loops, *owner;
static node_t *nodes; static int used;
static poly_t *poly; static float *V, *flat;
static float sun[3], sunLight[3], zenith[3], ground[3], skins[64][3], bounce, step, lift, close; // close: até onde um vizinho escurece o canto
static float *radiance, *nextRadiance, *light;
static float hemi[RAYS][3];

static float dot(const float *a, const float *b) { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; }
static void cross(const float *a, const float *b, float *o) { o[0] = a[1]*b[2]-a[2]*b[1]; o[1] = a[2]*b[0]-a[0]*b[2]; o[2] = a[0]*b[1]-a[1]*b[0]; }
static void norm(float *a) { float l = sqrtf(dot(a, a)); if (l > 0) { a[0] /= l; a[1] /= l; a[2] /= l; } }
static void frame(const float *n, float *u, float *w) { float y[3] = {0,1,0}, x[3] = {1,0,0}; cross(fabsf(n[1]) < 0.9f ? y : x, n, u); norm(u); cross(n, u, w); }

static int axisOf; static int byMid(const void *a, const void *b) { float d = M[*(int32_t *)a*3+axisOf] - M[*(int32_t *)b*3+axisOf]; return d < 0 ? -1 : d > 0; }
static int split(int from, int to) {
	int at = used++, i, k, v; node_t *n = &nodes[at]; float cl[3], ch[3];
	for (k = 0; k < 3; k++) { n->lo[k] = cl[k] = 1e9f; n->hi[k] = ch[k] = -1e9f; }
	for (i = from; i < to; i++) for (k = 0; k < 3; k++) {
		int t = order[i];
		for (v = 0; v < 3; v++) { float c = P[t*9+v*3+k]; if (c < n->lo[k]) n->lo[k] = c; if (c > n->hi[k]) n->hi[k] = c; }
		if (M[t*3+k] < cl[k]) cl[k] = M[t*3+k]; if (M[t*3+k] > ch[k]) ch[k] = M[t*3+k];
	}
	k = 0; if (ch[1]-cl[1] > ch[k]-cl[k]) k = 1; if (ch[2]-cl[2] > ch[k]-cl[k]) k = 2;
	if (to - from <= 4 || ch[k]-cl[k] < 1e-6f) { n->a = from; n->n = to - from; return at; }
	axisOf = k; qsort(order + from, to - from, 4, byMid);
	i = (from + to) / 2; k = split(from, i); v = split(i, to); nodes[at].a = k; nodes[at].n = -v; return at;
}

static float cast(const float *o, const float *d, float best, int any, int *hit) {
	int stack[96], top = 0; float inv[3]; int k;
	for (k = 0; k < 3; k++) inv[k] = 1.0f / (fabsf(d[k]) > 1e-12f ? d[k] : 1e-12f);
	*hit = -1; stack[top++] = 0;
	while (top) {
		const node_t *n = &nodes[stack[--top]]; float near = 0, out = best;
		for (k = 0; k < 3; k++) { float a = (n->lo[k]-o[k])*inv[k], b = (n->hi[k]-o[k])*inv[k]; if (a > b) { float t = a; a = b; b = t; } if (a > near) near = a; if (b < out) out = b; }
		if (near > out) continue;
		if (n->n <= 0) { stack[top++] = -n->n; stack[top++] = n->a; continue; }
		for (int i = n->a; i < n->a + n->n; i++) {
			const float *p = P + order[i]*9; float u[3], v[3], q[3], s[3], r[3], det, a, b, t;
			for (k = 0; k < 3; k++) { u[k] = p[3+k]-p[k]; v[k] = p[6+k]-p[k]; s[k] = o[k]-p[k]; }
			cross(d, v, q); det = dot(u, q); if (fabsf(det) < 1e-12f) continue;
			det = 1/det; a = dot(s, q)*det; if (a < -1e-5f || a > 1.00001f) continue;
			cross(s, u, r); b = dot(d, r)*det; if (b < -1e-5f || a + b > 1.00001f) continue;
			t = dot(v, r)*det; if (t <= 1e-4f || t >= best) continue;
			best = t; *hit = order[i]; if (any) return best;
		}
	}
	return best;
}

// De onde saem os raios da luz: um palmo à frente da face, para degrau de um dedo da malha não virar listra escura.
static float raise(const float *x, const float *n) {
	float o[3], t; int k, hit; for (k = 0; k < 3; k++) o[k] = x[k] + n[k]*lift;
	t = cast(o, n, lift*14, 1, &hit); if (t < lift*14) t = cast(o, n, lift*14, 0, &hit);
	return lift + t*0.75f;
}
static float sunAt(const float *x, const float *n, float spread, float lift) {
	static const float C[4][2] = {{-1,-1},{1,-1},{-1,1},{1,1}};
	float f = dot(n, sun), u[3], w[3], o[3]; int seen = 0, hit, i, k;
	if (f <= 0) return 0;
	frame(sun, u, w);
	// Parte um palmo à frente também na direção do sol, como a folga do mapa de sombra do GOTV: meio-fio não faz sombra em si mesmo.
	for (k = 0; k < 3; k++) o[k] = x[k] + n[k]*lift + sun[k]*close*0.3f;
	for (i = 0; i < 4; i++) { float d[3]; for (k = 0; k < 3; k++) d[k] = sun[k] + u[k]*C[i][0]*spread + w[k]*C[i][1]*spread; if (cast(o, d, FAR, 1, &hit) >= FAR) seen++; }
	return f*seen/4;
}
// Céu e rebatimento que chegam no ponto. `near` soma o quanto a vizinhança fecha em volta dele.
static void gather(const float *x, const float *n, float *out, int rays, float lift, float *near) {
	float u[3], w[3], o[3]; int i, k, hit;
	frame(n, u, w); for (k = 0; k < 3; k++) o[k] = x[k] + n[k]*lift;
	for (i = 0; i < RAYS; i += RAYS/rays) {
		float d[3], t;
		for (k = 0; k < 3; k++) d[k] = u[k]*hemi[i][0] + w[k]*hemi[i][1] + n[k]*hemi[i][2];
		t = cast(o, d, FAR, 0, &hit);
		if (near && t < close) *near += (1 - t/close)/rays;
		if (t >= FAR) { for (k = 0; k < 3; k++) out[k] += (d[1] > 0 ? zenith[k]*(0.75f + 0.5f*d[1]) : ground[k])/rays; continue; }
		if (owner[hit] >= 0) for (k = 0; k < 3; k++) out[k] += radiance[owner[hit]*3+k]/rays;
	}
}

// Puxa o ponto para dentro do polígono: fora dele a amostra cairia na parede vizinha.
static void inside(const float *ring, int n, float x, float y, float *o) {
	for (int pass = 0; pass < 2; pass++) for (int i = 0; i < n; i++) {
		const float *a = ring + i*2, *b = ring + ((i+1)%n)*2; float ex = b[0]-a[0], ey = b[1]-a[1], l = hypotf(ex, ey), off;
		if (l < 1e-6f) continue;
		off = (ex*(y-a[1]) - ey*(x-a[0]))/l;
		if (off < 0.004f) { x -= ey/l*(0.004f-off); y += ex/l*(0.004f-off); }
	}
	o[0] = x; o[1] = y;
}

static void bakeFace(poly_t *q) {
	float ring[128], c2[2], area = 0, d = dot(q->n, q->c), m[9]; int i, k, x, y, n = q->count;
	c2[0] = dot(q->c, q->side); c2[1] = dot(q->c, q->up);
	for (i = 0; i < n; i++) { const float *v = V + loops[q->first+i]*3; ring[i*2] = dot(v, q->side); ring[i*2+1] = dot(v, q->up); }
	for (i = 0; i < n; i++) { int j = (i+1)%n; area += ring[i*2]*ring[j*2+1] - ring[j*2]*ring[i*2+1]; }
	if (area < 0) for (i = 0; i < n/2; i++) for (k = 0; k < 2; k++) { float t = ring[i*2+k]; ring[i*2+k] = ring[(n-1-i)*2+k]; ring[(n-1-i)*2+k] = t; }
	// Inverso de [side; up; n]: ponto do plano a partir das duas coordenadas do ladrilho.
	{ float a[3], b[3], c[3], det; cross(q->up, q->n, a); cross(q->n, q->side, b); cross(q->side, q->up, c); det = dot(q->side, a); if (fabsf(det) < 1e-6f) det = 1e-6f; for (k = 0; k < 3; k++) { m[k] = a[k]/det; m[3+k] = b[k]/det; m[6+k] = c[k]/det; } }
	for (y = 0; y < q->h; y++) for (x = 0; x < q->w; x++) {
		static const float S[4][2] = {{-.25f,-.25f},{.25f,-.25f},{-.25f,.25f},{.25f,.25f}};
		float p[2], e[3] = {0,0,0}, w[3], s = 0; float *o = light + (q->at + y*q->w + x)*5, up, near = 0;
		inside(ring, n, (q->x0+x)*step, (q->y0+y)*step, p);
		p[0] += (c2[0]-p[0])*0.02f; p[1] += (c2[1]-p[1])*0.02f;
		for (k = 0; k < 3; k++) w[k] = m[k]*p[0] + m[3+k]*p[1] + m[6+k]*d;
		up = raise(w, q->n);
		gather(w, q->n, e, RAYS, up, &near);
		for (i = 0; i < 4; i++) { inside(ring, n, (q->x0+x+S[i][0])*step, (q->y0+y+S[i][1])*step, p); for (k = 0; k < 3; k++) w[k] = m[k]*p[0] + m[3+k]*p[1] + m[6+k]*d; s += sunAt(w, q->n, 0.006f, up)/4; }
		for (k = 0; k < 3; k++) o[k] = e[k];
		o[3] = s; o[4] = 1 - near;
	}
}
static void directFace(poly_t *q, int at) {
	float e[3] = {0,0,0}, up = raise(q->c, q->n), s = sunAt(q->c, q->n, 0.02f, up), x[3]; int i, k;
	gather(q->c, q->n, e, 32, up, 0);
	for (i = 0; i < q->count; i++) { for (k = 0; k < 3; k++) x[k] = q->c[k]*0.4f + V[loops[q->first+i]*3+k]*0.6f; s += sunAt(x, q->n, 0.02f, up); }
	s /= q->count + 1;
	for (k = 0; k < 3; k++) nextRadiance[at*3+k] = (e[k] + sunLight[k]*s)*skins[q->skin][k]*bounce;
}
static int pass, cursor; static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static void *worker(void *arg) {
	(void)arg;
	for (;;) {
		pthread_mutex_lock(&lock); int from = cursor; cursor += 64; pthread_mutex_unlock(&lock);
		if (from >= np) return 0;
		for (int i = from; i < from + 64 && i < np; i++) {
			if (pass == 1) directFace(&poly[i], i);
			else bakeFace(&poly[i]);
		}
	}
}
static void run(int which) { pthread_t t[64]; pass = which; cursor = 0; for (int i = 0; i < threads; i++) pthread_create(&t[i], 0, worker, 0); for (int i = 0; i < threads; i++) pthread_join(t[i], 0); }
static void *take(FILE *f, size_t n) { void *p = malloc(n ? n : 1); if (fread(p, 1, n, f) != n) { fprintf(stderr, "entrada curta\n"); exit(1); } return p; }

int main(int argc, char **argv) {
	if (argc < 4) return 2; // bake <entrada> <saída> <threads>
	FILE *f = fopen(argv[1], "rb"); int32_t *h = take(f, 24); float *g; int i, k, nv, nl, luxels, ns;
	threads = atoi(argv[3]); if (threads < 1) threads = 1; if (threads > 64) threads = 64;
	nt = h[0]; np = h[1]; nv = h[2]; nl = h[3]; luxels = h[4]; ns = h[5];
	g = take(f, 16*4); for (k = 0; k < 3; k++) { sun[k] = g[k]; sunLight[k] = g[3+k]; zenith[k] = g[6+k]; ground[k] = g[9+k]; } close = g[12]; bounce = g[13]; step = g[14]; lift = g[15];
	g = take(f, ns*12); memcpy(skins, g, ns*12);
	P = take(f, nt*36); V = take(f, nv*12); loops = take(f, nl*4); poly = take(f, np*sizeof(poly_t)); owner = take(f, nt*4); fclose(f);
	M = malloc(nt*12); order = malloc(nt*4); nodes = malloc(sizeof(node_t)*nt*2);
	for (i = 0; i < nt; i++) { order[i] = i; for (k = 0; k < 3; k++) M[i*3+k] = (P[i*9+k]+P[i*9+3+k]+P[i*9+6+k])/3; }
	split(0, nt);
	for (i = 0; i < RAYS; i++) { float r = sqrtf((i+.5f)/RAYS), a = i*2.399963f; hemi[i][0] = r*cosf(a); hemi[i][1] = r*sinf(a); hemi[i][2] = sqrtf(1-r*r); }
	f = fopen(argv[2], "wb"); radiance = calloc(np*3, 4); nextRadiance = calloc(np*3, 4);
	for (i = 0; i < 3; i++) { float *t; run(1); t = radiance; radiance = nextRadiance; nextRadiance = t; } light = calloc((size_t)luxels*5, 4); run(2); fwrite(light, 20, luxels, f);
	fclose(f); return 0;
}
