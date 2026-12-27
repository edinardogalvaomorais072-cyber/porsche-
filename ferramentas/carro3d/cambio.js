// Câmbio no "Peça por peça" (pedido do Edinardo em 27/12: "uma cena
// cinematográfica da marcha", comandada pela rolagem).
//
// A câmera entra pelo lado do passageiro e chega perto do conta-giros. Daí em
// diante, a rolagem é o acelerador: rolando para baixo, o carro sobe da 1ª à
// 7ª marcha. A cada marcha o giro sobe, as luzes de troca dos lados do
// conta-giros acendem de baixo para cima, a borboleta da direita (+) puxa, o
// giro cai e o número muda no mostrador do conta-giros. Rolando para cima,
// tudo volta.
//
// Só vale para o modelo Weissach: as peças são achadas pelo nome e, se alguma
// faltar, aquela parte da cena simplesmente não acontece.
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, MathUtils, Matrix4,
  Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
} from "three";

// Relações aproximadas do PDK de 7 marchas, diferencial e volta do pneu
// traseiro (m). Servem só para o giro cair e a velocidade subir de um jeito
// crível; não são dados oficiais.
const RELACOES = [3.75, 2.38, 1.72, 1.34, 1.11, 0.96, 0.84];
const FINAL = 4.47, VOLTA_RODA = 2.25;
const LENTA = 1000, TROCA = 8800, MAX = 9000;
const FINAL_KMH = 296; // a cena termina na velocidade máxima, em 7ª
const kmhEm = (rpm, k) => (rpm / 60 / (RELACOES[k] * FINAL)) * VOLTA_RODA * 3.6;
const rpmEm = (kmh, k) => (kmh / 3.6 / VOLTA_RODA) * RELACOES[k] * FINAL * 60;
const RPM_FIM = rpmEm(FINAL_KMH, RELACOES.length - 1);

// p (0 a 1, o quanto já rolou na cena) vira marcha, giro e borboleta
function estado(p) {
  const n = RELACOES.length;
  const x = MathUtils.clamp(p, 0, 1) * n;          // 0 a 7
  const k = Math.min(Math.floor(x), n - 1);        // marcha - 1
  const s = x - k;                                  // quanto já andou na marcha
  const ini = k === 0 ? LENTA : (TROCA * RELACOES[k]) / RELACOES[k - 1];
  const fim = k === n - 1 ? RPM_FIM : TROCA;
  const rpm = ini + (fim - ini) * Math.pow(s, 0.9);
  // a borboleta puxa um pouco antes de cada troca e solta logo depois
  let puxar = 0;
  for (let b = 1; b < n; b++) {
    puxar = Math.max(puxar, 1 - MathUtils.smoothstep(Math.abs(x - b + 0.04), 0.05, 0.2));
  }
  return { rpm, marcha: k + 1, puxar, kmh: kmhEm(rpm, k) };
}

// Posição dos vértices de uma malha no espaço do carro
function posicoesNoCarro(raiz, malha) {
  raiz.updateMatrixWorld(true);
  const m = new Matrix4().copy(raiz.matrixWorld).invert().multiply(malha.matrixWorld);
  const pos = malha.geometry.attributes.position;
  const v = new Vector3();
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return out;
}

// Pedaços soltos da malha (triângulos ligados por vértices na mesma posição).
// Devolve, para cada triângulo, o número do pedaço, e a caixa de cada pedaço.
function pedacos(geo, pos) {
  const n = geo.attributes.position.count;
  const pai = new Int32Array(n).map((_, i) => i);
  const raizDe = (i) => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
  const unir = (a, b) => { a = raizDe(a); b = raizDe(b); if (a !== b) pai[a] = b; };
  // vértices repetidos (costuras de textura) contam como o mesmo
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
    if (!c) caixas.set(r, (c = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], centro: [0, 0, 0], n: 0 }));
    for (let e = 0; e < 3; e++) {
      const x = pos[i * 3 + e];
      if (x < c.min[e]) c.min[e] = x;
      if (x > c.max[e]) c.max[e] = x;
      c.centro[e] += x;
    }
    c.n++;
  }
  for (const c of caixas.values()) c.centro = c.centro.map((x) => x / c.n);
  return { raizDe, idx, caixas };
}

// Borboleta da direita (a do "+"). No modelo ela vem na mesma malha que a da
// esquerda e as alavancas da coluna; aqui ela vira uma malha própria, presa a
// uma dobradiça na ponta de dentro, perto do miolo do volante.
function separarBorboleta(raiz) {
  const malha = raiz.getObjectByName("INT_PLASTIC_0_138_m");
  if (!malha?.geometry?.attributes?.position) return null;
  const geo = malha.geometry;
  const pos = posicoesNoCarro(raiz, malha);
  const { raizDe, idx, caixas } = pedacos(geo, pos);
  // a borboleta fica entre x 0,205 e 0,278 (as alavancas passam de 0,28)
  const dela = new Set();
  for (const [r, c] of caixas) if (c.min[0] > 0.2 && c.max[0] < 0.279 && c.max[1] > 0.68 && c.min[1] < 0.8) dela.add(r);
  if (!dela.size) return null;
  const sim = [], nao = [];
  for (let t = 0; t < idx.length; t += 3) (dela.has(raizDe(idx[t])) ? sim : nao).push(idx[t], idx[t + 1], idx[t + 2]);
  const Indice = (lista) => new BufferAttribute(geo.attributes.position.count > 65535 ? Uint32Array.from(lista) : Uint16Array.from(lista), 1);
  const nova = new BufferGeometry();
  for (const nome in geo.attributes) nova.setAttribute(nome, geo.attributes[nome]);
  nova.setIndex(Indice(sim));
  nova.boundingSphere = geo.boundingSphere;
  nova.boundingBox = geo.boundingBox;
  geo.setIndex(Indice(nao));
  const borboleta = new Mesh(nova, malha.material);
  borboleta.name = "Borboleta_Direita";
  borboleta.castShadow = malha.castShadow;
  borboleta.receiveShadow = malha.receiveShadow;
  // dobradiça: ponta de dentro, no meio da altura, eixo de pé
  let xMax = -Infinity, yMin = Infinity, yMax = -Infinity, zMed = 0, nz = 0;
  for (const r of dela) {
    const c = caixas.get(r);
    xMax = Math.max(xMax, c.max[0]); yMin = Math.min(yMin, c.min[1]); yMax = Math.max(yMax, c.max[1]);
    zMed += c.centro[2]; nz++;
  }
  const dobradica = new Group();
  dobradica.name = "Dobradica_Borboleta";
  dobradica.position.set(xMax, (yMin + yMax) / 2, zMed / nz);
  raiz.add(dobradica);
  dobradica.updateMatrixWorld(true);
  malha.parent.add(borboleta);
  borboleta.position.copy(malha.position);
  borboleta.quaternion.copy(malha.quaternion);
  borboleta.scale.copy(malha.scale);
  dobradica.attach(borboleta); // continua no mesmo lugar, agora presa à dobradiça
  return dobradica;
}

// Luzes de troca: 16 segmentos de cada lado do conta-giros. Na cena, eles
// acendem de baixo para cima conforme o giro (verde, amarelo, vermelho) e
// ficam todos vermelhos na hora de trocar.
const CORES_LUZ = [...Array(7).fill(0x2fe36b), ...Array(5).fill(0xffc21a), ...Array(4).fill(0xff3b2f)].map((c) => new Color(c));
const APAGADA = new Color(0x121212);
function prepararLuzes(raiz) {
  const malha = raiz.getObjectByName("INT_CLUSTER_SHIFT_78_m");
  if (!malha?.geometry?.attributes?.position) return null;
  const geo = malha.geometry;
  const pos = posicoesNoCarro(raiz, malha);
  const { raizDe, caixas } = pedacos(geo, pos);
  // cada segmento é um pedaço; o lado sai do x, a ordem sai da altura
  const lados = [[], []];
  for (const [r, c] of caixas) lados[c.centro[0] < 0.34 ? 0 : 1].push([r, c.centro[1]]);
  const nivel = new Map();
  for (const lado of lados) lado.sort((a, b) => a[1] - b[1]).forEach(([r], i) => nivel.set(r, Math.round((i / Math.max(1, lado.length - 1)) * 15)));
  const n = geo.attributes.position.count;
  const nivelDo = new Int8Array(n);
  for (let i = 0; i < n; i++) nivelDo[i] = nivel.get(raizDe(i)) ?? 0;
  const cores = new BufferAttribute(new Float32Array(n * 3), 3);
  const material = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  material.name = "Luzes_Troca";
  const original = malha.material;
  let corGeo = null, antes = "";
  return {
    // rpm: giro do motor; ligada: se a cena está na tela
    mostrar(rpm, ligada) {
      if (!ligada) {
        if (malha.material !== original) malha.material = original;
        antes = "";
        return;
      }
      if (!corGeo) { geo.setAttribute("color", cores); corGeo = cores; }
      if (malha.material !== material) malha.material = material;
      const acesas = MathUtils.clamp((rpm - 5000) / (TROCA - 5000), 0, 1) * 16;
      const trocar = rpm >= TROCA - 60;
      const chave = trocar ? "t" : acesas.toFixed(2);
      if (chave === antes) return;
      antes = chave;
      const c = new Color();
      for (let i = 0; i < n; i++) {
        const k = nivelDo[i];
        if (trocar) c.copy(CORES_LUZ[15]);
        else c.copy(APAGADA).lerp(CORES_LUZ[k], MathUtils.clamp(acesas - k, 0, 1));
        cores.setXYZ(i, c.r, c.g, c.b);
      }
      cores.needsUpdate = true;
    },
  };
}

// Mostrador de marcha e velocidade na parte de baixo do conta-giros (onde o
// modelo traz só "mph"): uma pequena tela desenhada num canvas.
const FONTE = '"Barlow Semi Condensed", "Barlow", "Arial Narrow", sans-serif';
function criarMostrador(raiz) {
  if (!raiz.getObjectByName("ARROW_RPM_61")) return null;
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d");
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  const tela = new Mesh(new PlaneGeometry(0.036, 0.018), new MeshBasicMaterial({ map: tex, toneMapped: false }));
  tela.name = "Mostrador_Marcha";
  // 1,6 cm abaixo do eixo do ponteiro, 1 mm à frente do fundo do mostrador,
  // virada para o banco (o mostrador é um pouco inclinado para cima)
  tela.position.set(0.34, 0.7746, 0.4913);
  tela.lookAt(new Vector3(0.34, 0.7746 + 0.105, 0.4913 - 0.995));
  tela.visible = false;
  raiz.add(tela);
  let antes = "";
  const desenhar = (marcha, kmh) => {
    g.fillStyle = "#050505";
    g.fillRect(0, 0, 256, 128);
    g.textBaseline = "alphabetic";
    g.fillStyle = "#f4f4f2";
    g.textAlign = "center";
    g.font = `700 112px ${FONTE}`;
    g.fillText(String(marcha), 72, 112);
    g.textAlign = "right";
    g.font = `600 54px ${FONTE}`;
    g.fillText(String(kmh), 244, 70);
    g.fillStyle = "#9a9a96";
    g.font = `500 26px ${FONTE}`;
    g.fillText("km/h", 244, 106);
    tex.needsUpdate = true;
  };
  document.fonts?.ready.then(() => { if (antes) { const [m, k] = antes.split(" "); desenhar(m, k); } });
  return {
    mostrar(marcha, kmh, ligada) {
      tela.visible = ligada;
      if (!ligada) return;
      const chave = `${marcha} ${Math.round(kmh)}`;
      if (chave === antes) return;
      antes = chave;
      desenhar(marcha, Math.round(kmh));
    },
  };
}

export function prepararCambio(raiz) {
  const borboleta = separarBorboleta(raiz);
  const luzes = prepararLuzes(raiz);
  const mostrador = criarMostrador(raiz);
  if (!borboleta && !luzes && !mostrador) return null;
  let rpmVisto = LENTA, angulo = 0;
  return {
    // p: 0 a 1, o quanto já rolou da cena; peso: o quanto a câmera está nela.
    // Devolve o giro (0 a 1) para o ponteiro e se ainda precisa de quadros.
    animar(dt, p, peso, calmo) {
      const e = estado(p);
      // o ponteiro cai rápido na troca e sobe junto com a rolagem
      const k = calmo ? 1 : 1 - Math.exp(-dt * (e.rpm < rpmVisto ? 16 : 10));
      rpmVisto += (e.rpm - rpmVisto) * k;
      if (Math.abs(rpmVisto - e.rpm) < 2) rpmVisto = e.rpm;
      const ligada = peso > 0.02;
      luzes?.mostrar(rpmVisto, ligada);
      mostrador?.mostrar(e.marcha, kmhEm(rpmVisto, e.marcha - 1), ligada);
      const alvo = ligada ? -0.2 * e.puxar : 0; // ~11° na ponta: a borboleta vem pouco mais de 1 cm
      angulo += (alvo - angulo) * (calmo ? 1 : 1 - Math.exp(-dt * 18));
      if (Math.abs(alvo - angulo) < 1e-4) angulo = alvo;
      if (borboleta) borboleta.rotation.y = angulo;
      return {
        giro: MathUtils.clamp((rpmVisto - LENTA) / (MAX - LENTA), 0, 1),
        mexendo: ligada && (rpmVisto !== e.rpm || angulo !== alvo),
      };
    },
  };
}
