// Garagem escura em volta do carro: piso de placas modulares (xadrez grafite com
// uma moldura vermelha em volta da vaga), uma luminária de hexágonos no teto e o
// mesmo desenho de luz refletido na pintura. A foto que o Edinardo mandou serviu
// só de referência: tudo aqui é desenhado no código.
// Em volta da vaga fica um galpão de verdade (modelo 3D, ver GALPAO), pedido
// dele em 21/12: "coloque o carro nesse ambiente", sem tirar o piso de placas.
import {
  Scene, Group, Mesh, InstancedMesh, SphereGeometry, PlaneGeometry, CylinderGeometry,
  MeshBasicMaterial, MeshStandardMaterial, MeshPhysicalMaterial, BackSide, DoubleSide, Color, CanvasTexture,
  SRGBColorSpace, Object3D, Vector3, Quaternion, AdditiveBlending, Plane, WebGLRenderer, ACESFilmicToneMapping,
  Vector2,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const PLACA = 0.4;              // placa modular de 40 cm
export const ALTURA_LUZ = 3.3;  // luminária, em metros acima do piso
const RAIO_HEX = 0.55;          // raio de cada hexágono da luminária

// Cores das placas (a textura dá os frisos; a cor vem de cada placa). Ajustadas
// para, já iluminadas, ficarem perto do guia "Hex Garage" que o Edinardo mandou:
// placas #3D4341 e #292F33, faixa #D22A28, área de fora quase preta.
const CLARA = 0x4a514f;
const ESCURA = 0x262c30;
const VERMELHA = 0xe0201a;
const FORA = 0x0e0e10;
// O piso recebe só parte do reflexo do ambiente: a luz principal da cena manda
// nele, e as cores não ficam lavadas pela luminária
const AMBIENTE_PISO = 0.15;
// Vaga: miolo xadrez de 4 x 7,2 m, moldura vermelha de uma placa e uma área
// escura em volta. O tapete todo tem 8,8 x 12 m.
const MIOLO = { x: 2.0, z: 3.6 };
const MOLDURA = { x: 2.4, z: 4.0 };
const NX = 22, NZ = 30;

// Galpão: "nfs no limits garage", de amogusstrikesback2 (Sketchfab, CC BY 4.0),
// preparado por ferramentas/garagem/preparar.py (sem a malha de oclusão do jogo
// e sem o logotipo pintado na porta de enrolar). Ele não recebe as luzes da
// cena: as texturas já trazem o desenho e a sujeira, e a luz é uma poça
// desenhada no próprio material, forte na vaga e caindo para as paredes e o
// teto. Assim o galpão fica de fundo e o carro continua o mais claro da imagem.
const GALPAO = {
  centro: [0.5, -0.5], // ponto do chão do galpão que fica embaixo do carro (x, z)
  giro: 0,             // giro do galpão em volta da vaga (radianos)
  brilho: 0.62,        // força da textura no meio da poça de luz
  perto: 4.5,          // metros do centro da vaga: até aqui a poça é cheia
  longe: 12,           // daqui em diante fica só o "fundo"
  fundo: 0.32,         // o que sobra de luz longe da vaga
  alto: 0.4,           // o que sobra de luz no teto
  raios: 0.22,         // fachos de luz das janelas
  corte: 3.6,          // metros: do lado da câmera, o galpão some a partir daqui
};

// Centros dos 24 hexágonos: 5 colunas (4, 5, 6, 5 e 4), uma colmeia de uns
// 4,4 x 6 m em cima da vaga, comprida no sentido do carro (z)
function centros() {
  const r = RAIO_HEX, dz = Math.sqrt(3) * r, lista = [];
  for (const [cx, n] of [[-3 * r, 4], [-1.5 * r, 5], [0, 6], [1.5 * r, 5], [3 * r, 4]]) {
    for (let k = 0; k < n; k++) lista.push([cx, (k - (n - 1) / 2) * dz]);
  }
  return lista;
}

// Arestas da colmeia, sem repetir as que dois hexágonos dividem
function arestas() {
  const r = RAIO_HEX, mapa = new Map();
  for (const [cx, cz] of centros()) {
    const v = [];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      v.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]);
    }
    for (let i = 0; i < 6; i++) {
      const a = v[i], b = v[(i + 1) % 6];
      const chave = `${Math.round((a[0] + b[0]) * 500)},${Math.round((a[1] + b[1]) * 500)}`;
      if (!mapa.has(chave)) mapa.set(chave, [a, b]);
    }
  }
  return [...mapa.values()];
}

// Um tubo de luz por aresta, tudo numa malha só
function tubos(raio, y = 0) {
  const Y = new Vector3(0, 1, 0), d = new Vector3(), o = new Object3D();
  const partes = arestas().map(([a, b]) => {
    const comprimento = Math.hypot(b[0] - a[0], b[1] - a[1]) + raio * 1.4;
    const g = new CylinderGeometry(raio, raio, comprimento, 6, 1, true);
    d.set(b[0] - a[0], 0, b[1] - a[1]).normalize();
    o.position.set((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2);
    o.quaternion.copy(new Quaternion().setFromUnitVectors(Y, d));
    o.updateMatrix();
    g.applyMatrix4(o.matrix);
    return g;
  });
  return mergeGeometries(partes);
}

// O que a pintura, os vidros e as rodas refletem: sala escura, a luminária de
// hexágonos no alto, réguas de luz fracas nas paredes (para o perfil do carro
// não sumir de lado) e o piso, com a moldura vermelha vista de raspão.
// A origem fica no chão; o centro do carro está uns 0,65 m acima.
export function montarGaragem() {
  const cena = new Scene();
  cena.add(new Mesh(new SphereGeometry(20, 32, 16), new MeshBasicMaterial({ color: 0x0c0d0f, side: BackSide })));
  cena.add(new Mesh(tubos(0.055, ALTURA_LUZ), new MeshBasicMaterial({ color: new Color(0xf6f8fc).multiplyScalar(7) })));
  const painel = (w, h, cor, forca, x, y, z) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(cor).multiplyScalar(forca), side: DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, y, 0);
    cena.add(m);
  };
  painel(8, 0.35, 0xe8ecf2, 2.4, -6.5, 1.3, 0);   // régua de luz numa parede
  painel(8, 0.35, 0xe8ecf2, 1.7, 6.5, 1.3, 0);    // e na outra, mais fraca
  painel(6, 0.3, 0xffffff, 1.2, 0, 1.1, -7);      // fundo
  const chao = new Mesh(new PlaneGeometry(40, 40), new MeshBasicMaterial({ color: 0x1b1c1f }));
  chao.rotation.x = -Math.PI / 2;
  cena.add(chao);
  const vermelho = new MeshBasicMaterial({ color: 0x4a120d });
  const faixa = (w, l, x, z) => {
    const m = new Mesh(new PlaneGeometry(w, l), vermelho);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.01, z);
    cena.add(m);
  };
  const lx = (MIOLO.x + MOLDURA.x) / 2, lz = (MIOLO.z + MOLDURA.z) / 2;
  faixa(PLACA, MOLDURA.z * 2, lx, 0);
  faixa(PLACA, MOLDURA.z * 2, -lx, 0);
  faixa(MOLDURA.x * 2, PLACA, 0, lz);
  faixa(MOLDURA.x * 2, PLACA, 0, -lz);
  return cena;
}

// Textura de uma placa: barras com frisos e vãos escuros entre elas, e a emenda
// em volta. Uma cópia em relevo (mapa de normais) faz a luz correr pelas barras.
function texturasPlaca(renderer) {
  const n = 256, borda = 9, frisos = 13;
  const cor = document.createElement("canvas");
  const rel = document.createElement("canvas");
  cor.width = cor.height = rel.width = rel.height = n;
  const c = cor.getContext("2d"), r = rel.getContext("2d");
  const dc = c.createImageData(n, n), dr = r.createImageData(n, n);
  const passo = (n - 2 * borda) / frisos;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let v = 205, ny = 0, nx = 0;
      const dentro = x >= borda && x < n - borda && y >= borda && y < n - borda;
      if (!dentro) {
        // aba da placa: um pouco mais escura, caindo para a emenda
        const dist = Math.min(x, y, n - 1 - x, n - 1 - y);
        v = dist < 2 ? 40 : 150;
        if (dist >= 2) { nx = x < borda ? -0.35 : x >= n - borda ? 0.35 : 0; ny = y < borda ? -0.35 : y >= n - borda ? 0.35 : 0; }
      } else {
        const t = ((y - borda) % passo) / passo;   // 0 a 1 dentro de cada friso
        if (t > 0.64) { v = 28; }                  // vão entre as barras
        else {
          const u = t / 0.64;                      // perfil arredondado da barra
          v = 170 + 60 * Math.sin(u * Math.PI);
          ny = (0.5 - u) * 1.1;
        }
      }
      const i = (y * n + x) * 4;
      dc.data[i] = dc.data[i + 1] = dc.data[i + 2] = v;
      dc.data[i + 3] = 255;
      const len = Math.hypot(nx, ny, 1);
      dr.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      dr.data[i + 1] = ((-ny / len) * 0.5 + 0.5) * 255;
      dr.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      dr.data[i + 3] = 255;
    }
  }
  c.putImageData(dc, 0, 0);
  r.putImageData(dr, 0, 0);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const mapa = new CanvasTexture(cor);
  mapa.colorSpace = SRGBColorSpace;
  mapa.anisotropy = aniso;
  const normais = new CanvasTexture(rel);
  normais.anisotropy = aniso;
  return { mapa, normais };
}

// Some aos poucos nas bordas: o concreto em volta do tapete se perde no escuro
function sumirNaBorda() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, "#fff");
  r.addColorStop(0.38, "#fff");
  r.addColorStop(1, "#000");
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  return new CanvasTexture(c);
}

// Piso e luminária que aparecem na tela. Tudo fica num grupo que gira junto com
// o carro, como um carro parado na vaga com a câmera dando a volta.
export function criarGaragem({ renderer, ambiente }) {
  const grupo = new Group();
  const { mapa, normais } = texturasPlaca(renderer);
  // plástico fosco: pouco brilho especular, senão a contraluz vira um véu claro no piso
  const material = new MeshPhysicalMaterial({
    map: mapa, normalMap: normais, roughness: 0.8, metalness: 0, specularIntensity: 0.35,
    envMap: ambiente, envMapIntensity: AMBIENTE_PISO,
  });
  const placas = new InstancedMesh(new PlaneGeometry(PLACA, PLACA), material, NX * NZ);
  const o = new Object3D(), cor = new Color();
  let i = 0;
  for (let a = 0; a < NX; a++) {
    for (let b = 0; b < NZ; b++) {
      const x = (a - NX / 2 + 0.5) * PLACA, z = (b - NZ / 2 + 0.5) * PLACA;
      o.position.set(x, 0, z);
      // placas vizinhas com os frisos virados 90°, como no piso de verdade
      o.rotation.set(-Math.PI / 2, 0, ((a + b) % 2) * (Math.PI / 2));
      o.updateMatrix();
      placas.setMatrixAt(i, o.matrix);
      const miolo = Math.abs(x) < MIOLO.x && Math.abs(z) < MIOLO.z;
      const moldura = Math.abs(x) < MOLDURA.x && Math.abs(z) < MOLDURA.z;
      placas.setColorAt(i, cor.set(miolo ? ((a + b) % 2 ? CLARA : ESCURA) : moldura ? VERMELHA : FORA));
      i++;
    }
  }
  grupo.add(placas);

  // acabamento preto em volta do tapete
  const acabamento = new MeshStandardMaterial({ color: 0x0e0f10, roughness: 0.7, envMap: ambiente, envMapIntensity: AMBIENTE_PISO });
  const W = (NX * PLACA) / 2, L = (NZ * PLACA) / 2, E = 0.09;
  for (const [w, l, x, z] of [[E, L * 2 + 2 * E, W + E / 2, 0], [E, L * 2 + 2 * E, -W - E / 2, 0], [W * 2, E, 0, L + E / 2], [W * 2, E, 0, -L - E / 2]]) {
    const m = new Mesh(new PlaneGeometry(w, l), acabamento);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0, z);
    grupo.add(m);
  }

  // concreto em volta, sumindo no escuro
  const concreto = new Mesh(new PlaneGeometry(36, 36), new MeshStandardMaterial({
    color: 0x1e1f21, roughness: 0.95, alphaMap: sumirNaBorda(), transparent: true, depthWrite: false,
    envMap: ambiente, envMapIntensity: AMBIENTE_PISO,
  }));
  concreto.rotation.x = -Math.PI / 2;
  concreto.position.y = -0.003;
  concreto.renderOrder = -4;
  grupo.add(concreto);

  // luminária: tubo aceso, um brilho em volta e outro mais largo e fraco
  const luminaria = new Group();
  const nucleo = new Mesh(tubos(0.018), new MeshBasicMaterial({ color: new Color(0xf6f8fc).multiplyScalar(4), transparent: true }));
  const brilho = new Mesh(tubos(0.06), new MeshBasicMaterial({ color: 0xcfdcff, transparent: true, opacity: 0.14, blending: AdditiveBlending, depthWrite: false }));
  const halo = new Mesh(tubos(0.16), new MeshBasicMaterial({ color: 0xb8c8ff, transparent: true, opacity: 0.045, blending: AdditiveBlending, depthWrite: false }));
  luminaria.add(nucleo, brilho, halo);
  luminaria.position.y = ALTURA_LUZ;
  grupo.add(luminaria);

  // tudo na camada 1: a câmera do reflexo no chão só vê o carro
  grupo.traverse((m) => m.layers.set(1));

  // Galpão: chega depois do carro (carregarGalpao) e acende aos poucos.
  // Do lado da câmera ele é cortado por um plano em pé (corteFrente), senão
  // as paredes e os móveis taparam o carro nas cenas de longe; com a câmera
  // no alto, um plano deitado (corteTeto) tira o telhado.
  // Ele é desenhado numa tela própria, atrás da página (dentro do .estudio),
  // e o carro na tela de cima: assim o letreiro "GT3 RS" do topo, que fica
  // entre as duas, continua aparecendo atrás do carro e na frente do galpão.
  renderer.localClippingEnabled = true;
  const corteFrente = new Plane(), corteTeto = new Plane(new Vector3(0, -1, 0), 1000);
  const doGalpao = [];   // materiais com a poça de luz: { material, base }
  const poca = { centro: { value: new Vector3() } };
  let galpao = null, acendeu = 0, inicio = 0;
  let fundo = null, cenaFundo = null, suporte = null; // tela, cena e giro do galpão
  const tamanho = new Vector2();

  // A poça de luz entra no material básico (sem luzes) depois da textura
  function comPoca(material) {
    material.onBeforeCompile = (sh) => {
      sh.uniforms.uCentro = poca.centro;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vMundo;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvMundo = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vMundo;\nuniform vec3 uCentro;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          float dPoca = length(vMundo.xz - uCentro.xz);
          float hPoca = vMundo.y - uCentro.y;
          diffuseColor.rgb *= mix(1.0, ${GALPAO.fundo.toFixed(3)}, smoothstep(${GALPAO.perto.toFixed(2)}, ${GALPAO.longe.toFixed(2)}, dPoca))
            * mix(1.0, ${GALPAO.alto.toFixed(3)}, smoothstep(2.0, 7.0, hPoca));`);
    };
    material.customProgramCacheKey = () => "galpao-poca";
    return material;
  }

  function carregarGalpao(loader, origem, { lugar, pronto } = {}) {
    const usar = (gltf) => {
      galpao = new Group();
      const cena = gltf.scene;
      cena.rotation.y = GALPAO.giro;
      // o ponto "centro" do galpão vai para baixo do carro; o chão dele fica
      // 2 cm abaixo do tapete de placas
      const [cx, cz] = GALPAO.centro;
      cena.position.set(-cx, -0.02, -cz).applyAxisAngle(new Vector3(0, 1, 0), GALPAO.giro);
      cena.traverse((o) => {
        if (!o.isMesh) return;
        const velho = o.material, nome = velho.name || "";
        o.layers.set(1);
        o.castShadow = o.receiveShadow = false;
        o.frustumCulled = true;
        if (/godrays/.test(nome)) {
          // fachos de luz das janelas: somam luz, sem a poça
          o.material = new MeshBasicMaterial({
            map: velho.map, transparent: true, depthWrite: false, blending: AdditiveBlending,
            side: DoubleSide, opacity: 0, clippingPlanes: [corteFrente, corteTeto],
          });
          o.renderOrder = 2;
          doGalpao.push({ material: o.material, raios: true });
        } else {
          const chao = /ground/.test(nome);
          o.material = comPoca(new MeshBasicMaterial({
            map: velho.map, side: DoubleSide, color: 0x000000,
            // o chão não tapa nada: fica inteiro até as paredes
            clippingPlanes: chao ? [] : [corteFrente, corteTeto],
          }));
          if (chao) o.renderOrder = -5;
          doGalpao.push({ material: o.material });
        }
        velho.dispose();
      });
      galpao.add(cena);
      try {
        fundo = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
        fundo.outputColorSpace = SRGBColorSpace;
        fundo.toneMapping = ACESFilmicToneMapping;
        fundo.localClippingEnabled = true;
        fundo.setClearColor(0x000000, 0);
        fundo.domElement.className = "estudio__galpao";
        lugar.appendChild(fundo.domElement);
        cenaFundo = new Scene();
        suporte = new Group();
        suporte.add(galpao);
        cenaFundo.add(suporte);
      } catch (e) {
        // sem uma segunda tela, o galpão entra na cena do carro (o letreiro fica atrás dele)
        fundo = null;
        grupo.add(galpao);
      }
      inicio = performance.now();
      pronto?.();
    };
    if (origem instanceof ArrayBuffer) loader.parse(origem, "", usar, () => {});
    else loader.load(origem, usar, undefined, () => {}); // sem o galpão, fica o fundo escuro de antes
  }

  // A luminária só aparece quando a câmera está bem abaixo dela: de cima ela
  // taparia o carro, e quase na altura dela vira um risco no alto da tela.
  // Acende junto com a luz da cena na abertura, e o piso também.
  // Devolve true enquanto o galpão ainda está acendendo (pede outro quadro).
  const comAmbiente = [material, acabamento, concreto.material];
  function animar(olho, piso, ligada, calmo = false) {
    const alturaCamera = olho.y - piso;
    for (const m of comAmbiente) m.envMapIntensity = AMBIENTE_PISO * ligada;
    const f = Math.min(1, Math.max(0, (ALTURA_LUZ - 1.1 - alturaCamera) / 0.6)) * ligada;
    luminaria.visible = f > 0.01;
    nucleo.material.opacity = f;
    brilho.material.opacity = 0.14 * f;
    halo.material.opacity = 0.045 * f;
    if (!galpao) return false;
    // acende em 0,9 s depois de chegar (na hora, com "reduzir movimento")
    acendeu = calmo ? 1 : Math.min(1, (performance.now() - inicio) / 900);
    const luz = ligada * acendeu * acendeu;
    for (const g of doGalpao) {
      if (g.raios) g.material.opacity = GALPAO.raios * luz;
      else g.material.color.setScalar(GALPAO.brilho * luz);
    }
    // o concreto que sumia no escuro dá lugar ao chão do galpão
    concreto.visible = acendeu < 1;
    concreto.material.opacity = 1 - acendeu;
    poca.centro.value.set(0, piso, 0);
    // plano em pé: some o que está entre a câmera e o carro, a partir de
    // GALPAO.corte metros do centro da vaga
    const h = Math.hypot(olho.x, olho.z) || 1;
    corteFrente.normal.set(-olho.x / h, 0, -olho.z / h);
    corteFrente.constant = GALPAO.corte;
    // plano deitado: com a câmera acima de 4,5 m o telhado vai sumindo de
    // cima para baixo, até cortar tudo acima de 3,2 m
    const alto = Math.min(1, Math.max(0, (alturaCamera - 4.5) / 2));
    corteTeto.constant = piso + 30 - (30 - 3.2) * alto * alto * (3 - 2 * alto);
    return acendeu < 1;
  }

  // Desenha o galpão na tela de trás com a mesma câmera, o mesmo giro e o
  // mesmo tamanho da tela do carro. Chamar logo depois de desenhar o carro.
  function desenharGalpao(camera) {
    if (!fundo) return;
    renderer.getDrawingBufferSize(tamanho);
    if (fundo.domElement.width !== tamanho.x || fundo.domElement.height !== tamanho.y) {
      fundo.setPixelRatio(1);
      fundo.setSize(tamanho.x, tamanho.y, false);
    }
    suporte.position.copy(grupo.position);
    suporte.rotation.copy(grupo.rotation);
    fundo.toneMappingExposure = renderer.toneMappingExposure;
    fundo.render(cenaFundo, camera);
  }

  // sem o reflexo do ambiente (placa de vídeo que não o desenha): tira o mapa
  function semAmbiente() {
    for (const m of comAmbiente) { m.envMap = null; m.needsUpdate = true; }
  }

  return { grupo, animar, semAmbiente, carregarGalpao, desenharGalpao, telaGalpao: () => fundo?.domElement };
}
