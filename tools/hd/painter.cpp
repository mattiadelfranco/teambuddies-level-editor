// The HD ground of the game (its game/hd/ground/hd_land.cpp, taken as it is) for the level editor's page: web/js/hd.wasm, made by
// build.sh. The editor's heights and tiles go into the two tables the painter reads from the game's memory, its shapes come
// out as triangles. Nothing of a level is in here: the page hands it the pictures from the player's own disc.
#include "game/hd/ground/hd_land.cpp"
#include "tiles.h"
#include <cstdarg>
static u16 s_ram[0x20000];
static const u32 T = 0x1000, V = 0x20000;
static u16* const s_table = s_ram + T / 2; static u16* const s_vertex = s_ram + V / 2;
u8 g_scratch[1024]; u16 io_read16(u32) { return 0; }
u8* g_ram = (u8*)s_ram; // the two tables the game keeps in its RAM
void plog(const char* f, ...) { va_list a; va_start(a, f); vfprintf(stderr, f, a); va_end(a); }
static const int SHEETS_FREE_ROWS = 2;
struct Tree { float x, z, size; };
static std::vector<Tree> s_wood;
// what hd_ground.cpp gives hd_land.cpp in the game
float hd_tree_shade(float x, float z) { float left = 1; for (const Tree& t : s_wood) left *= 1 - 0.40f * (1 - smooth(0.25f, 1.35f, std::hypot(x - t.x - 0.4f * t.size, z - t.z) / t.size)); return left; }
bool hd_tree_near(int x, int z) { for (const Tree& t : s_wood) if (std::fabs(t.x + 0.4f - x - 0.5f) < 1.9f && std::fabs(t.z - z - 0.5f) < 1.9f) return true; return false; }
void hd_trees_anew() {}
struct Out { float x, y, z; u8 r, g, b, net; };
static std::vector<Out> s_out;
static std::vector<u32> s_start; // first vertex of each square, 4097
static std::vector<u8> s_idx; static std::vector<u16> s_clut;
#define API extern "C" __attribute__((visibility("default")))
API void* tb_alloc(int n) { return malloc((size_t)n); }
API void tb_free(void* p) { free(p); }
API void tb_atlas(const u8* idx, int w, int h, const u8* rgb, int cluts) { // the ground's picture (tiles.h)
    tiles_take(idx, w, h, rgb, cluts);
}
API void tb_map(const s16* h, const u8* rec) { // the editor's heights and its records of 28 bytes
    for (int i = 0; i < 65 * 65; i++) s_vertex[i * 4] = (u16)(s16)(-64 * h[i]);
    for (int i = 0; i < 4096; i++) {
        const u8* t = rec + i * 28; const s8* d = (const s8*)t + 3;
        const int U = t[0] | t[1] << 8, u = U & 255, v = t[2], c = t[7];
        auto uv = [&](int a, int b) { return (u16)(((u + a) & 255) | ((v + b) & 255) << 8); };
        u16* o = s_table + i * (int)TILE_HALF_WORDS;
        o[0] = uv(0, 0); o[2] = uv(d[0], d[1]); o[4] = uv(d[2], d[3]); o[6] = uv(d[0] + d[2], d[1] + d[3]);
        o[TILE_COLOURS] = (u16)c; o[TILE_PAGE] = (u16)(U >> 8); o[5] = (u16)(t[24] & 3);
    }
}
API void tb_trees(const float* p, int n) { s_wood.clear(); for (int i = 0; i < n; i++) s_wood.push_back({p[i * 3], p[i * 3 + 1], p[i * 3 + 2]}); }
// A sheet is no map: tiles side by side, whose rock or bank takes the colours of the plain ground there is around it. So that each
// finds its own, the last rows, which the page leaves free (web/js/hdground.js), are plain ground of every colour its tiles have.
static void lay_the_grounds_of_a_sheet() {
    std::vector<Rgb> grounds;
    for (const auto& row : s.look) for (const Look& look : row) for (int c = 0; c < 4; c++)
        if (look.plain[c] && std::none_of(grounds.begin(), grounds.end(), [&](Rgb ground) { return apart(ground, look.corner[c]) < 1; })) grounds.push_back(look.corner[c]);
    for (size_t i = 0; i < grounds.size() && i < (size_t)(SHEETS_FREE_ROWS * N); i++) {
        Look& look = s.look[N - 1 - (int)i / N][(int)i % N];
        look = {};
        look.kind = 'P';
        look.mean = look.whole = grounds[i];
        for (int c = 0; c < 4; c++) { look.plain[c] = true; look.corner[c] = grounds[i]; }
    }
}
API int tb_layers(int is_sheet) { // everything but the painting
    read_map(T, V); s_pads.clear();
    if (is_sheet) lay_the_grounds_of_a_sheet();
    s_neon = hd_neon_read(T, V);
    if (!s_neon) { lay_walls(); lay_decks(); lay_materials(); lay_light(); std::memset(s.patch, 0, sizeof s.patch); lay_borders(); lay_things(); s_stars.clear(); } // without the patches and stars the painter adds by itself: the editor shows what the squares hold; the pads' shadow is the page's (hdground.js), as they move
    if (s_pieces.size() != 4096) s_pieces.assign(4096, {});
    s_on = true;
    static bool still; if (!still) { still = true; hd_net_step(false); }
    return s_neon;
}
API void tb_paint(int x0, int z0, int x1, int z1) {
    for (int z = std::max(0, z0); z < std::min(N, z1); z++) for (int x = std::max(0, x0); x < std::min(N, x1); x++) {
        const bool other = s_table[(z * N + x) * 8 + 5] & 2;
        for (HdPiece& q : s_pieces[(size_t)(z * N + x)]) q = {};
        for (int k = 0; k < 2; k++) { const int out = other ? (k ? 0 : 3) : (k ? 1 : 2); hd_land_paint(z * N + x, out); }
    }
}
static std::vector<u32> s_tri;
API int tb_mesh(int x0, int z0, int x1, int z1) { // points and triangles in the editor's coordinates
    s_out.clear(); s_tri.clear();
    for (int z = z0; z < z1; z++) for (int x = x0; x < x1; x++) {
        const int i = z * N + x; // a pad's too: the ground around and under it, models.cpp has the pad
        const float h[4] = {s.h[z][x], s.h[z][x + 1], s.h[z + 1][x], s.h[z + 1][x + 1]};
        for (int out = 0; out < 4; out++) {
            const HdPiece& p = s_pieces[(size_t)i][(size_t)out];
            for (const HdShape& sh : p.shapes) {
                const u32 at = (u32)s_out.size();
                const int n = std::min<int>(sh.n, 32);
                for (int j = 0; j < n; j++) {
                    HdPoint q = p.pts[(size_t)sh.first + (size_t)j];
                    float y = 0;
                    switch (out) { // the plane of the three corners left
                    case 0: y = h[3] + (1 - q.x) * (h[2] - h[3]) + (1 - q.z) * (h[1] - h[3]); break;
                    case 3: y = h[0] + q.x * (h[1] - h[0]) + q.z * (h[2] - h[0]); break;
                    case 1: y = h[2] + q.x * (h[3] - h[2]) + (1 - q.z) * (h[0] - h[2]); break;
                    default: y = h[1] + (1 - q.x) * (h[0] - h[1]) + q.z * (h[3] - h[1]); break;
                    }
                    if (q.net) q = hd_net_on(q, 0);
                    s_out.push_back({x + q.x, y, z + q.z, q.r, q.g, q.b, 255});
                }
                for (int k = 2; k < n; k++) { s_tri.push_back(at); s_tri.push_back(at + (u32)k - 1); s_tri.push_back(at + (u32)k); }
            }
        }
    }
    return (int)s_out.size();
}
API const void* tb_mesh_at() { return s_out.data(); }
API int tb_tris() { return (int)s_tri.size(); }
API const void* tb_tris_at() { return s_tri.data(); }
API int tb_has(int i) { return hd_land_has(i); }
API int tb_drawn(int i) { return tile_is_drawn(hd_tile_shown(T, (u32)i).number); }
API int tb_single(int i) { // its picture shows one ground from edge to edge: it can be painted among others of its own
    const Look& l = s.look[i / N][i % N];
    if (l.kind == 'W') return 2; // a liquid is drawn its own way
    if (is(l.kind, "fGDL")) return 1;
    if (l.kind != 'P') return 0;
    for (int c = 0; c < 4; c++) if (!l.plain[c] || apart(l.corner[c], l.corner[0]) > 1) return 0;
    return 1;
}
extern "C" void* __cxa_allocate_exception(size_t) { abort(); }
extern "C" void __cxa_throw(void*, void*, void*) { abort(); }
