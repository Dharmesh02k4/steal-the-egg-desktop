#!/usr/bin/env python
"""Step 3: stick-figure contact sheets (pillow only, no GPU).

    /opt/bpyenv/bin/python sheets.py                 -> sheets/<clip>.png for the game-relevant set, sheets_other/<clip>.png for the rest
    /opt/bpyenv/bin/python sheets.py walk jog        -> only those clips (into sheets/)

Layout of one sheet
  header   : numbers from catalog.json
  row SIDE : camera on the character's right, looking along +X. Forward (+Z) is to the RIGHT, up is up.
  row FRONT: camera in front of the character looking back along -Z. The character's LEFT (+X) is on the image RIGHT.
  row TOP  : camera above looking down. Forward (+Z) is UP on the page, the character's LEFT (+X) is on the image LEFT.
  right    : PATH (top view of the whole clip, common frame) and TIMELINE (heights vs frame + contact bars).
Colours: LEFT limbs blue, RIGHT limbs red, spine/head black. Brown line = ground (Y=0).
A filled square under a foot = that foot is "in contact" in that frame according to analyze.py.
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cliplib import JOINTS, JI, Clip, HERE, quat_rotate
from analyze import delta_from_bind

SS = 2                                  # supersampling factor
LEFT, RIGHT, MID = (31, 119, 180), (214, 39, 40), (25, 25, 25)
GROUND = (150, 110, 60)
GRID = (225, 225, 225)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
FONTB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'


def font(size, bold=False, mono=False):
    path = MONO if mono else (FONTB if bold else FONT)
    try:
        return ImageFont.truetype(path, size * SS)
    except Exception:
        return ImageFont.load_default(size=size * SS)


def chain(names):
    return [(JI[a], JI[b]) for a, b in zip(names[:-1], names[1:])]


BONES_MID = chain(['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head'])
BONES = {}
for s, col in (('l', LEFT), ('r', RIGHT)):
    BONES[s] = (chain(['spine_03', 'clavicle_' + s, 'upperarm_' + s, 'lowerarm_' + s, 'hand_' + s, 'middle_01_' + s, 'middle_04_leaf_' + s])
                + chain(['pelvis', 'thigh_' + s, 'calf_' + s, 'foot_' + s, 'ball_' + s, 'ball_leaf_' + s]))
DOTS = {'l': [JI[n + '_l'] for n in ('upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball')],
        'r': [JI[n + '_r'] for n in ('upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball')]}

CELL_W, ROW_SIDE, ROW_FRONT, ROW_TOP, HEADER, RIGHT_W, PAD = 168, 236, 236, 150, 84, 400, 6
NCELLS = 10

RELEVANT = """
idle-a idle-subtle idle-hurt idle-foldarms idle-talking idle-listening idle-shakeoff idle-shield idle-lantern idle-torch
walk walk-backwards strafe-left strafe-right jog sprint run-female run-anime run-stealth zombie-run
walk-carry walk-injured walk-cautious walk-relaxed walk-stealth walk-happy drunk-walk crouch-idle crouch-walk
pistol-walk rifle-walk rifle-run polearm-run
turn-left-90 turn-left-180 turn-right-90 turn-right-180
jump-start jump-air jump-land jump-2 jump-2-rm jump-running jump-attack freefall land-three-point ninjajump-start ninjajump-idle ninjajump-land backflip
roll roll-rm dodge-back dodge-back-rm dodge-left dodge-left-rm dodge-right-rm slide-start slide slide-exit shield-dash-rm sword-dash-rm
climbup-1m-rm ledge-climb-up ledge-hang climb-wall wall-run
pistol-idle pistol-idle-aim pistol-aim-up pistol-aim-neutral pistol-aim-down pistol-fire pistol-shoot pistol-reload pistol-reload-2 weapon-draw
melee-hook melee-hook-rec punch-cross punch-jab fighting-idle fighting-left-jab fighting-right-jab zombie-scratch dagger-stab push
attack-ground-pound two-handed-overhead-slam sword-attack-air-vertical
pickup-table pick-up interact open-door chest-open overhandthrow throw-ball grenade-throw knife-throw fishing-catch consume consume-powerup
hit-chest hit-head hit-knockback hit-knockback-rm idle-shield-break dizzy confused shiver tired-hunched zombie-idle angry
crawl crawl-rm death-a death-b death-c death-d death-spin-rm laytoidle zombie-rise kneel fixing-kneeling tired-kneeling pray
power-up power-burst levitate-entrance levitate-idle two-hand-blast zombie-yell
victory victory-fist-pump cheer-one-arms cheer-two-arms clapping greeting salute reject yes head-nod dab insult sit-ground-crying
""".split()


def project(view, p):
    """World point(s) -> (horizontal metres, vertical metres) for a view."""
    if view == 'side':
        return p[..., 2], p[..., 1]
    if view == 'front':
        return p[..., 0], p[..., 1]
    return -p[..., 0], p[..., 2]            # top


def render(cid, cat, tls, out_dir):
    c = Clip(cid)
    e = cat[cid]; tl = tls[cid]
    F = c.F
    n = min(NCELLS, F)
    frames = np.unique(np.round(np.linspace(0, F - 1, n)).astype(int))
    n = len(frames)
    pos = c.pos
    root = c.p('root'); pel = c.p('pelvis')
    root_anim = e['root']['animated']
    follow_pelvis = (not root_anim) and e['pelvis']['max_excursion_xz'] > 1.0
    # per-frame camera centre (horizontal) and vertical base
    cen = np.zeros((F, 3))
    if root_anim:
        cen[:, 0] = root[:, 0]; cen[:, 2] = root[:, 2]
    elif follow_pelvis:
        cen[:, 0] = pel[:, 0]; cen[:, 2] = pel[:, 2]
    ymax_all = float(pos[:, :, 1].max())
    tall = ymax_all > 2.7
    if tall:
        cen[:, 1] = np.maximum(0.0, np.delete(pos, JI['root'], axis=1)[:, :, 1].min(axis=1) - 0.35)   # follow the body, not the root joint
    loc = pos - cen[:, None, :]
    sel = loc[frames]
    half = float(max(0.75, np.abs(sel[:, :, [0, 2]]).max() + 0.12))
    half = min(half, 2.2)
    ytop = float(max(1.95, min(3.2, sel[:, :, 1].max() + 0.18)))
    ybot = -0.22
    scale = min((CELL_W - 4) / (2 * half), (ROW_SIDE - 22) / (ytop - ybot))      # px per metre (before SS)

    W = PAD * 2 + CELL_W * NCELLS + RIGHT_W
    H = HEADER + ROW_SIDE + ROW_FRONT + ROW_TOP + PAD
    img = Image.new('RGB', (W * SS, H * SS), (255, 255, 255))
    d = ImageDraw.Draw(img)
    f_small, f_med, f_big, f_mono = font(10), font(11), font(15, bold=True), font(10, mono=True)

    def line(pts, col, w=2):
        d.line([(x * SS, y * SS) for x, y in pts], fill=col, width=int(w * SS), joint='curve')

    def dot(x, y, r, col, outline=None):
        d.ellipse([(x - r) * SS, (y - r) * SS, (x + r) * SS, (y + r) * SS], fill=col, outline=outline)

    def text(x, y, s, col=(0, 0, 0), f=None):
        d.text((x * SS, y * SS), s, fill=col, font=f or f_small)

    # ---------------- header
    lo, l, k, pv = e['locomotion'], e['loop'], e['contacts'], e['pelvis']
    text(PAD, 4, f"{cid}.glb", f=f_big)
    text(PAD + 300, 7, f"\"{e['name']}\"  tags={','.join(e['tags'] or [])}   {F} frames @ {c.fps} fps = {c.duration:.3f} s   manifest: loop={e['manifest_loop']} root_motion={e['manifest_root_motion']}", f=f_med)
    nd = e['net_displacement']
    hd = e['net_heading_change_deg']
    text(PAD, 26, f"motion: {e['motion_type']}   net pelvis displacement (x,y,z)=({nd[0]:+.2f},{nd[1]:+.2f},{nd[2]:+.2f}) m   heading change={hd if hd is not None else float('nan'):+.1f} deg   facing@0: pelvis yaw={e['facing0']['pelvis_yaw_deg']:+.1f} chest={e['facing0']['chest_yaw_deg']:+.1f} head={e['facing0']['head_yaw_deg']:+.1f} deg ({e['facing0']['forward_axis']})", f=f_med)
    per = f"{l['period_s']:.4f}s" if l.get('period_s') else '-'
    text(PAD, 42, f"loop: {l['type']} q={l.get('quality')} period={per} seam gap={l['seam_gap_max_m']:.3f} m dv={l.get('seam_velocity_mismatch_ms', 0) or 0:.2f} m/s delta={l.get('seam_delta_frames', 0) or 0:+.2f} fr   "
               f"speed={lo['ground_speed_ms']:.2f} m/s {lo['direction'] or ''} (stance median {k['stance_speed_median']:.2f}, {k['stance_speed_min']:.2f}..{k['stance_speed_max']:.2f})  gait={lo['gait']}  cycle={lo['cycle_s']}  strikes L={k['strike_phase_L']} R={k['strike_phase_R']}", f=f_med)
    sp, ep = e['start_pose'], e['end_pose']
    text(PAD, 58, f"pelvis y {pv['height_min']:.2f}..{pv['height_max']:.2f} m   hand max y L={e['hands']['L_max_height']:.2f} R={e['hands']['R_max_height']:.2f}   start: {sp['posture']} (d idle-a {sp['d_idle-a_mean']:.3f} m, nearest {sp['nearest_anchor']} {sp['nearest_anchor_mean_m']:.3f})   "
               f"end: {ep['posture']} (d idle-a {ep['d_idle-a_mean']:.3f} m, nearest {ep['nearest_anchor']} {ep['nearest_anchor_mean_m']:.3f})   feet static={e['activity']['feet_static']}", f=f_med)
    text(W - RIGHT_W - 470, 72, "LEFT = blue   RIGHT = red   ground = brown   square under foot = contact", col=(90, 90, 90), f=f_small)

    rows = [('side', HEADER, ROW_SIDE, 'SIDE  (+Z forward ->)'), ('front', HEADER + ROW_SIDE, ROW_FRONT, "FRONT (char's left on image right)"), ('top', HEADER + ROW_SIDE + ROW_FRONT, ROW_TOP, 'TOP   (forward up)')]
    head_fwd = quat_rotate(delta_from_bind(c, 'head'), np.array([0.0, 0.0, 1.0]))
    cL, cR = tl['contact_L'], tl['contact_R']
    for view, y0, rh, title in rows:
        d.rectangle([PAD * SS, y0 * SS, (PAD + CELL_W * NCELLS) * SS, (y0 + rh) * SS], outline=(170, 170, 170))
        text(PAD + 3, y0 + 2, title, col=(110, 110, 110), f=f_small)
        for ci, fr in enumerate(frames):
            x0 = PAD + ci * CELL_W
            cx = x0 + CELL_W / 2
            if ci:
                line([(x0, y0), (x0, y0 + rh)], (235, 235, 235), 1)
            p = loc[fr]
            if view == 'top':
                base = y0 + rh / 2 + 0.15 * scale        # cell centre (shifted so forward has more room)
                def to_px(q, cx=cx, base=base):
                    hx, hy = project('top', q)
                    return cx + hx * scale, base - hy * scale
                # ground cross-hair at the cell centre
                line([(cx - 8, base), (cx + 8, base)], GRID, 1); line([(cx, base - 8), (cx, base + 8)], GRID, 1)
            else:
                gy = y0 + rh - 14 + ybot * scale          # pixel y of local height 0
                def to_px(q, cx=cx, gy=gy, view=view):
                    hx, hy = project(view, q)
                    return cx + hx * scale, gy - hy * scale
                if cen[fr, 1] <= 1e-6:
                    line([(x0 + 2, gy), (x0 + CELL_W - 2, gy)], GROUND, 1.5)
                else:
                    text(x0 + 3, y0 + rh - 27, f"base y={cen[fr, 1]:.2f}", col=GROUND)
            # bones: far side first for the side view (camera on the character's right -> left limbs are far)
            order = ['l', 'm', 'r']
            for side in order:
                if side == 'm':
                    pts = [to_px(p[a]) for a, _ in BONES_MID] + [to_px(p[BONES_MID[-1][1]])]
                    line(pts, MID, 2.4)
                    hc = p[JI['head']] + 1.3 * (p[JI['head_leaf']] - p[JI['head']])
                    hx, hy = to_px(hc)
                    r = 0.10 * scale
                    d.ellipse([(hx - r) * SS, (hy - r) * SS, (hx + r) * SS, (hy + r) * SS], outline=MID, width=int(1.6 * SS))
                    nx, ny = to_px(hc + 0.19 * head_fwd[fr])
                    line([(hx, hy), (nx, ny)], (255, 140, 0), 1.6)       # nose direction
                else:
                    col = LEFT if side == 'l' else RIGHT
                    for a, b in BONES[side]:
                        line([to_px(p[a]), to_px(p[b])], col, 2.2)
                    for j in DOTS[side]:
                        x, y = to_px(p[j]); dot(x, y, 2.0, col)
            # contact markers
            if view != 'top':
                for side, col, flags in (('l', LEFT, cL), ('r', RIGHT, cR)):
                    if flags[fr] == '1':
                        bx, _ = to_px(p[JI['ball_' + side]])
                        yb = gy - (0.0 - cen[fr, 1]) * scale if cen[fr, 1] <= 1e-6 else to_px(p[JI['ball_' + side]])[1]
                        d.rectangle([(bx - 4) * SS, (yb + 3) * SS, (bx + 4) * SS, (yb + 8) * SS], fill=col)
            if view == 'side':
                lab = f"f{fr}  t={fr / c.fps:.2f}s"
                text(x0 + 3, y0 + 14, lab, f=f_mono)
                if root_anim or follow_pelvis:
                    text(x0 + 3, y0 + 26, f"dx={cen[fr, 0] - cen[0, 0]:+.2f} dz={cen[fr, 2] - cen[0, 2]:+.2f}", col=(120, 60, 0), f=f_mono)
                if root_anim and abs(root[fr, 1]) > 1e-3:
                    text(x0 + 3, y0 + 38, f"root y={root[fr, 1]:+.2f}", col=(120, 60, 0), f=f_mono)
    # scale bar
    sbx, sby = PAD + 6, HEADER + ROW_SIDE - 6
    line([(sbx, sby), (sbx + 0.5 * scale, sby)], (0, 0, 0), 2); text(sbx + 0.5 * scale + 4, sby - 7, '0.5 m')

    # ---------------- right column: PATH
    rx0 = PAD + CELL_W * NCELLS + 10
    pw, ph = RIGHT_W - 16, 250
    py0 = HEADER
    d.rectangle([rx0 * SS, py0 * SS, (rx0 + pw) * SS, (py0 + ph) * SS], outline=(170, 170, 170))
    text(rx0 + 4, py0 + 2, 'PATH top view (fwd up, +X left): pelvis black, root grey', col=(110, 110, 110))
    pts_all = np.concatenate([pel[:, [0, 2]], root[:, [0, 2]], np.zeros((1, 2))], axis=0)
    mn, mx = pts_all.min(axis=0), pts_all.max(axis=0)
    ctr = 0.5 * (mn + mx); ext = float(max(0.6, (mx - mn).max() * 1.15 + 0.3))
    psc = min(pw - 20, ph - 30) / ext
    def path_px(x, z):
        return rx0 + pw / 2 - (x - ctr[0]) * psc, py0 + ph / 2 + 8 + (z - ctr[1]) * -psc
    step = 0.25 if ext < 1.6 else 0.5 if ext < 3.5 else 1.0
    g = math.floor((ctr[0] - ext / 2) / step) * step
    while g <= ctr[0] + ext / 2:
        x, _ = path_px(g, 0)
        if rx0 + 2 < x < rx0 + pw - 2:
            line([(x, py0 + 16), (x, py0 + ph - 2)], GRID if abs(g) > 1e-6 else (190, 190, 190), 1)
        g += step
    g = math.floor((ctr[1] - ext / 2) / step) * step
    while g <= ctr[1] + ext / 2:
        _, y = path_px(0, g)
        if py0 + 16 < y < py0 + ph - 2:
            line([(rx0 + 2, y), (rx0 + pw - 2, y)], GRID if abs(g) > 1e-6 else (190, 190, 190), 1)
        g += step
    text(rx0 + pw - 70, py0 + ph - 14, f'grid {step} m', col=(130, 130, 130))
    if root_anim:
        line([path_px(*root[i, [0, 2]]) for i in range(F)], (150, 150, 150), 3)
    line([path_px(*pel[i, [0, 2]]) for i in range(F)] if F > 1 else [path_px(*pel[0, [0, 2]])] * 2, (0, 0, 0), 1.4)
    yaw = np.radians(np.array(tl['pelvis_yaw']))
    for fr in frames:
        x, y = path_px(*pel[fr, [0, 2]])
        ax, ay = path_px(pel[fr, 0] + 0.16 * ext / 1.5 * math.sin(yaw[fr]), pel[fr, 2] + 0.16 * ext / 1.5 * math.cos(yaw[fr]))
        line([(x, y), (ax, ay)], (255, 140, 0), 1.4)
        dot(x, y, 2.2, (0, 0, 0))
    x, y = path_px(*pel[0, [0, 2]]); dot(x, y, 4, (40, 170, 60))
    x, y = path_px(*pel[-1, [0, 2]]); dot(x, y, 3, (200, 30, 30))
    text(rx0 + 4, py0 + ph - 14, 'green=start red=end orange=pelvis facing', col=(130, 130, 130))

    # ---------------- right column: TIMELINE
    ty0 = py0 + ph + 14
    th = H - ty0 - PAD - 40
    d.rectangle([rx0 * SS, ty0 * SS, (rx0 + pw) * SS, (ty0 + th + 34) * SS], outline=(170, 170, 170))
    text(rx0 + 4, ty0 + 2, 'TIMELINE y (m): pelvis black, head grey, hands blue/red, lowest brown', col=(110, 110, 110))
    series = [('lowest_y', GROUND, 1.2), ('head_y', (150, 150, 150), 1.2), ('hand_L_y', LEFT, 1.4), ('hand_R_y', RIGHT, 1.4), ('pelvis_y', (0, 0, 0), 1.8)]
    vmax = max(2.0, max(max(tl[s]) for s, _, _ in series) + 0.1); vmin = min(-0.1, min(tl['lowest_y']) - 0.05)
    def tpx(fr, v):
        return rx0 + 26 + (pw - 34) * (fr / max(1, F - 1)), ty0 + 16 + (th - 20) * (1 - (v - vmin) / (vmax - vmin))
    for gv in np.arange(0, vmax, 0.5):
        _, y = tpx(0, gv)
        line([(rx0 + 26, y), (rx0 + pw - 8, y)], GRID if gv > 0 else GROUND, 1)
        text(rx0 + 3, y - 6, f'{gv:.1f}', col=(130, 130, 130))
    for fr in frames:
        x, _ = tpx(fr, 0)
        line([(x, ty0 + 16), (x, ty0 + th - 2)], (238, 238, 238), 1)
    for s, col, w in series:
        if F > 1:
            line([tpx(i, v) for i, v in enumerate(tl[s])], col, w)
    # contact bars
    for row, (flags, col, lab) in enumerate(((cL, LEFT, 'L'), (cR, RIGHT, 'R'))):
        yb = ty0 + th + 2 + row * 13
        text(rx0 + 6, yb - 1, lab, col=col)
        for i, ch in enumerate(flags):
            if ch == '1':
                xa, _ = tpx(i - 0.5, 0); xb, _ = tpx(i + 0.5, 0)
                d.rectangle([max(rx0 + 26, xa) * SS, yb * SS, min(rx0 + pw - 8, xb) * SS, (yb + 9) * SS], fill=col)
    for fr in frames[::max(1, len(frames) // 5)]:
        x, _ = tpx(fr, 0)
        text(x - 6, ty0 + th + 26, str(int(fr)), col=(110, 110, 110))

    out = img.resize((W, H), Image.LANCZOS)
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, cid + '.png')
    out.quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(path, optimize=True)   # palette PNG: ~4x smaller, visually identical
    return path


def main():
    cat = {e['id']: e for e in json.load(open(os.path.join(HERE, 'catalog.json')))['clips']}
    tls = json.load(open(os.path.join(HERE, 'timelines.json')))
    args = sys.argv[1:]
    missing = [r for r in RELEVANT if r not in cat]
    if missing:
        raise SystemExit('unknown clips in RELEVANT: ' + ' '.join(missing))
    if args:
        for cid in args:
            print(render(cid, cat, tls, os.path.join(HERE, 'sheets')))
        return
    rel = list(dict.fromkeys(RELEVANT))
    for cid in rel:
        render(cid, cat, tls, os.path.join(HERE, 'sheets'))
    rest = [cid for cid in sorted(cat) if cid not in rel]
    for cid in rest:
        render(cid, cat, tls, os.path.join(HERE, 'sheets_other'))
    print('sheets:', len(rel), 'sheets_other:', len(rest))


if __name__ == '__main__':
    main()
