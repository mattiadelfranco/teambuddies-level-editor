#!/usr/bin/env python3
"""
Team Buddies - Server dell'editor livelli.

Serve l'editor HTML e applica le modifiche ai file di gioco:
  GET  /            -> editor.html (rigenerato a ogni avvio da build_editor.py)
  POST /api/save    -> salva le modifiche di un livello in mods/<entry>/
  POST /api/build   -> repack di tutti i livelli modificati + rebuild ISO
  POST /api/export_tbmap -> il livello come .tbmap per il port PC (tb_tbmap.py), in teambudd/export/

Uso:  python3 tools/editor_server.py   (poi apri l'indirizzo che stampa, con il suo token)

Only this machine's browser, through the page the launcher opens, reaches it: the Host header must be 127.0.0.1 or
localhost at this port (no DNS rebinding), and every request carries the session's token in an HttpOnly,
SameSite=Strict cookie. TB_EDITOR_TOKEN (the launcher makes one at each start) or a random one; it is never in an
address. The page's first address has a key instead (?key=, from TB_EDITOR_KEYS_FILE or printed here), good once: the server
swaps it for the cookie, so the address the browser keeps in its history opens nothing.
"""
import base64, hmac, io, json, os, secrets, shutil, struct, subprocess, sys, threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qsl, urlencode

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tb_lod
import tb_level
import tb_fastiso
import tb_mission
import tb_padart
import tb_pld
import tb_tbmap
import tb_toys
import tb_hold
import tb_pictures
import tb_scene
import tb_weapons
import tb_shapes
import tb_workshop
import tb_teams
import tb_walls
import tb_ai
import tb_aichat
import tb_aidesk
import tb_mapdesk
import tb_randomdesk

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tb_paths import DATA, PORT_MAPS, MODS, CACHE, TOYS, WORK, EDIT_LEVEL, WEAPON_SETS, has_disc, level_entry  # noqa: E402
BIND = os.path.join(DATA, "dat_estratto/bind")
DAT = os.path.join(DATA, "estratto/BUDDIES.DAT")
DAT_ORIG = DAT + ".orig"
MANIFEST = os.path.join(DATA, "dat_estratto/manifest.tsv")
WEB = os.path.join(ROOT, "web")
MIME = {".html": "text/html; charset=utf-8", ".css": "text/css",
        ".js": "text/javascript", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm",
        ".dat": "application/octet-stream"}



T = 64      # tiles a side of the map being saved: the game's, or more on one of the PC port's bigger maps (apply_edits)


def _tiles_layout(d):
    """Ritorna (off_extra, extra_cnt, off_heightmap, off_tiles) del PND."""
    n_names, n_inst, _, _ = struct.unpack_from("<4H", d, 4)
    off_extra = 12 + n_names * 32 + n_inst * 20
    extra_cnt = struct.unpack_from("<H", d, off_extra)[0]
    off_hm = off_extra + 2 + extra_cnt * 20
    off_tiles = off_hm + (T + 1) * (T + 1) * 2
    return off_extra, extra_cnt, off_hm, off_tiles


def _repaint_pads(d, off_hm, off_tiles, moves, atlas=None):
    """Sposta l'ARTE dipinta delle pedane [(old_c, new_c), ...] (centri tile
    x.5) e spiana il terreno sotto le nuove posizioni. L'arte è il SOLO centro
    2x2 (quadrato colorato + frecce, clut della squadra): l'anello del blocco
    4x4 è erba/terreno locale e NON viene trapiantato — la destinazione tiene
    il suo terreno e la decorazione attorno al vecchio posto resta. Gli
    spostamenti sono SIMULTANEI: tutto viene letto dallo stato pre-edit, così
    due pedane che si scambiano di posto non si mangiano i tile a vicenda."""
    def rd(x, z):
        o = off_tiles + (z * T + x) * 28
        return bytes(d[o:o + 28])

    def wr(x, z, rec):
        o = off_tiles + (z * T + x) * 28
        d[o:o + 28] = rec

    moves = [m for m in moves
             if all(0 <= x < T and 0 <= z < T
                    for x, z in _pad_center(m[0]) + _pad_center(m[1]))]
    if not moves:
        return
    # what was animated where the pads go (water, another pad's arrows...) would cover their art: its entries go
    _drop_anim_at(d, off_tiles, set().union(*[set(_pad_center(m[1])) for m in moves])
                  - set().union(*[set(_pad_center(m[0])) for m in moves]))
    # snapshot pre-edit: arte del centro 2x2 + tappo dall'anello di ogni pedana
    snap = [(oc, nc, [rd(x, z) for x, z in _pad_center(oc)],
             _under(d, off_tiles, oc, atlas)) for oc, nc in moves]
    # tappo su tutti i vecchi centri, POI arte sui nuovi centri
    for oc, _, _, filler in snap:
        for x, z in _pad_center(oc):
            wr(x, z, filler)
    for _, nc, recs, _ in snap:
        for (x, z), rec in zip(_pad_center(nc), recs):
            wr(x, z, rec)
    # rimappa le VOCI DI ANIMAZIONE (vivono sui 4 tile del centro) in un
    # passaggio unico su una mappa globale vecchio->nuovo: ogni desc viene
    # toccata al massimo una volta (niente doppi rimbalzi negli scambi)
    remap = {}
    for oc, nc, _, _ in snap:
        for t, nt in zip(_pad_center(oc), _pad_center(nc)):
            remap.setdefault(t, nt)
    al = tb_padart.anim_desc(d, off_tiles)
    if al:
        o2, n2 = al
        for i in range(n2):
            pp = o2 + 2 + i * 16
            idx = struct.unpack_from("<H", d, pp)[0]
            t = (idx % T, idx // T)
            if t in remap:
                nx, nz = remap[t]
                struct.pack_into("<H", d, pp, nz * T + nx)
    for _, nc, _, _ in snap:
        _level_ground(d, off_hm, nc)


def _change_pads(d, off_hm, off_tiles, was, was_size, now, size, art, atlas, kept):
    """Pads of 3 x 3 crates moved, added or taken away, or all the pads made of the other size: was, now = their first
    tiles before and after. The old pictures become the ground around them and the ground under the new ones is made
    level and still; the new pictures come from tb_padart.settle_pads(). kept: what was under the pads of 3 x 3 crates
    before (the manifest's "pad_ground", _keep_ground()), which comes back when they go: returned with the new ones."""
    old = art.sized(was_size) if art and art.sized(was_size).pads else None
    stay = set(now) & set(was) if was_size == size else set()
    kept = {int(t): k for t, k in kept.items()}
    left, moving, again = {}, [], set()              # tiles that change, their animations, 2 x 2 pads back in place
    for t in was:
        if t is None or t in stay:
            continue
        before = kept.pop(t, None) if was_size == 3 else None
        recs = before and base64.b64decode(before["tiles"])
        fill = None if before else tb_padart.ground_under(d, off_tiles, t, atlas, was_size)
        here = {t + q: recs[k * 28:k * 28 + 28] if before else fill for k, q in enumerate(tb_padart.span(was_size))
                if old is None or bytes(d[off_tiles + (t + q) * 28:off_tiles + (t + q) * 28 + 7]) in old.looks[k]}
        left.update(here)
        if before:
            rows = base64.b64decode(before["moving"])
            moving += [r for r in (rows[i:i + 16] for i in range(0, len(rows), 16)) if struct.unpack_from("<H", r)[0] in here]
            at = _square_at(off_hm, t % T, t // T, 4)
            if all(struct.unpack_from("<h", d, o)[0] == before["level"] for o in at):
                for o, y in zip(at, before["heights"]):
                    struct.pack_into("<h", d, o, y)
                again.add(before["small"])
    for t, fill in left.items():
        d[off_tiles + t * 28:off_tiles + (t + 1) * 28] = fill
    _drop_anim_at(d, off_tiles, {(t % T, t // T) for t in left})
    al = tb_padart.anim_desc(d, off_tiles)
    if al and moving:
        d[al[0] + 2 + al[1] * 16:al[0] + 2 + al[1] * 16] = b"".join(moving)
        struct.pack_into("<H", d, al[0], al[1] + len(moving))
    new = [t for t in now if t is not None and t not in stay]
    if size == 3:
        small = {t for t in was if t is not None} if was_size == 2 else again
        for t in new:
            kept[t] = _keep_ground(d, off_hm, off_tiles, t, small)
    _drop_anim_at(d, off_tiles, {((t + q) % T, (t + q) // T) for t in new for q in tb_padart.span(size)})
    for t in new:
        if size == 3 or t not in again:              # one that is back has the ground it had
            _level_square(d, off_hm, t % T, t // T, size + 1)
        if size == 3:
            kept[t]["level"] = struct.unpack_from("<h", d, _square_at(off_hm, t % T, t // T, 1)[0])[0]
    return {str(t): k for t, k in kept.items() if size == 3 and t in now}


def _square_at(off_hm, vx, vz, n):
    """where the heights of n x n vertices are"""
    return [(zz * (T + 1) + xx) * 2 + off_hm for zz in range(vz, vz + n) for xx in range(vx, vx + n) if 0 <= zz < (T + 1) and 0 <= xx < (T + 1)]


def _keep_ground(d, off_hm, off_tiles, t, small):
    """What is under a pad of 3 x 3 crates (its first tile t) before it comes: its 9 tiles, their animations, the heights
    of their corners, and the pad of 2 x 2 (one of small) it takes the place of, by its first tile, or None"""
    tiles = [t + q for q in tb_padart.NINE]
    al = tb_padart.anim_desc(d, off_tiles) or (0, 0)
    rows = [bytes(d[al[0] + 2 + i * 16:al[0] + 18 + i * 16]) for i in range(al[1])]
    return {"tiles": base64.b64encode(b"".join(bytes(d[off_tiles + c * 28:off_tiles + c * 28 + 28]) for c in tiles)).decode(),
            "moving": base64.b64encode(b"".join(r for r in rows if struct.unpack_from("<H", r)[0] in tiles)).decode(),
            "heights": [struct.unpack_from("<h", d, o)[0] for o in _square_at(off_hm, t % T, t // T, 4)],
            "small": next((s for s in (t, t + 1, t + T, t + (T + 1)) if s in small), None)}


def _level_square(d, off_hm, vx, vz, n):
    """n x n vertices at the height most of them are"""
    at = _square_at(off_hm, vx, vz, n)
    med = sorted(struct.unpack_from("<h", d, o)[0] for o in at)[len(at) // 2]
    for o in at:
        struct.pack_into("<h", d, o, med)


def _level_ground(d, off_hm, c):
    """Spiana i vertici sotto i 2x2 tile della pedana centrata in c."""
    _level_square(d, off_hm, *_pad_center(c)[0], 3)


def _pad_center(c):
    """L'arte dipinta della pedana centrata in c (centri tile x.5): i soli 2x2 tile del quadrato colorato, frecce
    comprese (ogni tile ne ha 2x2 quarti). Quello che c'e' attorno, anche una cornice, e' terreno: resta dov'e'."""
    x, z = int(c[0] - 0.5), int(c[1] - 0.5)
    return [(x + i, z + j) for j in range(2) for i in range(2)]


def _under(d, off_tiles, c, atlas):
    """Il terreno per il posto lasciato da una pedana spostata o eliminata (tb_padart.ground_under)."""
    x, z = _pad_center(c)[0]
    return tb_padart.ground_under(d, off_tiles, z * T + x, atlas)


def _drop_anim_at(d, off_tiles, tiles):
    """Le voci animazione dei tile dati (acqua, fiori, frecce di un'altra pedana) tolte: sotto una pedana nuova o
    spostata il gioco ridisegnerebbe ogni frame la loro animazione al posto dell'arte della pedana, che cosi' spariva
    dove la pedana copriva acqua o tile animati. Modifica d (bytearray) sul posto."""
    al = tb_padart.anim_desc(d, off_tiles)
    if not al or not tiles:
        return d
    o2, n2 = al
    keep = [bytes(d[o2 + 2 + i * 16:o2 + 18 + i * 16]) for i in range(n2)
            if (lambda idx: (idx % T, idx // T))(struct.unpack_from("<H", d, o2 + 2 + i * 16)[0]) not in tiles]
    if len(keep) != n2:
        d[o2 + 2:o2 + 2 + n2 * 16] = b"".join(keep)
        struct.pack_into("<H", d, o2, len(keep))
    return d


def _clone_pad(d, off_hm, off_tiles, src_c, dst_c):
    """Pedana NUOVA: copia l'arte centro 2x2 da src_c a dst_c (src intatta,
    l'anello di terreno NON viene trapiantato), spiana il terreno sotto la
    destinazione e clona le voci animazione del centro 2x2 in coda alla
    lista desc. Ritorna il bytearray (il PND cresce)."""
    src_ctr, dst_ctr = _pad_center(src_c), _pad_center(dst_c)
    if any(not (0 <= x < T and 0 <= z < T) for x, z in src_ctr + dst_ctr):
        return d
    _drop_anim_at(d, off_tiles, set(dst_ctr) - set(src_ctr))   # what was animated there (water...) would cover the art
    for (sx, sz), (dx, dz) in zip(src_ctr, dst_ctr):
        so = off_tiles + (sz * T + sx) * 28
        do = off_tiles + (dz * T + dx) * 28
        d[do:do + 28] = d[so:so + 28]
    _level_ground(d, off_hm, dst_c)
    al = tb_padart.anim_desc(d, off_tiles)
    if al:
        o2, n2 = al
        anim = off_tiles + 131072
        n_tex = struct.unpack_from("<h", d, anim)[0]
        smap = {t: k for k, t in enumerate(src_ctr)}
        clones = []
        for i in range(n2):
            pp = o2 + 2 + i * 16
            idx = struct.unpack_from("<H", d, pp)[0]
            t = (idx % T, idx // T)
            if t in smap:
                rec = bytearray(d[pp:pp + 16])
                nx, nz = dst_ctr[smap[t]]
                struct.pack_into("<H", rec, 0, nz * T + nx)
                clones.append(rec)
        if clones:
            # ogni pedana deve avere le SUE run di frame animati: il ricolore
            # team (PADCLUTS, FUN_800a7ab0) riscrive la CLUT dei frame texture
            # (byte +7), non i tile — desc che condividono la run condividono
            # il colore (verificato in gioco: 3 pedane tutte dello stesso team).
            # desc: u16@+8 = n. frame, u32@+12 = indice frame di partenza.
            texblob = b""
            new_start = n_tex
            for rec in clones:
                nfr = struct.unpack_from("<H", rec, 8)[0]
                start = struct.unpack_from("<I", rec, 12)[0]
                if 0 < nfr <= 64 and start + nfr <= n_tex:
                    texblob += bytes(d[anim + 2 + start * 12:
                                       anim + 2 + (start + nfr) * 12])
                    struct.pack_into("<I", rec, 12, new_start)
                    new_start += nfr
            d[o2:o2] = texblob            # in coda alla tabella texture
            struct.pack_into("<h", d, anim, new_start)
            o2 += len(texblob)
            end = o2 + 2 + n2 * 16
            d[end:end] = b"".join(bytes(r) for r in clones)
            struct.pack_into("<H", d, o2, n2 + len(clones))
    return d


def _erase_pad(d, off_tiles, c, atlas=None):
    """Pedana ELIMINATA: tappo di terreno locale sull'arte centro 2x2 (l'anello
    resta: è già il terreno del posto) e rimozione delle sue voci animazione. Ritorna il bytearray (il PND si accorcia)."""
    b = _pad_center(c)
    if any(not (0 <= x < T and 0 <= z < T) for x, z in b):
        return d
    filler = _under(d, off_tiles, c, atlas)
    for x, z in b:
        o = off_tiles + (z * T + x) * 28
        d[o:o + 28] = filler
    al = tb_padart.anim_desc(d, off_tiles)
    if al:
        o2, n2 = al
        bset = set(b)
        keep = []
        for i in range(n2):
            pp = o2 + 2 + i * 16
            idx = struct.unpack_from("<H", d, pp)[0]
            if (idx % T, idx // T) not in bset:
                keep.append(bytes(d[pp:pp + 16]))
        if len(keep) != n2:
            d[o2 + 2:o2 + 2 + n2 * 16] = b"".join(keep)
            struct.pack_into("<H", d, o2, len(keep))
    return d


def _parse_s3(d, offs):
    """Zone di lancio casse (sezione 3): [u32 n_zone][per zona: u32 n +
    n x u16 indici mezzi-tile griglia 2T (idx = hz*2T + hx, NON specchiata)
    + pad 2B se n dispari]. Ritorna (zone, off_sezione, off_fine)."""
    o = offs[3] + 8
    cnt = struct.unpack_from("<I", d, o)[0]
    p = o + 4
    zones = []
    for _ in range(cnt):
        n = struct.unpack_from("<I", d, p)[0]
        p += 4
        zones.append(list(struct.unpack_from(f"<{n}H", d, p)))
        p += n * 2 + (2 if n & 1 else 0)
    return zones, o, p


def _turned_zone(src, src_c, c):
    """the half-tiles of a zone centred at src_c, c[3] quarter turns on, with their centre at c[0], c[1]"""
    out = []
    for t in src:
        u, v = 2 * (t % (2 * T)) + 1 - 4 * src_c[0], 2 * (t // (2 * T)) + 1 - 4 * src_c[1]   # quarters of a tile from the centre
        for _ in range(int(c[3]) % 4):
            u, v = v, -u
        hx, hz = int((4 * c[0] + u - 1) // 2), int((4 * c[1] + v - 1) // 2)
        if 0 <= hx < (2 * T) and 0 <= hz < (2 * T):
            out.append(hz * (2 * T) + hx)
    return sorted(out)


def _zone_center(idx):
    """Centro zona in tile (interi nei vanilla): blocco 4x4 mezzi-tile."""
    hx = [t % (2 * T) for t in idx]
    hz = [t // (2 * T) for t in idx]
    return ((min(hx) + max(hx) + 1) / 4, (min(hz) + max(hz) + 1) / 4)


def apply_zonecfg(mission, entries):
    """Config casse per-zona della missione (LEVELS.BIN, BIND 0955): entries =
    lista per-zona (ordine s3) di 10 interi = 5 parametri x 2 stream
    (slot0 = casse NORMALI, slot1 = MEGA-casse):
    [iniz0,iniz1, start0,start1, end0,end1, rate0,rate1, max0,max1]
    - iniz  = casse lanciate SUBITO a inizio livello (burst, applier ENG
              FUN_8007057c -> FUN_800e9e58; rispetta il tetto max)
    - start = frame di inizio dello stream (25 frame = 1s PAL)
    - end   = frame di fine (negativo = mai; budget lanci = (end-start)/rate,
              end=0 = illimitato)
    - rate  = frame tra un lancio e l'altro
    - max   = tetto casse vive a terra dello stream (0 = stream spento)
    oppure None = default motore (ammesso solo in coda).
    RECORD = 10 x u32 (40B pieni): NON <2I2I2i2I2H> — a1 sta a +36, il vecchio
    formato lo lasciava a 0 spegnendo il flusso MEGA delle config custom.
    Le voci vanilla sono CONDIVISE tra missioni: mai modificarle in place —
    si appende un blocco custom in coda alla tabella (chiude il file) e si
    punta la missione lì (+0x74 count, +0x78 start)."""
    if not 0 <= mission < 48:
        raise ValueError(f"zoneCfg: missione {mission} fuori range (entry livello 512-559)")
    while entries and entries[-1] is None:
        entries = entries[:-1]
    if any(e is None for e in entries):
        raise ValueError("zoneCfg: 'default motore' è ammesso solo per le ultime zone")
    src = os.path.join(BIND, "0955")
    dst = os.path.join(MODS, "0955")
    if not os.path.isdir(dst):
        shutil.copytree(src, dst)
    p = os.path.join(dst, "LEVELS.BIN")
    d = bytearray(open(p, "rb").read())
    van = open(os.path.join(src, "LEVELS.BIN"), "rb").read()
    nrec = struct.unpack_from("<H", d, 0)[0]
    tab = 4 + nrec * 0x80
    n1, n2 = struct.unpack_from("<II", d, tab)
    t3 = tab + 12 + n1 * 28 + n2 * 4
    n_van = (len(van) - t3) // 40
    r = 4 + mission * 0x80
    cur_cnt, cur_start = struct.unpack_from("<II", d, r + 0x74)
    if entries:
        if cur_start >= n_van and len(entries) <= cur_cnt:
            start = cur_start                      # riusa il blocco custom
        else:
            start = (len(d) - t3) // 40            # append in coda
            d += b"\0" * (40 * len(entries))
        for i, e in enumerate(entries):
            if len(e) != 10:
                raise ValueError("zoneCfg: ogni voce ha 10 valori")
            vals = [int(v) for v in e]
            for j, v in enumerate(vals):
                if j not in (4, 5) and v < 0:
                    raise ValueError(f"zoneCfg zona {i + 1}: solo tgt può essere negativo (-30 = infinito)")
            struct.pack_into("<4I2i4I", d, t3 + (start + i) * 40, *vals)
    else:
        start = 0                                  # count=0: tutte default motore
    struct.pack_into("<II", d, r + 0x74, len(entries), start)
    open(p, "wb").write(d)
    return {"ok": True, "missione": mission, "voci": len(entries)}


def apply_powerups(mission, rows):
    """The map's timed power-ups (LEVELS.BIN in the edit): one timer per point of PLD block 12 (tb_pld.set_timers)"""
    src, dst = os.path.join(BIND, "0955"), os.path.join(MODS, "0955")
    p = os.path.join(dst if os.path.isdir(dst) else src, "LEVELS.BIN")
    old = open(p, "rb").read()
    new = tb_pld.set_timers(old, mission, rows)
    if new != old:
        if not os.path.isdir(dst):
            shutil.copytree(src, dst)
        open(os.path.join(dst, "LEVELS.BIN"), "wb").write(new)
    return {"ok": True, "count": len(rows)}


def apply_recipes(set_idx, pairs):
    """Ricette casse di un set (BIND 0953, <set>_CRATECONTENTS.BIN, 28B):
    [u32 6][6 x (u16 toy_normale, u16 toy_mega)] nello spazio-180.
    NB il set è CONDIVISO tra tutte le missioni che lo referenziano
    (LEVELS.BIN, campo +0x68 del record missione)."""
    if not 0 <= int(set_idx) <= 40:
        raise ValueError(f"ricette: set {set_idx} fuori range (0-40)")
    if len(pairs) != 6:
        raise ValueError("ricette: servono 6 coppie [normale, mega]")
    for a, b in pairs:
        if not (0 <= int(a) <= 179 and 0 <= int(b) <= 179):
            raise ValueError(f"ricette: toy fuori spazio-180: {a},{b}")
    src = os.path.join(BIND, "0953")
    dst = os.path.join(MODS, "0953")
    if not os.path.isdir(dst):
        shutil.copytree(src, dst)
    p = os.path.join(dst, f"{int(set_idx)}_CRATECONTENTS.BIN")
    blob = struct.pack("<I", 6) + b"".join(struct.pack("<2H", int(a), int(b)) for a, b in pairs)
    open(p, "wb").write(blob)
    return {"ok": True, "set": int(set_idx)}


def apply_crates(entry, pairs, size=2, kept=None):
    """The level's own crate recipes (None: none) and the size of the pads they are for (tb_tbmap.set_crates). A battle of the PC port takes them from the level's tbmap.json; the
    ISO's story mission has its recipes in the set of the same number, so there that set follows them."""
    tb_tbmap.set_crates(entry, pairs, size, kept)
    mission = int(entry) - 512
    if PORT_MAPS or not 0 <= mission <= 40:
        return
    pairs = pairs and pairs[:6]         # the disc's own game knows only the piles of 2 x 2 pads
    if pairs is None:
        name = f"{mission}_CRATECONTENTS.BIN"
        if os.path.exists(os.path.join(MODS, "0953", name)):
            shutil.copyfile(os.path.join(BIND, "0953", name), os.path.join(MODS, "0953", name))
    else:
        with open(os.path.join(BIND, "0953", f"{mission}_CRATECONTENTS.BIN"), "rb") as f:
            own = struct.unpack_from("<12H", f.read(), 4)      # an ISO has no weapons but the disc's: what the disc builds there
        apply_recipes(mission, [[t if t < 180 else own[i * 2 + j] for j, t in enumerate(p)] for i, p in enumerate(pairs)])


RAW = os.path.join(DATA, "dat_estratto/raw")


def _raw_mod(idx):
    """Percorso del mod RAW per l'entry idx (mods/NNNN.bin), inizializzato
    dal vanilla la prima volta. Ritorna (path, bytearray)."""
    p = os.path.join(MODS, f"{idx:04d}.bin")
    if not os.path.exists(p):
        os.makedirs(MODS, exist_ok=True)
        shutil.copyfile(os.path.join(RAW, f"{idx:04d}.bin"), p)
    return p, bytearray(open(p, "rb").read())


def apply_teams(mission, n):
    """Numero di team della missione SENZA slot-swap: patcha
    - entry 0956 (config per-missione, id loader 0x3bd): slot[m].n_team = n,
      con teamlist estesa in coda (voci 8B condivise: mai toccare le vanilla;
      i rec_idx sono indici relativi alla base record, che si sposta con
      l'header n2 -> insert in coda alla teamlist sicuro)
    - entry 0003 (tabella missioni menu, res id 4): byte d8cc (max team) di
      TUTTE le varianti della missione = max(attuale, n)
    NB il count s0 della mappa resta il tetto: servono n pedane. Team >4 =
    sperimentale (array runtime da 8 slot, ma colori/CLUT oltre il 4 ignoti)."""
    n = int(n)
    if not 0 <= mission < 48:
        raise ValueError(f"teams: missione {mission} fuori range")
    if not 1 <= n <= 8:
        raise ValueError("teams: numero team 1-8")
    # --- 0956 ---
    p, d = _raw_mod(956)
    van = open(os.path.join(RAW, "0956.bin"), "rb").read()
    n1, n2 = struct.unpack_from("<II", d, 0)
    van_n2 = struct.unpack_from("<II", van, 0)[1]
    cnt, idx = struct.unpack_from("<II", d, 8 + mission * 8)
    tl = 8 + n1 * 8
    entries = [bytes(d[tl + (idx + k) * 8: tl + (idx + k) * 8 + 8]) for k in range(cnt)]
    if n <= cnt:
        if idx >= van_n2 or n == cnt:
            struct.pack_into("<II", d, 8 + mission * 8, n, idx)
        else:  # riduzione su blocco vanilla condiviso: nuovo blocco custom
            new = entries[:n]
            d[tl + n2 * 8: tl + n2 * 8] = b"".join(new)
            struct.pack_into("<I", d, 4, n2 + n)
            struct.pack_into("<II", d, 8 + mission * 8, n, n2)
    else:
        new = entries + [entries[-1]] * (n - cnt) if entries else []
        if not new:
            raise ValueError("teams: la missione non ha voci team da clonare")
        d[tl + n2 * 8: tl + n2 * 8] = b"".join(new)
        struct.pack_into("<I", d, 4, n2 + n)
        struct.pack_into("<II", d, 8 + mission * 8, n, n2)
    open(p, "wb").write(d)
    # --- 0003 ---
    p2, d2 = _raw_mod(3)
    a, b = struct.unpack_from("<2H", d2, 4 + mission * 4)
    for k in range(a):
        off = b * 4 + k * 4
        if d2[off] < n:
            d2[off] = n
    open(p2, "wb").write(d2)
    return {"ok": True, "missione": mission, "team": n}


def _mission_teams(mission):
    """Numero di squadre della missione (0956, mod se presente)."""
    p = os.path.join(MODS, "0956.bin")
    if not os.path.exists(p):
        p = os.path.join(RAW, "0956.bin")
    d = open(p, "rb").read()
    return struct.unpack_from("<I", d, 8 + mission * 8)[0]


def _bases(entry):
    folder, files = tb_tbmap.level_files(entry)
    return tb_tbmap.pad_count(os.path.join(folder, files[3]))


def _script_teams(entry):
    """the teams a level's scripts can be about: the mission's, or a custom map's bases when they are more"""
    n = _mission_teams(int(entry) - 512)
    return max(n, min(_bases(entry), tb_teams.MAX_TEAMS), 2) if PORT_MAPS else max(n, 2)


def mission_battles(entry):
    """The battles whose rules a level's page shows: [{mode, name, slot, path}]. The launcher's custom map: the ones it
    is played in, each with its own script (rules/<type>.bin, which travels in the .tbmap) or, until it is changed,
    the script of the game's map it takes its rules from. The game's own levels: every script of theirs."""
    n = int(entry) - 512
    if not (WORK and entry == EDIT_LEVEL):
        return [{"mode": mode, "name": tb_mission.BATTLES.get(mode, "story"), "slot": slot,
                 "path": tb_mission.slot_path(slot)}
                for mode, slot in tb_mission.MISSION_SLOTS.get(n, [])]
    man = tb_tbmap.saved_manifest(entry)
    mode_of = {name: mode for mode, name in tb_mission.BATTLES.items()}
    if man.get("battles"):
        want = [(mode_of[b["type"]], b.get("rules", n)) for b in man["battles"] if b.get("type") in mode_of]
    else:
        want = [(mode, n) for mode, _ in tb_mission.MISSION_SLOTS.get(n, []) if mode in tb_mission.BATTLES
                and (not man.get("modes") or tb_mission.BATTLES[mode] in man["modes"])]
    out = []
    for mode, rules in want:
        slot = tb_mission.battle_slot(rules, mode)
        if slot is not None:
            out.append({"mode": mode, "name": tb_mission.BATTLES[mode], "slot": slot,
                        "path": rules_path(entry, mode)})
    return out


def rules_path(entry, mode):
    """a level's own script for a battle type, as tb_tbmap.py puts it in the package"""
    return os.path.join(MODS, entry, "rules", tb_mission.BATTLES[mode] + ".bin")


def api_mission(entry, mode=None):
    """A battle's mission script for the page: its model and alliances (mode: the battle type, default the first)."""
    battles = mission_battles(entry)
    if not battles:
        return {"entry": entry, "battles": []}
    b = next((b for b in battles if b["mode"] == mode), battles[0])
    ms = tb_mission.load(b["slot"], b["path"])
    n = _script_teams(entry)
    return {"entry": entry, "mode": b["mode"], "dat": tb_mission.ENTRY_BASE + b["slot"], "teams": n,
            "battles": [{"mode": x["mode"], "name": x["name"]} for x in battles],
            "limits": {"rule": tb_mission.RULE_LIMITS, "sensor": tb_mission.SENSOR_LIMITS,
                       "ending": tb_mission.ENDING_LIMITS},
            "relations": tb_mission.get_relations(ms, n), "model": tb_mission.to_model(ms)}


def api_teams(entry):
    """What the Teams list needs besides the pads: room (the most teams of a battle on this map), set (the teams the map
    was set to until now), starts, buddies (the most a team can have) and sides (tb_teams.get_sides; None too when it has no battle to be allied in)."""
    n = int(entry) - 512
    man = tb_tbmap.saved_manifest(entry)
    pads = _bases(entry)
    played = [b for b in mission_battles(entry) if b["mode"] in tb_mission.BATTLES]
    room = tb_teams.MAX_TEAMS if PORT_MAPS else tb_teams.GAME_TEAMS
    counts = [b.get("players", 4) for b in tb_teams.battles(man, n)] if PORT_MAPS else [_mission_teams(n)]
    count = min(pads, room)
    sides = [tb_teams.get_sides(tb_mission.load(b["slot"], b["path"]), count) for b in played] if count > 1 else []
    return {"room": room, "set": max((c for c in counts if c <= tb_teams.GAME_TEAMS), default=None),
            "starts": man.get("starts") if man.get("starts") in tb_teams.STARTS else "shuffled",
            "buddies": tb_teams.buddies(man),
            "battles": [b["name"] for b in played],
            "sides": None if not sides else sides[0] if all(s == sides[0] for s in sides) else "custom"}


def team_scripts(entry, teams, made):
    """The scripts of every battle of the level for the teams as they are now, on top of make_scripts()' (made): the
    goals of the teams that changed places, and the sides. teams: {order, sides} as the page sends them, "sides" only
    when they are to be written."""
    done = {b["mode"]: (b, ms) for b, ms in made}
    for b in mission_battles(entry):
        if b["mode"] not in tb_mission.BATTLES:
            continue
        ms = done[b["mode"]][1] if b["mode"] in done else tb_mission.load(b["slot"], b["path"])
        new = tb_teams.renumber_goals(ms, [int(v) for v in teams["order"]])
        if "sides" in teams:
            new = tb_teams.set_sides(new, teams["sides"], len(teams["order"]))
        if tb_mission.serialize(new) != tb_mission.serialize(ms):
            done[b["mode"]] = (b, new)
    return list(done.values())


def save_teams(entry, teams):
    """where the teams start and the most buddies each can have, in the level's manifest (how many they are goes in when it is exported: tb_tbmap.py)"""
    path = os.path.join(MODS, entry, "tbmap.json")
    man = tb_tbmap.saved_manifest(entry)
    if teams.get("starts") == "fixed":
        man["starts"] = "fixed"
    else:
        man.pop("starts", None)
    if "buddies" in teams:
        tb_teams.set_buddies(man, teams["buddies"])
    with open(path, "w", encoding="utf-8") as f:
        json.dump(man, f, indent=2, ensure_ascii=False)


def make_scripts(entry, scripts):
    """The page's changed scripts, {mode: {model, relations}} (either can be missing), as (battle, script) to write
    with save_scripts(): made before anything of the level is written, so a script that is refused changes nothing."""
    battles = {b["mode"]: b for b in mission_battles(entry)}
    out = []
    for mode, change in scripts.items():
        b = battles.get(int(mode))
        if b is None:
            raise ValueError(f"mission script: this level has no battle of type {mode}")
        ms = tb_mission.load(b["slot"], b["path"])
        model = change.get("model")
        if model:
            ms = tb_mission.from_model(model, ms)
        if change.get("relations"):
            n = _script_teams(entry)
            rel = {int(t): {"nemici": [int(v) for v in c.get("nemici", []) if 0 <= int(v) < n],
                            "alleati": [int(v) for v in c.get("alleati", []) if 0 <= int(v) < n]}
                   for t, c in change["relations"].items() if 0 <= int(t) < n}
            tb_mission.set_relations(ms, rel)
            ms = tb_mission.from_model(tb_mission.to_model(ms), ms)   # its counters, with the records added
        tb_mission.parse(tb_mission.serialize(ms))   # it can be walked again
        out.append((b, ms))
    return out


def save_scripts(entry, made):
    """Writes make_scripts()' scripts. A battle's goes to the level's rules/ folder (the .tbmap carries it); the game's
    own levels also keep mods/<entry>.bin, which the ISO is built from."""
    grew = False
    for b, ms in made:
        if b["mode"] in tb_mission.BATTLES:
            path = rules_path(entry, b["mode"])
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(tb_mission.serialize(ms))
        if not (WORK and EDIT_LEVEL):
            tb_mission.save(b["slot"], ms)
            grew = grew or len(tb_mission.serialize(ms)) > tb_mission._res(b["slot"])[1]
    return {"ok": True, "saved": [b["name"] for b, _ in made],
            "note": "the script is longer than the disc's: Build ISO makes room for it (restart the emulator)"
                    if grew else ""}


def apply_edits(entry, edits):
    """_apply_edits() for a map of whatever size it is: the size is the PND's, of the edit when there is one"""
    global T
    name = level_entry(entry)
    for folder in (os.path.join(MODS, name), os.path.join(BIND, name)):
        pnd = os.path.isdir(folder) and next((os.path.join(folder, f) for f in os.listdir(folder) if f.endswith(".PND")), None)
        if pnd:
            with open(pnd, "rb") as f:
                T = tb_padart.side_of(f.read(12))
            break
    with tb_padart.sized(T), tb_walls.sized(T):
        return _apply_edits(entry, edits)


def _apply_edits(entry, edits):
    """Applica il JSON di modifiche al livello e scrive mods/<entry>.
    BASELINE = il mod esistente se c'è (preserva mappe swappate di slot e le
    modifiche future a terreno/tile), altrimenti copia del vanilla. Il client
    manda sempre le liste COMPLETE, quindi le sezioni vengono ricostruite
    sopra la baseline; le sezioni identiche vengono saltate (byte-identità
    dei no-op save, il padding vanilla non è deterministico)."""
    entry = level_entry(entry)   # inside the data folder (no "../" in a request), before anything is removed
    dst = os.path.join(MODS, entry)
    if not (os.path.isdir(dst) and any(f.endswith(".PND") for f in os.listdir(dst))):
        if os.path.exists(dst):
            shutil.rmtree(dst)
        shutil.copytree(os.path.join(BIND, entry), dst)

    pld_path = next(os.path.join(dst, f) for f in os.listdir(dst) if f.endswith(".PLD"))
    pnd_path = next(os.path.join(dst, f) for f in os.listdir(dst) if f.endswith(".PND"))

    # --- PLD ---
    d = bytearray(open(pld_path, "rb").read())
    pld_before = bytes(d)          # stato pre-edit (per i vecchi centri pedana)
    offs = list(struct.unpack_from("<17I", d, 8))

    # s0: lista [x,z,w,h] in mezzi-tile centro-relativi (float) -> 8.8 con segno.
    # Lunghezza libera (1 record = 1 team/pedana): la sezione viene ricostruita
    # e le successive shiftate come per s6. NB il numero di team EFFETTIVO lo
    # decide la config per-missione (res 0x3bd, slot = entry-512) col count s0
    # come tetto: record oltre la config = pedane senza proprietario (blu).
    if "s0" in edits:
        o = offs[0] + 8
        cnt = struct.unpack_from("<I", d, o)[0]
        recs = edits["s0"]
        if not 1 <= len(recs) <= 16:
            raise ValueError(f"s0: numero record fuori range (1-16): {len(recs)}")
        payload = bytearray(struct.pack("<I", len(recs)))
        for r in recs:
            payload += struct.pack("<4H", *[int(round(v * 256)) & 0xffff for v in r])
        old_size = 4 + cnt * 8
        delta = len(payload) - old_size
        d[o:o + old_size] = payload
        if delta:
            offs = [v + delta if v > offs[0] else v for v in offs]
            struct.pack_into("<17I", d, 8, *offs)

    # s3: ZONE LANCIO CASSE, lista [cx,cz], [cx,cz,tpl] o [cx,cz,tpl,turns] in tile (tpl = indice
    # della zona di cui clonare la FORMA, mandato dal client per le duplicate; turns: its quarter
    # turns, as web/js/copythings.js turns a copy; what of such a clone is off the map is left out).
    # La consegna va alla zona più vicina al richiedente (FUN_800e4dc8); ogni
    # lancio cade su un mezzo-tile A CASO della forma (FUN_800e9e58) con tetto
    # di casse vive per zona: una forma degenere (1 mezzo-tile, es. zona 1 di
    # WHORA) impila tutto in un punto e sembra "non funzionare". Zone oltre il
    # count VANILLA con forma < 4 mezzi-tile vengono quindi rigenerate come
    # blocco standard 4x4 mezzi-tile (risana anche i salvataggi passati); la
    # sezione viene ricostruita.
    if "s3" in edits:
        zones, o3, end3 = _parse_s3(d, offs)
        if not zones:
            raise ValueError("s3: il livello non ha zone casse da usare come modello")
        disc = os.path.join(BIND, entry)   # by its ending: a custom map's files can have another level's name
        van = open(next(os.path.join(disc, f) for f in os.listdir(disc) if f.endswith(".PLD")), "rb").read()
        van_cnt = struct.unpack_from("<I", van,
                                     struct.unpack_from("<17I", van, 8)[3] + 8)[0]
        centers = [_zone_center(z) for z in zones]
        new_zones = []
        for i, c in enumerate(edits["s3"]):
            tpl = int(c[2]) if len(c) > 2 and 0 <= int(c[2]) < len(zones) else None
            j = i if i < len(zones) else (0 if tpl is None else tpl)
            src, src_c = zones[j], centers[j]
            nz = _turned_zone(src, src_c, c) if i >= len(zones) and len(c) > 3 else None
            if nz is not None and len(nz) >= 4:
                pass
            elif i >= van_cnt and len(src) < 4 or nz is not None:
                # forma degenere: blocco standard 4x4 mezzi-tile sul centro
                hx0 = max(0, min(124, int(round(c[0] * 2 - 2))))
                hz0 = max(0, min(124, int(round(c[1] * 2 - 2))))
                nz = [(hz0 + b) * (2 * T) + hx0 + a for b in range(4) for a in range(4)]
            else:
                dx = int(round((c[0] - src_c[0]) * 2))
                dz = int(round((c[1] - src_c[1]) * 2))
                nz = []
                for t in src:
                    hx, hz = t % (2 * T) + dx, t // (2 * T) + dz
                    if not (0 <= hx < (2 * T) and 0 <= hz < (2 * T)):
                        raise ValueError(f"s3: zona {i + 1} fuori mappa")
                    nz.append(hz * (2 * T) + hx)
            new_zones.append(nz)
        payload = bytearray(struct.pack("<I", len(new_zones)))
        for z in new_zones:
            payload += struct.pack(f"<I{len(z)}H", len(z), *z)
            if len(z) & 1:
                payload += b"\0\0"
        # no-op: zone identiche -> non toccare (il padding vanilla dopo le
        # zone a count dispari non e' zero: riscriverlo rompe la byte-identita')
        if new_zones != zones:
            old_size = end3 - o3
            delta = len(payload) - old_size
            d[o3:o3 + old_size] = payload
            if delta:
                offs = [v + delta if v > offs[3] else v for v in offs]
                struct.pack_into("<17I", d, 8, *offs)

    # s6: {extra: int, records: [[tipo, team, var, x, z], ...]} - lunghezza libera:
    # la sezione viene ricostruita e le sezioni successive (s7..s16) shiftate
    # aggiornando la tabella dei 17 offset (le sezioni sono fisicamente in ordine)
    if "s6" in edits:
        o = offs[6] + 8
        cnt, extra = struct.unpack_from("<2H", d, o)
        recs = edits["s6"]["records"]
        for r in recs:
            if not 0 <= int(r[0]) <= 61:
                raise ValueError(f"s6: tipo {r[0]} fuori dallo spazio-62 (0-61): crash garantito in gioco")
        payload = bytearray(struct.pack("<2H", len(recs), edits["s6"].get("extra", extra)))
        for r in recs:
            tipo, team, var, x, z = r
            tv = (team & 0xff) | ((var & 0xff) << 8)
            xv = int(round(x * 256)) & 0xffff
            zv = int(round(z * 256)) & 0xffff
            payload += struct.pack("<4H", int(tipo), tv, xv, zv)
        old_size = 4 + cnt * 8
        delta = len(payload) - old_size
        d[o:o + old_size] = payload
        if delta:
            offs = [v + delta if v > offs[6] else v for v in offs]
            struct.pack_into("<17I", d, 8, *offs)

    # s10: ZONE TELETRASPORTO, lista [[dest, flags, x0, z0, x1, z1], ...] con
    # il rettangolo in MEZZI-TILE (come nel file). Lunghezza libera: sezione
    # ricostruita + shift degli offset successivi. Il campo dest deve indicare
    # una zona esistente (il motore lo usa come indice diretto dell'array).
    if "s10" in edits:
        o = offs[10] + 8
        sz = offs[11] - offs[10]
        cnt = struct.unpack_from("<I", d, o)[0] if sz > 4 else 0
        recs = edits["s10"]
        if len(recs) > 64:
            raise ValueError(f"s10: troppe zone ({len(recs)}), max 64")
        for i, r in enumerate(recs):
            if not 0 <= int(r[0]) < max(len(recs), 1):
                raise ValueError(f"s10: zona {i} punta a dest={r[0]} inesistente")
            if not (0 <= r[2] <= (2 * T) and 0 <= r[3] <= (2 * T)
                    and 0 <= r[4] <= (2 * T) and 0 <= r[5] <= (2 * T)):
                raise ValueError(f"s10: zona {i} fuori mappa (mezzi-tile 0-{2 * T})")
        payload = bytearray(struct.pack("<I", len(recs)))
        for r in recs:
            payload += struct.pack("<2H4h", int(r[0]) & 0xffff, int(r[1]) & 0xffff,
                                   *[int(v) for v in r[2:6]])
        old_size = 4 + cnt * 12 if sz > 4 else sz
        if bytes(d[o:o + old_size]) != bytes(payload):
            delta = len(payload) - old_size
            d[o:o + old_size] = payload
            if delta:
                offs = [v + delta if v > offs[10] else v for v in offs]
                struct.pack_into("<17I", d, 8, *offs)
    # the lists of points: finale, hidden weapons, power-ups, the computer's posts, the units' routes
    tb_pld.apply(d, edits)
    open(pld_path, "wb").write(d)

    # --- PND ---
    d = bytearray(open(pnd_path, "rb").read())

    # MODELLI IMPORTATI da altri livelli: [{"from": "0520", "name": "frn_cleo_sphinx"}]
    # -> copia il .LOD (e le TIM delle sue part) nel MDL.BND/TIM.BND del mod e
    # aggiunge il nome alla lista modelli del PND (il motore registra le
    # risorse per nome dal MDL.BND del livello). NB le TIM importate tengono
    # le coordinate VRAM originali: possibili conflitti visivi da testare in
    # gioco. PRIMA di hm/tiles/istanze: la lista nomi shifta tutto il PND.
    if edits.get("addModels"):
        mdl_path = next(os.path.join(dst, f) for f in os.listdir(dst)
                        if f.upper() == "MDL.BND")
        timb_path = next(os.path.join(dst, f) for f in os.listdir(dst)
                         if f.upper() == "TIM.BND")
        mdl = tb_lod.parse_bind(open(mdl_path, "rb").read())
        timb = tb_lod.parse_bind(open(timb_path, "rb").read())
        mkeys = {n.upper().rsplit(".", 1)[0] for n, _ in mdl}
        tkeys = {n.upper().rsplit(".", 1)[0] for n, _ in timb}
        n_names, = struct.unpack_from("<H", d, 4)
        names = [bytes(d[12 + i * 32: 12 + (i + 1) * 32]) for i in range(n_names)]
        namekeys = {n.split(b"\0")[0].decode("latin-1").upper() for n in names}
        for imp in edits["addModels"]:
            src = os.path.join(BIND, str(imp["from"]))
            name = imp["name"]
            key = name.upper()
            smdl = tb_lod.parse_bind(open(os.path.join(src, "MDL.BND"), "rb").read())
            member = next(((n, dat) for n, dat in smdl
                           if n.upper().rsplit(".", 1)[0] == key), None)
            if member is None:
                raise ValueError(f"addModels: {name} non trovato in {imp['from']}")
            if key not in mkeys:
                mdl.append(member)
                mkeys.add(key)
                stim = tb_lod.parse_bind(open(os.path.join(src, "TIM.BND"), "rb").read())
                pm = tb_lod.parse_lod(member[1])
                for lod in pm["lods"]:
                    for p in lod["parts"]:
                        t = (p["tex"] or "").upper()
                        if t and t not in tkeys:
                            tm = next(((n, dat) for n, dat in stim
                                       if n.upper().rsplit(".", 1)[0] == t), None)
                            if tm:
                                timb.append(tm)
                                tkeys.add(t)
            if key not in namekeys:
                nb = name.encode("latin-1")[:31]
                names.append(nb + b"\0" * (32 - len(nb)))
                namekeys.add(key)
        open(mdl_path, "wb").write(tb_level.bind_write(mdl))
        open(timb_path, "wb").write(tb_level.bind_write(timb))
        if len(names) != n_names:
            d[12:12 + n_names * 32] = b"".join(names)
            struct.pack_into("<H", d, 4, len(names))

    n_names, n_inst, _, _ = struct.unpack_from("<4H", d, 4)
    base = 12 + n_names * 32

    # heightmap 65x65 s16 (base64 LE): dimensione fissa -> scrittura in place.
    # Applicata PRIMA delle pedane, così lo spianamento sotto le pedane
    # spostate lavora sul terreno scolpito. MAX/MINHEIGHTS le ricalcola il
    # motore al load (FUN_800aa4b0). Zone map, CL2 and PLD block 7 follow the new heights: _rebuild_walls.
    _, _, off_hm0, _ = _tiles_layout(d)
    hm_before = bytes(d[off_hm0:off_hm0 + (T + 1) * (T + 1) * 2])   # for the walls (_rebuild_walls) after the save
    if "hm" in edits:
        hm = base64.b64decode(edits["hm"])
        if len(hm) != (T + 1) * (T + 1) * 2:
            raise ValueError(f"hm: dimensione {len(hm)} != {(T + 1) * (T + 1) * 2}")
        _, _, off_hm, _ = _tiles_layout(d)
        if bytes(d[off_hm:off_hm + len(hm)]) != hm:
            d[off_hm:off_hm + len(hm)] = hm

    # array tile 64x64x28B (base64): dimensione fissa -> in place. I tile
    # RIDIPINTI che avevano voci di animazione (frecce pedane, acqua) perdono
    # le loro desc (come _erase_pad): un tile dipinto a mano non deve piu'
    # animarsi col frame di un'altra texture. Applicato PRIMA delle pedane.
    if "tiles" in edits:
        tl = base64.b64decode(edits["tiles"])
        if len(tl) != (T * T) * 28:
            raise ValueError(f"tiles: dimensione {len(tl)} != {(T * T) * 28}")
        _, _, _, off_tiles = _tiles_layout(d)
        old = bytes(d[off_tiles:off_tiles + len(tl)])
        if old != tl:
            changed = {i for i in range((T * T))
                       if old[i * 28:(i + 1) * 28] != tl[i * 28:(i + 1) * 28]}
            d[off_tiles:off_tiles + len(tl)] = tl
            al = tb_padart.anim_desc(d, off_tiles)
            if al:
                o2, n2 = al
                keep = []
                for i in range(n2):
                    pp = o2 + 2 + i * 16
                    if struct.unpack_from("<H", d, pp)[0] not in changed:
                        keep.append(bytes(d[pp:pp + 16]))
                if len(keep) != n2:
                    d[o2 + 2:o2 + 2 + n2 * 16] = b"".join(keep)
                    struct.pack_into("<H", d, o2, len(keep))

    pth_before = _ground_of(dst)      # for the lines round the lava (_rebuild_walls)

    # PTH: griglia AI 128x128 u8 (16384B, base64) A OFFSET 0 del file — la
    # CODA (32B, 112B su 0543: tabella ignota) resta intatta; dimensione
    # fissa -> in place, skip se identica. bit 16 = cella bloccata per l'AI.
    if "pth" in edits:
        grid = base64.b64decode(edits["pth"])
        if len(grid) != (2 * T) * (2 * T):
            raise ValueError(f"pth: dimensione {len(grid)} != {(2 * T) * (2 * T)}")
        pth_path = next((os.path.join(dst, f) for f in os.listdir(dst)
                         if f.endswith(".PTH")), None)
        if pth_path:
            pd = bytearray(open(pth_path, "rb").read())
            if len(pd) >= (4 * T * T) and bytes(pd[:(4 * T * T)]) != grid:
                # what the ground does (the low half byte) is in the PND too, its rows from the south: kept the same
                off = _tiles_layout(d)[3] + (T * T) * 28
                for k in range((4 * T * T)):
                    if (pd[k] ^ grid[k]) & 15:
                        at = off + ((2 * T - 1) - k // (2 * T)) * (2 * T) + k % (2 * T)
                        d[at] = d[at] & 0xF0 | grid[k] & 15
                pd[:(4 * T * T)] = grid
                open(pth_path, "wb").write(pd)

    # istanze, lista completa [[modello, x, alt, z, e, r1, r2], ...]: sostituisce
    # tutta la lista (aggiunta/rimozione/spostamento in un colpo solo; il resto
    # del PND si legge in sequenza, quindi lo splice basta)
    if "instFull" in edits:
        recs = edits["instFull"]
        for r in recs:
            if not 0 <= int(r[0]) < n_names:
                raise ValueError(f"istanza: modello {r[0]} fuori range (0-{n_names - 1})")
        new = b"".join(struct.pack("<Ihhhhii", int(r[0]),
                                   *[int(round(v)) for v in r[1:7]]) for r in recs)
        d[base:base + n_inst * 20] = new
        n_inst = len(recs)
        struct.pack_into("<H", d, 6, n_inst)
    else:
        # retrocompatibilità: spostamenti puntuali {i, x, z} in coordinate istanza
        for mv in edits.get("inst", []):
            o = base + mv["i"] * 20
            struct.pack_into("<h", d, o + 4, int(round(mv["x"])))
            struct.pack_into("<h", d, o + 8, int(round(mv["z"])))

    # lista extra (torrette): lista di record [10 u16] completi (sostituisce tutta la lista)
    if "extra" in edits:
        o = base + n_inst * 20
        old_cnt = struct.unpack_from("<H", d, o)[0]
        recs = edits["extra"]
        new = struct.pack("<H", len(recs)) + b"".join(struct.pack("<10H", *r) for r in recs)
        old_size = 2 + old_cnt * 20
        d[o:o + old_size] = new

    # pads <-> their painted picture, one thing (tb_padart.py): a moved pad takes its picture along, one taken away
    # leaves the local ground, a new one gets a copy with its own animated arrows. What the edit itself changed on the
    # ground wins: a picture painted over is not carried around, one already at the new place (play area moved to the
    # middle: the ground went along) stays. Then settle(): no pad without its picture, no picture without its pad.
    with tb_padart.sized(64):      # the picture is read from a level of the game
        art, bare = tb_padart.source(BIND, dst, entry)
    pld_now = open(pld_path, "rb").read()
    was, now = tb_padart.pad_tiles(pld_before), tb_padart.pad_tiles(pld_now)
    was_size, size = tb_padart.pad_size(pld_before), tb_padart.pad_size(pld_now)
    if max(was_size, size) == 3:
        tb_padart.enlarge_in(dst, art, bytes(d), pld_before, True, size)
    if "s0" in edits and max(was_size, size) == 3:
        _, _, off_hm, off_tiles = _tiles_layout(d)
        kept = _change_pads(d, off_hm, off_tiles, was, was_size, now, size, art, tb_padart.atlas_of(dst),
                            tb_tbmap.pad_ground(entry))
        tb_tbmap.settings(entry, {"pad_ground": kept})
        was = []
    elif "s0" in edits:
        orig = pld_before          # stato PRE-edit del PLD (mod o vanilla)
        ooffs = struct.unpack_from("<17I", orig, 8)
        oo = ooffs[0] + 8
        ocnt = struct.unpack_from("<I", orig, oo)[0]
        _, _, off_hm, off_tiles = _tiles_layout(d)

        def st(v):
            return (v - 65536 if v >= 32768 else v) / 256

        def ocenter(i):
            ox, oz = struct.unpack_from("<2H", orig, oo + 4 + i * 8)
            return (T / 2 + st(ox) / 2, T / 2 + st(oz) / 2)

        def painted(t):   # a level whose pads' picture is not known: as if it were there
            return not (art and art.pads) or (t is not None and art.painted(d, t, off_tiles))

        recs = edits["s0"]
        moves = []
        for i, r in enumerate(recs[:ocnt]):
            old_c = ocenter(i)
            new_c = (T / 2 + r[0] / 2, T / 2 + r[1] / 2)
            if abs(old_c[0] - new_c[0]) > 0.01 or abs(old_c[1] - new_c[1]) > 0.01:
                if painted(was[i]):
                    moves.append((old_c, new_c))
                elif not painted(now[i]):
                    _level_ground(d, off_hm, new_c)
        gone = [i for i in range(len(recs), ocnt) if painted(was[i])]
        src = next((i for i in range(min(ocnt, len(recs))) if painted(was[i]) or painted(now[i])), None)
        atlas = tb_padart.atlas_of(dst)
        _repaint_pads(d, off_hm, off_tiles, moves, atlas)
        for i in gone:
            d = _erase_pad(d, off_tiles, ocenter(i), atlas)
        for r in recs[ocnt:]:
            new_c = (T / 2 + r[0] / 2, T / 2 + r[1] / 2)
            if src is None:
                _level_ground(d, off_hm, new_c)
            else:
                d = _clone_pad(d, off_hm, off_tiles, (T / 2 + recs[src][0] / 2, T / 2 + recs[src][1] / 2), new_c)
    if art:
        tb_padart.settle_pads(d, pld_now, art, bare, was, side=T)
    # NB zone di lancio casse (s3): SOLO DATI, su richiesta dell'utente niente modifiche
    # al PND (né anello dipinto né spianamento) — l'anello vanilla è decorazione
    # e resta dov'è; la zona funziona ovunque la si metta.
    open(pnd_path, "wb").write(d)
    _, _, off_hm1, _ = _tiles_layout(d)
    walls = _rebuild_walls(dst, hm_before, bytes(d[off_hm1:off_hm1 + (T + 1) * (T + 1) * 2]), pth_before,
                           _ground_of(tb_padart.home(BIND, dst, entry)))
    return {"ok": True, "walls": walls}


def _ground_of(folder):
    """the half-cells (twice the tiles a side) of the level's zone map (.PTH), or nothing"""
    path = os.path.isdir(folder) and next((os.path.join(folder, f) for f in os.listdir(folder) if f.endswith(".PTH")), None)
    if not path:
        return b""
    with open(path, "rb") as f:
        return f.read((4 * T * T))


def _rebuild_walls(dst, hm_before, hm_after, pth_before, pth_disc):
    """The heights changed (sculpting, pads levelled): the zone map's no-go cells, the collision lines (.CL2) and the
    avoidance outlines (PLD block 7) made again from the terrain, as the PC port makes them (tb_walls.py), so units
    stop at the new cliffs and walk where old ones were. Painted lava and poison get lines too, which the computer's
    units walk round. Neither: the files are left as they are.
    pth_before, pth_disc: the zone map before this save, and the one of the level on the disc."""
    if len(pth_disc) != len(pth_before):      # one of the PC port's bigger maps: no level of the disc is its size
        pth_disc = b""
    pth_path = next((os.path.join(dst, f) for f in os.listdir(dst) if f.endswith(".PTH")), None)
    cl2_path = next((os.path.join(dst, f) for f in os.listdir(dst) if f.endswith(".CL2")), None)
    pld_path = next((os.path.join(dst, f) for f in os.listdir(dst) if f.endswith(".PLD")), None)
    if not (pth_path and cl2_path and pld_path):
        return None
    pth = bytearray(open(pth_path, "rb").read())
    pld = bytearray(open(pld_path, "rb").read())
    was_cl2 = open(cl2_path, "rb").read()
    offs = list(struct.unpack_from("<17I", pld, 8))
    o7, end7 = offs[7] + 8, offs[8] + 8
    cl2, b7, had = was_cl2, bytes(pld[o7:end7]), tb_walls.burning_lines(pth_before, pth_disc)
    if hm_before != hm_after:
        old = struct.unpack("<%dh" % ((T + 1) * (T + 1)), hm_before)
        new = struct.unpack("<%dh" % ((T + 1) * (T + 1)), hm_after)
        zm = tb_walls.zone_map(bytes(pth[:(4 * T * T)]), old, new)
        o0 = offs[0] + 8
        n0 = struct.unpack_from("<I", pld, o0)[0]
        s16 = lambda v: v - 65536 if v >= 32768 else v
        seeds = [((s16(x) + 256 * T) // 256, (s16(z) + 256 * T) // 256)
                 for x, z in (struct.unpack_from("<2H", pld, o0 + 4 + 8 * i) for i in range(min(n0, 16)))]
        cl2, b7, _free = tb_walls.walls_build(zm, seeds, tb_walls.heights_ram(new))
        had = ((), ())
        pth[:(4 * T * T)] = zm
        open(pth_path, "wb").write(pth)
    zm = bytes(pth[:(4 * T * T)])
    lines = tb_walls.burning_lines(zm, pth_disc)
    if lines[0] or had[0]:
        cl2, b7 = tb_walls.with_lines(cl2, b7, lines, had)
    if cl2 == was_cl2 and hm_before == hm_after:
        return None
    open(cl2_path, "wb").write(cl2)
    delta = len(b7) - (end7 - o7)
    pld[o7:end7] = b7
    if delta:
        offs = [v + delta if v > offs[7] else v for v in offs]
        struct.pack_into("<17I", pld, 8, *offs)
    open(pld_path, "wb").write(pld)
    return {"lines": struct.unpack_from("<I", cl2, 0)[0], "noGo": sum(1 for b in zm if b & 0x10)}


# ---------------------------------------------------------------- vista 3D --
_3D_CACHE = {}


def _build_3d(model_files, tim_files, pose=None):
    """JSON mesh+texture dal formato .LOD/.TIM: liste di (nome, bytes).
    pose = parser alternativo (es. _pose_turret)."""
    out = {"models": {}, "tex": {}}
    timsz = {}
    for name, data in tim_files:
        key = name.upper().rsplit(".", 1)[0]
        try:
            w, h, _ = tb_lod.tim_to_rgba(data)
            timsz[key] = (w, h)
            out["tex"][key] = "data:image/png;base64," + \
                base64.b64encode(tb_lod.tim_to_png(data)).decode()
        except Exception:
            pass
    if True:
        for name, data in model_files:
            key = name.upper().rsplit(".", 1)[0]
            try:
                m = (pose or tb_lod.parse_lod)(data)
            except Exception:
                continue
            batches = []
            for part in tb_lod.best_lod(m)["parts"]:
                verts, norms = tb_lod.placed(part)   # each part where the game puts it (part_transform)
                tex = part["tex"].upper() if part["tex"] else None
                if tex not in out["tex"]:
                    tex = None
                tw, th = timsz.get(tex, (64, 64))
                # le facce SENZA UV di una part texturizzata vanno in un batch
                # a colore pieno (altrimenti campionerebbero il texel 0,0)
                acc = {True: ([], [], []), False: ([], [], [])}
                for pr in part["prims"]:
                    idx, uv = pr["idx"], pr["uv"]
                    P, N, U = acc[bool(uv and tex)]
                    # the game's order: a quad is the strip (0, 1, 2), (1, 2, 3) (wound as (2, 1, 3))
                    tris = [(0, 1, 2)] if len(idx) == 3 else [(0, 1, 2), (2, 1, 3)]
                    for tri in tris:
                        for k in tri:
                            x, y, z = verts[idx[k]]
                            nx, ny, nz = norms[idx[k]]
                            # model units, y up; 512 = a tile
                            P += [round(x / 512, 4), round(y / 512, 4), round(z / 512, 4)]
                            N += [round(nx / 4096, 3), round(ny / 4096, 3), round(nz / 4096, 3)]
                            if uv:
                                U += [round((uv[k][0] + .5) / tw, 4),
                                      round((uv[k][1] + .5) / th, 4)]
                            else:
                                U += [0, 0]
                for textured, (P, N, U) in acc.items():
                    if P:
                        batches.append({"t": tex if textured else None,
                                        "c": list(part["color"]), "p": P, "n": N, "u": U})
            if batches:
                out["models"][key] = batches
    return out


def _level_files(entry):
    """a level's models and their pictures as they are: ([(name, bytes)], [(name, bytes)])"""
    folder, _ = tb_level.level_folder(entry)
    return tuple(list(tb_lod.parse_bind(open(p, "rb").read())) if os.path.exists(p) else []
                 for p in (os.path.join(folder, "MDL.BND"), os.path.join(folder, "TIM.BND")))


def _global_files(dat):
    """the same of a global entry; its projectiles (P_*) left out if there is anything else"""
    folder = os.path.join(BIND, dat)
    names = sorted(os.listdir(folder))
    lods = [f for f in names if f.endswith(".LOD")]
    read = lambda fs: [(f, open(os.path.join(folder, f), "rb").read()) for f in fs]
    return read([f for f in lods if not f.startswith("P_")] or lods), read([f for f in names if f.endswith(".TIM")])


def api_files3d(entry):
    """The models and pictures as the game has them, for the HD look: hdmodels.wasm reads them itself."""
    level = os.path.exists(os.path.join(tb_level.level_folder(entry)[0], "MDL.BND"))
    models, tims = _level_files(entry) if level else _global_files(entry)
    pack = lambda files: [[n, base64.b64encode(d).decode()] for n, d in files]
    return {"models": pack(models), "tims": pack(tims)}


def api_3d(entry):
    """Dati 3D del livello per l'editor: mesh dei modelli (MDL.BND, formato .LOD
    reversato - vedi tb_lod.py) + texture (TIM.BND). Mods-aware (i modelli
    importati vivono nel MDL.BND del mod); cache invalidata dal mtime."""
    folder, _ = tb_level.level_folder(entry)
    mdl_path = os.path.join(folder, "MDL.BND")
    key = (entry, os.path.getmtime(mdl_path) if os.path.exists(mdl_path) else 0)
    if key in _3D_CACHE:
        return _3D_CACHE[key]
    out = _build_3d(*_level_files(entry))
    _3D_CACHE[key] = out
    return out


def _pad_decode(w0, w1):
    """Decoder ESATTO del record frame 8B dei .PAD (da 0x800B1778, trovato
    con breakpoint runtime via DuckStation MCP): 3 rotazioni a 8 bit scalate
    x16 (PSX 0x1000 = giro) + traslazione 14/13/13 bit con segno."""
    def sra(x, n):
        x &= 0xffffffff
        return ((x ^ 0x80000000) >> n) - (0x80000000 >> n)
    def s16(v):
        v &= 0xffff
        return v - 65536 if v >= 32768 else v
    rot = (((w0 >> 16) & 0xff) << 4, ((w0 >> 8) & 0xff) << 4, (w0 & 0xff) << 4)
    tr = (s16((sra((w0 << 1) & 0xffffffff, 19) & 0xffc0) | ((w1 >> 26) & 0x3f)),
          s16(sra((w1 << 6) & 0xffffffff, 19) & 0xffff),
          s16(sra((w1 << 19) & 0xffffffff, 19) & 0xffff))
    return rot, tr


def _pad_pose(pad_bytes, frame=0):
    """Trasformazioni per-osso di un frame: [(R 3x3, T), ...].
    Il runtime NEGA i 3 angoli e costruisce la matrice (0x800b0e84);
    qui replichiamo con Rx*Ry*Rz sugli angoli negati. Spazio y-GIU'
    (traslazioni: occhi a y=-354 = in alto)."""
    import math
    nf, nb = struct.unpack_from("<2H", pad_bytes, 4)
    frame = max(0, min(nf - 1, frame))
    stride = 32 + nf * 8
    out = []
    for b in range(nb):
        base = 8 + b * stride
        w0, w1 = struct.unpack_from("<2I", pad_bytes, base + 32 + frame * 8)
        rot, tr = _pad_decode(w0, w1)
        a = [-(r / 4096.0) * 2 * math.pi for r in rot]     # angoli negati
        cx, sx = math.cos(a[0]), math.sin(a[0])
        cy, sy = math.cos(a[1]), math.sin(a[1])
        cz, sz = math.cos(a[2]), math.sin(a[2])
        Rx = ((1, 0, 0), (0, cx, -sx), (0, sx, cx))
        Ry = ((cy, 0, sy), (0, 1, 0), (-sy, 0, cy))
        Rz = ((cz, -sz, 0), (sz, cz, 0), (0, 0, 1))
        def mul(A, B):
            return tuple(tuple(sum(A[i][k] * B[k][j] for k in range(3))
                               for j in range(3)) for i in range(3))
        out.append((mul(mul(Rx, Ry), Rz), tr))
    return out


def _pose_buddy(lod_bytes, pad_bytes):
    """Posa statica di un modello animato: part k trasformata dall'osso k
    (v_ydown = (b, -a, c); v' = R*v + T; ritorno a (a,b,c))."""
    m = tb_lod.parse_lod(lod_bytes)
    bones = _pad_pose(pad_bytes, 0)
    for lod in m["lods"]:
        for k, p in enumerate(lod["parts"]):
            if k >= len(bones) or not p["verts"]:
                continue
            R, T = bones[k]
            def xf(a, b, c):
                x, y, z = b, -a, c
                nx = R[0][0] * x + R[0][1] * y + R[0][2] * z + T[0]
                ny = R[1][0] * x + R[1][1] * y + R[1][2] * z + T[1]
                nz = R[2][0] * x + R[2][1] * y + R[2][2] * z + T[2]
                return (-ny, nx, nz)
            def xfn(a, b, c):
                x, y, z = b, -a, c
                nx = R[0][0] * x + R[0][1] * y + R[0][2] * z
                ny = R[1][0] * x + R[1][1] * y + R[1][2] * z
                nz = R[2][0] * x + R[2][1] * y + R[2][2] * z
                return (-ny, nx, nz)
            p["verts"] = [xf(*v) for v in p["verts"]]
            p["norms"] = [xfn(*n) for n in p["norms"]]
    return m


def _pose_turret(lod_bytes):
    """POSA STATICA per i modelli torretta: i .LOD hanno 5 part con un'unica
    origine e la CANNA modellata in VERTICALE (bbox a>=150: in gioco il motore
    la assembla/ruota col sistema di animazione). Per l'anteprima ruotiamo le
    part alte di -90 gradi attorno all'asse c passante per la loro base:
    (da, b) -> (b, -da). Approssimazione della rest pose, non la vera catena
    di trasformazioni del motore (R_ANIMATIONS.BIN, non ancora reversato)."""
    m = tb_lod.parse_lod(lod_bytes)
    for lod in m["lods"]:
        for p in lod["parts"]:
            if not p["verts"]:
                continue
            mn = min(v[0] for v in p["verts"])
            if mn < 150:
                continue
            p["verts"] = [(mn + b, -(a - mn), c) for a, b, c in p["verts"]]
            p["norms"] = [(nb, -na, nc) for na, nb, nc in p["norms"]]
    return m


def api_global3d(dat):
    """Modello GLOBALE (entry DAT tipo 1120-1203 veicoli e TURRET*): la cartella
    bind/<dat> estratta contiene .LOD e .TIM sciolti. Ritorna lo stesso JSON
    di api_3d (i proiettili P_* vengono saltati, se c'e' altro: il modello
    della bici si chiama P_BIKE; part alte in posa statica)."""
    key = "g" + dat
    if key in _3D_CACHE:
        return _3D_CACHE[key]
    # NB: _pose_buddy (posa scheletrale dai .PAD) NON e' usata: il decoder dei
    # frame e' corretto (vedi tb_pad.py) ma i vertici delle part sono gia' in
    # posa di riposo nello spazio modello, quindi la trasformazione osso va
    # applicata come DELTA rispetto a una bind pose ancora da identificare.
    # Le anteprime restano statiche (rese gia' buone); vedi docs/FORMATS.md.
    # the parts are placed as the game places them (tb_lod.placed): no hand-made pose any more
    out = _build_3d(*_global_files(dat))
    _3D_CACHE[key] = out
    return out


GROUNDS3D = os.path.join(DATA, "grounds3d")        # the game's own levels
GROUNDS3D_EDIT = os.path.join(CACHE, "grounds3d")  # edited ones (TB_EDITOR_WORK: that map's own folder)


def ground3d_png(entry, px=64):
    """PNG del terreno a 64px/tile (4096x4096, risoluzione NATIVA delle celle
    atlas) dal PND corrente (mods se presente), cache su disco invalidata dal
    mtime del PND. A 32px/tile i muri ripidi (texture stirata in verticale)
    diventavano sbavature: partivano gia' da meta' risoluzione."""
    import glob as _glob
    folder = os.path.join(MODS, entry)
    if not (os.path.isdir(folder) and _glob.glob(os.path.join(folder, "*.PND"))):
        folder = os.path.join(BIND, entry)
    pnds = _glob.glob(os.path.join(folder, "*.PND"))
    if not pnds:
        return None
    cache = GROUNDS3D if folder == os.path.join(BIND, entry) else GROUNDS3D_EDIT
    os.makedirs(cache, exist_ok=True)
    dst = os.path.join(cache, entry + (".png" if cache == GROUNDS3D else ".edit.png"))
    # atlas imports touch the TIM without touching the PND: check both mtimes
    srcs = pnds + _glob.glob(os.path.join(folder, "*.TIM"))
    if not os.path.exists(dst) or os.path.getmtime(dst) < max(map(os.path.getmtime, srcs)):
        import render_ground
        render_ground.render(folder, dst, px)
    return dst


DAT_DEV = DAT + ".dev"           # base a slot espansi (tools/tb_expand.py)
ISO_BIN = os.path.join(DATA, "rebuild.bin")
ESTRATTO = os.path.join(DATA, "estratto")


def _slot_headroom(base):
    """Margine residuo (slot fisico - contenuto) delle entry moddate: finché
    resta positivo il repack è in-place, il layout non cambia e il savestate
    sopravvive alle build. Slot fisico = distanza tra i settori di tabella
    consecutivi della BASE; contenuto = estensione reale nel DAT costruito."""
    try:
        def table(path):
            with open(path, "rb") as f:
                n = struct.unpack_from("<H", f.read(4), 2)[0]
                f.seek(8)
                raw = f.read(n * 8)
            return [struct.unpack_from("<II", raw, i * 8) for i in range(n)]
        tb, td = table(base), table(DAT)
        fd = open(DAT, "rb")
        out = []
        for name in sorted(os.listdir(MODS)):
            e = name.split(".")[0]
            if not (e.isdigit() and int(e) < len(tb) - 1):
                continue
            i = int(e)
            slot = (tb[i + 1][1] - tb[i][1]) * 2048
            fd.seek(td[i][1] * 2048)
            hdr = fd.read(8)
            used = tb[i][0]
            if hdr[:4] == b"BIND":                     # real extent, not table size
                n = struct.unpack_from("<I", hdr, 4)[0]
                t = fd.read(n * 40)
                used = max(struct.unpack_from("<II", t, k * 40 + 32)[0]
                           + struct.unpack_from("<II", t, k * 40 + 32)[1]
                           for k in range(n)) if 0 < n < 10000 else used
            out.append(f"  slot {e}: {used // 1024}KB usati / {slot // 1024}KB "
                       f"({'margine ' + str((slot - used) // 1024) + 'KB' if used <= slot else '⚠ SFORATO'})")
        fd.close()
        return out
    except Exception as ex:
        return [f"(headroom check saltato: {ex})"]


def build_iso():
    """Applica i mods al DAT e aggiorna la ISO. Base = BUDDIES.DAT.dev (slot
    espansi) se esiste. FAST PATH: se il layout non è cambiato (stessa size di
    DAT/ENG/GAME nella ISO) riscrive in-place solo i settori cambiati di
    rebuild.bin -> i savestate dell'emulatore restano validi e non serve
    nemmeno riaprire l'immagine. Altrimenti rebuild completo con mkpsxiso
    (e savestate da rifare)."""
    log = []
    r = subprocess.run([sys.executable, os.path.join(ROOT, "tools/tb_patch_eng.py")],
                       capture_output=True, text=True)
    log.append(r.stdout.strip() or r.stderr.strip())
    if r.returncode != 0:
        return {"ok": False, "log": log}
    grown = tb_mission.sync_restable()
    if grown:
        log.append(f"⚠ script missione più lunghi dell'originale ({grown}): "
                   "tabella risorse aggiornata in SYS.BIN/OVERLAY.DAT — "
                   "RIAVVIA l'emulatore da zero (niente savestate)")
    base = DAT_DEV if os.path.exists(DAT_DEV) else DAT_ORIG
    r = subprocess.run([sys.executable, os.path.join(ROOT, "tools/tb_rebuild.py"),
                        base, MODS, DAT, MANIFEST],
                       capture_output=True, text=True)
    rebuild_out = r.stdout.strip() or r.stderr.strip()
    log.append(rebuild_out)
    if r.returncode != 0:
        return {"ok": False, "log": log}
    if base == DAT_ORIG:
        log.append("(suggerimento: `python3 tools/tb_expand.py` crea la base a "
                   "slot espansi: con quella i savestate restano quasi sempre validi)")
    if "ricollocato" in rebuild_out:
        log.append("⚠ una entry ha sforato il suo slot: layout del DAT cambiato "
                   "(se succede spesso, aumenta lo slack: tools/tb_expand.py --level-slack 128)")
    log += _slot_headroom(base)
    # --- fast path: patch in-place della ISO esistente ---
    if os.path.exists(ISO_BIN):
        try:
            n = 0
            for name in ("BUDDIES.DAT", "ENG.BIN", "GAME.BIN", "SYS.BIN"):
                p = DAT if name == "BUDDIES.DAT" else os.path.join(ESTRATTO, name)
                n += tb_fastiso.patch_file(ISO_BIN, name, open(p, "rb").read())
            log.append(f"⚡ ISO aggiornata in-place ({n} settori riscritti) — "
                       "✔ SAVESTATE ANCORA VALIDO: caricalo e prova il livello")
            return {"ok": True, "log": log}
        except (ValueError, FileNotFoundError) as e:
            log.append(f"patch in-place non possibile ({e})")
    # --- rebuild completo ---
    mk = os.path.join(ROOT, "mkpsxiso/build/mkpsxiso")
    if not os.path.exists(mk):
        log.append("mkpsxiso non trovato: esegui prima `python3 tools/setup.py`")
        return {"ok": False, "log": log}
    r = subprocess.run([mk, "-y",
                        "-o", "rebuild.bin", "-c", "rebuild.cue", "teambuddies.xml"],
                       cwd=DATA, capture_output=True, text=True)
    ok = "successfully" in r.stdout
    log.append(r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr[-200:])
    if ok:
        log.append("⚠⚠ SAVESTATE DA RIFARE (evento raro, una tantum): la ISO è stata "
                   "ricostruita da zero e il layout è cambiato — BOOT DA ZERO in "
                   "DuckStation (niente savestate!), arriva alla selezione livello "
                   "e salva lì il nuovo savestate. Le build successive torneranno "
                   "in-place e quel savestate resterà valido.")
    return {"ok": ok, "log": log}


TOKEN = os.environ.get("TB_EDITOR_TOKEN") or secrets.token_hex(16)   # the cookie's: never in an address
# The keys that open the page: each one once, swapped for the cookie, so an address left in the browser's history
# opens nothing. TB_EDITOR_KEYS_FILE: the launcher's, a file outside the page's folder with one key a line, where it
# adds one each time it opens the page (read at each ?key=; the server and its token stay as they are).
# TB_EDITOR_KEYS: keys given at the start, comma-separated (launchers of editor 0.1.4). Else one made here and printed.
# A launcher that gives TB_EDITOR_TOKEN alone (before keys) still opens the page with ?token=.
KEYS_FILE = os.environ.get("TB_EDITOR_KEYS_FILE", "")
KEYS = [k for k in os.environ.get("TB_EDITOR_KEYS", "").split(",") if len(k) >= 32]
LEGACY_TOKEN_URL = "TB_EDITOR_TOKEN" in os.environ and not KEYS and not KEYS_FILE
if not KEYS and not KEYS_FILE and not LEGACY_TOKEN_URL:
    KEYS = [secrets.token_hex(16)]
FIRST_KEY = KEYS[0] if KEYS else ""
USED = set()   # the file's keys taken already
KEY_LOCK = threading.Lock()   # each request has a thread of its own: a key is still good once


def file_keys():
    try:
        with open(KEYS_FILE, encoding="ascii", errors="replace") as f:
            return [k for k in f.read(1 << 20).split() if len(k) >= 32]
    except OSError:
        return []


def take_key(given):
    """True once for each key: it is used up"""
    with KEY_LOCK:
        for k in KEYS:
            if hmac.compare_digest(given.encode(), k.encode()):
                KEYS.remove(k)
                return True
        for k in file_keys() if KEYS_FILE else []:
            if k not in USED and hmac.compare_digest(given.encode(), k.encode()):
                USED.add(k)
                return True
    return False


PORT = 8787

# TB_GAME_RUN, from the launcher: how to start the game, for the workshop's Try it (tb_workshop.try_it)
GAME_RUN = json.loads(os.environ.get("TB_GAME_RUN") or "null")

# the two pages, by their address: the map editor, and the Weapon workshop, which the launcher's Weapons page opens and the map editor links
# to. TB_EDITOR_WEAPONS=1: the launcher started this server for the workshop alone, with no map
PAGES = {"/": "index.html", "/editor": "index.html", "/weapons": "weapons.html"}
if os.environ.get("TB_EDITOR_WEAPONS"):
    PAGES["/"] = "weapons.html"

# The launcher's editor (TB_EDITOR_WORK + TB_EDIT_LEVEL): one custom map per server. A page left open from an earlier
# one (another map, the same port) has another session and its saves are refused, so it can't write into this map.
SESSION = os.urandom(8).hex()


_GAME_WEAPONS = None


def game_weapons():
    """the game's own weapons, shots and weapon toys, read once from the disc's files (tb_weapons.game)"""
    global _GAME_WEAPONS
    if _GAME_WEAPONS is None:
        _GAME_WEAPONS = tb_weapons.game(BIND, os.path.join(DATA, "dat_estratto/raw"))
    return _GAME_WEAPONS


def weapon_post(path, body):
    """the requests about weapon sets on their own (.tbweapons files in WEAPON_SETS)"""
    name, author, numbers = body.get("name", ""), body.get("author", ""), body.get("numbers") or {}
    if path == "/api/weaponset":             # save one: over the file it was opened from, or as a new file
        numbers = tb_weapons.tidy(numbers, game_weapons())
        return {"ok": True, "file": tb_weapons.write_set(WEAPON_SETS, name, author, numbers, body.get("file", ""))}
    if path == "/api/weaponset_delete":
        tb_weapons.delete_set(WEAPON_SETS, body.get("file", ""))
        return {"ok": True}
    if path == "/api/weaponset_file":        # a set as the bytes of its file, for the page to hand to the player
        numbers = tb_weapons.tidy(numbers, game_weapons())
        return {"ok": True, "file": tb_weapons.file_name(name),
                "data": base64.b64encode(tb_weapons.pack(name, author, numbers)).decode()}
    data = str(body.get("data", ""))         # /api/weaponset_import: a file the player chose, read and checked
    if len(data) > tb_weapons.MAX_BYTES * 4 // 3 + 4:
        raise ValueError("larger than 1 MB")
    manifest, numbers = tb_weapons.unpack(base64.b64decode(data, validate=True))
    return {"ok": True, "name": str(manifest.get("name", ""))[:64], "author": str(manifest.get("author", ""))[:64],
            "numbers": numbers}


def workshop_post(path, body):
    """the requests of the Weapon workshop (tb_workshop.py)"""
    game, sets = game_weapons(), WEAPON_SETS
    if path == "/api/workshop_save":
        return {"ok": True, "weapon": tb_workshop.save(sets, body.get("weapon") or {}, game)}
    if path == "/api/workshop_delete":
        tb_workshop.delete(sets, body.get("id", ""))
        return {"ok": True}
    if path == "/api/workshop_try":          # a battle with it in hand, saved or not
        if not GAME_RUN:
            raise ValueError("Open the workshop from the game's launcher to try a weapon.")
        tb_workshop.check(body.get("weapon"), game)
        if tb_workshop.hd_off(GAME_RUN) and not body.get("hd"):      # never on by itself: the page asks
            return {"ok": False, "needs_hd": True}
        tb_workshop.try_it(GAME_RUN, os.path.join(CACHE, "try"), body["weapon"], game)
        return {"ok": True}
    if path == "/api/workshop_model":        # a 3D file of the player's as a drawing of the game's HD look
        return {"ok": True, **tb_workshop.model(body)}
    if path == "/api/workshop_build":        # one built there, from its faces
        if body.get("png"):                  # with its pictures on one sheet
            made = tb_shapes.textured(body.get("faces") or [], base64.b64decode(str(body["png"]), validate=True), body.get("low"), body.get("line") is not False)
            return {"ok": True, "model": base64.b64encode(made).decode()}
        return {"ok": True, "model": base64.b64encode(tb_shapes.record(int(str(body.get("mesh")), 16), body.get("faces") or [])).decode()}
    numbers = tb_workshop.set_of(body.get("weapons") or [], game)      # /api/workshop_file: the bytes of a .tbweapons
    name = str(body.get("name") or "My weapons")
    return {"ok": True, "file": tb_weapons.file_name(name), "data": base64.b64encode(tb_weapons.pack(name, "", numbers)).decode()}


def map_weapons_post(path, body):
    """the player's own weapons and the set of the map being edited, for the map editor"""
    game = game_weapons()
    mine, numbers = tb_workshop.all_of(WEAPON_SETS, game), body.get("numbers") or {}
    if path == "/api/weapons_in_map":
        return {"ok": True, "weapons": tb_workshop.in_map(numbers, mine, game)}
    without = body.get("without")            # /api/map_weapon
    return {"ok": True, **tb_workshop.change_map(numbers, mine, game, body.get("id"), None if without is None else int(without))}


def custom_map():
    """the custom map being edited: {"entry", "id", "name", "author", "base"} ({} when the editor isn't the launcher's)"""
    if not (WORK and EDIT_LEVEL):
        return {}
    m = tb_tbmap.saved_manifest(EDIT_LEVEL)
    return {"entry": EDIT_LEVEL, "id": m.get("id", ""), "name": m.get("name", ""), "author": m.get("author", ""),
            "base": int(EDIT_LEVEL) - 512, "madeFrom": m.get("made_from", int(EDIT_LEVEL) - 512), "graphics": tb_tbmap.graphics(m)}


def base_ground(entry):
    """the ground of the game's level a level is made from, as the disc has it (64 x 64): heights, tiles, moving pictures.
    Of a level whose atlas is not that level's here (tb_padart.is_of_home) its own ground, the first 64 x 64 of it"""
    made = tb_tbmap.saved_manifest(entry).get("made_from")
    folder = os.path.join(BIND, f"{512 + made:04d}" if isinstance(made, int) else entry)
    if not os.path.isdir(folder):
        folder = os.path.join(BIND, entry)
    edit = tb_level.level_folder(entry)[0]
    if not tb_padart.is_of_home(BIND, edit, entry):
        folder = edit
    name = next(n for n in sorted(os.listdir(folder)) if n.upper().endswith(".PND"))
    with open(os.path.join(folder, name), "rb") as f:
        d = f.read()
    _, _, hm, _ = _tiles_layout(d)
    side = tb_padart.side_of(d)
    tiles = hm + (side + 1) * (side + 1) * 2
    first = lambda at, wide, count, size: b"".join(d[at + z * wide * size:at + (z * wide + count) * size] for z in range(count))
    frames = [f[:3] + [f[3] // side * 64 + f[3] % side] for f in tb_level.anim_frames(d, tiles + side * side * 32)
              if f[3] // side < 64 and f[3] % side < 64]
    return {"hm": base64.b64encode(first(hm, side + 1, 65, 2)).decode(), "tiles": base64.b64encode(first(tiles, side, 64, 28)).decode(),
            "frames": frames}


def check_edit(body, entry):
    """a change the launcher's editor allows: from this server's page, to its custom map; else the reason"""
    if not (WORK and EDIT_LEVEL):
        return ""
    if body.get("session") != SESSION:
        return "this page belongs to a map that is no longer open: open the map again from the launcher"
    if str(entry).zfill(4) != EDIT_LEVEL:
        return "only the custom map you opened can be changed here (the game's own maps stay as they are)"
    return ""


def ground_picture(body):
    """what the page asks of the map's own ground pictures (tb_pictures.py): (the answer, its HTTP status)"""
    entry, ask = body["entry"], body.get("do")
    folder = tb_tbmap.edit_folder(entry)
    try:
        made = None
        if ask == "add":
            made = tb_pictures.add(folder, BIND, entry, base64.b64decode(body.get("png") or ""), body.get("line"), body.get("insteadOf"))
        elif ask == "change":
            tb_pictures.change(folder, body.get("id"), body.get("line") or {})
        elif ask == "remove":
            tb_pictures.remove(folder, body.get("id"))
        else:
            raise ValueError("not something to do with a texture")
    except (TypeError, ValueError) as e:
        return {"ok": False, "err": str(e)}, 400
    return {"ok": True, "id": made, "pictures": tb_pictures.of_level(folder)}, 200


def export_to_game(entry, body=None):
    """the level as a .tbmap (tb_tbmap.py) into TB_PORT_MAPS, where it replaces the package with the same id"""
    body = body or {}
    r = tb_tbmap.export(str(entry), None, body.get("name", ""), body.get("author", ""), body.get("version", ""),
                        body.get("id", ""), body.get("modes") or [], body.get("description", ""))
    if PORT_MAPS:   # straight into the game's maps folder: the launcher and BATTLE SELECT have it at once
        os.makedirs(PORT_MAPS, exist_ok=True)
        dst = os.path.join(PORT_MAPS, os.path.basename(r["path"]))
        shutil.copy2(r["path"], dst)
        r["copied"] = dst
        for f in os.listdir(PORT_MAPS):   # the same package under another file name: this replaces it
            p = os.path.join(PORT_MAPS, f)
            if f.lower().endswith(".tbmap") and p != dst and tb_tbmap.package_id(p) == r["manifest"]["id"]:
                os.remove(p)
                r.setdefault("replaced", []).append(f)
    return r


# The level's files and the caches made from them are one request's at a time: a page read during a save would see half
# of it. Only the work holds this lock, never a wait for the browser (H._one_at_a_time).
WORK_LOCK = threading.Lock()


MAPS = tb_mapdesk.MapDesk(sys.modules[__name__])      # what puts a map made here in place of the open one
AI = tb_aidesk.Desk(MAPS.srv, MAPS)                  # the maps an AI makes (docs/AI.md)
DESKS = {"ai": AI, "random": tb_randomdesk.RandomDesk(MAPS)}      # and the random ones, without any AI (docs/LEVELGEN.md)


class Server(ThreadingHTTPServer):
    """A thread per connection. Browsers open spare connections and send nothing on them for a while: with a single
    thread one of those stopped the server, the next ones filled the queue, and Windows refuses a connection when the
    queue is full (Linux and macOS let it wait), so the page came up without some of its scripts: black."""
    daemon_threads = True      # a connection still open doesn't keep the process alive
    request_queue_size = 128   # connections waiting for accept(); the default is 5
    # Windows lets two programs share a port with SO_REUSEADDR: the launcher counts on a port taken stopping this one
    allow_reuse_address = os.name != "nt"


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _cookie_name(self):
        return f"tb_editor_{PORT}"   # cookies are per host, not per port: one per server

    def _refuse(self, why):
        b = f"Forbidden: {why}. Open the level editor from the launcher.\n".encode()
        self.send_response(403)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _allowed(self):
        """True when the request may go on; else the answer is sent (403, or the redirect that sets the cookie)."""
        host = self.headers.get("Host", "")
        if host.lower() not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}"):
            self._refuse("unknown Host")
            return False
        origin = self.headers.get("Origin")
        if origin is not None and origin.lower() not in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"):
            self._refuse("another site")
            return False
        path, _, query = self.path.partition("?")
        given = self.headers.get("X-TB-AI")   # tb_mcp.py, the AI apps' way in: two requests, never from a page
        if given is not None and origin is None and path in ("/api/ai/open", "/api/ai/put"):
            if hmac.compare_digest(given.encode(), AI.key.encode()):
                return True
        args = parse_qsl(query, keep_blank_values=True)
        name = "token" if LEGACY_TOKEN_URL else "key"
        given = next((v for k, v in args if k == name), None)
        if given is not None and self.command == "GET" and path in PAGES:
            if not (hmac.compare_digest(given.encode(), TOKEN.encode()) if LEGACY_TOKEN_URL else take_key(given)):
                self._refuse("this address was used already" if name == "key" else "wrong token")
                return False
            rest = urlencode([(k, v) for k, v in args if k != name])
            self.send_response(303)
            self.send_header("Set-Cookie", f"{self._cookie_name()}={TOKEN}; Path=/; HttpOnly; SameSite=Strict")
            self.send_header("Location", path + ("?" + rest if rest else ""))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return False
        for part in self.headers.get("Cookie", "").split(";"):
            k, _, v = part.strip().partition("=")
            if k == self._cookie_name() and hmac.compare_digest(v.encode(), TOKEN.encode()):
                return True
        self._refuse("no token")
        return False

    def _json(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-cache")   # atlas reloads after imports
        self.end_headers()
        self.wfile.write(b)

    def _file(self, path):
        with open(path, "rb") as f:
            self._bytes(f.read(), MIME.get(os.path.splitext(path)[1], "application/octet-stream"))

    def _bytes(self, b, kind):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(b)

    def _one_at_a_time(self, work, *args):
        """runs work with WORK_LOCK; its answer is kept and sent after, so a slow browser holds nobody else"""
        out, self.wfile = self.wfile, io.BytesIO()
        try:
            with WORK_LOCK:
                work(*args)
            answer = self.wfile.getvalue()
        finally:
            self.wfile = out
        self.wfile.write(answer)

    def do_GET(self):
        if not self._allowed():
            return
        self.path, _, self.query = self.path.partition("?")   # the page's own ?level=NNNN is for main.js
        if self.path in PAGES:
            return self._file(os.path.join(WEB, PAGES[self.path]))
        if self.path.startswith(("/js/", "/css/")) or self.path in ("/editor.css", "/workshop.css"):
            p = os.path.normpath(os.path.join(WEB, self.path.lstrip("/")))
            if p.startswith(WEB) and os.path.isfile(p):
                return self._file(p)
            return self._json({"err": "not found"}, 404)
        if self._desk():
            return self._ask_desk(self._desk().get, dict(parse_qsl(self.query)))
        self._one_at_a_time(self._get_level)

    def _desk(self):
        """the desk a request is for: it takes WORK_LOCK itself when it touches the map, a drawing is long"""
        parts = self.path.split("/", 3)
        return DESKS.get(parts[2]) if len(parts) == 4 and parts[1] == "api" else None

    def _ask_desk(self, work, arg):
        try:
            r = work(self.path.split("/", 3)[3], arg)
        except (tb_ai.Problem, tb_aichat.Refused, ValueError) as e:
            return self._json({"ok": False, "err": str(e)}, 400)
        except Exception as e:
            return self._json({"ok": False, "err": f"{type(e).__name__}: {e}"}, 500)
        if not isinstance(r, bytes):
            return self._json(r)
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(r)))
        self.end_headers()
        self.wfile.write(r)

    def _get_level(self):
        if self.path == "/api/config":   # the page: for the PC port's launcher (no ISO build)
            return self._json({"port": bool(PORT_MAPS), "session": SESSION, "map": custom_map(), "try": bool(GAME_RUN)})
        if self.path.startswith("/api/tbmap/"):   # the package this level was imported from / exported as ({} none)
            entry = self.path.split("/")[-1]
            if not entry.isdigit():
                return self._json({})
            # hasSong, hasPicture: the level's folder has its own music.mp3, loading.png (the page's Map info says so)
            return self._json(dict(tb_tbmap.saved_manifest(entry), hasSong=tb_tbmap.has_song(entry),
                                   hasPicture=tb_tbmap.has_picture(entry)))
        if self.path == "/api/levels":
            return self._json(tb_level.list_levels())
        if self.path.startswith("/api/mission/"):
            entry = self.path.split("/")[-1].split("?")[0]
            if not (entry.isdigit() and 512 <= int(entry) < 560):
                return self._json({"err": "unknown level"}, 404)
            try:
                mode = dict(parse_qsl(self.query)).get("battle", "")
                return self._json(api_mission(entry, int(mode) if mode.isdigit() else None))
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path.startswith("/api/teams/"):
            entry = self.path.split("/")[-1]
            if not (entry.isdigit() and os.path.isdir(os.path.join(BIND, entry))):
                return self._json({"err": "unknown level"}, 404)
            try:
                return self._json(api_teams(entry))
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path == "/api/catalogs":
            return self._json(tb_level.catalogs())
        if self.path == "/api/toyicons":
            return self._json(tb_toys.icons(BIND, None if has_disc() else TOYS))
        if self.path == "/api/weapons":
            try:
                return self._json(game_weapons())
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path.startswith("/api/hold/"):   # the Weapon workshop's Buddy, and what it holds: buddy, folder/weapon, or shot/folder
            what = self.path.split("/")[3:]
            try:
                if what == ["buddy"]:
                    return self._json(tb_hold.buddy(BIND))
                if what[0] == "shot" and len(what) == 2 and what[1].isdigit() and int(what[1]) < 62:
                    return self._json(tb_hold.shot(BIND, int(what[1])))
                folder, number = (int(x) if x.isdigit() else -1 for x in what)
                if not (0 <= folder < 62 and 0 <= number < tb_weapons.WEAPONS):
                    raise ValueError("no such weapon")
                return self._json(tb_hold.weapon(BIND, folder, number))
            except (OSError, ValueError) as e:
                return self._json({"err": str(e)}, 404)
        if self.path == "/api/workshop":
            try:
                return self._json({"weapons": tb_workshop.all_of(WEAPON_SETS, game_weapons()), **tb_workshop.places(game_weapons())})
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path == "/api/weaponsets":
            return self._json({"sets": tb_weapons.list_sets(WEAPON_SETS), "folder": WEAPON_SETS})
        if self.path.startswith("/api/weaponset/"):
            try:
                return self._json(tb_weapons.read_set(WEAPON_SETS, self.path.split("/")[-1]))
            except (OSError, ValueError) as e:
                return self._json({"err": str(e)}, 404)
        if self.path.startswith("/api/level/"):
            entry = self.path.split("/")[-1].split("?")[0]
            if not (entry.isdigit() and os.path.isdir(os.path.join(BIND, entry))):
                return self._json({"err": "unknown level"}, 404)
            try:
                edit, is_mod = tb_level.level_folder(entry)
                if is_mod:   # an edit saved before pads and their picture were kept together: put right when opened
                    tb_padart.settle_folder(BIND, edit, entry)
                lvl = tb_level.parse_level(entry)
                if lvl:
                    lvl["crates"], lvl["padSize"] = tb_tbmap.own_crates(entry), tb_tbmap.pad_size(entry)
                    lvl["bigCrates"] = tb_tbmap.big_crates(entry)
                    for t, k in tb_tbmap.pad_ground(entry).items():   # what comes back when the pads are small again
                        if lvl["padSize"] == 3 and int(t) in lvl["padUnder"]:
                            lvl["padUnder"][int(t)] = k["tiles"]
                            lvl.setdefault("smallPads", {})[t] = k["small"]
                    lvl["s2"] = tb_tbmap.own_hidden(entry, lvl["s2"])
                    lvl["weapons"] = tb_weapons.level_set(edit) if is_mod else {}
                    lvl["scene"] = tb_scene.level_scene(edit)
                    lvl["onlyHd"] = not has_disc() or tb_padart.is_drawn(tb_padart.atlas_of(edit))
                    lvl["pictures"] = tb_pictures.of_level(edit)
                return self._json(lvl)
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path.startswith("/api/scene_model/"):   # one of the level's own HD models: /api/scene_model/<entry>/<name>
            try:
                entry, name = self.path.split("/")[3:]
                return self._bytes(tb_scene.model(tb_level.level_folder(level_entry(entry))[0], name), "application/octet-stream")
            except (OSError, ValueError):
                return self._json({"err": "unknown model"}, 404)
        if self.path.startswith("/api/ground_picture/"):   # one of its maker's own ground pictures: /api/ground_picture/<entry>/<hash>
            try:
                entry, name = self.path.split("/")[3:]
                return self._bytes(tb_pictures.image(tb_level.level_folder(level_entry(entry))[0], name), "image/png")
            except (OSError, ValueError):
                return self._json({"err": "unknown picture"}, 404)
        if self.path.startswith("/api/base/"):   # the game's level this one is made from: the HD pictures are painted from it
            entry = self.path.split("/")[-1].split("?")[0]
            if not (entry.isdigit() and os.path.isdir(os.path.join(BIND, entry))):
                return self._json({"err": "unknown level"}, 404)
            try:
                return self._json(base_ground(entry))
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path.startswith("/api/atlas/"):
            entry = self.path.split("/")[-1].split("?")[0]
            if not (entry.isdigit() and os.path.isdir(os.path.join(BIND, entry))):
                return self._json({"err": "unknown level"}, 404)
            try:
                return self._json(tb_level.atlas(entry))
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path.startswith("/api/tileinfo/"):
            entry = self.path.split("/")[-1].split("?")[0]
            if not (entry.isdigit() and os.path.isdir(os.path.join(BIND, entry))):
                return self._json({"err": "unknown level"}, 404)
            try:
                return self._json(tb_level.tileinfo(entry))
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path.startswith("/api/global3d/"):
            dat = self.path.split("/")[-1].split("?")[0]
            if not (dat.isdigit() and os.path.isdir(os.path.join(BIND, dat))):
                return self._json({"err": "unknown entry"}, 404)
            try:
                return self._json(api_global3d(dat))
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path.startswith("/api/files3d/"):
            entry = self.path.split("/")[-1].split("?")[0]
            if not (entry.isdigit() and os.path.isdir(os.path.join(BIND, entry))):
                return self._json({"err": "unknown entry"}, 404)
            try:
                return self._json(api_files3d(entry))
            except Exception as e:
                return self._json({"err": str(e)}, 500)
        if self.path.startswith("/api/3d/"):
            entry = self.path.split("/")[-1].split("?")[0]
            if not (entry.isdigit() and os.path.isdir(os.path.join(BIND, entry))):
                return self._json({"err": "livello sconosciuto"}, 404)
            try:
                self._json(api_3d(entry))
            except Exception as e:
                self._json({"err": str(e)}, 500)
        elif self.path.startswith("/ground3d/"):
            entry = self.path.split("/")[-1].split(".")[0].split("?")[0]
            if not (entry.isdigit() and os.path.isdir(os.path.join(BIND, entry))):
                return self._json({"err": "livello sconosciuto"}, 404)
            try:
                p = ground3d_png(entry)
            except Exception as e:
                return self._json({"err": str(e)}, 500)
            if not p:
                return self._json({"err": "PND mancante"}, 404)
            b = open(p, "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(b)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(b)
        else:
            self._json({"err": "not found"}, 404)

    def do_POST(self):
        if not self._allowed():
            return
        n = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(n) or b"{}")
        if self._desk():
            return self._ask_desk(self._desk().post, body)
        self._one_at_a_time(self._post, body)

    def _post(self, body):
        try:
            entry = ""
            if self.path in ("/api/weaponset", "/api/weaponset_delete", "/api/weaponset_file", "/api/weaponset_import"):
                try:
                    return self._json(weapon_post(self.path, body))
                except (OSError, ValueError) as e:
                    return self._json({"ok": False, "err": str(e)}, 400)
            theirs = workshop_post if self.path.startswith("/api/workshop_") else map_weapons_post if self.path in ("/api/weapons_in_map", "/api/map_weapon") else None
            if theirs:
                try:
                    return self._json(theirs(self.path, body))
                except (OSError, ValueError, KeyError, TypeError) as e:
                    return self._json({"ok": False, "err": str(e)}, 400)
            try:   # the level a request changes: one of the game's, its edit in the data folder
                if self.path in ("/api/save", "/api/export_tbmap", "/api/graphics", "/api/scene_model", "/api/ground_picture"):
                    entry = body["entry"] = level_entry(body.get("entry", ""))
                elif self.path == "/api/import_cell":   # it writes to dst: that is the level checked, not "entry"
                    entry = body["dst"] = level_entry(body.get("dst", ""))
                    body["src"] = level_entry(body.get("src", ""))
            except ValueError as e:
                return self._json({"ok": False, "err": str(e)}, 400)
            if self.path in ("/api/save", "/api/export_tbmap", "/api/graphics", "/api/scene_model", "/api/ground_picture", "/api/import_cell", "/api/build"):
                why = check_edit(body, entry) if self.path != "/api/build" else ""
                if why:
                    return self._json({"ok": False, "err": why}, 409)
            if self.path == "/api/save":
                os.makedirs(MODS, exist_ok=True)
                zcfg = body["edits"].pop("zoneCfg", None)
                pups = body["edits"].pop("powerups", None)
                rec = body["edits"].pop("recipes", None)
                own = "crates" in body["edits"]
                crates = body["edits"].pop("crates", None)
                size, kept = body["edits"].pop("padSize", None), body["edits"].pop("bigCrates", None)
                weapons = body["edits"].pop("weapons", None)
                scene = body["edits"].pop("scene", None)
                if scene is not None:
                    tb_scene.save(tb_tbmap.edit_folder(body["entry"]), scene)      # first: it refuses what is wrong before it writes
                if own:                        # before anything is written
                    tb_tbmap.check_crates(crates, size or 2, kept)
                if weapons is not None:
                    weapons = tb_weapons.tidy(weapons, game_weapons())
                    tb_weapons.check(weapons)
                tc = body["edits"].pop("teamCount", None)   # the old page's (build_editor.py)
                teams = body["edits"].pop("teams", None)
                scripts = make_scripts(body["entry"], body["edits"].pop("scripts", None) or {})
                if teams is not None:
                    scripts = team_scripts(body["entry"], teams, scripts)
                hidden, had = None, "s2" in body["edits"]
                if had:
                    body["edits"]["s2"], hidden = tb_tbmap.split_hidden(body["edits"]["s2"])
                res = apply_edits(body["entry"], body["edits"])
                if had and hidden != tb_tbmap.saved_manifest(body["entry"]).get("hidden"):
                    tb_tbmap.settings(body["entry"], {"hidden": hidden})
                if zcfg is not None:
                    res["zoneCfg"] = apply_zonecfg(int(body["entry"]) - 512, zcfg)
                if pups is not None:
                    res["powerups"] = apply_powerups(int(body["entry"]) - 512, pups)
                if rec is not None:
                    res["recipes"] = apply_recipes(rec["set"], rec["pairs"])
                if own:
                    apply_crates(body["entry"], crates, size or 2, kept)
                if weapons is not None:        # the level's own weapon set, in its .tbmap as weapons.json
                    tb_weapons.save_level_set(tb_tbmap.edit_folder(body["entry"]), weapons)
                if tc is not None:
                    res["teams"] = apply_teams(int(body["entry"]) - 512, tc)
                if teams is not None:
                    save_teams(body["entry"], teams)
                    if not PORT_MAPS:   # the ISO's own count: a .tbmap has it in its battles
                        apply_teams(int(body["entry"]) - 512, len(teams["order"]))
                    res["teams"] = len(teams["order"])
                if scripts:
                    res["mission"] = save_scripts(body["entry"], scripts)
                # il PNG del terreno si rigenera da solo alla prossima richiesta
                # (ground3d_png invalida sul mtime del PND moddato)
                if WORK and EDIT_LEVEL:   # the launcher's editor: saving is the custom map itself, in the game at once
                    res["exported"] = export_to_game(body["entry"])
                self._json(res)
            elif self.path == "/api/build":
                if PORT_MAPS:   # for the PC port's launcher: no ISO to build (no mkpsxiso there)
                    return self._json({"ok": False, "log": ["The PC port plays your levels as .tbmap: use Export .tbmap."]})
                self._json(build_iso())
            elif self.path == "/api/export_tbmap":
                # the level as a .tbmap for the PC port (tb_tbmap.py); TB_PORT_MAPS: the port's maps/ folder, where a
                # copy goes too
                if "battles" in body:   # from Map info and Rules: format 2's settings first (tbmap.json, loading.png, music.mp3)
                    tb_tbmap.settings(str(body["entry"]), body,
                                      base64.b64decode(body["loading"]) if body.get("loading") else None,
                                      bool(body.get("loadingClear")),
                                      base64.b64decode(body["song"]) if body.get("song") else None,
                                      bool(body.get("songClear")))
                if WORK and EDIT_LEVEL:   # its id stays the one it was made with: the package is replaced, not added
                    body["id"] = custom_map().get("id", "")
                self._json(export_to_game(body["entry"], body))
            elif self.path == "/api/scene_model":   # a new HD model from the player's own files: in the edit, on the level once saved
                try:
                    files = {k: base64.b64decode(body[k]) for k in ("glb", "obj", "png") if body.get(k)}
                    made = tb_scene.add(tb_tbmap.edit_folder(body["entry"]), str(body.get("title", "")), files,
                                        float(body.get("height") or 0), bool(body.get("outline", True)))
                except (TypeError, ValueError) as e:
                    return self._json({"ok": False, "err": str(e)}, 400)
                self._json({"ok": True, **made})
            elif self.path == "/api/ground_picture":   # the maker's own ground pictures: in the edit at once, as the tiles from other maps
                self._json(*ground_picture(body))
            elif self.path == "/api/graphics":   # what the map is made for (look.js), and an empty map's size: in its package at once
                if body.get("size"):
                    tb_tbmap.resize_empty(body["entry"], body["size"])
                tb_tbmap.settings(body["entry"], {"graphics": body.get("graphics")})
                tb_ai.want({"graphics": body["graphics"]})
                if WORK and EDIT_LEVEL:
                    export_to_game(body["entry"])
                self._json({"ok": True})
            elif self.path == "/api/import_cell":
                os.makedirs(MODS, exist_ok=True)
                self._json(tb_level.import_cell(
                    str(body["dst"]), str(body["src"]), int(body["srcCell"]),
                    int(body["srcClut"]), int(body["dstCell"])))
            else:
                self._json({"err": "not found"}, 404)
        except Exception as e:
            self._json({"ok": False, "err": str(e)}, 500)


if __name__ == "__main__":
    PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
    server = Server(("127.0.0.1", PORT), H)   # first: a port taken stops here, before the address is printed
    AI.announce(PORT)
    if "TB_EDITOR_TOKEN" in os.environ:
        print(f"Editor: http://127.0.0.1:{PORT}/  (the launcher opens it with its key; Ctrl+C to quit)", flush=True)
    else:   # a key good once: the browser keeps a cookie after it
        print(f"Editor: http://127.0.0.1:{PORT}/?key={FIRST_KEY}  (opens once; Ctrl+C to quit)", flush=True)
    server.serve_forever()
