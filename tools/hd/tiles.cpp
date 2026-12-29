// tiles.cpp - see tiles.h. In the game the same questions are answered by its own hd_tiles.cpp, from a battle's memory.
#include "tiles.h"
#include "shared/ground/tile_drawing.h"
#include <algorithm>
#include <vector>

namespace {

constexpr int PAGE = 256;                            // dots
constexpr int COLOURS = 16;

struct Ground {
    std::vector<u8> dots;
    int width = 0, height = 0;
    std::vector<std::array<u16, COLOURS>> rows;
    u32 times_taken = 1;
} s_ground;

u16 five_bits_each(const u8* rgb) { return (u16)(rgb[0] >> 3 | rgb[1] >> 3 << 5 | rgb[2] >> 3 << 10); }

} // namespace

void tiles_take(const u8* dots, int width, int height, const u8* colours, int rows) {
    s_ground.dots.assign(dots, dots + (size_t)width * (size_t)height);
    s_ground.width = width;
    s_ground.height = height;
    s_ground.rows.resize((size_t)rows);
    for (auto& row : s_ground.rows)
        for (u16& colour : row) { colour = five_bits_each(colours); colours += 3; }
    s_ground.times_taken++;
}

namespace {

ground::Tile dots_of(const HdTileNumber& number) {
    ground::Tile tile;
    if (number.colours < s_ground.rows.size()) tile.colours = s_ground.rows[number.colours];
    const int left = (int)number.across * HD_TILE, top = (int)number.down * HD_TILE;
    if (left + HD_TILE > s_ground.width || top + HD_TILE > s_ground.height) return tile;
    for (int y = 0; y < HD_TILE; y++) std::copy_n(s_ground.dots.begin() + (top + y) * s_ground.width + left, HD_TILE, tile.dots[(size_t)y].begin());
    return tile;
}

} // namespace

ground::TileLook hd_tile_look(const HdTileNumber& number) { return ground::look_of(dots_of(number)); }
ground::NeonLook hd_neon_look(const HdTileNumber& number) { return ground::neon_look_of(dots_of(number)); }
ground::PadLook hd_pad_look(const HdTileNumber& number) { return ground::pad_look_of(dots_of(number)); }
bool tile_is_drawn(const HdTileNumber& number) { return ground::drawn_tile(dots_of(number)) != nullptr; }

HdTileShown hd_tile_shown(u32 squares, u32 number) {
    const auto word = [&](u32 which) { return mem_read16(squares + (number * TILE_HALF_WORDS + which) * 2); };
    const auto is_far = [](int dot) { return dot % HD_TILE >= HD_TILE / 2; };
    HdTileShown shown = {};
    int left = PAGE, top = PAGE;
    for (size_t i = 0; i < shown.turn.size(); i++) {
        const int across = word(TILE_AT_CORNER[i]) & 255, down = word(TILE_AT_CORNER[i]) >> 8;
        left = std::min(left, across);
        top = std::min(top, down);
        shown.turn[i] = (u8)(is_far(across) | is_far(down) << 1);
    }
    shown.number = {(u32)(word(TILE_PAGE) * PAGE + left) / HD_TILE, (u32)(top / HD_TILE), word(TILE_COLOURS)};
    return shown;
}

u32 hd_tiles_battle() { return s_ground.times_taken; }
