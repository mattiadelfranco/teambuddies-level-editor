// The game's HD things (trees, houses, bases, turrets, vehicles) for the level editor's page: web/js/hdmodels.wasm, made by
// build.sh from the game's own hd_model.cpp, hd_sheets.h, hd_arms.cpp and hd_tone.cpp, taken as they are. The game redraws a model's faces
// one by one as it sends them to its renderer (gpu.cpp, draw_polygon); here a whole model is made once, for WebGL.
// Nothing of a level is in here: the page hands it the models and pictures from the player's own disc.
#include "game/hd/models/hd_arms.cpp"
#include "game/hd/buddies/hd_buddy.h"
#include "game/hd/scene/scene_mesh_look.h"
#include <cstdarg>
#include <functional>
#include <map>
#include <string>

// ---------------------------------------------------------------- what those files take from the rest of the game
static u16 s_vram[1024 * 512];
static const u32 MODEL = 0x80100000u; // where in the game's memory the model being made lies
static int s_size;                      // ...and how long it is
static bool s_virtual;
u64 g_dbg_frames;
u16* gpu_vram() { return s_vram; }
// how often the page has given it pictures: hd_model.cpp keeps what it has read of them until then
static u32 s_vram_written = 1;
u32 gpu_vram_now() { return s_vram_written; }
u32 gpu_vram_changed(int, int, int, int) { return s_vram_written; }
void plog(const char* f, ...) { va_list a; va_start(a, f); vfprintf(stderr, f, a); va_end(a); }
static u8 s_memory[0x200000];
u8* g_ram = s_memory; u8 g_scratch[1024];
u8 io_read8(u32) { return 0; }
u16 io_read16(u32) { return 0; }
u32 io_read32(u32) { return 0; }
bool g_gpu_widescreen_hack; int g_gpu_widescreen_q16;
bool g_interp_on, g_pgxp_skip;
bool hd_on() { return true; }
u32 gte_read_ctrl(u32) { return 0; }
bool hd_ground_virtual() { return s_virtual; }
std::string hd_file(const char*) { return {}; }
HdPacket hd_src_packet(u32) { return {-1, 0, 0}; }
bool hd_src_park_now() { return false; } // the story's map, which the editor does not open

// ---------------------------------------------------------------- what comes out
struct Vert { float p[3], n[3], u, v; u8 rgb[3], low; }; // 36 bytes; low: how light it is where it is turned away, of 255
enum Kind { OLD, PICTURE, PLAIN, SMOOTH, CROWN, INK, HULL }; // OLD: the game's own picture; PLAIN: faces of one colour; SMOOTH: a drawing with normals of its own; INK: faces the black line goes around; HULL: a drawing's line, by its far side
struct Batch { s32 kind, tex, first, n; float box[4]; }; // box, a crown's: the middle's height, half its height, its radius
static std::vector<Vert> s_verts;
static std::vector<Batch> s_batches;

int tb_small(const char* name, int& u, int& v);                               // sheets.cpp
int tb_small_picture(int sheet, u32 page, u32 clut, const int (&box)[4]);
void tb_team(u32 clut, u32 hash, bool loose, float (&two)[2][3]);
struct Tim { int page, u, v, clut, w, h, small; bool ok; };
static std::vector<Tim> s_tims;
static std::vector<std::string> s_names;
static int s_large;

struct Spot { double x, y, z; };
static Spot operator-(Spot a, Spot b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static Spot operator+(Spot a, Spot b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static Spot operator*(Spot a, double k) { return {a.x * k, a.y * k, a.z * k}; }
static double dot(Spot a, Spot b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static Spot cross(Spot a, Spot b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static Spot unit_long(Spot a) { const double l = std::sqrt(dot(a, a)); return l > 0 ? a * (1 / l) : Spot{0, 1, 0}; }

static std::map<std::pair<int, int>, std::vector<Vert>> s_parts; // by kind and picture
static void put(int kind, int tex, Spot p, Spot n, float u, float v, const u8 (&rgb)[3], float low) {
    s_parts[{kind, tex}].push_back({{(float)p.x, (float)p.y, (float)p.z}, {(float)n.x, (float)n.y, (float)n.z}, u, v, {rgb[0], rgb[1], rgb[2]}, (u8)std::clamp(low * 255 + 0.5f, 0.f, 255.f)});
}

// ---------------------------------------------------------------- the pictures, one after the other
static int word_at(int at) { return (int)mem_read32(MODEL + (u32)at); }
struct Part { int mesh; double m[3][3], t[3]; u32 colour; int tex; };
struct Model { std::string name; std::vector<Part> parts; };

static std::string text(int at, int most) { std::string s; for (int i = 0; i < most; i++) { const char c = (char)mem_read8(MODEL + (u32)(at + i)); if (!c) break; s += c; } return s; }
static std::string upper(std::string s) { for (char& c : s) c = (char)(c >= 'a' && c <= 'z' ? c - 32 : c); const size_t dot_ = s.rfind('.'); return dot_ == std::string::npos ? s : s.substr(0, dot_); }
static int bits(u32 v, int n) { v &= (1u << n) - 1; return v >> (n - 1) ? (int)v - (1 << n) : (int)v; }

// the model in its finest form (tools/tb_lod.py: parse_lod, best_lod, part_transform)
static bool read_model(Model& best) {
    const int size = s_size, forms = word_at(0x20) & 0xFFFF;
    int most = -1, o = 0x24;
    for (int f = 0; f < forms; f++) {
        while (o + 4 <= size && !word_at(o)) o += 4;
        if (o + 40 > size || word_at(o) != 0x28) break;
        const int n = word_at(o + 4) >> 16 & 0xFFFF;
        o += 40;
        Model m; int corners = 0;
        for (int i = 0; i < n; i++) {
            if (o + 76 > size || word_at(o) != 0x48) return most >= 0;
            const int h = o + 4;
            const u32 w0 = (u32)word_at(h), w1 = (u32)word_at(h + 4);
            Part p;
            p.mesh = h + 72; p.colour = (u32)word_at(h + 8) & 0xFFFFFF;
            const std::string tex = upper(text(h + 28, 8));
            p.tex = -1;
            for (size_t k = 0; k < s_names.size(); k++) if (s_names[k] == tex) p.tex = (int)k;
            const double turn = 2 * std::acos(-1.0) / 256;
            const double ax = -(double)(w0 >> 16 & 255) * turn, ay = -(double)(w0 >> 8 & 255) * turn, az = -(double)(w0 & 255) * turn;
            const double cx = std::cos(ax), sx = std::sin(ax), cy = std::cos(ay), sy = std::sin(ay), cz = std::cos(az), sz = std::sin(az);
            const double m3[3][3] = {{cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx}, {sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx}, {-sy, cy * sx, cy * cx}};
            for (int r = 0; r < 3; r++) for (int c = 0; c < 3; c++) p.m[r][c] = m3[r][c];
            p.t[0] = bits((w0 >> 30 & 1) << 12 | (w0 >> 24 & 63) << 6 | w1 >> 26, 13); p.t[1] = bits(w1 >> 13, 13); p.t[2] = bits(w1, 13);
            for (int a = p.mesh; a + 4 <= size;) { const u32 w = (u32)word_at(a); if (!w) break; if (w >> 31) a += w >> 30 & 1 ? 12 : 4; else { a += 40; corners += 3; } }
            m.parts.push_back(p);
            o = h + 72 + word_at(h + 68);
        }
        if (corners > most) { most = corners; best = m; }
    }
    best.name = text(0, 32);
    return most >= 0;
}

static u32 hash_of(u32 a) { // as hd_model.cpp does it
    u32 h = 2166136261u;
    for (int guard = 0; guard < 4096; guard++) {
        const u32 w = mem_read32(a);
        const int n = !w ? 1 : !(w >> 31) ? 10 : w >> 30 & 1 ? 3 : 1;
        for (int k = 0; k < n; k++, a += 4) h = (h ^ mem_read32(a)) * 16777619u;
        if (!w) break;
    }
    return h;
}

struct Poly { int n; Spot p[4]; bool tex; int u[4], v[4]; };
static Spot placed(const Part& p, double x, double y, double z, bool off = true) { // in the editor's measure: tiles, y up
    double r[3];
    for (int i = 0; i < 3; i++) r[i] = p.m[i][0] * x + p.m[i][1] * y + p.m[i][2] * z + (off ? p.t[i] : 0);
    const double k = off ? 1 / 512.0 : 1;
    return {r[0] * k, -r[1] * k, r[2] * k};
}
static std::vector<Poly> polys_of(const Part& p) {
    std::vector<Poly> out;
    Spot slot[64] = {};
    for (int a = p.mesh; a + 4 <= s_size;) {
        const u32 w = (u32)word_at(a);
        a += 4;
        if (!w) break;
        const int f[4] = {(int)(w & 63), (int)(w >> 6 & 63), (int)(w >> 12 & 63), (int)(w >> 18 & 63)};
        auto s = [&](int k) { return (double)(s16)mem_read16(MODEL + (u32)(a + k * 2)); };
        if (!(w >> 31)) {
            slot[f[0]] = placed(p, s(0), s(1), s(16)); slot[f[1]] = placed(p, s(2), s(3), s(6)); slot[f[2]] = placed(p, s(4), s(5), s(7));
            a += 36;
            continue;
        }
        Poly q{f[3] ? 4 : 3, {}, (w >> 30 & 1) != 0, {}, {}};
        for (int k = 0; k < q.n; k++) { q.p[k] = slot[f[k]]; if (q.tex) { q.u[k] = mem_read8(MODEL + (u32)(a + k * 2)); q.v[k] = mem_read8(MODEL + (u32)(a + k * 2 + 1)); } }
        if (q.tex) a += 8;
        out.push_back(q);
    }
    return out;
}

static void tone(u8 (&c)[3]) { if (!s_virtual) hd_env_tone(c[0], c[1], c[2], 0.5f); }
static const u8 BLACK[3] = {14, 13, 13};

int tb_buddy_look(const char* name); // buddies.cpp
int tb_buddy_part(u32 hash, int look, int team, const std::function<void(const float (&)[3], const float (&)[3], const float (&)[3], const u8 (&)[3], float, bool)>& give);
static int put_buddy(u32 hash, int look, int team, const Part& p) {
    struct One { Spot p, n, out; } c[3];
    int k = 0;
    return tb_buddy_part(hash, look, team, [&](const float (&a)[3], const float (&n)[3], const float (&o)[3], const u8 (&rgb)[3], float low, bool ink) {
        c[k++] = {placed(p, a[0], a[1], a[2]), placed(p, n[0], n[1], n[2], false), placed(p, o[0], o[1], o[2], false)};
        if (k < 3) return;
        k = 0;
        if (dot(cross(c[1].p - c[0].p, c[2].p - c[0].p), c[0].n + c[1].n + c[2].n) < 0) std::swap(c[1], c[2]);
        for (const One& q : c) if (ink) put(HULL, -1, q.p, q.out, 0, 0, BLACK, 1); else put(SMOOTH, -1, q.p, q.n, 0, 0, rgb, low);
    });
}

// one of the port's own drawings in place of a mesh (hd_arms.cpp)
static void put_arm(const Arm& a, const Part& p, const float (&team)[2][3]) {
    for (const Node& n : a.nodes) for (u32 k = 0; k < n.faces; k++) {
        const Face& f = a.faces[n.first + k];
        const Look& l = a.looks[f.look];
        Spot out = placed(p, n.n[0], n.n[1], n.n[2], false) * (f.turned ? -1 : 1);
        u8 rgb[3] = {l.r, l.g, l.b};
        if (l.team && a.loose) for (int i = 0; i < 3; i++) rgb[i] = (u8)(team[0][i] * (l.team == 2 ? 0.64f : 1.f)); // as loose_solid()
        else if (l.team) for (int i = 0; i < 3; i++) rgb[i] = (u8)std::min(255.f, team[l.team - 1][i] * (a.world ? l.r / 255.f : 1.f) + 0.5f);
        auto at = [&](u32 j) { return a.corners[a.index[f.first + j]]; };
        if (a.loose) { // its one node has no plane: a face looks where its corners do
            out = {0, 0, 0};
            for (u32 j = 0; j < f.n; j++) out = out + placed(p, at(j).n[0], at(j).n[1], at(j).n[2], false);
        }
        for (u32 j = 2; j < f.n; j++) {
            Corner c[3] = {at(0), at(j - 1), at(j)};
            auto where = [&](int i) { return placed(p, c[i].p[0], c[i].p[1], c[i].p[2]); };
            if (dot(cross(where(1) - where(0), where(2) - where(0)), out) < 0) std::swap(c[1], c[2]);
            for (int i = 0; i < 3; i++) put(SMOOTH, -1, where(i), unit_long(placed(p, c[i].n[0], c[i].n[1], c[i].n[2], false)), 0, 0, rgb, l.low / 255.f);
            if (l.ink) for (int i = 0; i < 3; i++) put(HULL, -1, where(i), placed(p, c[i].out[0], c[i].out[1], c[i].out[2], false), 0, 0, BLACK, 1);
        }
    }
}
static int arm_of(u32 hash, const std::string& name) { // hd_arm_of(), which looks for the name where the game keeps it
    const auto r = s_by_hash.equal_range(hash);
    int first = -1, plain = -1;
    for (auto i = r.first; i != r.second; ++i) {
        const Arm& a = s_arms[(size_t)i->second];
        if (!a.at) { plain = i->second; continue; }
        if (name.find(std::string(a.tag, 4)) != std::string::npos) return i->second;
        first = i->second;
    }
    return plain >= 0 ? plain : first;
}
static void team_of(int colour, float (&two)[2][3]) {
    const u8 (&own)[2][3] = hd_buddy_team(colour);
    for (int i = 0; i < 2; i++) for (int k = 0; k < 3; k++) two[i][k] = i && colour == 8 ? own[0][k] * 0.8f : own[i][k]; // the yellow buddies' dark one is brown
}

// ---------------------------------------------------------------- trees and rocks in plain colours (the game's scene_scenery.cpp and scene_plants.cpp)
using scene::HdLook, scene::LOOK_NONE, scene::LOOK_CROWN, scene::LOOK_TRUNK, scene::LOOK_ROCK, scene::LOOK_SNOW_ROCK;
using scene::ON_CROWN_NOTHING, scene::ON_CROWN_APPLES, scene::ON_CROWN_LEMONS, scene::ON_CROWN_FLOWERS, scene::ON_CROWN_CAP;
struct Thing { HdLook look = LOOK_NONE; int fruit = ON_CROWN_NOTHING; u32 wood = 0; };
static Thing thing_of(const std::string& name) {
    auto is = [&](const char* s) { return name.compare(0, strlen(s), s) == 0; };
    Thing t;
    if (is("INF_TREE_") || is("FRN_TREELONG_") || is("FRN_TREE_ROUND")) {
        t.look = LOOK_CROWN;
        t.fruit = is("INF_TREE_APPLE") ? ON_CROWN_APPLES : is("INF_TREE_LEMON") ? ON_CROWN_LEMONS : is("INF_TREE_FLOWER") ? ON_CROWN_FLOWERS : is("FRN_") ? ON_CROWN_CAP : ON_CROWN_NOTHING;
        t.wood = is("INF_TREE_APPLE") ? 0xB57159 : is("INF_TREE_LEMON") ? 0xA86400 : is("INF_TREE_FLOWER") ? 0xB07048 : is("INF_") ? 0xA86400
               : name.find("LARGE") != std::string::npos ? 0xB06818 : name.find("MEDIUM") != std::string::npos ? 0xC88028 : 0xE0A040;
    } else if (is("FRN_B_ROCK")) t.look = LOOK_ROCK;
    else if (is("FRN_SNOW_ROCK")) t.look = LOOK_SNOW_ROCK;
    return t;
}
static void ball(Spot at, double r, const u8 (&rgb)[3]) { // an apple, a lemon
    const double pi = std::acos(-1.0);
    auto way = [&](int ring, int k) { const double a = pi * ring / 6, b = pi * k / 5; return Spot{std::sin(a) * std::cos(b), std::cos(a), std::sin(a) * std::sin(b)}; };
    for (int ring = 0; ring < 6; ring++) for (int k = 0; k < 10; k++) {
        const Spot q[4] = {way(ring, k), way(ring, k + 1), way(ring + 1, k), way(ring + 1, k + 1)};
        for (int t = 0; t < 2; t++) {
            if ((!ring && !t) || (ring == 5 && t)) continue;
            Spot c[3] = {q[t], q[t + 1], q[t + 2]};
            if (!t) std::swap(c[1], c[2]);
            if (dot(cross(c[1] - c[0], c[2] - c[0]), c[0] + c[1] + c[2]) < 0) std::swap(c[1], c[2]);
            for (const Spot& w : c) { put(SMOOTH, -1, at + w * r, w, 0, 0, rgb, 0.62f); put(HULL, -1, at + w * r, w, 0, 0, BLACK, 1); }
        }
    }
}
// Where the game's picture of a crown has its fruit and flowers (gpu.cpp: fruit_face, FLOWERS), on one face of it.
struct Fruit { Spot at, along_u, along_v, out; double size; int which; };
struct FlowerAt { float at[2], petal[3][2]; };
static const FlowerAt FLOWERS[6] = {
    {{15.5f, 16.3f}, {{10, 13}, {19.5f, 13}, {14.3f, 21.5f}}}, {{46, 17.3f}, {{42, 14}, {50.5f, 14}, {45, 22}}},
    {{20, 33}, {{14, 32.7f}, {23, 27.7f}, {22, 38.3f}}}, {{42, 35.3f}, {{36.3f, 34.8f}, {45, 30}, {44, 40.5f}}},
    {{15.3f, 51.6f}, {{16, 46}, {10.5f, 55}, {19.7f, 55}}}, {{50.4f, 53.4f}, {{51, 47.8f}, {46.3f, 56.7f}, {55.5f, 56.7f}}}};
static void fruit_on(std::vector<Fruit>& o, const Poly& f, Spot middle, bool flowers) {
    static const float AT[5][2] = {{13.4f, 17.6f}, {44.2f, 30.6f}, {21.3f, 35.6f}, {51.2f, 48.4f}, {13.4f, 50.5f}};
    for (int t = 0; t + 2 < f.n; t++) {
        const double u0 = f.u[t], v0 = f.v[t], bu = f.u[t + 1] - u0, bv = f.v[t + 1] - v0, cu = f.u[t + 2] - u0, cv = f.v[t + 2] - v0, det = bu * cv - bv * cu;
        if (std::fabs(det) < 40) continue; // the plain top, painted with one row
        const Spot b = f.p[t + 1] - f.p[t], c = f.p[t + 2] - f.p[t], along_u = (b * cv - c * bv) * (1 / det), along_v = (c * bu - b * cu) * (1 / det);
        Spot out = unit_long(cross(b, c));
        if (dot(out, f.p[t] - middle) < 0) out = out * -1;
        for (int i = 0; i < (flowers ? 6 : 5); i++) {
            const float* a = flowers ? FLOWERS[i].at : AT[i];
            const double b1 = ((a[0] - u0) * cv - (a[1] - v0) * cu) / det, b2 = (bu * (a[1] - v0) - bv * (a[0] - u0)) / det, b0 = 1 - b1 - b2;
            if (b0 < 0 || b1 < 0 || b2 < 0) continue;
            const Spot at = f.p[t] + along_u * (a[0] - u0) + along_v * (a[1] - v0);
            if (std::any_of(o.begin(), o.end(), [&](const Fruit& q) { const Spot d = q.at - at; return q.which == i && dot(d, d) < 1e-4; })) continue; // on the edge of two faces
            o.push_back({at, along_u, along_v, out, std::sqrt(std::max(dot(along_u, along_u), dot(along_v, along_v))), i});
        }
    }
}
static void flower(const Fruit& f, double line) {
    static const u8 INK_[3] = {13, 13, 14}, BLUE[3] = {58, 124, 220}, SKY[3] = {92, 176, 250}, AMBER[3] = {246, 164, 0}, SUN[3] = {252, 220, 24};
    const FlowerAt& w = FLOWERS[f.which];
    const double pi = std::acos(-1.0);
    double lift = 0.012;
    auto disc = [&](const float (&c)[2], double r, const u8 (&dark)[3], const u8 (&pale)[3]) {
        auto at = [&](double u, double v) { return f.at + f.along_u * (u - w.at[0]) + f.along_v * (v - w.at[1]) + f.out * lift; };
        for (int k = 0; k < 8; k++) {
            const double a = pi / 4 * (k + 0.5), b = a + pi / 4;
            const Spot mid = at(c[0], c[1]), q[3] = {mid, at(c[0] + r * std::cos(a), c[1] + r * std::sin(a)), at(c[0] + r * std::cos(b), c[1] + r * std::sin(b))};
            u8 rgb[3];
            for (int i = 0; i < 3; i++) rgb[i] = q[1].y + q[2].y > 2 * mid.y ? pale[i] : dark[i];
            tone(rgb);
            for (const Spot& s : q) put(PLAIN, -1, s, f.out, 0, 0, rgb, 1);
        }
    };
    float petal[3][2];
    for (int k = 0; k < 3; k++) for (int i = 0; i < 2; i++) petal[k][i] = w.at[i] + (w.petal[k][i] - w.at[i]) * 0.92f;
    for (const auto& p : petal) disc(p, 3.8 + line, INK_, INK_);
    lift += 0.008;
    for (const auto& p : petal) disc(p, 3.8, BLUE, SKY);
    lift += 0.008;
    disc(w.at, 3.1 + line, INK_, INK_);
    lift += 0.008;
    disc(w.at, 3.1, AMBER, SUN);
}
// What the game's picture has on a face painted plain (gpu.cpp: hd_trim_of, hd_trim): the petals of a park tree's crown, the snow
// on a rock's sides. Corners 1 and 3 are above, 0 and 2 below them.
static void trim(const Poly& f, Spot middle, bool snow, const u8 (&rgb)[3]) {
    static const float SNOW[][2] = {{0, .08f}, {.1f, .24f}, {.2f, .34f}, {.32f, .32f}, {.42f, .2f}, {.52f, .18f}, {.62f, .3f}, {.72f, .44f}, {.82f, .42f}, {.92f, .22f}, {1, .08f}},
                       EDGE[][2] = {{0, .36f}, {.2f, .22f}, {.8f, .22f}, {1, .36f}},
                       PETAL[][2] = {{.2f, .2f}, {.16f, .42f}, {.18f, .6f}, {.27f, .79f}, {.4f, .93f}, {.5f, .97f}, {.6f, .93f}, {.73f, .79f}, {.82f, .6f}, {.84f, .42f}, {.8f, .2f}};
    Spot out = unit_long(cross(f.p[1] - f.p[0], f.p[2] - f.p[0]));
    if (dot(out, f.p[0] - middle) < 0) out = out * -1;
    auto corner = [&](float s, float t) { // on the game's two triangles: (0, 1, 2) and (1, 2, 3)
        const double a = s, b = t; // along the upper edge, down
        const Spot q = a + (1 - b) <= 1 ? f.p[0] + (f.p[1] - f.p[0]) * (1 - b) + (f.p[2] - f.p[0]) * a : f.p[3] + (f.p[2] - f.p[3]) * b + (f.p[1] - f.p[3]) * (1 - a);
        put(snow ? PLAIN : CROWN, -1, q + out * 0.02, out, 0.34f, 0, rgb, snow ? 0.69f : 1);
    };
    auto hang = [&](const float (*e)[2], int n) {
        for (int k = 0; k + 1 < n; k++) {
            corner(e[k][0], 0); corner(e[k + 1][0], 0); corner(e[k][0], e[k][1]);
            corner(e[k + 1][0], 0); corner(e[k + 1][0], e[k + 1][1]); corner(e[k][0], e[k][1]);
        }
    };
    if (snow) hang(SNOW, 11);
    else {
        hang(EDGE, 4);
        for (int k = 0; k < 11; k++) { corner(.5f, .5f); corner(PETAL[k][0], PETAL[k][1]); corner(PETAL[(k + 1) % 11][0], PETAL[(k + 1) % 11][1]); }
    }
}

static void put_poly(int kind, int tex, const Poly& f, const float (&uv)[4][2], const u8 (&rgb)[3], float low) {
    for (int t = 0; t + 2 < f.n; t++) {
        const Spot n = unit_long(cross(f.p[t + 1] - f.p[t], f.p[t + 2] - f.p[t]));
        for (int k = t; k < t + 3; k++) put(kind, tex, f.p[k], n, uv[k][0], uv[k][1], rgb, low);
    }
}
static void box_of(const Poly& f, int (&b)[4]) {
    b[0] = b[1] = 1 << 20; b[2] = b[3] = -1;
    for (int k = 0; k < f.n; k++) { b[0] = std::min(b[0], f.u[k]); b[2] = std::max(b[2], f.u[k]); b[1] = std::min(b[1], f.v[k]); b[3] = std::max(b[3], f.v[k]); }
}

// A face with a picture of the port's own (gpu.cpp, draw_polygon: what it does to the corners' places in the picture). False: the game has none.
static bool put_picture(Poly f, const Tim& tim, bool& open) {
    const u32 page = (u32)tim.page, clut = (u32)tim.clut;
    for (int k = 0; k < f.n; k++) { f.u[k] = tim.u + std::min(f.u[k], tim.w - 1); f.v[k] = tim.v + std::min(f.v[k], tim.h - 1); } // some go one texel into what is next to it
    int box[4];
    box_of(f, box);
    const int n = f.n;
    auto find = [&](int x0, int y0, int x1, int y1) { return tim.small >= 0 ? tb_small_picture(tim.small, page, clut, {x0, y0, x1, y1}) : hd_picture_of(page, clut, x0, y0, x1, y1, false); };
    int p = find(box[0], box[1], box[2], box[3]);
    auto widen = [&](int (&a)[4], const int (&b)[4], int lo, int hi, bool across) { // one row or column of it all across: two texels
        const int to = (lo & 31) == 31 ? -1 : 1;
        if (n == 3) {
            int k = 0;
            for (int i = 1; i < 3; i++) if (std::abs(b[(i + 1) % 3] - b[(i + 2) % 3]) > std::abs(b[(k + 1) % 3] - b[(k + 2) % 3])) k = i;
            a[k] += to;
        } else for (int k : {3, std::abs(b[0] - b[1]) < std::abs(b[0] - b[2]) ? 1 : 2}) a[k] += to;
        (void)hi;
        p = across ? find(box[0], box[1] + std::min(to, 0), box[2], box[3] + std::max(to, 0)) : find(box[0] + std::min(to, 0), box[1], box[2] + std::max(to, 0), box[3]);
    };
    if (p >= 0 && box[1] == box[3] && box[2] - box[0] > 8 && hd_picture_widens(p)) widen(f.v, f.u, box[1], box[3], true);
    if (p >= 0 && box[0] == box[2] && box[3] - box[1] > 8 && (n == 3 ? hd_picture_plain(p) : hd_picture_widens(p))) widen(f.u, f.v, box[0], box[2], false);
    if (p < 0) return false;
    open = hd_picture_open(p, box[3]);
    const bool half = hd_picture_half(p);
    for (int k = 0; k < n; k++) { f.u[k] = half ? (f.u[k] & 127) / 2 : f.u[k] & 63; f.v[k] = half ? (f.v[k] & 127) / 2 : f.v[k] & 63; }
    const float none[4][2] = {};
    if (hd_picture_plain(p)) {
        const HdPiece& q = hd_picture_piece(p, {{0, 0}, {63, 0}, {0, 63}});
        const u8 rgb[3] = {q.pts.empty() ? (u8)0 : q.pts[0].r, q.pts.empty() ? (u8)0 : q.pts[0].g, q.pts.empty() ? (u8)0 : q.pts[0].b};
        put_poly(PLAIN, -1, f, none, rgb, 0.62f);
        return true;
    }
    if (hd_picture_scenery(p)) for (int t = 0; t < n - 2; t++) { // corners in one line of the picture: one of them a texel aside
        int k = n == 4 ? 3 * t : 0, a = 1, b = 2;
        auto far = [&](int i, int j) { return std::abs(f.u[i] - f.u[j]) + std::abs(f.v[i] - f.v[j]); };
        if (n == 3) for (int i = 1; i < 3; i++) if (far((i + 1) % 3, (i + 2) % 3) > far(a, b)) { k = i; a = (i + 1) % 3; b = (i + 2) % 3; }
        const int du = f.u[b] - f.u[a], dv = f.v[b] - f.v[a];
        if (du * (f.v[k] - f.v[a]) != dv * (f.u[k] - f.u[a])) continue;
        int& c = std::abs(dv) >= std::abs(du) ? f.u[k] : f.v[k];
        c = c ? c - 1 : 1;
    }
    float uv[4][2];
    for (int k = 0; k < n; k++) { uv[k][0] = f.u[k] / 63.f; uv[k][1] = f.v[k] / 63.f; }
    static const u8 FULL[3] = {255, 255, 255};
    put_poly(PICTURE, p, f, uv, FULL, 0.62f);
    return true;
}

#define API extern "C" __attribute__((visibility("default")))
API void* tb_alloc(int n) { return malloc((size_t)n); }
API void tb_free(void* p) { free(p); }
API int tb_arms(const u8* d, int n) { // the game's hd/hd_arms.dat, before the first model: load() without a file
    const std::vector<u8> all(d, d + n);
    Reader r{all};
    const u32 magic = r.get<u32>(), count = r.get<u32>();
    if (!r.ok || magic != 0x41484254u) return 0;
    for (u32 i = 0; i < count; i++) {
        s_arms.emplace_back();
        Arm& a = s_arms.back();
        if (!read(r, a)) { s_arms.clear(); s_by_hash.clear(); return 0; }
        if (a.world) for (Look& l : a.looks) if (!l.team) hd_env_tone(l.r, l.g, l.b, 0.5f);
        s_by_hash.insert({a.hash, (int)i});
    }
    return (int)s_arms.size();
}
API void tb_start(int as_virtual) { // the pictures that follow are another level's; 1: a virtual map, whose things keep their colours
    std::memset(s_vram, 0, sizeof s_vram);
    s_vram_written++;
    s_tims.clear(); s_names.clear(); s_large = 0; s_virtual = as_virtual != 0;
}
API int tb_tim(const char* name, const u8* d, int n) { // a .TIM as it is: into the video memory, 64 x 64 to a place
    s_vram_written++;
    auto w16 = [&](int a) { return a + 2 <= n ? d[a] | d[a + 1] << 8 : 0; };
    Tim t{};
    const int i = (int)s_tims.size(), kind = w16(4);
    int o = 8;
    const int cw = w16(o + 8);
    o += w16(o) | w16(o + 2) << 16;
    const int clut = 20;
    int at_u = 0, at_v = 0;
    t.w = w16(o + 8) * 4; t.h = w16(o + 10);
    static const int PAGES[14] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14}; // the game's tests give 13 and 15 a meaning
    const bool large = t.w == 128 && t.h == 128; // the towers' and the great robot's: in the lower half of a page of their own
    t.ok = kind == 8 && cw == 16 && ((t.w <= 64 && t.h <= 64) || large) && i < 14 * 8;
    if (t.ok) {
        t.page = PAGES[i / 8]; t.u = i % 4 * 64; t.v = i / 4 % 2 * 64;
        if (large) { t.page = PAGES[13 - s_large++ % 14]; t.u = 0; t.v = 128; }
        t.small = t.w == 32 && t.h == 32 ? tb_small(upper(name).c_str(), at_u, at_v) : -1;
        t.u += at_u; t.v += at_v;
        t.clut = (480 + i / 64) << 6 | i % 64;
        for (int k = 0; k < 16; k++) s_vram[(480 + i / 64) * 1024 + i % 64 * 16 + k] = (u16)w16(clut + k * 2);
        for (int y = 0; y < t.h; y++) for (int x = 0; x < t.w / 4; x++) s_vram[(t.v + y) * 1024 + t.page * 64 + t.u / 4 + x] = (u16)w16(o + 12 + (y * (t.w / 4) + x) * 2);
    }
    s_tims.push_back(t); s_names.push_back(upper(name));
    return i;
}
API int tb_model(const u8* d, int n, int team) { // a .LOD as it is; team: the game's number of the colour of the team whose it is, -1: nobody's, its own picture's. How much of it is redrawn: 0 nothing, 1 some, 2 all
    if (n < 40 || n > 0xF0000) return 0;
    std::memset(s_memory + 0x100000, 0, 0x100000);
    std::memcpy(s_memory + 0x100000, d, (size_t)n);
    s_size = n;
    s_parts.clear(); s_verts.clear(); s_batches.clear();
    Model m;
    if (!read_model(m)) return 0;
    const Thing thing = thing_of(m.name);
    const int buddy = tb_buddy_look(upper(m.name).c_str());
    int ours = 0, theirs = 0;
    float crown[4] = {1e9f, -1e9f, 0, 0};
    std::vector<Fruit> fruit;
    for (size_t i = 0; i < m.parts.size(); i++) {
        const Part& p = m.parts[i];
        const u32 hash = hash_of(MODEL + (u32)p.mesh);
        if (buddy >= 0 && put_buddy(hash, buddy, std::max(team, 0), p)) { ours++; continue; }
        const int arm = arm_of(hash, m.name);
        if (arm >= 0) {
            float two[2][3];
            if (team >= 0 || s_arms[(size_t)arm].world || p.tex < 0) team_of(std::max(team, 0), two); else tb_team((u32)s_tims[(size_t)p.tex].clut, hash, s_arms[(size_t)arm].loose, two);
            put_arm(s_arms[(size_t)arm], p, two);
            ours++;
            continue;
        }
        const Tim* tim = p.tex >= 0 && s_tims[(size_t)p.tex].ok ? &s_tims[(size_t)p.tex] : nullptr;
        const std::vector<Poly> polys = polys_of(p);
        const HdLook look = thing.look == LOOK_CROWN && i == 0 ? LOOK_TRUNK : thing.look;
        Spot lo{1e9, 1e9, 1e9}, hi{-1e9, -1e9, -1e9};
        for (const Poly& f : polys) for (int k = 0; k < f.n; k++) { lo = {std::min(lo.x, f.p[k].x), std::min(lo.y, f.p[k].y), std::min(lo.z, f.p[k].z)}; hi = {std::max(hi.x, f.p[k].x), std::max(hi.y, f.p[k].y), std::max(hi.z, f.p[k].z)}; }
        const Spot middle = (lo + hi) * 0.5;
        for (const Poly& f : polys) {
            const float none[4][2] = {};
            const u8 game[3] = {(u8)std::min(255u, (p.colour & 255) * 255 / 127), (u8)std::min(255u, (p.colour >> 8 & 255) * 255 / 127), (u8)std::min(255u, (p.colour >> 16 & 255) * 255 / 127)};
            bool open = false;
            int box[4];
            box_of(f, box);
            if (look == LOOK_CROWN) {
                const bool cap = thing.fruit == ON_CROWN_CAP && f.n == 3 && box[3] - box[1] < 8;
                const float pale[4][2] = {{cap * 0.34f, 0}, {cap * 0.34f, 0}, {cap * 0.34f, 0}, {cap * 0.34f, 0}};
                put_poly(CROWN, -1, f, pale, game, 1);
                for (int k = 0; k < f.n; k++) { crown[0] = std::min(crown[0], (float)f.p[k].y); crown[1] = std::max(crown[1], (float)f.p[k].y); crown[2] = std::max(crown[2], (float)std::hypot(f.p[k].x, f.p[k].z)); }
                if (thing.fruit && !cap && thing.fruit != ON_CROWN_CAP && f.tex) fruit_on(fruit, f, middle, thing.fruit == ON_CROWN_FLOWERS);
                if (thing.fruit == ON_CROWN_CAP && f.n == 4 && box[3] - box[1] > 16 && f.v[1] < f.v[0] && f.v[3] < f.v[2] && std::abs(f.u[0] - f.u[2]) > std::abs(f.u[1] - f.u[3]) + 4) trim(f, middle, false, game);
                ours++;
            } else if (look && f.tex) {
                static const u8 STONE[3] = {174, 100, 48}, GREY[3] = {158, 165, 172}, WHITE[3] = {244, 247, 250};
                const bool little = box[2] - box[0] <= 24 && box[3] - box[1] <= 8;
                u8 rgb[3];
                for (int k = 0; k < 3; k++) rgb[k] = look == LOOK_TRUNK ? (u8)(thing.wood >> (16 - 8 * k)) : look == LOOK_ROCK ? STONE[k] : little ? WHITE[k] : GREY[k];
                tone(rgb);
                put_poly(PLAIN, -1, f, none, rgb, look == LOOK_SNOW_ROCK && little ? 0.69f : 0.61f);
                if (look == LOOK_SNOW_ROCK && f.n == 4 && box[3] - box[1] > 24 && f.v[1] < f.v[0] && f.v[3] < f.v[2]) { u8 white[3] = {WHITE[0], WHITE[1], WHITE[2]}; tone(white); trim(f, middle, true, white); }
                ours++;
            } else if (f.tex && tim && put_picture(f, *tim, open)) ours++;
            else if (f.tex && p.tex >= 0) {
                float uv[4][2];
                for (int k = 0; k < f.n; k++) { uv[k][0] = (f.u[k] + 0.5f) / (float)std::max(1, s_tims[(size_t)p.tex].w); uv[k][1] = (f.v[k] + 0.5f) / (float)std::max(1, s_tims[(size_t)p.tex].h); }
                put_poly(OLD, p.tex, f, uv, game, 0.62f);
                theirs++;
            } else { // no picture in the game either: its plain colour
                u8 rgb[3] = {game[0], game[1], game[2]};
                tone(rgb);
                put_poly(PLAIN, -1, f, none, rgb, 0.62f);
                ours++;
            }
            static const u8 DEEP[3] = {6, 64, 20}; // a crown's line
            if (!open) put_poly(INK, -1, f, none, look == LOOK_CROWN ? DEEP : BLACK, 1);
        }
    }
    if (!fruit.empty()) { // all of a tree's of one size
        std::vector<double> size;
        for (const Fruit& a : fruit) size.push_back(a.size);
        std::nth_element(size.begin(), size.begin() + (std::ptrdiff_t)size.size() / 2, size.end());
        const double r = size[size.size() / 2] * 7.2;
        u8 red[3] = {222, 62, 32}, yellow[3] = {247, 220, 0};
        tone(red); tone(yellow);
        for (const Fruit& a : fruit) if (thing.fruit == ON_CROWN_FLOWERS) flower(a, 0.9); else ball(a.at, r, thing.fruit == ON_CROWN_APPLES ? red : yellow);
    }
    for (const auto& part : s_parts) {
        s_batches.push_back({part.first.first, part.first.second, (s32)s_verts.size(), (s32)part.second.size(), {(crown[0] + crown[1]) / 2, (crown[1] - crown[0]) / 2, crown[2], 0}});
        s_verts.insert(s_verts.end(), part.second.begin(), part.second.end());
    }
    return !ours ? 0 : theirs ? 1 : 2;
}
API const void* tb_verts() { return s_verts.data(); }
API int tb_count() { return (int)s_verts.size(); }
API const void* tb_batches() { return s_batches.data(); }
API int tb_batch_count() { return (int)s_batches.size(); }

API const u8* tb_old(int i) { // the game's own picture, for a face that has no other: 4 bytes a texel
    static std::vector<u8> out;
    const Tim& t = s_tims[(size_t)i];
    out.assign((size_t)(t.w * t.h * 4), 0);
    if (!t.ok) return out.data();
    for (int y = 0; y < t.h; y++) for (int x = 0; x < t.w; x++) {
        const int at = s_vram[(t.v + y) * 1024 + t.page * 64 + (t.u + x) / 4] >> ((t.u + x) & 3) * 4 & 15;
        const u16 c = s_vram[(t.clut >> 6) * 1024 + (t.clut & 63) * 16 + at];
        u8* o = &out[(size_t)(y * t.w + x) * 4];
        for (int k = 0; k < 3; k++) o[k] = (u8)((c >> k * 5 & 31) * 255 / 31);
        o[3] = c ? 255 : 0;
    }
    return out.data();
}
API int tb_old_size(int i) { return s_tims[(size_t)i].w | s_tims[(size_t)i].h << 16; }

// The pads lie in the ground's pictures. tb_atlas: as painter.cpp has it, in place of a level's things (tb_start). tb_pad: the
// number of the picture for a tile of it, lit along its two sides from there; -1: that tile is not a pad's.
API void tb_atlas(const u8* idx, int w, int h, const u8* rgb, int cluts) {
    s_vram_written++;
    for (int y = 0; y < h && y < 512; y++) for (int x = 0; x < w && x < 2048; x++) s_vram[y * 1024 + x / 4] |= (u16)(idx[y * w + x] << (x & 3) * 4);
    for (int c = 0; c < cluts; c++) for (int i = 0; i < 16; i++) { const u8* q = rgb + (c * 16 + i) * 3; s_vram[(256 + c / 32) * 1024 + 512 + (c % 32) * 16 + i] = (u16)(q[0] >> 3 | q[1] >> 3 << 5 | q[2] >> 3 << 10); }
}
API int tb_pad(int u, int v, int clut, float lx, float ly) { // u, v: the tile's first texel in the atlas
    return hd_picture_of((u32)(u >> 8), (u32)((256 + clut / 32) << 6 | (32 + clut % 32)), u & 255, v, (u & 255) + 63, v + 63, true, lx, ly);
}

// A picture as an image: size x size, 4 bytes each, straight alpha (the leaves of some have nothing between them).
API const u8* tb_picture(int number, int size) {
    static std::vector<u8> out;
    const int fine = size * 2;
    std::vector<u8> big((size_t)(fine * fine * 4));
    const float k = (float)fine / 63;
    for (int half = 0; half < 2; half++) {
        const int uv[2][3][2] = {{{0, 0}, {63, 0}, {0, 63}}, {{63, 0}, {63, 63}, {0, 63}}};
        const HdPiece& piece = hd_picture_piece(number, uv[half]);
        for (const HdShape& s : piece.shapes) for (int j = 2; j < s.n; j++) {
            HdPoint q[3] = {piece.pts[s.first], piece.pts[(size_t)s.first + (size_t)j - 1], piece.pts[(size_t)s.first + (size_t)j]};
            for (HdPoint& p : q) { // from how far it is along the face's two sides to where it is in the picture, of 63
                const float along = p.x, down = p.z;
                const int (&f)[3][2] = uv[half];
                p.x = f[0][0] + along * (f[1][0] - f[0][0]) + down * (f[2][0] - f[0][0]);
                p.z = f[0][1] + along * (f[1][1] - f[0][1]) + down * (f[2][1] - f[0][1]);
            }
            const float ax = q[0].x * k, ay = q[0].z * k, bx = q[1].x * k - ax, by = q[1].z * k - ay, cx = q[2].x * k - ax, cy = q[2].z * k - ay, det = bx * cy - by * cx;
            if (std::fabs(det) < 1e-6f) continue;
            const float low = ay + std::min({0.f, by, cy}), high = ay + std::max({0.f, by, cy}), left = ax + std::min({0.f, bx, cx}), right = ax + std::max({0.f, bx, cx});
            for (int y = std::max(0, (int)(low - 0.5f)); y < std::min(fine, (int)(high + 1.5f)); y++) for (int x = std::max(0, (int)(left - 0.5f)); x < std::min(fine, (int)(right + 1.5f)); x++) {
                const float px = (float)x + 0.5f - ax, py = (float)y + 0.5f - ay, b = (px * cy - py * cx) / det, c = (bx * py - by * px) / det, a = 1 - b - c, E = -1e-4f;
                if (a < E || b < E || c < E) continue;
                u8* o = &big[(size_t)(y * fine + x) * 4];
                auto mix = [&](u8 r, u8 g, u8 l) { return (u8)std::clamp(r * a + g * b + l * c + 0.5f, 0.f, 255.f); };
                o[0] = mix(q[0].r, q[1].r, q[2].r); o[1] = mix(q[0].g, q[1].g, q[2].g); o[2] = mix(q[0].b, q[1].b, q[2].b); o[3] = 255;
            }
        }
    }
    out.assign((size_t)(size * size * 4), 0);
    for (int y = 0; y < size; y++) for (int x = 0; x < size; x++) {
        int sum[3] = {0, 0, 0}, n = 0;
        for (int i = 0; i < 4; i++) { const u8* q = &big[(size_t)((y * 2 + i / 2) * fine + x * 2 + i % 2) * 4]; if (q[3]) { n++; for (int c = 0; c < 3; c++) sum[c] += q[c]; } }
        u8* o = &out[(size_t)(y * size + x) * 4];
        for (int c = 0; n && c < 3; c++) o[c] = (u8)(sum[c] / n);
        o[3] = (u8)(n * 255 / 4);
    }
    return out.data();
}
extern "C" void* __cxa_allocate_exception(size_t) { abort(); }
extern "C" void __cxa_throw(void*, void*, void*) { abort(); }
