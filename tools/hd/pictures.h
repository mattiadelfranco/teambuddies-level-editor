// pictures.h - the pictures of a level's things, for the game's own files that ask thing_pictures.h about them. The page gives
// them one after the other, as the level's files have them.
#pragma once
#include "game/battle/pictures/thing_pictures.h"

void pictures_forget();
thing_pictures::Number pictures_take(const std::string& name, const u8* file, size_t bytes);   // its number, whatever is in the file
