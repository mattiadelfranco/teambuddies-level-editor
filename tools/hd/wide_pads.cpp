// wide_pads.cpp - writes the game's drawings of the pads of 3 x 3 crates as cells of a level's atlas (tools/tb_drawn.py): the corner, the
// side and the middle with the lamps off, then the same three lit; of each 64 rows of 32 bytes, two dots a byte.
#include "shared/ground/known_tiles.h"
#include "shared/ground/tile_drawing.h"
#include <cstdio>
#include <string>

int main() {
    for (const char* lamps : {"1", "2"})
        for (const char* part : {"corner", "side", "middle"}) {
            const ground::KnownTile* const tile = ground::known_tile(std::string("wide_pad_") + part + "_01." + lamps);
            if (!tile) return 1;
            for (const auto& row : ground::drawing_of(*tile).dots)
                for (size_t across = 0; across < row.size(); across += 2) putchar(row[across] | row[across + 1] << 4);
        }
    return 0;
}
