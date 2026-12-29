// pictures.cpp - see pictures.h. In the game the same questions are answered by its own thing_pictures.cpp, from a battle's memory.
#include "pictures.h"
#include <algorithm>
#include <vector>

namespace {
std::vector<thing_pictures::Picture> s_all;
std::vector<thing_pictures::Row> s_rows;
}

void pictures_forget() {
    s_all.clear();
    s_rows.assign(thing_pictures::WHITE_ROW + 1, {});    // these two are nobody's
}

thing_pictures::Number pictures_take(const std::string& name, const u8* file, size_t bytes) {
    using namespace thing_pictures;
    Picture taken;
    disc_pictures::read(file, bytes, taken);
    taken.name = name;
    if (taken.colours_in_row == IN_ROW) {
        taken.first_row = (u32)s_rows.size();
        for (auto from = taken.colours.begin(); taken.colours.end() - from >= (std::ptrdiff_t)IN_ROW; from += IN_ROW) {
            Row row;
            std::copy_n(from, IN_ROW, row.begin());
            s_rows.push_back(row);
        }
    }
    s_all.push_back(std::move(taken));
    return (Number)s_all.size();
}

namespace thing_pictures {

const Picture& picture(Number number) {
    static const Picture EMPTY;
    return number == NONE || number > s_all.size() ? EMPTY : s_all[number - 1];
}

const Row& row(u32 number) {
    static const Row BLACK = {};
    return number < s_rows.size() ? s_rows[number] : BLACK;
}

}
