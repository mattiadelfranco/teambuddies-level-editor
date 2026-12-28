// The game's own game/hd/buddies/hd_buddy.cpp with one door more, for models.cpp: a buddy's body, hands and boots as they are, at rest,
// not as they are seen from one side.
#include "game/hd/buddies/hd_buddy.cpp"
#include <cstring>
#include <functional>
using Give = std::function<void(const float (&p)[3], const float (&n)[3], const float (&out)[3], const u8 (&rgb)[3], float low, bool ink)>;

int tb_buddy_look(const char* name) { // -1: not a buddy
    static const struct { const char* name; int look; } K[] = {{"BUDDY", K_TROOPER}, {"COMMANDO", K_COMMANDO}, {"MEDIC", K_MEDIC}, {"STEALTH", K_STEALTH}, {"SUPER", K_SUPERB}, {"CYBORG", K_CYBORG}, {"NINJA", K_NINJA},
        {"ESKIMO", K_ESKIMO}, {"LEGION", K_LEGION}, {"FARMER", K_FARMER}, {"SHEPHERD", K_SHEPHERD}, {"YETI", K_YETI}, {"BAYWATCH", K_BAYWATCH}, {"TARZAN", K_TARZAN}, {"HIKER", K_HIKER}, {"HOSTAGE", K_HOSTAGE}, {"SCIENTIST", K_SCIENTIST}, {"ALIEN", K_ALIEN}};
    for (const auto& k : K) if (!strcmp(name, k.name)) return k.look;
    return -1;
}
namespace { // where hd_buddy.cpp's own names are, before those of game_records.h
int give_part(u32 hash, int look, int team, const Give& give) { // three corners at a time; 0: the game's own stays, 1: drawn, 2: the drawing has it elsewhere
    s_unit = HdBuddy();
    s_unit.unit = 1;
    const HdBuddy::Part part = hd_buddy_part(hash).part;
    if (part == HdBuddy::NONE) return 0;
    if (part == HdBuddy::HIDDEN) return 2;
    auto send = [&](V3 p, V3 n, V3 out, Rgb c, float low, bool ink) { give({p.x, p.y, p.z}, {n.x, n.y, n.z}, {out.x, out.y, out.z}, {(u8)c.r, (u8)c.g, (u8)c.b}, low, ink); };
    auto things = [&](const std::vector<Thing>& all, bool plain) {
        for (const Thing& t : all) for (size_t i = 0; i < t.t.size(); i++) {
            const Rgb c = plain ? (part >= HdBuddy::BOOT ? Rgb{42, 38, 38} : Rgb{255, 255, 255}) : t.colour == 0x1000000 ? Rgb{(float)TEAMS[team][0][0], (float)TEAMS[team][0][1], (float)TEAMS[team][0][2]} : rgb(t.colour);
            for (int pass = 0; pass < 2; pass++) for (int k : t.t[i]) send(t.v[(size_t)k], t.n[i], t.out[(size_t)k], c, t.low, pass);
        }
    };
    if (part != HdBuddy::BODY) { things(limb(part).all, true); return 1; }
    things(worn(look).all, false);
    const Grid& g = grid();
    for (int j = 0; j < ROWS; j++) for (int i = 0; i < AROUND; i++) for (int k : {0, 1, 2, 1, 3, 2}) { const int n = (j + (k >> 1)) * LINE + i + (k & 1); send(g.p[n], g.n[n], g.n[n], {13, 13, 14}, 1, true); }
    const u16 (&pic)[2] = PICS[look * MOODS + rest_of(look)];
    for (int k = 0; k < pic[1]; k++) { // painted one over the other: each a hair further out
        const int op = PIC_OPS[pic[0] + k];
        const u32 colour = OPS[op].colour;
        const u8 (&own)[2][3] = TEAMS[team];
        const Rgb plain = colour < 0x1000000 ? rgb(colour) : colour < 0x3000000 ? Rgb{(float)own[(colour >> 24) - 1][0], (float)own[(colour >> 24) - 1][1], (float)own[(colour >> 24) - 1][2]} : colour == 0x3000000 ? rgb(team == 8 ? 0xF4F4F0 : 0xF7DC00) : Rgb{255, 255, 255};
        const Area& a = area(op);
        const float up = 0.3f * (float)k;
        auto corner = [&](int cell, float x, float y) {
            const int j = cell / AROUND, i = cell % AROUND, n = j * LINE + i;
            const float w[4] = {(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y};
            V3 p{0, 0, 0}, m{0, 0, 0};
            for (int q = 0; q < 4; q++) { const int c = n + (q >> 1) * LINE + (q & 1); p = p + g.p[c] * w[q]; m = m + g.n[c] * w[q]; }
            m = unit(m);
            send(p + m * up, m, m, colour >= 0x4000000 ? face_colour(g.y[j] + (g.y[j + 1] - g.y[j]) * y, false) : plain, .84f, false);
        };
        if (a.whole) { for (int c = 0; c < AROUND * ROWS; c++) for (int q : {0, 1, 2, 1, 3, 2}) corner(c, (float)(q & 1), (float)(q >> 1)); continue; }
        for (const Bit& s : a.bits) for (int m = 2; m < s.n; m++) for (u32 q : {0u, (u32)m - 1, (u32)m}) corner(s.cell, a.at[s.first + q][0], a.at[s.first + q][1]);
    }
    return 1;
}
}
int tb_buddy_part(u32 hash, int look, int team, const Give& give) { return give_part(hash, look, team, give); }
