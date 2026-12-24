# Prepara o "Porsche 911 GT3 RS Weissach" (VTDAT23, CC BY 4.0) para o site:
# pivôs e animações de portas e capô, nomes que o código do site procura,
# carbono do pacote Weissach separado, placa removida.
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = args[0], args[1]
DEBUG = '--debug' in args

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
sc = bpy.context.scene
O = bpy.data.objects
bpy.context.view_layer.update()

def kill(o):
    for c in list(o.children_recursive): bpy.data.objects.remove(c)
    bpy.data.objects.remove(o)

# placa (com o nome do autor) e a luz dela
kill(O['Object_1113_153'])
kill(O['EXT_PLATE_LIGHT_23'])

# nomes legíveis para as malhas (Object_N -> nome do nó pai)
for o in list(O):
    if o.type == 'MESH' and o.name.startswith('Object_') and o.parent:
        o.name = o.parent.name + '_m'

# o mesmo material de lâmpada era usado em vários lugares
REN = {'CarPaint_flake': 'Pintura', 'RIM_chrome': 'Roda', 'ext_Wheel_brake_caliper': 'Pinca', 'EXT_disc': 'Disco',
       'Headlight_led': 'LED_Branco', 'Tailght_EMISSIVE': 'Lanterna', 'EXT_WINDOW': 'Vidro', 'INT_WINDOW': 'Vidro_Interno',
       'EXT_GLASS': 'Vidro_Lente', 'EXT_GLASS_RED': 'Lente_Vermelha', 'INT_GLASS': 'Vidro_Painel'}
for m in bpy.data.materials:
    if m.name in REN: m.name = REN[m.name]
# pintura sem o mapa de flocos (4096 px de ruído que na tela vira chuvisco)
pint = bpy.data.materials['Pintura']
for l in list(pint.node_tree.links):
    if l.to_socket.name == 'Normal' and l.to_node.type == 'BSDF_PRINCIPLED':
        pint.node_tree.links.remove(l)
for n in list(pint.node_tree.nodes):
    if n.type in ('TEX_IMAGE', 'NORMAL_MAP', 'MAPPING', 'TEX_COORD', 'UVMAP'): pint.node_tree.nodes.remove(n)
# faróis: nomes que o site usa para o brilho e o halo
for nome in ['EXT_HL_LB_11_m', 'EXT_HL_DRL_2_19_m', 'EXT_HL_DRL_25_m']:
    O[nome].name = nome.replace('EXT_', 'hdl_emissive_')

# ---------------------------------------------------------------- ilhas
def ilhas(o):
    """lista de (faces, pontos no mundo) por pedaço solto da malha"""
    me = o.data; mw = o.matrix_world
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    comp = [-1] * len(bm.verts); k = 0
    for v0 in bm.verts:
        if comp[v0.index] >= 0: continue
        pilha = [v0]; comp[v0.index] = k
        while pilha:
            v = pilha.pop()
            for e in v.link_edges:
                w = e.other_vert(v)
                if comp[w.index] < 0: comp[w.index] = k; pilha.append(w)
        k += 1
    res = [{'faces': [], 'pts': []} for _ in range(k)]
    for v in bm.verts: res[comp[v.index]]['pts'].append(mw @ v.co)
    for f in bm.faces: res[comp[f.verts[0].index]]['faces'].append(f.index)
    centros = {f.index: mw @ f.calc_center_median() for f in bm.faces}
    bm.free()
    return [r for r in res if r['faces']], centros

def separar(o, faces, nome):
    faces = set(faces)
    novo = o.copy(); novo.data = o.data.copy(); novo.name = nome
    for c in o.users_collection: c.objects.link(novo)
    for obj, manter in ((novo, True), (o, False)):
        bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table()
        fora = [f for f in bm.faces if (f.index in faces) != manter]
        bmesh.ops.delete(bm, geom=fora, context='FACES')
        bm.to_mesh(obj.data); bm.free()
    return novo

malhas = lambda: [o for o in O if o.type == 'MESH']

# --------------------------------------------- carbono do pacote Weissach
# teto, capô e capas dos retrovisores: material próprio, para o "Monte o seu"
# poder trocar por pintura
cw = bpy.data.materials['Carbonblack_coat'].copy(); cw.name = 'Carbono_Weissach'
def eh_teto(mn, mx): return abs((mn.x + mx.x) / 2) < 0.6 and mn.y > -0.35 and mx.y < 0.95 and mn.z > 1.1
def eh_capa(mn, mx): return min(abs(mn.x), abs(mx.x)) > 0.8 and mn.y > -0.5 and mx.y < -0.2 and mn.z > 0.8
def eh_capo(mn, mx): return mx.y < -0.7 and mn.z > 0.5 and mn.x < -0.5 and mx.x > 0.5 and (mx.y - mn.y) > 1.0
car = O['EXT_CARBON_0_9_m']
isl, _ = ilhas(car)
pegar = {'Teto': [], 'Capo': [], 'Capa_E': [], 'Capa_D': []}
for r in isl:
    mn = Vector(map(min, *r['pts'])); mx = Vector(map(max, *r['pts']))
    if eh_teto(mn, mx): pegar['Teto'] += r['faces']
    elif eh_capa(mn, mx): pegar['Capa_E' if mn.x > 0 else 'Capa_D'] += r['faces']
    elif eh_capo(mn, mx): pegar['Capo'] += r['faces']
print('carbono', {k: len(v) for k, v in pegar.items()})
# separa um de cada vez (os índices mudam a cada corte)
for k in ['Teto', 'Capo', 'Capa_E', 'Capa_D']:
    isl, _ = ilhas(car)
    fs = []
    for r in isl:
        mn = Vector(map(min, *r['pts'])); mx = Vector(map(max, *r['pts']))
        ok = {'Teto': eh_teto(mn, mx), 'Capo': eh_capo(mn, mx), 'Capa_E': eh_capa(mn, mx) and mn.x > 0, 'Capa_D': eh_capa(mn, mx) and mx.x < 0}[k]
        if ok: fs += r['faces']
    if fs:
        n = separar(car, fs, 'Carbono_' + k)
        n.data.materials.clear(); n.data.materials.append(cw)

# ----------------------------------------------------------------- raiz e pivôs
raiz = bpy.data.objects.new('GT3RS', None); sc.collection.objects.link(raiz)
sk = O['Sketchfab_model']; sk.parent = raiz
marca = bpy.data.objects.new('Modelo_Weissach', None); sc.collection.objects.link(marca); marca.parent = raiz
bpy.context.view_layer.update()
def pivo(nome, loc):
    e = bpy.data.objects.new(nome, None); sc.collection.objects.link(e); e.parent = raiz; e.location = loc
    bpy.context.view_layer.update(); return e
def prender(o, p):
    mw = o.matrix_world.copy(); o.parent = p; o.matrix_parent_inverse = p.matrix_world.inverted(); o.matrix_world = mw
P = {'E': pivo('Pivo_Porta_Esquerda', (0.85, -0.725, 0.5)), 'D': pivo('Pivo_Porta_Direita', (-0.85, -0.725, 0.5)),
     'Capo': pivo('Pivo_Capo', (0.0, -0.865, 0.845))}

# ----------------------------------------------------------------- portas
def na_porta(c): return abs(c.x) > 0.6 and -0.76 < c.y < 0.6 and 0.15 < c.z < 1.2

# O grafismo GT3 RS passa da porta para o paralama traseiro, e a borda de trás
# da porta é curva (mais para a frente embaixo). Um corte reto (y < 0,56)
# deixava um pedaço do paralama preso na porta, que sobrava no ar com a porta
# aberta (Edinardo, 17/12). Agora o decalque é cortado ao longo da borda da
# porta e cada pedaço fica com a lataria mais perto: porta ou carro.
pele_porta = O['ext_Body_doors_29_m']
def bvh_de(objs):
    vs, fs = [], []
    for o in objs:
        mw = o.matrix_world; base = len(vs)
        vs += [mw @ v.co for v in o.data.vertices]
        fs += [[base + i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(vs, fs)
PELE_PORTA = bvh_de([pele_porta])
PELE_CORPO = bvh_de([o for o in malhas() if o is not pele_porta and any(m and m.name == 'Pintura' for m in o.data.materials)])
def sobre_a_porta(c): return PELE_PORTA.find_nearest(c)[3] <= PELE_CORPO.find_nearest(c)[3] + 0.0005
def borda_de_tras():
    # pontos (y, z) da borda de trás da porta na altura do grafismo
    bm = bmesh.new(); bm.from_mesh(pele_porta.data); mw = pele_porta.matrix_world; pts = set()
    for e in bm.edges:
        if len(e.link_faces) != 1: continue
        for v in e.verts:
            p = mw @ v.co
            if p.x > 0.78 and 0.15 < p.z < 0.5 and p.y > 0.1: pts.add((round(p.y, 4), round(p.z, 4)))
    bm.free()
    return sorted(pts, key=lambda p: p[1])
def cortar_na_borda(o, linha):
    # cada trecho da borda vira um plano que contém o eixo x (vale para os dois lados)
    mw = o.matrix_world; inv = mw.inverted(); m3t = mw.to_3x3().transposed()
    bm = bmesh.new(); bm.from_mesh(o.data)
    for (y0, z0), (y1, z1) in zip(linha, linha[1:]):
        n = Vector((0, y1 - y0, z1 - z0)).normalized().cross(Vector((1, 0, 0)))
        co = Vector((0, (y0 + y1) / 2, (z0 + z1) / 2))
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                               plane_co=inv @ co, plane_no=(m3t @ n).normalized())
    bm.to_mesh(o.data); bm.free()
BORDA = borda_de_tras()
for o in malhas():
    if o.name.startswith('EXT_DECAL_SIDE'): cortar_na_borda(o, BORDA)
NAO = ('WHEEL', 'Tyre', 'RIM', 'DISC', 'disc', 'CALIPER', 'Plane.')
cont = {'E': 0, 'D': 0}
for o in malhas():
    if any(s in o.name for s in NAO) or o.name.startswith('Carbono_Capo') or o.name.startswith('Carbono_Teto'): continue
    isl, centros = ilhas(o)
    lado_faces = {'E': [], 'D': []}
    decalque = o.name.startswith('EXT_DECAL_SIDE')
    for r in isl:
        pts = r['pts']; n = sum(1 for p in pts if na_porta(p)); f = n / len(pts)
        c = sum(pts, Vector()) / len(pts)
        if decalque and f > 0.2:
            # o grafismo GT3 RS passa da porta para o paralama: corta face a face
            for i in r['faces']:
                cc = centros[i]
                if na_porta(cc) and sobre_a_porta(cc): lado_faces['E' if cc.x > 0 else 'D'].append(i)
            continue
        if f < 0.9: continue
        if abs(c.x) < 0.645 and c.y < -0.35 and c.z > 0.65: continue  # pontas do painel
        lado_faces['E' if c.x > 0 else 'D'] += r['faces']
    total = len(o.data.polygons)
    for lado in ('E', 'D'):
        fs = lado_faces[lado]
        if not fs: continue
        if len(fs) == total and not lado_faces['D' if lado == 'E' else 'E']:
            prender(o, P[lado]); cont[lado] += 1; break
        n = separar(o, fs, o.name + '_porta' + lado)
        prender(n, P[lado]); cont[lado] += 1
        # o resto continua em o; os índices mudaram, refaz o outro lado
        if lado == 'E' and lado_faces['D']:
            isl2, cent2 = ilhas(o)
            fsD = []
            for r in isl2:
                pts = r['pts']; c = sum(pts, Vector()) / len(pts)
                if decalque:
                    fsD += [i for i in r['faces'] if na_porta(cent2[i]) and sobre_a_porta(cent2[i]) and cent2[i].x < 0]
                    continue
                f = sum(1 for p in pts if na_porta(p)) / len(pts)
                if f >= 0.9 and c.x < 0 and not (abs(c.x) < 0.645 and c.y < -0.35 and c.z > 0.65): fsD += r['faces']
            if fsD:
                if len(fsD) == len(o.data.polygons): prender(o, P['D'])
                else: prender(separar(o, fsD, o.name + '_portaD'), P['D'])
                cont['D'] += 1
            break
print('portas', cont)

# ----------------------------------------------------------------- capô
pele = [O['ext_Body_hood_1_m']] + ([O['Carbono_Capo']] if 'Carbono_Capo' in O else [])
def bvh_de(objs):
    vs = []; fs = []
    for o in objs:
        me = o.data; mw = o.matrix_world; b = len(vs)
        vs += [mw @ v.co for v in me.vertices]
        fs += [[b + i for i in p.vertices] for p in me.polygons]
    return BVHTree.FromPolygons(vs, fs)
arvore = bvh_de(pele)
for o in pele: prender(o, P['Capo'])
# vai junto com o capô só o que encosta na pele dele (menos de 5 cm) e, na
# ponta, o brasão do nariz, que fica preso no capô de carbono. Os dutos das
# saídas de ar ficam no carro (pedido do Edinardo: "não quero que suba tudo").
def no_capo(p): return abs(p.x) < 0.62 and -2.25 < p.y < -0.84 and p.z > 0.5
ncap = 0
for o in malhas():
    if o in pele or o.parent and o.parent.name.startswith('Pivo'): continue
    if any(s in o.name for s in NAO): continue
    isl, _ = ilhas(o)
    fs = []
    for r in isl:
        if not all(no_capo(p) for p in r['pts']): continue
        ds = [arvore.find_nearest(p)[3] for p in r['pts']]
        mx = Vector(map(max, *r['pts'])) if len(r['pts']) > 1 else r['pts'][0]
        no_nariz = mx.y < -2.0
        if (max(ds) < 0.05 and not no_nariz) or (no_nariz and max(ds) < 0.01): fs += r['faces']
    if not fs: continue
    if len(fs) == len(o.data.polygons): prender(o, P['Capo'])
    else: prender(separar(o, fs, o.name + '_capo'), P['Capo'])
    ncap += 1
print('capo pecas', ncap)

# a tampa do porta-malas é feita mais abaixo (depois das funções de textura)

# parede no vão das portas: o modelo não tem a parede entre o painel e a coluna
# da porta, e com a porta aberta via-se o para-lama por dentro e o pneu (o
# Edinardo pediu para preencher). São duas faces escuras paradas no carro:
# uma sai da dobradiça a 70° (a porta abre 66°, então nunca encosta nela) e a
# outra fecha até o lado do painel, como o fundo do vão do pé.
def bvh_regiao(cmin, cmax):
    objs = []
    for o in malhas():
        if o.name.startswith(('Tampa_', 'Parede_')): continue
        p = o.parent
        while p and not p.name.startswith('Pivo_Porta'): p = p.parent
        if p: continue
        if any(m and 'Vidro' in m.name for m in o.data.materials): continue
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        mn = Vector(map(min, *bb)); mx = Vector(map(max, *bb))
        if all(mn[i] <= cmax[i] and mx[i] >= cmin[i] for i in range(3)): objs.append(o)
    return bvh_de(objs)
def parede_porta(lado, z0=0.08, z1=0.82, ang=70, comp=0.30, ate=0.40):
    arv = bvh_regiao(Vector((min(lado * 0.35, lado * 0.95), -1.12, 0.0)), Vector((max(lado * 0.35, lado * 0.95), -0.65, 1.3)))
    a = math.radians(ang)
    p0 = Vector((lado * 0.858, -0.735))
    p1 = p0 + comp * Vector((-lado * math.cos(a), -math.sin(a)))
    p2 = Vector((lado * ate, p1.y))
    bm = bmesh.new()
    def coluna(q):
        # topo logo abaixo da primeira superfície por cima (para-lama, painel),
        # para a parede nunca furar a lataria; base no assoalho ou na soleira
        cima = arv.ray_cast(Vector((q.x, q.y, 0.3)), Vector((0, 0, 1)))
        baixo = arv.ray_cast(Vector((q.x, q.y, 0.3)), Vector((0, 0, -1)))
        zt = min(z1, cima[0].z - 0.03) if cima[0] is not None else z1
        zb = max(z0, baixo[0].z) if baixo[0] is not None else z0
        return bm.verts.new((q.x, q.y, zb)), bm.verts.new((q.x, q.y, max(zt, zb + 0.05)))
    def faixa(q0, q1, n=14):
        col = [coluna(q0.lerp(q1, i / n)) for i in range(n + 1)]
        for (a0, a1), (b0, b1) in zip(col, col[1:]): bm.faces.new([a0, b0, b1, a1])
    faixa(p0, p1); na = len(bm.faces); faixa(p1, p2)
    for f in list(bm.faces)[:na]: f.material_index = 1  # batente: cor do carro
    bm.normal_update()
    nome = 'Parede_Porta_' + ('E' if lado > 0 else 'D')
    me = bpy.data.meshes.new(nome); bm.to_mesh(me); bm.free()
    m = bpy.data.materials.get('Plastico_Vao')
    if not m:
        # mesmo jeito do plástico liso do acabamento interno (preto com brilho)
        m = bpy.data.materials.new('Plastico_Vao'); m.use_nodes = True; m.use_backface_culling = False
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (0, 0, 0, 1); b.inputs['Roughness'].default_value = 0.37
    me.materials.append(m); me.materials.append(bpy.data.materials['Pintura'])
    ob = bpy.data.objects.new(nome, me); sc.collection.objects.link(ob); ob.parent = raiz
    zs = [v.co.z for v in me.vertices]; print(nome, 'z', round(min(zs), 3), round(max(zs), 3))
for lado in (1, -1): parede_porta(lado)

# soleira: o modelo também não tem o topo da soleira; com a porta aberta via-se
# o fundo do carro num canal entre o carpete e a lateral. A soleira fecha esse
# canal, da frente do vão do pé até o fim da porta. Desde 17/12 ela segue a
# foto da soleira de um GT3 RS que o Edinardo mandou. De fora para dentro:
# degrau na cor do carro, moldura de plástico preto com a placa de carbono
# "GT3 RS" (letras tiradas do próprio decalque do modelo), uma fenda perto do
# banco e a borda de dentro, que sobe com PORSCHE em tom sobre tom e desce até
# o carpete.
import numpy as np

def srgb(l): return 1.055 * l ** (1 / 2.4) - 0.055 if l > 0.0031308 else 12.92 * l
def imagem(nome, rgb):
    # rgb: altura x largura x 3, de cima para baixo, em sRGB de 0 a 1
    H, W = rgb.shape[:2]
    img = bpy.data.images.new(nome, W, H, alpha=False)
    rgba = np.ones((H, W, 4), np.float32); rgba[..., :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(rgba[::-1].ravel()); img.pack()
    return img
def alfa(nome, y0, y1, x0, x1):
    im = bpy.data.images[nome]; W, H = im.size
    a = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(a)
    return a.reshape(H, W, 4)[::-1][y0:y1, x0:x1, 3].copy()
def reamostrar(m, h, w):
    H, W = m.shape
    ys = np.clip((np.arange(h) + 0.5) * H / h - 0.5, 0, H - 1); xs = np.clip((np.arange(w) + 0.5) * W / w - 0.5, 0, W - 1)
    y0 = np.floor(ys).astype(int); x0 = np.floor(xs).astype(int)
    y1 = np.minimum(y0 + 1, H - 1); x1 = np.minimum(x0 + 1, W - 1)
    fy = (ys - y0)[:, None]; fx = (xs - x0)[None, :]
    return (m[y0][:, x0] * (1 - fx) + m[y0][:, x1] * fx) * (1 - fy) + (m[y1][:, x0] * (1 - fx) + m[y1][:, x1] * fx) * fy
def encolher(m, r):
    pad = np.pad(m, r); out = m.copy(); H, W = m.shape
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= r * r: out = np.minimum(out, pad[r + dy:r + dy + H, r + dx:r + dx + W])
    return out

def crescer(m, r):
    pad = np.pad(m, r); out = m.copy(); H, W = m.shape
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= r * r: out = np.maximum(out, pad[r + dy:r + dy + H, r + dx:r + dx + W])
    return out

PLASTICO = (0.015, 0.0155, 0.0165)
def textura_placa(W=2048, H=264, passo=10):
    # sarja 2x2 de carbono, cinza neutro; borda escura de bisel
    yy, xx = np.mgrid[0:H, 0:W]
    deitado = ((xx // passo + yy // passo) % 4) < 2
    fx = (xx % passo + 0.5) / passo; fy = (yy % passo + 0.5) / passo
    brilho = np.where(deitado, np.sin(np.pi * fy), np.sin(np.pi * fx))
    v = np.where(deitado, 0.14 + 0.08 * brilho, 0.09 + 0.05 * brilho)
    v = v + (np.random.default_rng(7).random((H, W)) - 0.5) * 0.025
    borda = np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(yy, H - 1 - yy))
    v = np.where(borda < 4, v * 0.5, v); v = np.where((borda >= 5) & (borda < 6), v + 0.05, v)
    rgb = np.stack([v, v, v * 1.04], -1)
    # GT3 RS: o "GT3" do decalque é cheio e vira contorno; o "RS" já é contorno
    m = alfa('Image_13', 210, 315, 50, 975)
    # as letras cheias sobrevivem a uma erosão que apaga os traços finos do "RS"
    cheio = np.minimum(m, crescer((encolher(m, 4) > 0.5).astype(np.float32), 5))
    letras = np.clip(np.maximum(cheio - encolher(cheio, 5), m - cheio), 0, 1)
    lin = np.where(letras.max(1) > 0.1)[0]; cols = np.where(letras.max(0) > 0.1)[0]
    letras = letras[lin[0]:lin[-1] + 1, cols[0]:cols[-1] + 1]
    lh = int(H * 0.5); lw = int(lh * letras.shape[1] / letras.shape[0])
    a = reamostrar(letras, lh, lw)[..., None]
    y0, x0 = (H - lh) // 2, (W - lw) // 2
    rgb[y0:y0 + lh, x0:x0 + lw] = rgb[y0:y0 + lh, x0:x0 + lw] * (1 - a) + 0.85 * a
    return imagem('Placa_Soleira', rgb)
def textura_letreiro(W=1024, H=96):
    fundo = np.array([srgb(c) for c in PLASTICO], np.float32)
    rgb = np.ones((H, W, 3), np.float32) * fundo
    m = alfa('Image_12', 412, 458, 6, 496)
    lin = np.where(m.max(1) > 0.1)[0]; cols = np.where(m.max(0) > 0.1)[0]
    m = m[lin[0]:lin[-1] + 1, cols[0]:cols[-1] + 1]
    lh = int(H * 0.6); lw = min(int(lh * m.shape[1] / m.shape[0]), W - 40)
    a = reamostrar(m, lh, lw)[..., None]
    y0, x0 = (H - lh) // 2, (W - lw) // 2
    rgb[y0:y0 + lh, x0:x0 + lw] = rgb[y0:y0 + lh, x0:x0 + lw] * (1 - a) + srgb(0.10) * a
    return imagem('Letreiro_Soleira', rgb)

def material(nome, cor, rugosidade, img=None, brilho=0.5):
    # brilho: o "Specular IOR Level" (0,5 é o normal); menos brilho para o
    # plástico e a placa não ficarem cinza com a luz da cabine e da garagem
    m = bpy.data.materials.new(nome); m.use_nodes = True; m.use_backface_culling = False
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*cor, 1); b.inputs['Roughness'].default_value = rugosidade
    b.inputs['Specular IOR Level'].default_value = brilho
    if img:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    return m
MATS_SOLEIRA = [bpy.data.materials['Pintura'], material('Plastico_Soleira', PLASTICO, 0.7, brilho=0.25),
                material('Placa_Soleira', (1, 1, 1), 0.55, textura_placa(), brilho=0.25),
                material('Letreiro_Soleira', (1, 1, 1), 0.7, textura_letreiro(), brilho=0.25),
                material('Fenda_Soleira', (0.004, 0.004, 0.0045), 0.4)]

# perfil (x, z) de fora para dentro, e o material de cada trecho
PERFIL = [(0.835, 0.197), (0.830, 0.2005), (0.790, 0.2015), (0.786, 0.2003), (0.784, 0.2065),
          (0.645, 0.2065), (0.633, 0.2215), (0.618, 0.2255), (0.606, 0.2150), (0.600, 0.165)]
MAT_PERFIL = [0, 0, 0, 1, 1, 1, 1, 1, 1]
PLACA = dict(x0=0.668, x1=0.765, y0=-0.66, y1=0.10, z=0.2072, raio=0.008)
FENDA = dict(x0=0.650, x1=0.660, y0=-0.06, y1=0.02, z=0.2071, raio=0.004)
LETREIRO_Y = -0.42
def soleira(lado, y0=-1.017, y1=0.62, n=40):
    sx = 1 if lado > 0 else -1
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
    def face(vs, mat, uvs=None):
        if sx > 0: vs, uvs = vs[::-1], (uvs[::-1] if uvs else None)
        f = bm.faces.new(vs); f.material_index = mat
        if uvs:
            for l, c in zip(f.loops, uvs): l[uv].uv = c
        return f
    ys = [y0 + (y1 - y0) * j / n for j in range(n + 1)]
    grade = [[bm.verts.new((sx * x, y, z)) for (x, z) in PERFIL] for y in ys]
    for j in range(n):
        for k in range(len(PERFIL) - 1):
            # ordem de cima para baixo (normal para cima no lado de -x; o face() inverte no outro lado)
            face([grade[j][k], grade[j][k + 1], grade[j + 1][k + 1], grade[j + 1][k]], MAT_PERFIL[k])
    def arredondado(d, mat, uvf):
        pts = []
        for cx, cy, a0 in ((d['x1'] - d['raio'], d['y0'] + d['raio'], -90), (d['x1'] - d['raio'], d['y1'] - d['raio'], 0),
                           (d['x0'] + d['raio'], d['y1'] - d['raio'], 90), (d['x0'] + d['raio'], d['y0'] + d['raio'], 180)):
            for i in range(5):
                a = math.radians(a0 + 22.5 * i); pts.append((cx + d['raio'] * math.cos(a), cy + d['raio'] * math.sin(a)))
        vs = [bm.verts.new((sx * x, y, d['z'])) for x, y in pts]
        # pts está em sentido anti-horário visto de cima no lado +x: normal para cima
        f = bm.faces.new(vs if sx > 0 else vs[::-1]); f.material_index = mat
        for l in f.loops:
            l[uv].uv = uvf(abs(l.vert.co.x), l.vert.co.y)
    comp = PLACA['y1'] - PLACA['y0']; larg = PLACA['x1'] - PLACA['x0']
    # leitura de quem está do lado de fora: da frente para trás do lado +x, de trás para a frente do outro
    arredondado(PLACA, 2, lambda x, y: (((y - PLACA['y0']) if sx > 0 else (PLACA['y1'] - y)) / comp, (PLACA['x1'] - x) / larg))
    arredondado(FENDA, 4, lambda x, y: (0, 0))
    # PORSCHE na rampa da borda de dentro, 0,4 mm acima dela
    (xa, za), (xb, zb) = PERFIL[5], PERFIL[6]
    d = Vector((xb - xa, zb - za)); h = d.length; nrm = Vector((-d.y, d.x)).normalized()
    if nrm.y < 0: nrm = -nrm
    L = h * 1024 / 96
    A = (xa + nrm.x * 0.0004, za + nrm.y * 0.0004); B = (xb + nrm.x * 0.0004, zb + nrm.y * 0.0004)
    ya, yb = LETREIRO_Y - L / 2, LETREIRO_Y + L / 2
    q = [bm.verts.new((sx * A[0], ya, A[1])), bm.verts.new((sx * A[0], yb, A[1])),
         bm.verts.new((sx * B[0], yb, B[1])), bm.verts.new((sx * B[0], ya, B[1]))]
    us = [0, 1, 1, 0] if sx > 0 else [1, 0, 0, 1]
    # q na ordem dada tem a normal para fora no lado +x; face() vira o lado +x, então vai ao contrário
    face(q[::-1], 3, [(us[3], 1), (us[2], 1), (us[1], 0), (us[0], 0)])
    bm.normal_update()
    nome = 'Soleira_' + ('E' if lado > 0 else 'D')
    me = bpy.data.meshes.new(nome); bm.to_mesh(me); bm.free()
    for m in MATS_SOLEIRA: me.materials.append(m)
    ob = bpy.data.objects.new(nome, me); sc.collection.objects.link(ob); ob.parent = raiz
for lado in (1, -1): soleira(lado)

# ------------------------------------------------- tampa do porta-malas
# No primeiro modelo, com o capô aberto, aparecia uma tampa escura no lugar do
# vão, e o Edinardo pediu para ficar assim (16/12). Em 24/12 ele mandou a foto
# do porta-malas de um GT3 RS e marcou as partes que queria: a faixa de cima
# (borda junto ao para-brisa, grade de lâminas e as duas peças salientes nos
# cantos), os dois rebaixos nos cantos da frente (com os furinhos) e a trava
# com a ponta vermelha no recorte em cruz. A tampa ficou cinza fosca como na
# foto, para o relevo aparecer. As duas aberturas do meio (o topo dos dutos)
# não mudaram, porque ele não as marcou.
# A tampa segue a forma do capô fechado (raios de cima para baixo na pele
# dele), numa profundidade que muda por região (prof_tampa), e fica parada no
# carro. Medidas tiradas da foto, em metros.
CINZA_TAMPA = (0.075, 0.077, 0.078)

def ss(a, b, v):
    t = min(max((v - a) / (b - a), 0.0), 1.0); return t * t * (3 - 2 * t)
def meia_largura(y): return 0.68 - 0.233 * (-0.9 - y)   # metade da largura do vão
def altura_capo(x, y):
    h = arvore.ray_cast(Vector((x, y, 2.0)), Vector((0, 0, -1)))
    return h[0].z if h[0] is not None else None
def lobo(x, y, cx, cy, hx, hy, borda=0.18):
    # 1 no meio, 0 fora; o topo é levemente abaulado
    r = (abs((x - cx) / hx) ** 4 + abs((y - cy) / hy) ** 4) ** 0.25
    return ss(1.0, 1.0 - borda, r) * (1 - 0.25 * min(r, 1) ** 2)
REBAIXO = dict(xi=0.335, folga=0.03, y0=-2.125, y1=-1.95, fundo=0.022)
def prof_tampa(x, y):
    # profundidade abaixo da pele do capô fechado
    ax = abs(x); w = meia_largura(y)
    # frente e meio: o painel do meio fica 1,2 cm acima da frente; a borda de
    # baixo dele é um arco, mais baixo no centro, e passa à frente dos dutos
    yb = -1.935 - 0.045 * (1 - min(ax / w, 1) ** 2)
    painel = ss(yb, yb + 0.018, y) * ss(w - 0.025, w - 0.045, ax)
    d1 = 0.052 - 0.012 * painel
    # rebaixos dos cantos da frente, mais estreitos embaixo (seguem a lateral)
    xo = w - REBAIXO['folga']
    k = (ss(0, 0.007, ax - REBAIXO['xi']) * ss(0, 0.018, xo - ax) *
         ss(0, 0.007, REBAIXO['y1'] - y) * ss(0, 0.007, y - REBAIXO['y0']))
    d1 += REBAIXO['fundo'] * k
    # faixa de cima: canal da grade (1,8 cm abaixo do painel) e, junto ao
    # para-brisa, a borda arredondada (2 cm acima do canal)
    borda = 0.038 + 0.006 * ((y + 0.98) / 0.08) ** 2
    b = ss(-1.075, -1.055, y)
    d2 = 0.058 * (1 - b) + borda * b
    c = ss(-1.20, -1.18, y)
    d = d1 * (1 - c) + d2 * c
    # peças salientes nos cantos de trás, com a ponta que desce até o canal
    sal = max(lobo(ax, y, 0.545, -1.03, 0.10, 0.12) * (0.85 + 0.15 * ss(-1.14, -0.95, y)),
              0.6 * lobo(ax, y, 0.465, -1.13, 0.035, 0.05, 0.3))
    return d - (d - 0.006) * sal
def sup_tampa(x, y):
    h = altura_capo(x, y)
    return None if h is None else h - prof_tampa(x, y)

def caixa_sdf(x, y, cx, cy, hx, hy, r):
    qx = np.abs(x - cx) - (hx - r); qy = np.abs(y - cy) - (hy - r)
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r
FECHADURA = dict(cx=0.0, cy=-2.075, larg=0.075, alt=0.10)
def textura_fechadura(W=192, H=256):
    # recorte em cruz da trava: haste comprida com a travessa mais para trás;
    # borda chanfrada clara e o fundo escuro. Fora do recorte, a cor da tampa.
    px = FECHADURA['larg'] / W
    yy, xx = np.mgrid[0:H, 0:W]
    x = (xx + 0.5) * px - FECHADURA['larg'] / 2; y = FECHADURA['alt'] / 2 - (yy + 0.5) * px
    d = np.minimum(caixa_sdf(x, y, 0, 0, 0.010, 0.044, 0.009), caixa_sdf(x, y, 0, 0.012, 0.028, 0.011, 0.008))
    base = np.array([srgb(c) for c in CINZA_TAMPA], np.float32)
    def faixa(a, b): return np.clip((d - a) / (b - a), 0, 1)
    dentro = 1 - faixa(-px, px)                                   # 1 dentro do recorte
    chanfro = faixa(0.0, 0.0012) * (1 - faixa(0.003, 0.0042))    # borda clara
    sombra = (1 - faixa(-0.0035, 0.0)) * (1 - dentro * 0)         # escurece perto da borda por dentro
    fundo = 0.035 + 0.02 * np.clip(-y / 0.044, -1, 1) * 0.5
    rgb = np.ones((H, W, 3), np.float32) * base
    rgb = rgb * (1 + 0.55 * chanfro)[..., None]
    rgb = rgb * (1 - dentro)[..., None] + (fundo * (1 - 0.4 * sombra))[..., None] * dentro[..., None]
    return imagem('Fechadura_Tampa', rgb)

def tampa_porta_malas(passo=0.008):
    tampa_m = material('Tampa_Porta_Malas', CINZA_TAMPA, 0.82, brilho=0.3)
    nt = tampa_m.node_tree; bsdf = nt.nodes['Principled BSDF']
    ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Sombra'
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1.0; mix.inputs[7].default_value = (*CINZA_TAMPA, 1)
    nt.links.new(ca.outputs['Color'], mix.inputs[6]); nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    mats = [tampa_m,
            material('Detalhe_Escuro_Tampa', (0.008, 0.008, 0.009), 0.6),
            material('Fechadura_Tampa', (1, 1, 1), 0.82, textura_fechadura(), brilho=0.3),
            material('Trava_Capo', (0.012, 0.012, 0.013), 0.32),
            material('Trava_Capo_Vermelha', (0.62, 0.035, 0.03), 0.45)]
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
    # superfície da tampa
    nx = round(1.52 / passo); ny = round((2.22 - 0.9) / passo)
    xs = [-0.76 + i * passo for i in range(nx + 1)]
    ys = [-2.22 + j * passo for j in range(ny + 1)]
    alt = {}; rel = {}
    for i, x in enumerate(xs):
        for j, y in enumerate(ys):
            h = altura_capo(x, y)
            if h is not None: rel[i, j] = -prof_tampa(x, y); alt[i, j] = h + rel[i, j]
    # a borda da grade fica em degraus; ela continua 3 casas para fora, um
    # pouco mais funda, para os degraus ficarem embaixo dos para-lamas
    ext = {}
    for i in range(nx + 1):
        for j in range(ny + 1):
            if (i, j) in alt: continue
            perto = [(math.hypot(a, b), (i + a, j + b)) for a in range(-3, 4) for b in range(-3, 4) if (i + a, j + b) in alt]
            if perto:
                dist, k = min(perto); ext[i, j] = (alt[k] - 0.006 * dist, rel[k] - 0.006 * dist)
    for k, (z, r) in ext.items(): alt[k] = z; rel[k] = r
    # sombra nos cantos e rebaixos (oclusão pelo relevo em volta, como um
    # horizonte): vai como cor de vértice e escurece a cor da tampa
    Hm = np.full((nx + 1, ny + 1), np.nan)
    for (i, j), r in rel.items(): Hm[i, j] = r
    occ = np.zeros_like(Hm); dirs = 16
    for a in range(dirs):
        ang = 2 * math.pi * a / dirs; melhor = np.zeros_like(Hm)
        for rr in (1.5, 3, 5, 8):
            di, dj = round(rr * math.cos(ang)), round(rr * math.sin(ang))
            if di == 0 and dj == 0: continue
            sh = np.full_like(Hm, np.nan)
            src = Hm[max(di, 0):nx + 1 + min(di, 0), max(dj, 0):ny + 1 + min(dj, 0)]
            sh[max(-di, 0):nx + 1 + min(-di, 0), max(-dj, 0):ny + 1 + min(-dj, 0)] = src
            t = (sh - Hm) / (math.hypot(di, dj) * passo)
            melhor = np.fmax(melhor, np.nan_to_num(t, nan=0.0))
        occ += melhor / np.sqrt(1 + melhor ** 2)
    sombra = np.clip(1 - 1.1 * occ / dirs, 0.4, 1.0)
    cor = bm.verts.layers.float_color.new('Sombra')
    vv = {}
    def v(i, j):
        if (i, j) not in vv:
            vv[i, j] = bm.verts.new((xs[i], ys[j], alt[i, j])); s_ = float(sombra[i, j]); vv[i, j][cor] = (s_, s_, s_, 1)
        return vv[i, j]
    for i in range(nx):
        for j in range(ny):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if all(k in alt for k in q):
                f = bm.faces.new([v(*k) for k in q]); f.smooth = True
    # peças por cima da tampa, presas à superfície dela
    def barra(a, b, larg, alto, mat, n=1, base=-0.002):
        a = Vector(a); b = Vector(b); t = (b - a).normalized(); nl = Vector((-t.y, t.x)) * (larg / 2)
        est = []
        for s in range(n + 1):
            p = a.lerp(b, s / n); z = sup_tampa(p.x, p.y)
            L = p + nl; R = p - nl
            est.append([bm.verts.new((L.x, L.y, z + base)), bm.verts.new((L.x, L.y, z + alto)),
                        bm.verts.new((R.x, R.y, z + alto)), bm.verts.new((R.x, R.y, z + base))])
            for k, vt in enumerate(est[-1]): vt[cor] = (0.5, 0.5, 0.5, 1) if k in (0, 3) else (1, 1, 1, 1)
        fs = []
        for s in range(n):
            (lb, lt, rt, rb), (lb2, lt2, rt2, rb2) = est[s], est[s + 1]
            fs += [bm.faces.new([lt, rt, rt2, lt2]), bm.faces.new([lb, lt, lt2, lb2]), bm.faces.new([rb2, rt2, rt, rb])]
        lb, lt, rt, rb = est[0]; fs.append(bm.faces.new([lb, rb, rt, lt]))
        lb, lt, rt, rb = est[-1]; fs.append(bm.faces.new([lt, rt, rb, lb]))
        for f in fs: f.material_index = mat
    def placa(cx, cy, larg, alto, mat, n=(1, 1), acima=0.0006):
        # placa fina deitada na superfície (decalque); u para +x, v para trás
        g = {}
        for i in range(n[0] + 1):
            for j in range(n[1] + 1):
                x = cx - larg / 2 + larg * i / n[0]; y = cy - alto / 2 + alto * j / n[1]
                g[i, j] = bm.verts.new((x, y, sup_tampa(x, y) + acima)); g[i, j][cor] = (1, 1, 1, 1)
        for i in range(n[0]):
            for j in range(n[1]):
                f = bm.faces.new([g[i, j], g[i + 1, j], g[i + 1, j + 1], g[i, j + 1]]); f.material_index = mat
                for l in f.loops:
                    l[uv].uv = ((l.vert.co.x - cx + larg / 2) / larg, (l.vert.co.y - cy + alto / 2) / alto)
    # grade de lâminas no canal: seis lâminas finas com quatro apoios
    for k in range(6):
        y = -1.094 - 0.0125 * k
        barra((-0.41, y), (0.41, y), 0.0045, 0.007, 0, n=24)
    for x in (-0.21, -0.07, 0.07, 0.21):
        barra((x, -1.088), (x, -1.164), 0.004, 0.0075, 0, n=3)
    # furinhos no fundo dos rebaixos
    for sx in (1, -1):
        y = -2.10; xm = (REBAIXO['xi'] + meia_largura(y) - REBAIXO['folga']) / 2
        for k in (-1, 0, 1):
            placa(sx * (xm + 0.009 * k), y, 0.006, 0.0028, 1)
    # trava: recorte em cruz (decalque) e a alavanca preta com a ponta vermelha
    cx, cy = FECHADURA['cx'], FECHADURA['cy']
    placa(cx, cy, FECHADURA['larg'], FECHADURA['alt'], 2, n=(6, 8))
    p0 = (cx - 0.004, cy + 0.012); p1 = (cx - 0.056, cy - 0.027); p2 = (cx - 0.076, cy - 0.066)
    barra(p0, p1, 0.0065, 0.0045, 3, n=2, base=-0.001)
    barra(p1, p2, 0.013, 0.009, 4, n=2, base=-0.001)
    z0 = sup_tampa(*p0); anel = []
    for k in range(12):
        a = 2 * math.pi * k / 12; x = p0[0] + 0.0065 * math.cos(a); y = p0[1] + 0.0065 * math.sin(a)
        anel.append((bm.verts.new((x, y, z0 - 0.002)), bm.verts.new((x, y, z0 + 0.0065))))
        for vt in anel[-1]: vt[cor] = (1, 1, 1, 1)
    for k in range(12):
        (b1, t1), (b2, t2) = anel[k], anel[(k + 1) % 12]
        bm.faces.new([b1, b2, t2, t1]).material_index = 3
    bm.faces.new([t for _, t in anel]).material_index = 3
    bm.normal_update()
    me = bpy.data.meshes.new('Tampa_Porta_Malas'); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    ob = bpy.data.objects.new('Tampa_Porta_Malas', me); sc.collection.objects.link(ob)
    ob.parent = raiz
    print('tampa faces', len(me.polygons))
    return ob
tampa = tampa_porta_malas()

# o que é do carro e passava da tampa nova nas partes refeitas (faixa de cima e
# frente) sai; no meio, o topo dos dutos continua aparecendo como antes
def limpar_sob_tampa(tampa):
    mw = tampa.matrix_world
    bv = BVHTree.FromPolygons([mw @ v.co for v in tampa.data.vertices], [list(p.vertices) for p in tampa.data.polygons])
    def sob_pivo(o):
        p = o.parent
        while p:
            if p.name.startswith('Pivo'): return True
            p = p.parent
        return False
    for o in malhas():
        if o is tampa or sob_pivo(o) or any(s in o.name for s in NAO): continue
        if o.name.startswith(('Parede_Porta', 'Soleira', 'Borda_Porta', 'ext_Body')): continue
        m = o.matrix_world; bm = bmesh.new(); bm.from_mesh(o.data)
        tirar = []
        for f in bm.faces:
            c = m @ f.calc_center_median()
            if not (-2.15 < c.y < -0.9 and abs(c.x) < meia_largura(c.y) - 0.02): continue
            if -1.95 < c.y < -1.21 and abs(c.x) < 0.45: continue
            for vt in f.verts:
                p = m @ vt.co; h = bv.ray_cast(Vector((p.x, p.y, 3.0)), Vector((0, 0, -1)))
                if h[0] is not None and p.z > h[0].z - 0.002: tirar.append(f); break
        if tirar:
            print('sob a tampa', o.name, len(tirar))
            bmesh.ops.delete(bm, geom=tirar, context='FACES'); bm.to_mesh(o.data)
        bm.free()
limpar_sob_tampa(tampa)

# borda da porta: o modelo não tem a face da porta que fica escondida com ela
# fechada (entre a lataria e o forro); com a porta aberta via-se o oco dela.
# Edinardo mandou a foto de uma porta de verdade (17/12): borda na cor do carro,
# borracha de vedação preta e o forro. Aqui: da borda da lataria (de baixo e de
# trás) uma face na cor do carro entra até a altura do forro, e dali uma faixa
# de borracha preta fecha até o ponto do forro mais perto. Vai junto com a porta.
def borda_porta(lado, passo=0.012, media=4):
    sx = 1 if lado == 'E' else -1
    pele = O['ext_Body_doors_29_m_portaE' if lado == 'E' else 'ext_Body_doors_29_m']
    piv = P[lado]
    def da_porta(o):
        q = o.parent
        while q and q is not piv: q = q.parent
        return q is piv
    forro = bvh_de([o for o in malhas() if da_porta(o) and o.name.lower().startswith('int_')
                    and not any(m and m.name.startswith('Vidro') for m in o.data.materials)])
    # laço de fora da lataria da porta, em coordenadas do mundo
    mw = pele.matrix_world; bm = bmesh.new(); bm.from_mesh(pele.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005); bm.verts.ensure_lookup_table()
    viz = {}
    for e in bm.edges:
        if len(e.link_faces) == 1:
            a, b = e.verts; viz.setdefault(a.index, []).append(b.index); viz.setdefault(b.index, []).append(a.index)
    lacos, vistos = [], set()
    for s0 in viz:
        if s0 in vistos: continue
        laco, cur, ant = [s0], s0, None; vistos.add(s0)
        while True:
            nx = [n for n in viz[cur] if n != ant and n not in vistos]
            if not nx: break
            ant, cur = cur, nx[0]; laco.append(cur); vistos.add(cur)
        lacos.append([mw @ bm.verts[i].co for i in laco])
    bm.free()
    laco = max(lacos, key=len)
    # trecho de baixo e de trás: do canto de baixo da frente ao canto de cima de trás
    perto = lambda alvo: min(range(len(laco)), key=lambda i: (laco[i] - alvo).length)
    i0 = perto(Vector((sx * 0.843, -0.70, 0.204))); i1 = perto(Vector((sx * 0.725, 0.508, 0.849)))
    n = len(laco)
    ida = [laco[(i0 + k) % n] for k in range((i1 - i0) % n + 1)]
    volta = [laco[(i0 - k) % n] for k in range((i0 - i1) % n + 1)]
    trecho = ida if max(p.y for p in ida) > max(p.y for p in volta) else volta
    # pontos a cada `passo` metros
    pts = [trecho[0]]; resto = 0.0
    for a, b in zip(trecho, trecho[1:]):
        d = (b - a).length; t = passo - resto
        while t <= d:
            pts.append(a.lerp(b, t / d)); t += passo
        resto = d - (t - passo)
    pts.append(trecho[-1])
    # ponto do forro mais perto de cada ponto da borda, suavizado
    alvo = []
    for p in pts:
        h = forro.find_nearest(p)
        alvo.append(h[0] if h[0] is not None and (h[0] - p).length < 0.35 else Vector((sx * 0.665, p.y, p.z)))
    suave = []
    for i in range(len(alvo)):
        jan = alvo[max(0, i - media): i + media + 1]
        suave.append(sum(jan, Vector()) / len(jan))
    bm = bmesh.new()
    fora = [bm.verts.new(p) for p in pts]
    meio = [bm.verts.new((r.x, p.y, p.z)) for p, r in zip(pts, suave)]   # entra reto até a altura do forro
    dentro = [bm.verts.new(r) for r in suave]
    quina = [bm.verts.new(v.co) for v in meio]  # a borracha tem os próprios vértices: dobra marcada
    for i in range(len(pts) - 1):
        f = bm.faces.new([fora[i], fora[i + 1], meio[i + 1], meio[i]]); f.material_index = 0; f.smooth = True
        if (meio[i].co - dentro[i].co).length > 1e-4 or (meio[i + 1].co - dentro[i + 1].co).length > 1e-4:
            f = bm.faces.new([quina[i], quina[i + 1], dentro[i + 1], dentro[i]]); f.material_index = 1; f.smooth = True
    bmesh.ops.delete(bm, geom=[v for v in quina if not v.link_faces], context='VERTS')
    bm.normal_update()
    nome = 'Borda_Porta_' + lado
    me = bpy.data.meshes.new(nome); bm.to_mesh(me); bm.free()
    m = bpy.data.materials.get('Borracha_Porta')
    if not m:
        m = bpy.data.materials.new('Borracha_Porta'); m.use_nodes = True; m.use_backface_culling = False
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (0.012, 0.012, 0.013, 1); b.inputs['Roughness'].default_value = 0.72
    me.materials.append(bpy.data.materials['Pintura']); me.materials.append(m)
    ob = bpy.data.objects.new(nome, me); sc.collection.objects.link(ob); ob.parent = raiz
    bpy.context.view_layer.update(); prender(ob, piv)
    print(nome, len(pts), 'pontos; fundo', round(min(abs(r.x) for r in suave), 3), round(max(abs(r.x) for r in suave), 3))
for lado in ('E', 'D'): borda_porta(lado)

# ----------------------------------------------------------------- asa (DRS)
O['Wing_Adjust_48'].name = 'DRS_1'

# ----------------------------------------------------------------- animações
sc.render.fps = 30
prefs = bpy.context.preferences.edit
def anim(ob, idx, keys, nome, interp='BEZIER'):
    prefs.keyframe_new_interpolation_type = interp
    ob.animation_data_create()
    for fr, val in keys:
        ob.rotation_euler[idx] = val; ob.keyframe_insert('rotation_euler', index=idx, frame=fr)
    ob.animation_data.action.name = nome; ob.rotation_euler[idx] = keys[0][1]
anim(P['E'], 2, [(1, 0), (36, math.radians(-66))], 'Porta_Esquerda_Abrir')
anim(P['D'], 2, [(1, 0), (36, math.radians(66))], 'Porta_Direita_Abrir')
anim(P['Capo'], 0, [(1, 0), (40, math.radians(-55))], 'Capo_Abrir')
anim(raiz, 2, [(1, 0), (241, 2 * math.pi)], 'Giro_360', interp='LINEAR')
sc.frame_start = 1; sc.frame_end = 240; sc.frame_set(1)
raiz['credito'] = 'Porsche 911 GT3 RS Weissach por VTDAT23, CC BY 4.0, https://sketchfab.com/3d-models/porsche-911-gt3-rs-weissach-549c25c48c474274be5373f1f2fe20a8 . Modificado: pivos e animacoes de portas e capo, materiais renomeados, placa removida.'

if DEBUG:
    # cores de conferência: portas vermelhas, capô verde, carbono Weissach azul
    def tinta(nome, cor):
        m = bpy.data.materials.new(nome); m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = cor
        b.inputs['Emission Color'].default_value = cor; b.inputs['Emission Strength'].default_value = 0.6
        return m
    cores = {'Pivo_Porta_Esquerda': tinta('dbgE', (1, 0.05, 0.05, 1)), 'Pivo_Porta_Direita': tinta('dbgD', (1, 0.5, 0, 1)), 'Pivo_Capo': tinta('dbgC', (0.1, 1, 0.1, 1))}
    for o in malhas():
        p = o.parent
        while p and p.name not in cores: p = p.parent
        if p: o.data.materials.clear(); o.data.materials.append(cores[p.name])
        elif o.name.startswith('Carbono_'): o.data.materials.clear(); o.data.materials.append(tinta('dbgW', (0.1, 0.3, 1, 1)))
    bpy.ops.wm.save_as_mainfile(filepath=OUT)
    sys.exit(0)

for o in O: o.select_set(False)
for o in [raiz] + list(raiz.children_recursive): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True,
    export_texcoords=True, export_normals=True, export_animations=True, export_animation_mode='ACTIONS',
    export_extras=True, export_yup=True, export_image_format='AUTO')
print('PRONTO')
