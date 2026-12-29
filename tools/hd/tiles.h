// tiles.h - the picture of the ground that the page hands over: 64 x 64 dots for each kind of square, and rows of sixteen colours.
// tiles.cpp answers with it what the game's drawing asks through game/hd/ground/hd_tiles.h.
#pragma once
#include "game/hd/ground/hd_tiles.h"

// dots: a byte each, row by row; colours: 3 bytes each, 16 to a row. Both are copied
void tiles_take(const u8* dots, int width, int height, const u8* colours, int rows);
bool tile_is_drawn(const HdTileNumber& number);      // it is one of the game's own drawings, in a level made without a disc (shared/ground/tile_drawing.h)

// A square of the table that painter.cpp keeps for hd_land.cpp, 8 half words of it. Its corners as the game counts them: the first, the
// one along x, the one along z, the one along both
constexpr u32 TILE_AT_CORNER[4] = {4, 6, 0, 2};      // the half word that has a corner's dot in its page, across and then down, 8 bits each
constexpr u32 TILE_COLOURS = 1, TILE_PAGE = 3;       // and those with its row of colours and its page, 256 dots wide
constexpr u32 TILE_HALF_WORDS = 8;
