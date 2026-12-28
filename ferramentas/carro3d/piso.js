// Piso de placas com texturas PBR, que recebe a sombra e o reflexo do carro
// (pedido do Edinardo em 28/12). PBR quer dizer que cada ponto do piso tem cor,
// relevo, aspereza e sombra dos vãos próprios, e a luz é calculada com eles:
// - o topo das barras é mais liso e reflete; os vãos são ásperos e escuros;
// - o reflexo do carro e o da luminária quebram nos frisos, ficam nítidos onde
//   o pneu toca o chão e borrados no alto, e mudam com o ângulo da câmera;
// - a sombra da luz do teto sai da forma do carro (vista de cima e de baixo),
//   então as portas, o capô e a asa também fazem sombra quando abrem.
// Tudo é desenhado no código: nenhuma foto nem textura de fora.
import {
  InstancedMesh, PlaneGeometry, MeshStandardMaterial, CanvasTexture, SRGBColorSpace, Object3D, Color,
  WebGLRenderTarget, ShaderMaterial, OrthographicCamera, Scene, Mesh, Vector2, DoubleSide,
  CustomBlending, MinEquation, OneFactor, NoBlending, RepeatWrapping,
} from "three";

// Desenho da placa
const BORDA = 9 / 256;     // aba em volta da placa (fração do lado)
const FRISOS = 13;         // barras por placa
const CHEIO = 0.64;        // quanto de cada friso é barra (o resto é vão)
const FUNDO_VAO = 0.0022;  // profundidade do vão no relevo, em metros

// sorteio que dá sempre o mesmo resultado: o piso é igual em toda visita
function sorteio(semente) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const degrau = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

function tela(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

// Uma placa: cor, relevo (normais) e um mapa com a sombra dos vãos (vermelho)
// e a aspereza (verde), tudo tirado da mesma altura
function texturasPlaca(renderer, n, lado) {
  const sorte = sorteio(11);
  const altura = new Float32Array(n * n), grao = new Float32Array(n * n);
  const borda = BORDA * n, passo = (n - 2 * borda) / FRISOS;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x, px = x + 0.5, py = y + 0.5;
      const dist = Math.min(px, py, n - px, n - py);
      let h;
      if (dist < borda) h = 0.92 * degrau(0.002 * n, 0.012 * n, dist); // aba, com a emenda entre as placas
      else {
        const u = (((py - borda) % passo) / passo) / CHEIO;            // 0 a 1 em cima da barra
        h = u < 1 ? degrau(0, 0.2, u) * degrau(1, 0.8, u) : 0;
        h *= degrau(borda, borda + 0.008 * n, Math.min(px, n - px));   // as barras acabam antes da aba
      }
      altura[i] = h;
      grao[i] = sorte();
    }
  }
  const em = (x, y) => altura[((y + n) % n) * n + ((x + n) % n)];
  const cor = tela(n, n), rel = tela(n, n), orm = tela(n, n);
  const cc = cor.getContext("2d"), cr = rel.getContext("2d"), co = orm.getContext("2d");
  const dc = cc.createImageData(n, n), dr = cr.createImageData(n, n), dO = co.createImageData(n, n);
  const forca = FUNDO_VAO / (2 * lado / n);
  const r = Math.max(2, Math.round(passo * 0.3));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x, k = i * 4, h = altura[i], g = grao[i] - 0.5;
      // sombra dos vãos: o quanto a vizinhança é mais alta que o ponto
      const volta = (em(x - r, y) + em(x + r, y) + em(x, y - r) + em(x, y + r)) / 4;
      const vao = Math.min(1, Math.max(0.22, 1 - 0.85 * Math.max(0, volta - h) - 0.35 * (1 - h)));
      const v = 46 + 166 * h + g * 14;
      dc.data[k] = dc.data[k + 1] = dc.data[k + 2] = v;
      const nx = (em(x - 1, y) - em(x + 1, y)) * forca + g * 0.03;
      const ny = (em(x, y + 1) - em(x, y - 1)) * forca + (grao[(i + 7) % (n * n)] - 0.5) * 0.03;
      const t = Math.hypot(nx, ny, 1);
      dr.data[k] = (nx / t * 0.5 + 0.5) * 255;
      dr.data[k + 1] = (ny / t * 0.5 + 0.5) * 255;
      dr.data[k + 2] = (1 / t * 0.5 + 0.5) * 255;
      dO.data[k] = vao * 255;
      dO.data[k + 1] = Math.min(255, (0.86 - 0.5 * h + g * 0.1) * 255);
      dc.data[k + 3] = dr.data[k + 3] = dO.data[k + 3] = 255;
    }
  }
  cc.putImageData(dc, 0, 0); cr.putImageData(dr, 0, 0); co.putImageData(dO, 0, 0);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textura = (c) => {
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = aniso;
    return t;
  };
  const mapa = textura(cor);
  mapa.colorSpace = SRGBColorSpace;
  return { mapa, normais: textura(rel), orm: textura(orm) };
}

// Uso do piso inteiro, por cima das placas: marca leve dos pneus de quando o
// carro entrou na vaga (vermelho), poeira (verde) e riscos finos (azul).
// Quase não muda a cor: aparece no brilho, quando a câmera anda.
function texturaUso(larg, comp, w) {
  const h = Math.round(w * comp / larg), sorte = sorteio(28);
  const c = tela(w, h), g = c.getContext("2d");
  const porMetro = w / larg;
  g.fillStyle = "#000";
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "lighter";
  // poeira: ruído liso em três tamanhos, ampliado pelo próprio canvas
  for (const [lado, forca] of [[7, 0.42], [19, 0.3], [53, 0.22]]) {
    const p = tela(lado, Math.round(lado * comp / larg)), gp = p.getContext("2d");
    const d = gp.createImageData(p.width, p.height);
    for (let i = 0; i < d.data.length; i += 4) { d.data[i + 1] = sorte() * 255 * forca; d.data[i + 3] = 255; }
    gp.putImageData(d, 0, 0);
    g.imageSmoothingQuality = "high";
    g.drawImage(p, 0, 0, w, h);
  }
  // pneus: do fundo do tapete até onde as rodas da frente pararam
  const X = (x) => (x + larg / 2) * porMetro, Z = (z) => (z + comp / 2) * porMetro;
  for (const lado of [-1, 1]) {
    for (let s = 0; s < 6; s++) { // os sulcos do pneu deixam faixas
      const x = lado * 0.8 + (s - 2.5) * 0.045;
      const cor = g.createLinearGradient(0, Z(-comp / 2), 0, Z(1.35));
      const f = 70 + sorte() * 50;
      cor.addColorStop(0, `rgb(${f * 0.4},0,0)`);
      cor.addColorStop(0.7, `rgb(${f},0,0)`);
      cor.addColorStop(1, `rgb(${f * 0.9},0,0)`);
      g.strokeStyle = cor;
      g.lineWidth = 0.032 * porMetro;
      g.beginPath();
      g.moveTo(X(x + 0.25), Z(-comp / 2));
      g.bezierCurveTo(X(x + 0.1), Z(-comp / 2 + 1.6), X(x), Z(-2.6), X(x), Z(1.35));
      g.stroke();
    }
  }
  // riscos finos, em todas as direções
  for (let i = 0; i < 260; i++) {
    const x = sorte() * w, y = sorte() * h, a = sorte() * Math.PI * 2, l = (0.1 + sorte() * 0.7) * porMetro;
    g.strokeStyle = `rgba(0,0,${120 + sorte() * 135},${0.25 + sorte() * 0.5})`;
    g.lineWidth = 0.6 + sorte() * 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + sorte() * 8, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

// A luminária vista pelo piso: linhas claras num fundo preto
function texturaLuminaria(arestas, larg, comp) {
  const w = 512, h = Math.round(w * comp / larg);
  const c = tela(w, h), g = c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "#fff";
  g.lineCap = "round";
  g.lineWidth = 0.1 * w / larg;
  g.beginPath();
  for (const [a, b] of arestas) {
    g.moveTo((a[0] / larg + 0.5) * w, (a[1] / comp + 0.5) * h);
    g.lineTo((b[0] / larg + 0.5) * w, (b[1] / comp + 0.5) * h);
  }
  g.stroke();
  const t = new CanvasTexture(c);
  t.flipY = false;
  return t;
}

// Sombra da luz do teto no piso, pela forma do carro. Um desenho pequeno guarda,
// para cada ponto do chão, a altura mais baixa e a mais alta do carro em cima
// dele. Depois, cada ponto do piso olha em volta e soma quanto do teto o carro
// tapa. Só é refeita quando algo abre ou fecha: girar o carro gira a sombra junto.
const AREA = { x: 3.2, z: 4 };   // meia largura e meio comprimento, em metros
const ALTO = 1.6;                // altura maior que a do carro (com o capô aberto, o que passa disso não conta)
export const CAMADA_SOMBRA = 2;  // as peças do carro que fazem sombra
function criarOclusao(celular) {
  const w = celular ? 192 : 288, h = Math.round(w * AREA.z / AREA.x);
  const alturas = new WebGLRenderTarget(w, h, { depthBuffer: false });
  const alvo = new WebGLRenderTarget(w, h, { depthBuffer: false });
  const giro = { value: new Vector2(1, 0) }, piso = { value: 0 };
  const medir = new ShaderMaterial({
    side: DoubleSide, depthTest: false, depthWrite: false,
    blending: CustomBlending, blendEquation: MinEquation, blendSrc: OneFactor, blendDst: OneFactor,
    uniforms: { uGiro: giro, uPiso: piso },
    vertexShader: /* glsl */ `
      uniform vec2 uGiro;
      uniform float uPiso;
      varying float vAlt;
      void main() {
        vec3 m = (modelMatrix * vec4(position, 1.0)).xyz;
        vAlt = (m.y - uPiso) / ${ALTO.toFixed(2)};
        vec2 l = vec2(uGiro.x * m.x - uGiro.y * m.z, uGiro.y * m.x + uGiro.x * m.z);
        gl_Position = vec4(l / vec2(${AREA.x.toFixed(2)}, ${AREA.z.toFixed(2)}), 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlt;
      void main() {
        float a = clamp(vAlt, 0.0, 1.0);
        gl_FragColor = vec4(a, 1.0 - a, 1.0, 1.0);
      }`,
  });
  const olho = new OrthographicCamera(-30, 30, 30, -30, 0.1, 60); // só para nada ser descartado: quem posiciona é o shader
  olho.layers.set(CAMADA_SOMBRA);
  olho.position.set(0, 30, 0);
  olho.lookAt(0, 0, 0);

  const somar = new ShaderMaterial({
    depthTest: false, depthWrite: false, blending: NoBlending,
    uniforms: { tAlt: { value: alturas.texture } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform sampler2D tAlt;
      varying vec2 vUv;
      const vec2 METROS = vec2(${(AREA.x * 2).toFixed(2)}, ${(AREA.z * 2).toFixed(2)});
      void main() {
        float soma = 0.0;
        for (int i = 0; i < 20; i++) {
          float a = (float(i) + 0.5) * 0.314159265;
          vec2 dir = vec2(cos(a), sin(a));
          float cima = 0.0, baixo = 1.0; // faixa de céu tapada nesta direção
          float d = 0.015;
          for (int j = 0; j < 14; j++) {
            vec2 uv = vUv + dir * d / METROS;
            vec2 t = texture2D(tAlt, uv).rg;
            if (t.r < 0.99) { // tem carro em cima deste ponto
              float mn = t.r * ${ALTO.toFixed(2)}, mx = (1.0 - t.g) * ${ALTO.toFixed(2)}, d2 = d * d;
              cima = max(cima, mx * mx / (mx * mx + d2));
              baixo = min(baixo, mn * mn / (mn * mn + d2));
            }
            d = d * 1.36 + 0.012;
          }
          // a luz vem mais do alto que dos lados
          soma += max(0.0, pow(cima, 1.6) - pow(baixo, 1.6));
        }
        gl_FragColor = vec4(vec3(pow(1.0 - soma / 20.0, 2.0)), 1.0);
      }`,
  });
  const quadro = new Scene();
  const folha = new Mesh(new PlaneGeometry(2, 2), somar);
  folha.frustumCulled = false;
  folha.layers.set(CAMADA_SOMBRA);
  quadro.add(folha);

  const corAntes = new Color();
  function refazer(renderer, cena, anguloCarro, alturaPiso) {
    giro.value.set(Math.cos(anguloCarro), Math.sin(anguloCarro));
    piso.value = alturaPiso;
    const alvoAntes = renderer.getRenderTarget(), alfa = renderer.getClearAlpha();
    renderer.getClearColor(corAntes);
    renderer.setClearColor(0xffffff, 1);
    cena.overrideMaterial = medir;
    renderer.setRenderTarget(alturas);
    renderer.clear();
    renderer.render(cena, olho);
    cena.overrideMaterial = null;
    renderer.setRenderTarget(alvo);
    renderer.render(quadro, olho);
    renderer.setRenderTarget(alvoAntes);
    renderer.setClearColor(corAntes, alfa);
  }
  return { textura: alvo.texture, refazer };
}

// placas: lista de { x, z, cor, virada }; lado: tamanho da placa em metros;
// larg e comp: tapete inteiro; luminaria: { arestas, altura }; reflexo: ver reflexo.js
export function criarPiso({ renderer, ambiente, celular, placas, lado, larg, comp, luminaria, reflexo, ambienteForca }) {
  const { mapa, normais, orm } = texturasPlaca(renderer, celular ? 256 : 512, lado);
  const LUM = { x: 5.2, z: 6.8 };
  const oclusao = criarOclusao(celular);
  const uniforms = {
    tUso: { value: texturaUso(larg, comp, celular ? 512 : 1024) },
    tLum: { value: texturaLuminaria(luminaria.arestas, LUM.x, LUM.z) },
    tOclusao: { value: oclusao.textura },
    tCarro: { value: reflexo.textura },
    tProf: { value: reflexo.profundidade },
    uReflexo: { value: reflexo.matriz },
    uPertoLonge: reflexo.pertoLonge,
    uTexel: reflexo.texel,
    uEscala: reflexo.pixels,
    uGiro: { value: new Vector2(1, 0) },
    uCarro: { value: 0 },          // força do reflexo do carro (0 antes de ele chegar)
    uTeto: { value: 0 },           // luz da luminária no piso
    uLum: { value: 0 },            // luminária refletida no piso
  };
  const material = new MeshStandardMaterial({
    map: mapa, normalMap: normais, roughnessMap: orm, aoMap: orm, roughness: 1, metalness: 0,
    envMap: ambiente, envMapIntensity: ambienteForca,
  });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPisoMundo;\nvarying vec2 vPiso;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 noPiso = instanceMatrix * vec4(position, 1.0);
        vPiso = noPiso.xz;
        vPisoMundo = (modelMatrix * noPiso).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        #include <packing>
        varying vec3 vPisoMundo;
        varying vec2 vPiso;
        uniform sampler2D tUso, tLum, tOclusao, tCarro, tProf;
        uniform mat4 uReflexo;
        uniform vec2 uPertoLonge, uTexel, uGiro;
        uniform float uEscala, uCarro, uTeto, uLum;
        vec2 noReflexo(vec3 p) { vec4 q = uReflexo * vec4(p, 1.0); return q.xy / q.w; }
        // distância do chão até a peça refletida, ao longo do olhar
        float ateAPeca(vec2 uv, float prof, float porProf) {
          float z = -perspectiveDepthToViewZ(texture2D(tProf, uv).x, uPertoLonge.x, uPertoLonge.y);
          return clamp((z - prof) * porProf, 0.0, 2.2);
        }`)
      .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
        vec3 uso = texture2D(tUso, vPiso / vec2(${larg.toFixed(2)}, ${comp.toFixed(2)}) * vec2(1.0, -1.0) + 0.5).rgb;
        diffuseColor.rgb *= (1.0 - 0.5 * uso.r) * (0.94 + 0.12 * uso.g);`)
      .replace("#include <roughnessmap_fragment>", /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + 0.22 * (uso.g - 0.4) + 0.25 * uso.b - 0.1 * uso.r - 0.15, 0.12, 1.0);`)
      // de longe os frisos ficam menores que um pixel: o relevo que some da imagem
      // vira aspereza, senão o tapete inteiro brilharia como um espelho liso
      .replace("#include <normal_fragment_maps>", /* glsl */ `#include <normal_fragment_maps>
        float polido = roughnessFactor;
        float junto = clamp(length(mapN), 0.3, 1.0);
        roughnessFactor = min(1.0, sqrt(sqrt(pow(polido, 4.0) + 1.6 * (1.0 - junto) / junto)));`)
      .replace("#include <aomap_fragment>", /* glsl */ `#include <aomap_fragment>
        {
          // sombra da luz do teto (forma do carro) e dos vãos entre as barras
          vec2 uvOc = vPiso / vec2(${(AREA.x * 2).toFixed(2)}, ${(AREA.z * 2).toFixed(2)}) + 0.5;
          float livre = texture2D(tOclusao, uvOc).r;
          vec2 fora = abs(uvOc - 0.5);
          livre = mix(livre, 1.0, smoothstep(0.42, 0.5, max(fora.x, fora.y)));
          float vaos = ambientOcclusion;
          // a luz se concentra na vaga e cai para as bordas do tapete: o carro
          // fica sempre no ponto mais claro, também com a tela em pé
          vec2 q = vPiso / vec2(3.0, 3.8);
          float vaga = 1.0 / (1.0 + dot(q, q));
          // a luz principal manda: a sombra dela marca o piso
          reflectedLight.directDiffuse *= 4.4 * vaga * mix(1.0, livre, 0.75) * mix(1.0, vaos, 0.6);
          reflectedLight.indirectDiffuse *= livre;
          reflectedLight.directDiffuse += uTeto * livre * vaos * vaga * sqrt(vaga) * diffuseColor.rgb;

          // reflexos: o olhar bate no piso e sobe, desviado pelo relevo
          vec3 V = normalize(cameraPosition - vPisoMundo);
          vec3 nm = transformNormalByInverseViewMatrix(normal, viewMatrix);
          vec3 R = reflect(-V, normalize(mix(vec3(0.0, 1.0, 0.0), nm, 0.15)));
          R.y = max(R.y, 0.03);
          R = normalize(R);
          float cone = mix(polido * polido, material.roughness * material.roughness, 0.4) * 0.3; // abertura do borrão
          vec3 F = EnvironmentBRDF(geometryNormal, geometryViewDir, material.specularColor, 1.0, material.roughness);
          float verniz = 0.4 * (1.0 - mix(polido, material.roughness, 0.4)); // topo das barras polido: reflete também de cima

          // carro: a distância até a peça diz quanto o reflexo desvia e borra.
          // Onde não há carro por perto (nível 5 da textura vazio), pula a conta.
          vec4 carro = vec4(0.0);
          vec2 uv0 = noReflexo(vPisoMundo);
          if (textureLod(tCarro, uv0, 5.0).a > 0.002) {
            float prof = vViewPosition.z, porProf = length(vViewPosition) / max(prof, 1e-3);
            vec2 p = 5.0 * uTexel;
            float s = (2.0 * ateAPeca(uv0, prof, porProf) + ateAPeca(uv0 + p, prof, porProf) + ateAPeca(uv0 - p, prof, porProf)
              + ateAPeca(uv0 + vec2(p.x, -p.y), prof, porProf) + ateAPeca(uv0 + vec2(-p.x, p.y), prof, porProf)) / 6.0;
            vec2 uv = noReflexo(vPisoMundo + R * s);
            float raio = cone * 1.5 * s / (prof + s) * uEscala;      // em pixels da textura
            float nivel = log2(1.0 + raio);
            vec2 o = 0.75 * (1.0 + raio) * uTexel;
            carro = (textureLod(tCarro, uv, nivel) * 2.0
              + textureLod(tCarro, uv + vec2(o.x, o.y), nivel) + textureLod(tCarro, uv + vec2(-o.x, o.y), nivel)
              + textureLod(tCarro, uv + vec2(o.x, -o.y), nivel) + textureLod(tCarro, uv + vec2(-o.x, -o.y), nivel)) / 6.0;
          }

          // luminária: onde o raio refletido cruza a altura dela
          float lum = 0.0;
          float sobe = ALTURA_LUM / R.y;
          vec2 l = vPisoMundo.xz + R.xz * sobe;
          l = vec2(uGiro.x * l.x - uGiro.y * l.y, uGiro.y * l.x + uGiro.x * l.y) / vec2(LUM_X, LUM_Z) + 0.5;
          vec2 bl = abs(l - 0.5);
          float dentro = 1.0 - smoothstep(0.5, 1.1, max(bl.x, bl.y));
          if (dentro > 0.0) {
            float raioLum = material.roughness * material.roughness * 0.24 * sobe * 512.0 / LUM_X;
            float nivelLum = min(log2(1.0 + raioLum), 7.0);
            vec2 ol = 0.6 * (1.0 + raioLum) / vec2(512.0, 512.0 * LUM_Z / LUM_X);
            lum = dentro * (textureLod(tLum, l + ol, nivelLum).r + textureLod(tLum, l - ol, nivelLum).r
              + textureLod(tLum, l + vec2(ol.x, -ol.y), nivelLum).r + textureLod(tLum, l + vec2(-ol.x, ol.y), nivelLum).r) / 4.0;
          }

          float atras = 1.0 - carro.a * min(uCarro, 1.0); // o carro tapa o que está atrás dele no reflexo
          reflectedLight.directSpecular *= 0.2 * pow(vaga, 1.4) * atras * livre;
          reflectedLight.indirectSpecular = (reflectedLight.indirectSpecular * livre + lum * uLum * vaga * F * vaos) * atras
            + carro.rgb * uCarro * (F + verniz) * mix(1.0, vaos, 0.5);
        }`);
  };
  material.defines.ALTURA_LUM = luminaria.altura.toFixed(2);
  material.defines.LUM_X = LUM.x.toFixed(2);
  material.defines.LUM_Z = LUM.z.toFixed(2);
  material.customProgramCacheKey = () => "piso-pbr";

  const malha = new InstancedMesh(new PlaneGeometry(lado, lado), material, placas.length);
  const o = new Object3D(), cor = new Color(), sorte = sorteio(5);
  placas.forEach((p, i) => {
    o.position.set(p.x, 0, p.z);
    o.rotation.set(-Math.PI / 2, 0, p.virada ? Math.PI / 2 : 0); // frisos virados 90° nas vizinhas
    o.updateMatrix();
    malha.setMatrixAt(i, o.matrix);
    malha.setColorAt(i, cor.set(p.cor).multiplyScalar(0.93 + sorte() * 0.14)); // nenhuma placa é igual à outra
  });
  malha.receiveShadow = true;
  malha.renderOrder = 1; // depois do carro: o piso escondido atrás dele não é calculado

  // giro: do carro (o piso gira com ele); luz: força da luz da cena (1 = normal)
  const FORCA = { teto: 0.5, lum: 7.5, carro: 3 };
  function animar(giro, luz, temCarro) {
    uniforms.uGiro.value.set(Math.cos(giro), Math.sin(giro));
    uniforms.uTeto.value = FORCA.teto * luz;
    uniforms.uLum.value = FORCA.lum * luz;
    uniforms.uCarro.value = temCarro ? FORCA.carro : 0;
  }
  return { malha, animar, refazerSombra: oclusao.refazer };
}
