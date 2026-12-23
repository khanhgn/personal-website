# /// script
# dependencies = ["numpy", "scipy", "pillow"]
# ///
"""Draws the height maps behind the embossed paper (src/components/EmbossedPaper.tsx).

    uv run scripts/paper-patterns.py

writes public/paper/damask.webp and public/paper/kiku.webp. White is high, black is flat, and
both tile. They are shown small, about 120 px a repeat, so a 512 px tile is plenty. The site
never runs this; it only needs the images.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

UP = np.array([0, -1.0])

class Relief:
    """A height field on a torus. Strokes are swept domes, merged with max, so every edge is rounded like pressed paper."""
    def __init__(s, w, h, ss=1.0):
        s.w, s.h, s.ss = int(w*ss), int(h*ss), ss
        s.a = np.zeros((s.h, s.w), np.float32)

    def new(s):
        r = Relief.__new__(Relief); r.w, r.h, r.ss = s.w, s.h, s.ss
        r.a = np.zeros_like(s.a); return r

    def ball(s, x, y, r, hgt):
        x, y, r = x*s.ss, y*s.ss, max(r*s.ss, .6)
        x0, x1, y0, y1 = int(np.floor(x-r)), int(np.ceil(x+r))+1, int(np.floor(y-r)), int(np.ceil(y+r))+1
        X = np.arange(x0, x1)-x; Y = np.arange(y0, y1)-y
        d = 1-(X[None]**2+Y[:, None]**2)/(r*r)
        v = hgt*np.sqrt(np.clip(d, 0, 1)).astype(np.float32)
        ix = np.arange(x0, x1) % s.w; iy = np.arange(y0, y1) % s.h
        g = np.ix_(iy, ix); s.a[g] = np.maximum(s.a[g], v)

    def stroke(s, p, r, hgt=None):
        p = np.asarray(p, float); r = np.broadcast_to(np.asarray(r, float), len(p))
        if hgt is None: hgt = .30+.70*np.clip(r/22, 0, 1)**.7
        hgt = np.broadcast_to(np.asarray(hgt, float), len(p))
        # resample so neighbouring domes overlap closely
        seg = np.hypot(*np.diff(p, axis=0).T); L = np.r_[0, seg.cumsum()]
        step = max(.8/s.ss, min(2.0, np.median(r)*.08))
        t = np.linspace(0, L[-1], max(2, int(L[-1]/step)))
        for x, y, q, z in zip(np.interp(t, L, p[:, 0]), np.interp(t, L, p[:, 1]), np.interp(t, L, r), np.interp(t, L, hgt)):
            if q > .3: s.ball(x, y, q, z)

    def carve(s, p, r, depth):
        t = s.new(); t.stroke(p, r, depth); s.a = np.maximum(s.a-t.a, 0)*(s.a > 0)

    def over(s, top, moat=5, base=.12):
        """Lay `top` over this relief with a pressed-down moat round it, so crossings read as over and under."""
        m = (top.a > 0).astype(np.float32)
        g = np.clip(gaussian_filter(m, moat*s.ss, mode='wrap')*2.6, 0, 1)
        s.a = np.maximum(s.a*(1-g), top.a+base*m)

def bez(*P, n=60):
    P = [np.array(q, float) for q in P]; t = np.linspace(0, 1, n)[:, None]
    while len(P) > 1: P = [a*(1-t)+b*t for a, b in zip(P[:-1], P[1:])]
    return P[0]

def curl(x, y, heading, length, ks, n=400):
    """Curve from a start, a heading (deg) and curvature knots along its length: how a pen draws a scroll."""
    s = np.linspace(0, 1, n); k = np.interp(s, np.linspace(0, 1, len(ks)), ks)
    k = gaussian_filter(k, n*.04, mode='nearest')
    th = np.radians(heading)+np.cumsum(k)/n
    return np.c_[x+np.cumsum(np.cos(th))*length/n, y+np.cumsum(np.sin(th))*length/n]

def at(p, t):
    i = int(np.clip(t, 0, 1)*(len(p)-2)); d = p[min(i+1, len(p)-1)]-p[max(i-1, 0)]
    return p[i], d/np.hypot(*d)
def rot(v, deg):
    c, s = np.cos(np.radians(deg)), np.sin(np.radians(deg)); return np.array([c*v[0]-s*v[1], s*v[0]+c*v[1]])

def drop(R, p0, d, L, w, bend=0, hgt=None, blunt=.62):
    """One rounded lobe or petal: narrow at the root, full near the end."""
    p = bez(p0, p0+d*L*.55, p0+d*L*.75+rot(d, 90)*bend*L*.5, p0+d*L*.9+rot(d, 90)*bend*L)
    t = np.linspace(0, 1, len(p)); r = w*np.sin(np.pi*np.clip(.06+.94*t, 0, 1)**(1/blunt*.62+.35))**.75
    r = w*(.18+.82*np.clip(t/blunt, 0, 1)**1.1)*np.sqrt(np.clip(1-np.clip((t-blunt)/(1-blunt+.22), 0, 1)**2, 0, 1))
    R.stroke(p, r, hgt); return p

def acanthus(R, spine, width, n=7, side=(1, -1), spread=62, taper=.55, hgt=1.0):
    """Leaf as overlapping lobes off a midrib, largest a third of the way up, each leaning towards the tip."""
    for k in range(n):
        t = .04+.84*k/(n-1); p, d = at(spine, t)
        L = width*np.sin(np.pi*(.22+.70*t)**1.05)**.9
        for q in side:
            drop(R, p, rot(d, q*(spread-22*t)), L, L*.215, bend=-q*.30, hgt=hgt*(.62+.30*(1-t)))
    p, d = at(spine, .9); drop(R, p, d, width*.62, width*.13, hgt=hgt*.8)
    t = np.linspace(0, 1, len(spine)); R.stroke(spine, width*.085*(1.15-t*.8), hgt*.92)
    R.carve(spine[3:-3], width*.028*(1.1-.8*t[3:-3]), .5*hgt)


# Damask: a pomegranate flower framed by acanthus scrolls, repeated on a half drop.

def hd(d): return np.degrees(np.arctan2(d[1], d[0]))
def damask(ss=1.0):
    W, H = 1000, 1440
    R = Relief(W, H, ss); cx, cy = W/2, H/2
    P = lambda x, y: np.array([cx+x, cy+y])
    def mirror(r): r.a = np.maximum(r.a, r.a[:, ::-1])
    def sprig(r, line, u, turn, L, ks, w, n=8, **k):
        p, d = at(line, u); acanthus(r, curl(p[0], p[1], hd(d)+turn, L, ks), w, n=n, **k)
    # 1. outer scroll: from the foot out round the flower, in at the shoulder, then rolls outward
    under = R.new(); fy = 40
    A = bez(P(0, 590), P(60, 440), P(335, 340), P(335, 60), n=120); B = bez(P(335, 60), P(335, -130), P(112, -150), P(112, -320), n=120)
    vol = curl(*B[-1], -90, 430, [2, 7, 13, 19, 25, 31])
    main = np.r_[A[:-1], B[:-1], vol]; L = np.r_[0, np.hypot(*np.diff(main, axis=0).T).cumsum()]
    u = np.linspace(0, L[-1], 700); main = np.c_[np.interp(u, L, main[:, 0]), np.interp(u, L, main[:, 1])]
    t = np.linspace(0, 1, len(main)); w = np.interp(t, [0, .12, .4, .7, 1], [9, 15, 16, 12, 5]); under.stroke(main, w); under.ball(*main[-1], 16, 1)
    sprig(under, main, .085, 40, 185, [-.6, -.2, 2.6], 66)
    sprig(under, main, .325, 22, 200, [-.4, 1.2, 4.6], 76)
    sprig(under, main, .53, 30, 150, [0, 1.6, 5.0], 60, n=7)
    mirror(under)
    # 2. inner scroll, turning back towards the stalk
    mid = R.new(); p, d = at(main, .10)
    inner = curl(p[0], p[1], hd(d)-6, 560, [-.5, -1.2, -4, -10, -19, -30])
    t = np.linspace(0, 1, len(inner)); mid.stroke(inner, np.interp(t, [0, .3, 1], [8, 11, 4.5])); mid.ball(*inner[-1], 14, 1)
    sprig(mid, inner, .30, 34, 120, [0, -1, -2.5], 44, n=7)
    mirror(mid)
    # 3. the flower: fruit in a cup under a crown of petals
    top = R.new()
    for i, a in enumerate([0, 18, 36, 55, 75]):
        drop(top, P(0, fy-50), rot(UP, a), 236-7*i-i*i*3.5, 26-1.1*i, bend=.10*(i > 0)+.03*i, hgt=.95-.06*i)
    mirror(top); body = R.new()
    body.stroke(np.array([P(0, fy+y) for y in (50, 15, -35, -80, -110)]), [36, 58, 62, 43, 15], [.9, 1.05, 1.1, 1.0, .8])
    cut = R.new()
    for i in range(-9, 10):
        for q in (1, -1): cut.stroke(np.array([P(i*26-150*q, fy-190), P(i*26+150*q, fy+190)]), 3, .30)
    body.a = np.where(body.a > 0, np.maximum(body.a-cut.a, .05), 0); top.over(body, 4)
    cup = R.new()
    for a, l, w, b in [(96, 126, 20, -.5), (66, 134, 20, -.5), (38, 128, 19, -.45)]:
        drop(cup, P(0, fy+92), rot(UP, a), l, w, bend=b, hgt=.95)
    mirror(cup); drop(cup, P(0, fy+100), UP, 104, 21, hgt=1.0); top.over(cup, 4)
    # 4. stalk with its leaves, foot palmette, finial
    foot = R.new(); stalk = np.linspace(P(0, 590), P(0, fy+100), 80)
    foot.stroke(stalk, np.linspace(12, 9, 80))
    sprig(foot, stalk, .30, 24, 165, [.3, 1.2, 3.6], 50, n=7)
    for i, a in enumerate([0, 24, 48, 74]):
        drop(foot, P(0, 598), rot(-UP, -a), 172-i*17, 21-1.4*i, bend=-.12*(i > 0)-.05*i, hgt=.9)
    mirror(foot); knot = R.new(); knot.stroke(np.array([P(-28, 590), P(28, 590)]), 15, .95); foot.over(knot, 3)
    fin = R.new()
    for i, a in enumerate([0, 27, 56]):
        drop(fin, P(0, -375), rot(UP, a), 150-i*22, 19-2*i, bend=.1*(i > 0)+.08*i, hgt=.85)
    mirror(fin)
    for k in range(4): fin.ball(*P(0, -362+k*28), 14-2.4*k, .85)
    m = under
    m.over(mid, 4); m.over(foot, 4); m.over(fin, 4); m.over(top, 5)
    return np.maximum(m.a, np.roll(m.a, (m.h//2, m.w//2), (0, 1)))


# Kiku: chrysanthemums on a half drop, joined by paired scrolls, with a plum blossom in each gap.

def bloom(R, x, y, rad, turn):
    c = np.array([x, y], float)
    tiers = [(1.0, 22, .30, .78), (.69, 18, .18, .92), (.41, 12, .08, 1.0)] if rad > 100 else [(1.0, 17, .28, .82), (.62, 12, .12, .97)]
    for j, (k, n, r0, h) in enumerate(tiers):
        t = R.new()
        for i in range(n):
            d = rot(UP, turn+360*(i+.5*(j % 2))/n); L = rad*(k-r0)
            drop(t, c+d*rad*r0, d, L*1.06, rad*k*np.pi/n*.93, hgt=h, blunt=.80)
        R.over(t, 2.2, base=.03*j) if j else setattr(R, 'a', np.maximum(R.a, t.a))
    b = R.new(); b.ball(x, y, rad*.10, 1.1)
    for i in range(9): b.ball(*(c+rot(UP, i*40)*rad*.145), rad*.043, .9)
    R.over(b, 2.0)

def kiku(ss=1.0):
    S = 640; R = Relief(S, S, ss); vines, flowers = R.new(), R.new()
    for x, y, hand in [(0, 0, 1), (S/2, S/2, -1)]:                       # neighbours turn opposite ways, so their scrolls meet
        c = np.array([x, y], float)
        for q in range(4):
            d = rot(UP, 90*q+hand*8)
            p = curl(*(c+d*96), hd(d), 360, np.array([-3, -1, 7, 15, 21, 27])*hand); t = np.linspace(0, 1, len(p))
            vines.stroke(p, 9*np.interp(t, [0, .2, .6, 1], [.8, 1, .85, .5])); vines.ball(*p[-1], 11, .9)
            root, e = at(p, .30); e = rot(e, -50*hand)
            for turn, l, w in [(0, 50, 11.5), (46, 33, 9.5), (-46, 33, 9.5)]: drop(vines, root, rot(e, turn), l, w, bend=-.12*hand, hgt=.75)
        bloom(flowers, x, y, 108, 0 if hand > 0 else 11)
    for x, y in [(S/2, 0), (0, S/2)]:
        c = np.array([x, y], float)
        for i in range(5): d = rot(UP, 72*i); drop(vines, c+d*9, d, 30, 14, hgt=.8, blunt=.7)
        vines.ball(x, y, 8, .95)
    R.a = vines.a; R.over(flowers, 5); return R.a


def bake(name, a):
    """Soften, halve and save: drawn at twice the size so the edges come out smooth."""
    a = gaussian_filter(a, 1.2, mode='wrap'); h, w = a.shape[0]//2, a.shape[1]//2
    a = a[:h*2, :w*2].reshape(h, 2, w, 2).mean((1, 3))
    out = Path(__file__).parent.parent/'public'/'paper'/f'{name}.webp'; out.parent.mkdir(exist_ok=True)
    Image.fromarray((a/a.max()*255).round().astype('uint8')).save(out, quality=94, method=6)
    print(f'{out.name}: {w} x {h}, {out.stat().st_size//1024} KB')

if __name__ == '__main__':
    bake('damask', damask(1.024))
    bake('kiku', kiku(1.6))
