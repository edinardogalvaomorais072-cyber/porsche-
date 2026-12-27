// Câmbio no "Peça por peça": a alavanca de marcha em cena (pedido do
// Edinardo em 27/12: "uma cena cinematográfica da marcha do carro", com a
// foto da alavanca do console).
//
// A câmera entra pela porta do passageiro e chega baixa, de lado, na
// alavanca. Daí em diante a rolagem engata as marchas, seguindo o desenho do
// topo da manopla (R, N, D e a grade M com + e -): a alavanca sai do N para o
// D, vai para o M, do lado do motorista, e dá quatro toques no "+", voltando
// ao meio a cada toque, como numa troca de marcha. A câmera sobe para trás da
// manopla enquanto a alavanca vai para o D e o M, e fica parada nos toques.
// Rolando para cima, tudo volta.
//
// No modelo Weissach a manopla vem dentro de malhas grandes do interior
// (carbono, cromado e plástico brilhante); aqui os pedaços dela viram malhas
// próprias, presas a um pivô embaixo do console, e a coifa de couro dobra
// junto, mais em cima do que embaixo.
import { BufferAttribute, BufferGeometry, Group, MathUtils, Matrix4, Mesh, Quaternion, Vector3 } from "three";

// manopla e coifa, no espaço do carro (x: lado esquerdo, y: altura, z: frente)
const MANOPLA = { min: [-0.036, 0.565, 0.198], max: [0.036, 0.662, 0.292] };
const PIVO = [0, 0.47, 0.252];
const COIFA = [0.515, 0.577]; // altura em que a coifa começa e termina de dobrar
// ângulos (rad): para trás é negativo em x; para o lado do motorista, negativo em z
const D = -0.17, M = -0.14, TOQUE = -0.11;
const TOQUES = [0.56, 0.68, 0.8, 0.92]; // com a câmera já parada atrás da manopla

// posição da alavanca em cada ponto da cena (p de 0 a 1)
function posicao(p) {
  const s = MathUtils.smoothstep;
  let tras = D * s(p, 0.08, 0.2);                 // N para D
  const lado = M * s(p, 0.26, 0.38);              // D para M
  let toque = 0;
  for (const c of TOQUES) toque = Math.max(toque, 1 - s(Math.abs(p - c), 0.012, 0.05));
  tras += TOQUE * toque * s(p, 0.38, 0.42);       // "+" e de volta ao meio
  return { tras, lado };
}

function posicoesNoCarro(paraCarro, malha) {
  const m = new Matrix4().multiplyMatrices(paraCarro, malha.matrixWorld);
  const pos = malha.geometry.attributes.position;
  const v = new Vector3();
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return out;
}

// pedaços soltos da malha: triângulos ligados por vértices na mesma posição
function pedacos(geo, pos) {
  const n = geo.attributes.position.count;
  const pai = new Int32Array(n).map((_, i) => i);
  const raizDe = (i) => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
  const unir = (a, b) => { a = raizDe(a); b = raizDe(b); if (a !== b) pai[a] = b; };
  const mesmo = new Map();
  for (let i = 0; i < n; i++) {
    const chave = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
    if (mesmo.has(chave)) unir(i, mesmo.get(chave)); else mesmo.set(chave, i);
  }
  const idx = geo.index ? geo.index.array : Uint32Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < idx.length; t += 3) { unir(idx[t], idx[t + 1]); unir(idx[t], idx[t + 2]); }
  const caixas = new Map();
  for (let i = 0; i < n; i++) {
    const r = raizDe(i);
    let c = caixas.get(r);
    if (!c) caixas.set(r, (c = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
    for (let e = 0; e < 3; e++) {
      const x = pos[i * 3 + e];
      if (x < c.min[e]) c.min[e] = x;
      if (x > c.max[e]) c.max[e] = x;
    }
  }
  return { raizDe, idx, caixas };
}

const dentro = (c) => [0, 1, 2].every((e) => c.min[e] >= MANOPLA.min[e] && c.max[e] <= MANOPLA.max[e]);

// tira de uma malha os pedaços que ficam dentro da caixa da manopla e devolve
// uma malha nova só com eles (as duas usam os mesmos vértices)
function separarManopla(malha, paraCarro) {
  const geo = malha.geometry;
  const { raizDe, idx, caixas } = pedacos(geo, posicoesNoCarro(paraCarro, malha));
  const dela = new Set();
  for (const [r, c] of caixas) if (dentro(c)) dela.add(r);
  if (!dela.size) return null;
  const sim = [], nao = [];
  for (let t = 0; t < idx.length; t += 3) (dela.has(raizDe(idx[t])) ? sim : nao).push(idx[t], idx[t + 1], idx[t + 2]);
  const Indice = (lista) => new BufferAttribute(geo.attributes.position.count > 65535 ? Uint32Array.from(lista) : Uint16Array.from(lista), 1);
  const nova = new BufferGeometry();
  for (const nome in geo.attributes) nova.setAttribute(nome, geo.attributes[nome]);
  nova.setIndex(Indice(sim));
  geo.setIndex(Indice(nao));
  const parte = new Mesh(nova, malha.material);
  parte.name = `${malha.name}_manopla`;
  parte.castShadow = malha.castShadow;
  parte.receiveShadow = malha.receiveShadow;
  malha.parent.add(parte);
  parte.position.copy(malha.position);
  parte.quaternion.copy(malha.quaternion);
  parte.scale.copy(malha.scale);
  return parte;
}

export function prepararAlavanca(raiz) {
  raiz.updateMatrixWorld(true);
  const paraCarro = new Matrix4().copy(raiz.matrixWorld).invert();
  const pivo = new Group();
  pivo.name = "Pivo_Alavanca";
  pivo.position.set(...PIVO);
  raiz.add(pivo);
  pivo.updateMatrixWorld(true);
  let partes = 0;
  for (const nome of ["INT_CARBON_1_65_m", "INT_CHROME_BLACK_1_70_m", "INT_PLASTIC_GLOSS_0_120_m"]) {
    const malha = raiz.getObjectByName(nome);
    if (!malha?.geometry?.attributes?.position) continue;
    const parte = separarManopla(malha, paraCarro);
    if (parte) { pivo.attach(parte); partes++; }
  }
  // o desenho das marchas no topo já é uma malha só
  const desenho = raiz.getObjectByName("INT_DECAL_SHIFTER_91_m");
  if (desenho) { pivo.attach(desenho); partes++; }
  if (!partes) { raiz.remove(pivo); return null; }

  // coifa: cada vértice gira com o pivô, mais quanto mais alto
  const coifa = raiz.getObjectByName("INT_LEATHER_BLACK_1.001_101_m") || raiz.getObjectByName("INT_LEATHER_BLACK_1001_101_m");
  let dobrar = null;
  if (coifa?.geometry?.attributes?.position) {
    const pos = coifa.geometry.attributes.position;
    const paraCoifa = new Matrix4().multiplyMatrices(paraCarro, coifa.matrixWorld);
    const deCoifa = paraCoifa.clone().invert();
    const noCarro = posicoesNoCarro(paraCarro, coifa);
    const peso = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) peso[i] = MathUtils.smoothstep(noCarro[i * 3 + 1], COIFA[0], COIFA[1]);
    const centro = new Vector3(...PIVO), v = new Vector3(), q = new Quaternion(), um = new Quaternion();
    const giro = new Quaternion();
    dobrar = (rot) => {
      giro.setFromEuler(rot);
      for (let i = 0; i < pos.count; i++) {
        v.set(noCarro[i * 3], noCarro[i * 3 + 1], noCarro[i * 3 + 2]);
        if (peso[i] > 0) {
          q.slerpQuaternions(um, giro, peso[i]);
          v.sub(centro).applyQuaternion(q).add(centro);
        }
        v.applyMatrix4(deCoifa);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      pos.needsUpdate = true;
      coifa.geometry.computeBoundingSphere();
    };
  }

  let antes = "";
  return {
    // p: 0 a 1, o quanto já rolou da cena
    animar(p) {
      const { tras, lado } = posicao(MathUtils.clamp(p, 0, 1));
      const chave = `${tras.toFixed(4)} ${lado.toFixed(4)}`;
      if (chave === antes) return;
      antes = chave;
      pivo.rotation.set(tras, 0, lado);
      dobrar?.(pivo.rotation);
    },
  };
}
