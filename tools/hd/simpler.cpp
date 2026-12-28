// The game's own game/hd/models/hd_simpler.cpp for the level editor's page: web/js/hdsimpler.wasm, made by build.sh. A level's own HD
// model goes in, its simpler versions come out: lists of corners, for when it is seen small (web/js/simpler.js).
#include "game/hd/models/hd_simpler.h"
#include <cstdlib>
#define API extern "C" __attribute__((visibility("default")))

static std::vector<HdSimpler> s_versions;

API void* tb_alloc(int bytes) { return malloc((size_t)bytes); }
API void tb_free(void* p) { free(p); }

// places: x, y, z of each point; pictures: where in the picture it is, 32767 for `repeats` times its size; corners: three a triangle
API int tb_simpler(const float* places, const s16* pictures, int points, int repeats, const u32* corners, int corner_count) {
    std::vector<HdBodyPoint> all((size_t)points);
    for (size_t i = 0; i < all.size(); i++) {      // of a point, hd_simpler.cpp reads what solid_textured_point() puts here
        for (size_t axis = 0; axis < 3; axis++) all[i].at[axis] = places[i * 3 + axis];
        all[i].out[3] = pictures[i * 2];
        all[i].face[3] = pictures[i * 2 + 1];
        all[i].rgb[1] = (u8)repeats;
    }
    s_versions = hd_simpler_versions(all, std::vector<u32>(corners, corners + corner_count));
    return (int)s_versions.size();
}
API float tb_off(int version) { return s_versions[(size_t)version].off; }
API int tb_corner_count(int version) { return (int)s_versions[(size_t)version].corners.size(); }
API const u32* tb_corners(int version) { return s_versions[(size_t)version].corners.data(); }
extern "C" void* __cxa_allocate_exception(size_t) { abort(); }      // built without exceptions
extern "C" void __cxa_throw(void*, void*, void*) { abort(); }
