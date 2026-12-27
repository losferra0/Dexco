# Renders the logo in 3D and writes every icon from it: a row of game covers, the last one makes the D.
# Run from app/ after `pip install bpy pillow numpy`:  python build/icon.py
import io, math, os, struct, tempfile
import bpy, numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw

APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RED = {'c1': '#cf1a12', 'c2': '#e62218', 'c3': '#ff2c1f'}
K = .5523  # Bezier handle length for a quarter circle


def bar(x, w, r):
    a, b, k = 212, 812, r * (1 - K)  # top, bottom
    e = x + w
    return [((x+r, a), (x+k, a), (x+r, a)), ((e-r, a), (e-r, a), (e-k, a)), ((e, a+r), (e, a+k), (e, a+r)), ((e, b-r), (e, b-r), (e, b-k)),
            ((e-r, b), (e-k, b), (e-r, b)), ((x+r, b), (x+r, b), (x+k, b)), ((x, b-r), (x, b-k), (x, b-r)), ((x, a+r), (x, a+r), (x, a+k))]


def bowl(x, right, r, hx, hy):
    a, b, k = 212, 812, r * (1 - K)
    return [((x+r, a), (x+k, a), (x+r+hx, a)), ((right, 512), (right, 512-hy), (right, 512+hy)), ((x+r, b), (x+r+hx, b), (x+k, b)),
            ((x, b-r), (x, b-k), (x, b-r)), ((x, a+r), (x, a+r), (x, a+k))]


BIG = dict(parts={'c1': bar(162, 66, 33), 'c2': bar(280, 110, 36), 'c3': bowl(442, 822, 36, 228, 186)},
           yaw=-24, pitch=14, depth=.55, bevel=.24, width=9.7, rough=.37, coat=.2, key=2500, rim=1000)
# 16 to 32 px: one bar instead of two, larger and flatter
SMALL = dict(parts={'c2': bar(212, 130, 36), 'c3': bowl(412, 832, 60, 250, 200)},
             yaw=-18, pitch=12, depth=.4, bevel=.2, width=8.3, rough=.5, coat=0, key=2900, rim=1300)


def linear(h):
    f = lambda c: c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return [f(int(h[i:i+2], 16) / 255) for i in (1, 3, 5)] + [1]


def light(at, size, energy):
    l = bpy.data.lights.new('light', 'AREA')
    l.energy, l.size, l.color = energy, size, (1, .8, .74)
    o = bpy.data.objects.new('light', l)
    o.location = at
    o.rotation_euler = (-Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(o)


def render(v, size, samples, shift=(0, 0), only=None):
    """The mark on a transparent ground. only: one part, still lit and shaded by the others."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    pivot = bpy.data.objects.new('pivot', None)
    pivot.rotation_mode = 'YXZ'  # yaw first: the bars stay upright
    pivot.rotation_euler = (math.radians(v['pitch']), math.radians(v['yaw']), 0)
    sc.collection.objects.link(pivot)
    for name, points in v['parts'].items():
        cu = bpy.data.curves.new(name, 'CURVE')
        cu.dimensions, cu.fill_mode, cu.resolution_u = '2D', 'BOTH', 48
        s = cu.splines.new('BEZIER')
        s.bezier_points.add(len(points) - 1)
        s.use_cyclic_u = True
        for bp, p in zip(s.bezier_points, points):
            bp.handle_left_type = bp.handle_right_type = 'FREE'
            bp.co, bp.handle_left, bp.handle_right = [((x - 512) / 100, (512 - y) / 100, 0) for x, y in p]
        cu.extrude, cu.bevel_depth, cu.bevel_resolution, cu.offset = v['depth'] - v['bevel'], v['bevel'], 10, -v['bevel']
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF'].inputs
        b['Base Color'].default_value = linear(RED[name])
        b['Roughness'].default_value, b['Coat Weight'].default_value, b['Coat Roughness'].default_value = v['rough'], v['coat'], .12
        cu.materials.append(m)
        o = bpy.data.objects.new(name, cu)
        o.parent, o.visible_camera = pivot, only in (None, name)
        sc.collection.objects.link(o)
    light((-4, 10, 9), 5, v['key'])
    light((10, 4, -2), 5, v['rim'])
    light((2, -9, 6), 6, 250)
    cam = bpy.data.cameras.new('camera')
    cam.lens, cam.shift_x, cam.shift_y = 110, -shift[0], shift[1]
    sc.camera = bpy.data.objects.new('camera', cam)
    sc.camera.location = (0, 0, v['width'] * cam.lens / cam.sensor_width)
    sc.collection.objects.link(sc.camera)
    sc.world = bpy.data.worlds.new('world')
    sc.world.use_nodes = True
    ground = sc.world.node_tree.nodes['Background'].inputs
    ground[0].default_value, ground[1].default_value = (1, .9, .88, 1), .05
    sc.render.engine, sc.cycles.samples, sc.cycles.use_denoising = 'CYCLES', samples, True
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.film_transparent, sc.view_settings.view_transform = True, 'Standard'
    sc.render.image_settings.file_format, sc.render.image_settings.color_mode = 'PNG', 'RGBA'
    sc.render.filepath = os.path.join(tempfile.mkdtemp(), 'mark.png')
    bpy.ops.render.render(write_still=True)
    return Image.open(sc.render.filepath).convert('RGBA')


def beside(im):
    """Area of ground left and right of the mark, in the rows it covers, and those rows."""
    a = np.asarray(im)[..., 3] / 255
    rows = np.where(a.max(1) > .5)[0]
    left, right = [(1 - np.maximum.accumulate(x, 1))[rows].sum() for x in (a, a[:, ::-1])]
    return left, right, rows


def centered(v):
    """Shift that leaves the same area of ground on the left and on the right, and the same margin above and below."""
    x = y = 0
    for _ in range(2):  # the second pass takes up the change of perspective
        im = render(v, 512, 4, (x, y))
        left, right, rows = beside(im)
        x += (right - left) / 2 / len(rows) / 512
        y += (511 - rows[-1] - rows[0]) / 2 / 512
    return x, y


def tile(mark, size, radius=.22):
    """The mark on the black tile, smoothly rounded."""
    big = Image.new('L', (size * 4, size * 4))
    ImageDraw.Draw(big).rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), size * 4 * radius, 255)
    im = Image.new('RGBA', (size, size), 'black')
    im.alpha_composite(mark.resize((size, size), Image.LANCZOS))
    im.putalpha(big.resize((size, size), Image.LANCZOS))
    return im


if __name__ == '__main__':
    shift, small_shift = centered(BIG), centered(SMALL)
    big, small = render(BIG, 1024, 160, shift), render(SMALL, 512, 160, small_shift)
    for name, im in (('big', big), ('small', small)):
        left, right, _ = beside(im)
        print(f'{name}: ground {left:.0f} left, {right:.0f} right')
        assert abs(left - right) < .01 * left
    tile(big, 1024).save(f'{APP}/build/icon.png')
    tile(big, 256).save(f'{APP}/src/icon.png')
    tile(small, 32).save(f'{APP}/src/tray.png')
    for name in BIG['parts']:  # the start-up animation moves them one by one
        render(BIG, 512, 96, shift, name).save(f'{APP}/src/renderer/logo/{name}.png', optimize=True)
    pngs = []
    for n in (16, 24, 32, 48, 64, 128, 256):
        f = io.BytesIO()
        tile(small if n <= 32 else big, n).save(f, 'PNG')
        pngs.append((n, f.getvalue()))
    head, at = struct.pack('<HHH', 0, 1, len(pngs)), 6 + 16 * len(pngs)
    for n, b in pngs:
        head += struct.pack('<BBBBHHII', n % 256, n % 256, 0, 0, 1, 32, len(b), at)
        at += len(b)
    with open(f'{APP}/build/icon.ico', 'wb') as f:
        f.write(head + b''.join(b for _, b in pngs))
