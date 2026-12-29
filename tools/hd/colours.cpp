// Writes web/js/teamcolours.js, the game's table of the teams' colours (shared/team_colours.h): build.sh runs it.
#include "shared/team_colours.h"
#include <cstdio>

int main() {
    std::puts("// Made by tools/hd/build.sh from the game's shared/team_colours.h: do not write here.\n"
              "// The teams' colours by the game's number of each: what a buddy wears and the darker band round it.\n"
              "export const COLOURS = {");
    for (int colour : team_colours::OF_TEAMS) {
        const team_colours::TeamColour& its = team_colours::of(colour);
        std::printf("  %d: { name: '%s', cloth: '#%06x', band: '#%06x' },\n", colour, its.names[0], (unsigned)its.cloth, (unsigned)its.band);
    }
    std::puts("};");
}
