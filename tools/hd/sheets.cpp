// The game's own game/hd/models/hd_model.cpp with one door more, for models.cpp. The game knows a picture by the 64 x 64 texels around it
// in the video memory; the small ones, of 32 x 32, lie there among others that a level's files do not say. Here they go by name.
#include "game/hd/models/hd_model.cpp"
struct Small { const char* name; Sheet sheet; int u, v; }; // where in the 64 x 64 its drawing is
static const Small SMALL[] = {{"BEACON", BEACON, 0, 32}, {"BEACON_R", BEACON, 0, 32}, {"BUSSTOP", BUS_STOP, 0, 32}, {"FOOTBALL", GOAL, 0, 32}, {"JAPAN1", HUT, 0, 32}, {"LAMP_OFF", LANTERN, 32, 32},
                              {"LAMP_ON", LANTERN, 32, 32}, {"PHOENIX", PHOENIX, 0, 0}, {"ANKH_TAG", ANKH, 0, 0}, {"AXE", SPADE, 32, 32}};
int tb_small(const char* name, int& u, int& v) { // -1: not one of them
    for (const Small& s : SMALL) if (!strcmp(s.name, name)) { u = s.u; v = s.v; return s.sheet; }
    return -1;
}
int tb_small_picture(int sheet, u32 page, u32 clut, const int (&box)[4]) {
    Seen s;
    s.page = (u16)page; s.clut = (u16)clut;
    return scenery_picture(s, (Sheet)sheet, box[0], box[1], box[2], box[3]);
}
// Whose colours the palette holds, for a drawing with a team's (draw_arm); a flag's pole has rings of its own colour.
void tb_team(u32 clut, u32 hash, float (&two)[2][3]) {
    const u16* p = gpu_vram() + (clut >> 6 & 511) * 1024 + (clut & 63) * 16;
    auto colour = [&](int i) { return Rgb{(p[i] & 31) * 255 / 31.f, (p[i] >> 5 & 31) * 255 / 31.f, (p[i] >> 10 & 31) * 255 / 31.f}; };
    Rgb team = TEAMS[0], cloth, band;
    float best = 1e9f;
    for (Rgb t : TEAMS) for (int i = 1; i < 16; i++) { const Rgb c = colour(i); const float d = std::fabs(c.r - t.r) + std::fabs(c.g - t.g) + std::fabs(c.b - t.b); if (d < best) { best = d; team = t; } }
    team_of(team, cloth, band);
    if (hash == 0x6F32AFB5u) cloth = band = colour(9);
    const Rgb* all[2] = {&cloth, &band};
    for (int i = 0; i < 2; i++) { two[i][0] = all[i]->r; two[i][1] = all[i]->g; two[i][2] = all[i]->b; }
}
