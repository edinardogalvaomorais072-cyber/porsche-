# Prepara a garagem "nfs no limits garage" (amogusstrikesback2, Sketchfab,
# CC BY 4.0) para o site:
# - tira a malha invisível de oclusão do jogo (material occluder_blocker_mesh);
# - apaga o logotipo azul pintado na porta de enrolar (o estudo não mostra
#   marcas de terceiros): cada pixel azul recebe a cor da mesma ripa da porta,
#   a mediana dos pixels limpos da mesma linha, com um pouco do granulado de
#   um pixel limpo vizinho;
# - desbota os cartazes com capas de jogos e carros de outras marcas: viram
#   papel velho, borrado e quase sem cor (o cartaz da cidade à noite fica).
# Uso: python preparar.py entrada.glb saida.glb
import io, json, random, struct, sys
from PIL import Image, ImageFilter

src, dst = sys.argv[1], sys.argv[2]
f = open(src, "rb").read()
jl = struct.unpack("<I", f[12:16])[0]
g = json.loads(f[20:20 + jl])
o = 20 + jl
bl = struct.unpack("<I", f[o:o + 4])[0]
binc = f[o + 8:o + 8 + bl]
assert len(g["buffers"]) == 1
views = [binc[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]] for v in g["bufferViews"]]

# 1. malha de oclusão: os nós deixam de apontar para ela (o gltfpack descarta o resto)
oclusao = {i for i, m in enumerate(g["materials"]) if m.get("name") == "occluder_blocker_mesh"}
malhas = {i for i, m in enumerate(g["meshes"]) if all(p.get("material") in oclusao for p in m["primitives"])}
for n in g["nodes"]:
    if n.get("mesh") in malhas:
        n.pop("mesh")

# 2. logotipo da porta de enrolar (textura da estrutura, 1024 px)
estrutura = next(m for m in g["materials"] if m.get("name") == "mat_structure")
img = g["textures"][estrutura["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
im = Image.open(io.BytesIO(views[g["images"][img]["bufferView"]])).convert("RGB")
x0, y0, x1, y1 = 203, 372, 503, 568          # porta de enrolar
m0, m1 = 220, 486                             # miolo da porta, sem o batente escuro
px = im.load()
azul = Image.new("L", im.size, 0)
pa = azul.load()
for y in range(y0, y1):
    for x in range(x0, x1):
        r, gg, b = px[x, y]
        if b - r > 22:                        # as ripas são cinza-azuladas (até ~20)
            pa[x, y] = 255
azul = azul.filter(ImageFilter.MaxFilter(7))   # pega também a borda borrada das letras
pa = azul.load()
rnd = random.Random(7)
for y in range(y0, y1):
    limpos = [px[x, y] for x in range(m0, m1) if pa[x, y] == 0]
    if not limpos:
        continue
    med = [sorted(c[k] for c in limpos)[len(limpos) // 2] for k in range(3)]
    for x in range(x0, x1):
        if pa[x, y]:
            viz = rnd.choice(limpos)
            px[x, y] = tuple(max(0, min(255, round(med[k] + (viz[k] - med[k]) * 0.35))) for k in range(3))

# 3. cartazes desbotados: (material, retângulo na textura de 1024 px)
CARTAZES = [
    ("mat_structure", (36, 414, 119, 465)),   # colagem de carros
    ("mat_structure", (82, 460, 160, 510)),   # carro vermelho
    ("mat_walls", (474, 55, 537, 103)),       # capas de jogos
    ("mat_walls", (542, 45, 589, 99)),
    ("mat_walls", (589, 48, 631, 98)),
]
imagens = {img: im}
def imagem_de(nome):
    m = next(m for m in g["materials"] if m.get("name") == nome)
    i = g["textures"][m["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
    if i not in imagens:
        imagens[i] = Image.open(io.BytesIO(views[g["images"][i]["bufferView"]])).convert("RGB")
    return imagens[i]
for nome, caixa in CARTAZES:
    alvo = imagem_de(nome)
    pedaco = alvo.crop(caixa)
    cinza = pedaco.convert("L").convert("RGB")
    borrado = Image.blend(pedaco, cinza, 0.8).filter(ImageFilter.GaussianBlur(4))
    papel = Image.new("RGB", pedaco.size, (128, 126, 120))
    alvo.paste(Image.blend(borrado, papel, 0.45), caixa[:2])

for i, figura in imagens.items():
    b = io.BytesIO()
    figura.save(b, "PNG")
    views[g["images"][i]["bufferView"]] = b.getvalue()

# remonta o arquivo
nb = bytearray()
for v, d in zip(g["bufferViews"], views):
    while len(nb) % 4:
        nb.append(0)
    v["byteOffset"] = len(nb)
    v["byteLength"] = len(d)
    nb += d
while len(nb) % 4:
    nb.append(0)
g["buffers"][0]["byteLength"] = len(nb)
js = json.dumps(g, separators=(",", ":")).encode()
while len(js) % 4:
    js += b" "
out = (struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(nb))
       + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(nb), 0x004E4942) + nb)
open(dst, "wb").write(out)
print(f"malhas tiradas: {sorted(malhas)}; pixels do logotipo: {sum(1 for y in range(y0, y1) for x in range(x0, x1) if pa[x, y])}")
