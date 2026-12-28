// Visualizador 3D do GT3 RS.
// O carro fica fixo ao fundo da página. A cada seção, a rolagem leva a câmera
// a um novo ângulo e pode abrir portas e capô. No topo, o visitante gira o
// carro arrastando e abre portas e capô tocando nelas.
import {
  WebGLRenderer, Scene, PerspectiveCamera, AnimationMixer, PMREMGenerator, DirectionalLight,
  ACESFilmicToneMapping, SRGBColorSpace, Clock, Vector3, Color, Box3, Mesh, PlaneGeometry,
  MeshBasicMaterial, CanvasTexture, PCFSoftShadowMap, BoxGeometry, SphereGeometry,
  BackSide, PointLight, MathUtils, Sprite, SpriteMaterial, AdditiveBlending, CircleGeometry, MeshStandardMaterial,
  Raycaster, Vector2, PropertyBinding, HemisphereLight,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { manchaSuave, brilhoFino } from "./luz.js";
import { montarGaragem, criarGaragem } from "./garagem.js";
import { criarReflexo } from "./reflexo.js";
import { CAMADA_SOMBRA } from "./piso.js";
import { prepararCores, comporFoto } from "./configurador.js";
import { criarVento } from "./vento.js";
import { detalharCockpit } from "./cockpit.js";
import { prepararAlavanca } from "./alavanca.js";
import { prepararCambio } from "./cambio.js";
import { prepararFreada } from "./freada.js";
import { furarDiscos } from "./freios.js";
import { prepararAsa } from "./asa.js";
import { porBrasao, brasaoNoVolante } from "./brasao.js";
import { prepararCarbono } from "./carbono.js";
import { checarLuz } from "./checar-luz.js";

const lugar = document.getElementById("carro-3d");      // espaço do carro no topo (tem a foto de espera)
const aviso = document.getElementById("carro-estado");
const controles = document.querySelectorAll("[data-animacao]");
const botaoAsa = document.querySelector("[data-asa]");
const calmo = window.matchMedia("(prefers-reduced-motion: reduce)");
const ERRO = "Não foi possível abrir o modelo 3D neste navegador. A foto do carro continua aqui.";

// Abertura de cinema: a página começa preta (.abertura no HTML), os faróis
// acendem primeiro, depois a luz de recorte desenha a silhueta e o estúdio
// acende com a câmera chegando ao carro. Só então o texto aparece.
// Clique, toque, tecla ou rolagem aceleram até o fim. Enquanto o carro
// carrega, a cortina espera (até 25 s); depois disso a página aparece como sempre.
const html = document.documentElement;
const cortina = document.querySelector(".abertura");
const abertura = { ativa: false, t: -1, vel: 1, clara: 0, dur: 1300, ui: false };
const ABRE = { farois: 0.8, facho: [1.2, 2.4], contra: [2.0, 3.6], luz: [2.6, 4.6], clarear: 2.9, texto: 4.3, fim: 5.2 };
function soltarCortina(rapido) {
  abertura.ativa = false;
  html.classList.remove("abrindo");
  if (!cortina) return;
  cortina.classList.add(rapido ? "abertura--sai" : "abertura--clara");
  setTimeout(() => cortina.remove(), 1500);
}
// link direto para uma seção (#monte, #pecas...): vai direto para ela, sem abertura
const alvoLink = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
if (cortina) {
  if (alvoLink || !cortina.isConnected || cortina.classList.contains("abertura--sai")) {
    soltarCortina(true);
  } else {
    cortina.classList.add("abertura--viva");
    html.classList.add("abrindo");
    abertura.ativa = true;
    window.scrollTo(0, 0);
    // carro demorando muito: desiste da abertura e mostra a página
    setTimeout(() => { if (abertura.ativa && abertura.t < 0) soltarCortina(true); }, 25000);
    // Enquanto o carro carrega, um clique não cancela nada (a abertura espera);
    // quem rolar a página durante a carga cai direto no conteúdo (ver "pronto").
    const pular = () => {
      if (!abertura.ativa || abertura.t < 0) return;
      abertura.vel = 6;
      if (!abertura.clara) { abertura.clara = performance.now(); abertura.dur = 450; cortina.classList.add("abertura--sai"); }
    };
    for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.addEventListener(ev, pular, { passive: true });
  }
}
// faróis: duas piscadas rápidas e acendem de vez
function piscar(t) {
  const a = ABRE.farois;
  if (t < a) return 0;
  if (t < a + 0.08) return 0.8;
  if (t < a + 0.2) return 0.05;
  if (t < a + 0.3) return 1;
  if (t < a + 0.42) return 0.2;
  return 0.2 + 0.8 * MathUtils.smoothstep(t, a + 0.42, a + 0.8);
}

// Paradas da câmera, uma por seção (data-cena no HTML).
// dir: de onde a câmera olha (x = lado esquerdo do carro, y = altura, z = frente)
// lado: onde o carro aparece na tela no computador (-1 esquerda, 0 centro, 1 direita)
// Luz de cada cena (para ser cinematográfica, cada parada tem o seu clima):
// chave: de onde vem a luz principal, que faz a sombra (em volta do carro)
// forca/cor: intensidade e cor da luz principal; contra: luz de recorte atrás
// estudio: giro dos softboxes refletidos na pintura (radianos)
// expo: exposição; leds: brilho de faróis e lanternas
const LUZES = {
  topo:      { chave: [0.55, 1, 0.15], forca: 3.2, cor: 0xfff4e6, contra: 1.8, estudio: 0.0, expo: 1.1,  leds: 1.0 },
  motor:     { chave: [1, 0.55, 0.25], forca: 3.0, cor: 0xffd9b0, contra: 3.0, estudio: 1.9, expo: 0.95, leds: 1.25 },
  pista:     { chave: [0.6, 0.5, -0.8], forca: 3.4, cor: 0xffe2c2, contra: 2.2, estudio: 3.6, expo: 1.0,  leds: 1.15 },
  testdrive: { chave: [0.2, 1, 0.3],  forca: 3.0, cor: 0xffffff, contra: 1.4, estudio: 5.0, expo: 1.15, leds: 0.9 },
  // ao volante: luz de cima e da frente entrando pelo para-brisa, cabine acesa
  // cabine: luz quente dentro do carro (0 a 1), somada à das portas abertas
  cockpit:   { chave: [0.25, 1, 0.7],  forca: 3.0, cor: 0xf4f7ff, contra: 0.8, estudio: 0.4, expo: 1.15, leds: 1.0, cabine: 1 },
  // a porta do motorista abrindo: luz de fora, do lado da porta, e a cabine já acendendo
  cockpit_porta: { chave: [0.8, 0.9, -0.25], forca: 3.2, cor: 0xfff4e6, contra: 1.6, estudio: 1.2, expo: 1.1, leds: 1.0, cabine: 0.7 },
  // peça por peça
  cambio:    { chave: [-0.7, 0.8, 0.3],  forca: 2.8, cor: 0xfff1e0, contra: 1.6, estudio: 4.2, expo: 1.15, leds: 1.0 },
  suspensao: { chave: [-0.2, 0.9, 0.7],  forca: 3.2, cor: 0xffffff, contra: 2.4, estudio: 4.6, expo: 1.1,  leds: 1.2 },
  freios:    { chave: [-0.8, 0.6, -0.4], forca: 3.4, cor: 0xffe6cc, contra: 2.4, estudio: 3.2, expo: 1.1,  leds: 1.0 },
  aero:      { chave: [0.4, 1, 0.3],   forca: 3.2, cor: 0xffffff, contra: 2.0, estudio: 5.4, expo: 1.1,  leds: 1.1 },
  assist:    { chave: [0.2, 1, 0.2],    forca: 3.0, cor: 0xffffff, contra: 1.2, estudio: 0.6, expo: 1.15, leds: 0.9 },
  // monte o seu: luz clara de showroom, igual nas três paradas
  monte:     { chave: [-0.5, 1, 0.45],  forca: 3.2, cor: 0xffffff, contra: 1.8, estudio: 2.6, expo: 1.12, leds: 1.0 },
};
LUZES.monte_pintura = LUZES.monte_rodas = LUZES.monte_pincas = LUZES.monte_weissach = LUZES.monte;
LUZES.cockpit_entrar = LUZES.cockpit_giros = LUZES.cockpit_pneus = LUZES.cockpit_oleo = LUZES.cockpit_volante = LUZES.cockpit;
// câmbio: dentro do carro, na alavanca, com a mesma luz do "Ao volante"
LUZES.cambio_alavanca = LUZES.cambio_meio = LUZES.cambio_fim = LUZES.cockpit;
// entrada do câmbio pela porta do passageiro: a luz da porta do "Ao volante", espelhada
LUZES.cambio_porta = { ...LUZES.cockpit_porta, chave: [-0.8, 0.9, -0.25] };
LUZES.cambio_entrar = LUZES.cockpit;
// conta-giros do câmbio: também dentro do carro
LUZES.cambio_volante = LUZES.cambio_marchas = LUZES.cambio_giros = LUZES.cockpit;
// freio: a mesma luz nas três paradas
LUZES.freios_perto = LUZES.freios_fim = LUZES.freios;

const CENAS = {
  topo:      { dir: [-0.66, 0.18, 0.73], dist: 10, alvo: [0, 1.05, 0],    lado: 0,  portas: 0, capo: 0 },
  motor:     { dir: [0.62, 0.16, -0.77], dist: 8.6, alvo: [0, 0.6, -0.4],  lado: 1,  portas: 0, capo: 0 },
  // Pensado volta a volta: perto da asa traseira, por trás e um pouco de cima,
  // do lado +x (o mesmo da porta por onde a câmera entra no "Ao volante").
  // Aqui o botão "Abrir asa" abre e fecha a aba da asa (asa.js).
  pista:     { dir: [0.5, 0.45, -0.74], dist: 4.6, alvo: [-0.2, 1.1, -2], lado: -1, portas: 0, capo: 0, local: 1, subir: 0.3, cel: 1.45 },
  testdrive: { dir: [0.75, 0.6, 0.55],   dist: 8.2, alvo: [0.1, 0.55, 0],  lado: 1,  portas: 1, capo: 1 },
  // Ao volante (pedido do Edinardo em 21/12: entrar pela porta, e não descer
  // pelo teto). Uma parada por marco da seção, em ordem:
  // 1. de fora, atrás da porta do motorista (lado +x, o mesmo da cena "pista"),
  //    que abre enquanto a câmera chega; a do passageiro fica fechada;
  // 2. no vão da porta, na altura do banco, já olhando o volante;
  // 3. sentado, na altura dos olhos (lente aberta, como o olhar de quem dirige);
  // 4. closes: conta-giros pelo vão de cima do volante, as telas dos lados
  //    dele (uma de cada vez) e o volante de três quartos. Na saída, a câmera
  //    volta pelo vão.
  // Entre duas paradas, a câmera anda pelo caminho da rolagem (ver "trilho"),
  // então nunca corta caminho pelo teto ou pelas colunas. Nos saltos (links do
  // menu), ela não voa: a imagem apaga e volta já no lugar.
  // carona: porta do passageiro (o padrão é igual a "portas")
  // fovCel: lente no celular, onde a imagem é estreita e, dentro do carro, a
  // câmera não tem como recuar; foco: o quanto a vinheta fecha no close
  cockpit_porta:  { dir: [1.55, 0.5, -1.45], dist: 2.18, alvo: [0.75, 0.75, 0.15], lado: 0.5, portas: 1, carona: 0, capo: 0, local: 1, subir: 0.08, cel: 1.45, fov: 34, fovCel: 48 },
  cockpit_entrar: { dir: [0.75, 0.15, -0.55], dist: 0.94, alvo: [0.3, 0.8, 0.35], lado: 0.5, portas: 1, carona: 0, capo: 0, local: 1, subir: 0.1, cel: 1, fov: 58, fovCel: 72 },
  cockpit:        { dir: [0, 0.3, -0.95],     dist: 0.72, alvo: [0.34, 0.8, 0.4], lado: 0.55, portas: 1, carona: 0, capo: 0, local: 1, subir: 0.1, cel: 1, fov: 58, fovCel: 66, foco: 0.4 },
  cockpit_giros:  { dir: [0.005, 0.07, -0.39], dist: 0.4, alvo: [0.34, 0.79, 0.49], lado: 0.5, portas: 1, carona: 0, capo: 0, local: 1, subir: 0.18, cel: 1, fov: 24, fovCel: 46, foco: 1 },
  // as telas em dois tempos, da porta para o centro: a da esquerda (pneus) e a
  // da direita (óleo, água e combustível), sempre do lado oposto ao texto
  cockpit_pneus:  { dir: [0.17, 0.105, -0.34], dist: 0.39, alvo: [0.47, 0.795, 0.48], lado: 0.5, portas: 1, carona: 0, capo: 0, local: 1, subir: 0.18, cel: 1, fov: 32, fovCel: 56, foco: 1 },
  cockpit_oleo:   { dir: [0.23, 0.085, -0.36], dist: 0.44, alvo: [0.19, 0.795, 0.48], lado: 0.8, portas: 1, carona: 0, capo: 0, local: 1, subir: 0.18, cel: 1, fov: 32, fovCel: 56, foco: 1 },
  cockpit_volante:{ dir: [-0.24, 0.155, -0.23], dist: 0.37, alvo: [0.34, 0.745, 0.25], lado: 0.5, portas: 1, carona: 0, capo: 0, local: 1, subir: 0.18, cel: 1, fov: 42, fovCel: 64, foco: 1 },
  // Peça por peça: closes nas peças. local: a câmera gira junto com o carro
  // (se ele foi girado pelo botão), para continuar olhando a mesma peça.
  // O lado esquerdo do carro é +x; a frente é +z. As peças são vistas pelo lado
  // direito (-x), para a câmera não cruzar o carro a cada troca.
  cambio:    { dir: [-1, 0.35, 0.3],     dist: 4.6, alvo: [-0.3, 0.75, 0.1],  lado: -1, portas: 0, capo: 0, local: 1, subir: 0.26 },
  // Entrada pela porta (27/12, pedido do Edinardo: nada de entrar pela parte
  // de cima do carro): a porta do passageiro abre, a câmera desce para a
  // altura do banco e entra pelo vão, como no "Ao volante" (espelhado). Na
  // saída, depois do conta-giros, ela volta pelo mesmo vão (marco repetido).
  // Só a porta do passageiro abre durante todo o câmbio.
  cambio_porta:  { dir: [-1.55, 0.5, -1.45], dist: 2.18, alvo: [-0.75, 0.75, 0.15], lado: -1, portas: 0, carona: 1, capo: 0, local: 1, subir: 0.24, cel: 1.45, fov: 34, fovCel: 48 },
  cambio_entrar: { dir: [-0.75, 0.15, -0.55], dist: 0.94, alvo: [-0.3, 0.8, 0.35],   lado: -1, portas: 0, carona: 1, capo: 0, local: 1, subir: 0.24, cel: 1, fov: 58, fovCel: 72 },
  // Alavanca de marcha em cena (27/12, alavanca.js): de fora, a câmera entra
  // pela porta do passageiro e chega baixa, de lado, na alavanca; enquanto a
  // rolagem engata as marchas, ela sobe para trás da manopla, de onde se vê o
  // desenho R, N, D e M no topo.
  cambio_alavanca: { dir: [-0.22, 0.06, -0.13], dist: 0.34,  alvo: [0.005, 0.612, 0.25], lado: -1, portas: 0, carona: 1, capo: 0, local: 1, subir: 0.24, cel: 1, fov: 34, fovCel: 44, foco: 0.6 },
  cambio_fim:      { dir: [-0.12, 0.13, -0.21], dist: 0.37,  alvo: [0.035, 0.625, 0.235], lado: -1, portas: 0, carona: 1, capo: 0, local: 1, subir: 0.24, cel: 1, fov: 34, fovCel: 44, foco: 0.8 },
  // Conta-giros em cena (27/12, cambio.js; voltou a pedido do Edinardo depois
  // da alavanca): a câmera sai da alavanca e chega por trás do volante, entre
  // o conta-giros e a borboleta do "+". Do volante ao fim, a rolagem sobe as
  // marchas de 1 a 7; a câmera vai chegando mais perto enquanto isso.
  cambio_volante: { dir: [-0.35, 0.135, -0.36], dist: 0.52,  alvo: [0.3, 0.765, 0.36],  lado: -1, portas: 0, carona: 1, capo: 0, local: 1, subir: 0.26, cel: 1, fov: 42, fovCel: 62, foco: 0.5 },
  cambio_marchas: { dir: [-0.11, 0.085, -0.36], dist: 0.386, alvo: [0.31, 0.775, 0.42], lado: -1, portas: 0, carona: 1, capo: 0, local: 1, subir: 0.26, cel: 1, fov: 40, fovCel: 58, foco: 0.8 },
  cambio_giros:   { dir: [-0.09, 0.09, -0.3],   dist: 0.326, alvo: [0.315, 0.755, 0.43], lado: -1, portas: 0, carona: 1, capo: 0, local: 1, subir: 0.2,  cel: 1, fov: 36, fovCel: 62, foco: 1 },
  suspensao: { dir: [-0.55, 0.1, 0.83],  dist: 3.8, alvo: [-0.8, 0.38, 1.2],  lado: -1, portas: 0, capo: 0, local: 1, subir: 0.26 },
  freios:    { dir: [-0.97, 0.12, -0.2], dist: 3.6, alvo: [-0.8, 0.36, -1.25], lado: -1, portas: 0, capo: 0, local: 1, subir: 0.26 },
  // Freio em cena (27/12, freada.js): a câmera vai para a frente da roda
  // traseira direita, baixa, olhando a pinça entre os raios; do primeiro ao
  // último marco, a rolagem freia a roda até parar.
  freios_perto: { dir: [-0.93, 0.1, 0.36], dist: 1.7, alvo: [-0.82, 0.34, -1.17], lado: -1, portas: 0, capo: 0, local: 1, subir: 0.26, cel: 1.6 },
  freios_fim:   { dir: [-0.95, 0.04, 0.3], dist: 1.1, alvo: [-0.84, 0.33, -1.14], lado: -1, portas: 0, capo: 0, local: 1, subir: 0.26, cel: 1.6 },
  aero:      { dir: [-0.6, 0.42, -0.68], dist: 11, alvo: [0, 0.65, -0.3],     lado: -1, portas: 0, capo: 0, local: 1, subir: 0.26 },
  assist:    { dir: [-0.38, 0.92, 0.03], dist: 12.5, alvo: [0, 0.3, 0],        lado: -1, portas: 0, capo: 0, local: 1, subir: 0.26 },
  // Monte o seu: o carro gira devagar; ao escolher uma cor, ele para e a
  // câmera vai à lateral (pintura) ou até a roda dianteira (rodas e pinças).
  // cel: no celular, quanto a câmera se afasta (o padrão é 1,8)
  monte:        { dir: [-0.72, 0.2, 0.66],  dist: 10.5, alvo: [0, 0.6, 0],        lado: -1, portas: 0, capo: 0, subir: 0.33, cel: 1.6 },
  monte_pintura:{ dir: [-0.93, 0.15, 0.34], dist: 9.4,  alvo: [0, 0.6, 0.05],     lado: -1, portas: 0, capo: 0, subir: 0.33, cel: 1.75 },
  monte_rodas:  { dir: [-0.88, 0.12, 0.46], dist: 3.7,  alvo: [-0.8, 0.36, 1.2],  lado: -1, portas: 0, capo: 0, subir: 0.33, cel: 1.6 },
  monte_pincas: { dir: [-0.98, 0.06, 0.18], dist: 2.9,  alvo: [-0.8, 0.36, 1.16], lado: -1, portas: 0, capo: 0, subir: 0.33, cel: 1.6 },
  // pacote Weissach: de cima e pela frente, para ver capô, teto e retrovisor
  monte_weissach:{ dir: [-0.6, 0.62, 0.5], dist: 8.6, alvo: [0, 0.75, 0.25],    lado: -1, portas: 0, capo: 0, subir: 0.33, cel: 1.6 },
};

// câmbio: a câmera chega atrás da manopla no marco do meio e fica parada ali
// durante os toques no "+"
CENAS.cambio_meio = CENAS.cambio_fim;

// Letreiro PORSCHE da asa (modelo Weissach). Ele fica na face de trás da asa,
// que quase não pega luz, e o branco aparecia cinza escuro; o Edinardo pediu
// "um branco bem branco". O letreiro ganha um material próprio que brilha com a
// própria textura, então fica branco com qualquer luz. O letreiro da traseira
// usa o mesmo material de origem e não muda.
function clarearLetreiroAsa(raiz) {
  const letreiro = raiz.getObjectByName("EXT_DECAL_REAR_1_46_m");
  if (!letreiro?.material?.map) return;
  const m = letreiro.material.clone();
  m.name = "Letreiro_Asa";
  m.color.setHex(0xffffff);
  m.emissive.setHex(0xffffff);
  m.emissiveMap = m.map;
  m.emissiveIntensity = 1;
  m.roughness = 0.45;
  letreiro.material = m;
}

function falhar() {
  if (abertura.ativa) soltarCortina(true);
  lugar.classList.add("carro-3d--falhou");
  aviso.textContent = ERRO;
  controles.forEach((b) => (b.disabled = true));
}

let renderer;
try {
  renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
} catch (e) {
  falhar();
}
if (renderer) iniciar();

function iniciar() {
  const palco = document.createElement("div");
  palco.className = "palco-3d";
  palco.setAttribute("aria-hidden", "true");
  document.body.prepend(palco);
  // Garagem: a parede escura e o chão ao longe são CSS, atrás do letreiro; o
  // tapete de placas e a luminária são 3D (garagem.js). O carro3d.js informa
  // ao CSS onde fica o horizonte e onde bate a luz.
  const estudio = document.createElement("div");
  estudio.className = "estudio";
  estudio.setAttribute("aria-hidden", "true");
  document.body.prepend(estudio);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  palco.appendChild(renderer.domElement);
  const celular = window.matchMedia("(max-width: 859px), (pointer: coarse)").matches;

  const cena = new Scene();
  cena.environment = new PMREMGenerator(renderer).fromScene(montarGaragem(), 0.02).texture;
  cena.environmentIntensity = 1.5;

  // Luz principal: é ela que desenha a sombra no chão.
  const luz = new DirectionalLight(0xfff4e6, 2.4);
  luz.castShadow = true;
  luz.shadow.mapSize.set(celular ? 1024 : 2048, celular ? 1024 : 2048);
  Object.assign(luz.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 30 });
  luz.shadow.bias = -0.0004;
  luz.shadow.normalBias = 0.03;
  luz.shadow.radius = celular ? 3 : 5;
  cena.add(luz, luz.target);
  // Contraluz fria atrás do carro, do lado oposto à câmera: recorta a silhueta.
  const recorte = new DirectionalLight(0xcfdcff, 1.4);
  cena.add(recorte, recorte.target);
  // Luz quente dentro da cabine, que aparece quando as portas abrem.
  const cabine = new PointLight(0xfff1e2, 0, 2.2, 2);
  cabine.position.set(0, 0.9, 0.1);

  // Tapete de placas e luminária de hexágonos. O piso (piso.js) recebe a
  // sombra da luz principal, a sombra da luz do teto e o reflexo do carro.
  const reflexo = criarReflexo({ larguraMax: celular ? 512 : 1600, escala: celular ? 0.5 : 0.75 });
  const garagem = criarGaragem({ renderer, ambiente: cena.environment, celular, reflexo });
  cena.add(garagem.grupo);
  // Teste da luz (checar-luz.js): em algumas placas de vídeo o reflexo da
  // garagem ou a sombra falham e o carro fica quase preto. Sem reflexo entra
  // uma luz de reserva (céu e réguas das paredes, como no reflexo); sem
  // sombra, a luz principal deixa de fazer sombra e fica só a da luz do teto.
  const teste = checarLuz(renderer, cena.environment);
  document.documentElement.dataset.luz = [teste.ambiente ? "reflexo" : "reserva", teste.sombra ? "sombra" : "sem-sombra",
    ...teste.leituras].join(" ");
  const reserva = [];
  if (!teste.ambiente) {
    cena.environment = null;
    garagem.semAmbiente();
    const luzReserva = (l, forca, x, y, z) => {
      l.intensity = l.userData.forca = forca;
      l.position.set(x, y, z);
      reserva.push(l);
      cena.add(l);
    };
    luzReserva(new HemisphereLight(0xdde5f0, 0x26282c), 1.0, 0, 1, 0);
    luzReserva(new DirectionalLight(0xe8ecf2), 1.6, -6.5, 1.6, 0.5);  // régua da parede
    luzReserva(new DirectionalLight(0xe8ecf2), 1.1, 6.5, 1.6, -0.5);  // a outra, mais fraca
    luzReserva(new DirectionalLight(0xffffff), 0.6, 0, 1.3, -7);      // fundo
    luzReserva(new DirectionalLight(0xf6f8fc), 0.8, 0, 6, 0);         // luminária de hexágonos
  }
  if (!teste.sombra) {
    renderer.shadowMap.enabled = false;
    luz.castShadow = false;
  }
  // O que não é o carro (piso, facho, halos) mora na camada 1: a câmera
  // principal vê tudo, a câmera do reflexo só vê o carro.
  // A sombra só é refeita quando algo muda nela (giro, portas, luz), não a cada quadro.
  renderer.shadowMap.autoUpdate = false;
  let sombraAntes = "", formaAntes = "";
  // se a placa de vídeo reiniciar, as sombras guardadas se perdem: faz de novo
  renderer.domElement.addEventListener("webglcontextrestored", () => { sombraAntes = formaAntes = ""; pedirQuadro(); });
  const camera = new PerspectiveCamera(30, 1, 0.1, 60);
  camera.layers.enable(1);

  // Estado atual (suavizado) e estado pedido pela rolagem e pelos botões.
  const luzPedida = { chave: new Vector3(), forca: 0, cor: new Color(), contra: 0, estudio: 0, expo: 1, leds: 1 };
  const luzAtual = { chave: new Vector3(...LUZES.topo.chave).normalize(), forca: LUZES.topo.forca, cor: new Color(LUZES.topo.cor),
    contra: LUZES.topo.contra, estudio: 0, expo: LUZES.topo.expo, leds: LUZES.topo.leds };
  let giroMotor = 0; // 0 a 1, vem do pedal do conta-giros
  const emissivos = [];
  const lampadas = [];
  const halos = [];
  const BRILHO = { LED_Branco: 10 };
  let facho = null;
  // de onde a câmera parte na abertura: mais de frente, baixa e perto dos faróis
  const DIR_ABRE = new Vector3(-0.3, 0.08, 0.95).normalize();

  // Faróis acesos: emissão forte, halo suave em cada farol e um facho claro
  // no chão à frente. Tudo gira com o carro.
  function acenderLuzes(caixa) {
    raiz.updateMatrixWorld(true);
    // só os faróis ficam acesos; a traseira continua como no modelo
    const farol = new Box3(), b = new Box3();
    for (const o of lampadas) if (/hdl_emissive/i.test(o.name)) farol.union(b.setFromObject(o));
    const textura = manchaSuave();
    const fino = brilhoFino();
    const halo = (box, cor, tam, forca, lado, largura = 1) => {
      if (box.isEmpty()) return;
      const s = new Sprite(new SpriteMaterial({ map: textura, color: cor, transparent: true, depthWrite: false, depthTest: false, opacity: 0,
        blending: AdditiveBlending })); // soma luz: clareia o que está atrás, como um farol de verdade
      box.getCenter(s.position);
      s.position.z += 0.06 * lado; // logo à frente da lente
      // o halo não é escondido pela própria lente; some sozinho quando a luz fica de costas
      s.scale.set(tam * largura, tam, 1);
      // Só na abertura, com o estúdio apagado: o farol "estoura" na lente (brilho)
      // e deixa um risco horizontal, como numa lente anamórfica de cinema.
      const lente = (cor, w, h) => {
        const m = new Sprite(new SpriteMaterial({ map: fino, color: cor, transparent: true, depthWrite: false, depthTest: false,
          opacity: 0, blending: AdditiveBlending }));
        m.position.copy(s.position);
        m.scale.set(w, h, 1);
        m.renderOrder = 2;
        m.layers.set(1);
        raiz.add(m);
        return m;
      };
      const brilho = lente(0xffffff, tam * 2.4, tam * 2.4);
      const r = lente(0xd6e4ff, tam * 9, tam * 0.16);
      s.renderOrder = 2;
      s.layers.set(1);
      raiz.add(s);
      halos.push({ sprite: s, brilho, risco: r, forca, lado });
    };
    const ponto = (box, dx) => {
      const c = box.getCenter(new Vector3());
      c.x = dx < 0 ? box.min.x - dx : box.max.x - dx;
      return new Box3(c, c.clone());
    };
    if (!farol.isEmpty()) {
      halo(ponto(farol, 0.17), 0xfff6ea, 0.42, 0.7, 1);
      halo(ponto(farol, -0.17), 0xfff6ea, 0.42, 0.7, 1);
    }

    const chaoLuz = (cor, w, l, z, opacidade) => {
      const m = new Mesh(new PlaneGeometry(w, l), new MeshBasicMaterial({
        map: textura, color: cor, transparent: true, depthWrite: false, opacity: opacidade,
      }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, caixa.min.y + 0.005, z);
      m.renderOrder = -1;
      m.layers.set(1);
      raiz.add(m);
      return m;
    };
    facho = chaoLuz(0xfff1dc, 2.4, 3.2, caixa.max.z + 1.3, 0.2);   // facho dos faróis
  }
  // Disco liso no centro do volante, por cima do relevo do escudo.
  // O volante é inclinado ~24° para trás; o disco fica paralelo a ele.
  function cobrirEscudo() {
    const disco = new Mesh(new CircleGeometry(0.036, 40), new MeshStandardMaterial({ color: 0x17181a, roughness: 0.85, metalness: 0 }));
    const normal = new Vector3(0, 0.41, -0.91).normalize();
    disco.position.set(0.34, 0.776, 0.236).addScaledVector(normal, 0.012);
    disco.lookAt(disco.position.clone().add(normal));
    disco.layers.set(1);
    raiz.add(disco);
    // e, por cima do miolo liso, o brasão (pedido do Edinardo para a apresentação)
    brasaoNoVolante(raiz, { centro: disco.position.clone().addScaledVector(normal, 0.0015), normal, renderer });
  }
  const atual = { dir: new Vector3(...CENAS.topo.dir).normalize(), dist: CENAS.topo.dist, alvo: new Vector3(...CENAS.topo.alvo), lado: 0, giro: 0 };
  const pedido = { dir: new Vector3(), dist: 0, alvo: new Vector3(), lado: 0, portas: 0, carona: 0, capo: 0, local: 0, subir: 0.16, fov: 30, cabine: 0, foco: 0 };
  atual.fov = 30;
  atual.local = 0;
  atual.subir = 0.16;
  atual.foco = 0;
  // subir: no celular, quanto a imagem sobe para o carro ficar acima do texto
  // direção e alvo da câmera já girados com o carro (cenas "local")
  const dirCam = new Vector3(), alvoCam = new Vector3(), EIXO_Y = new Vector3(0, 1, 0);
  const botoes = { Porta_Esquerda_Abrir: 0, Porta_Direita_Abrir: 0, Capo_Abrir: 0 };
  // giro pelo arrasto: embalo (rad/s) que continua depois de soltar o carro
  let velGiro = 0, arrasto = null;
  const aberturas = { Porta_Esquerda_Abrir: 0, Porta_Direita_Abrir: 0, Capo_Abrir: 0 };

  let largura = 0, altura = 0, estreito = false;
  function enquadrar() {
    largura = window.innerWidth;
    altura = window.innerHeight;
    estreito = largura < 860;
    renderer.setSize(largura, altura, false);
    camera.aspect = largura / altura;
    camera.updateProjectionMatrix();
    lerRolagem();
    pedirQuadro();
  }

  // Onde fica cada seção: a câmera vai de uma parada à outra conforme o meio
  // da tela passa do meio de uma seção para o da seguinte.
  const secoes = [...document.querySelectorAll("[data-cena]")];
  const engenharia = document.getElementById("engenharia");
  const suave = (t) => t * t * (3 - 2 * t);
  // Trilho: a posição da rolagem vira um número (índice da parada + quanto já
  // andou até a próxima). A câmera segue esse número com um pouco de atraso
  // (dois amortecimentos: "trilho" e, atrás dele, "trilhoCam"), e a câmera sai
  // sempre do ponto em que o trilhoCam está: ela passa por todas as paradas do
  // caminho, mesmo numa rolagem rápida, sem cortar as curvas por dentro do carro.
  // Num salto grande (link do menu, barra de rolagem), voar até lá atravessaria
  // o carro: a imagem apaga, a câmera troca de lugar no escuro e a imagem volta.
  let trilhoPedido = 0, trilho = null, trilhoCam = 0;
  let corte = 0;              // segundos desde que a imagem começou a apagar; 0 = sem corte
  let rolagemAntes = 0;       // trilhoPedido do quadro anterior, para saber se a página parou
  const APAGA = 0.25;         // o mesmo tempo da transição de .palco-3d no CSS
  let opacidadeSecao = 1;     // a seção de engenharia esconde o carro
  function mostrarPalco() {
    palco.style.opacity = estudio.style.opacity = String(corte ? 0 : opacidadeSecao);
  }
  const cambioDe = secoes.findIndex((s) => s.dataset.cena === "cambio_alavanca");
  const cambioAte = secoes.findIndex((s) => s.dataset.cena === "cambio_fim");
  const marchasDe = secoes.findIndex((s) => s.dataset.cena === "cambio_volante");
  const marchasAte = secoes.findIndex((s) => s.dataset.cena === "cambio_giros");
  const freioDe = secoes.findIndex((s) => s.dataset.cena === "freios");
  const freioAte = secoes.findIndex((s) => s.dataset.cena === "freios_fim");
  function lerRolagem() {
    const meio = altura / 2;
    const centros = secoes.map((s) => {
      const r = s.getBoundingClientRect();
      return r.top + Math.min(r.height, altura) / 2;
    });
    let i = 0;
    while (i < secoes.length - 1 && centros[i + 1] <= meio) i++;
    let t = 0;
    if (i < secoes.length - 1 && centros[i] < meio) {
      t = (meio - centros[i]) / (centros[i + 1] - centros[i]);
    }
    t = calmo.matches ? Math.round(t) : suave(Math.min(1, Math.max(0, t)));
    trilhoPedido = i + t;
    // câmbio: do marco "cambio_alavanca" ao "cambio_fim", a rolagem engata as
    // marchas (em linha reta, sem parar nos marcos)
    if (cambioDe >= 0 && cambioAte > cambioDe) {
      cambioPedido = Math.min(1, Math.max(0, (meio - centros[cambioDe]) / (centros[cambioAte] - centros[cambioDe])));
      if (calmo.matches) cambioAtual = cambioPedido;
    }
    // conta-giros: do marco "cambio_volante" ao "cambio_giros", a rolagem
    // sobe as marchas de 1 a 7 (em linha reta, sem parar no marco do meio)
    if (marchasDe >= 0 && marchasAte > marchasDe) {
      marchasPedido = Math.min(1, Math.max(0, (meio - centros[marchasDe]) / (centros[marchasAte] - centros[marchasDe])));
      if (calmo.matches) marchasAtual = marchasPedido;
    }
    // freio: do marco "freios" ao "freios_fim", a rolagem é o pedal
    if (freioDe >= 0 && freioAte > freioDe) {
      freioPedido = Math.min(1, Math.max(0, (meio - centros[freioDe]) / (centros[freioAte] - centros[freioDe])));
      if (calmo.matches) freioAtual = freioPedido;
    }
    if (trilho === null || calmo.matches) trilho = trilhoCam = rolagemAntes = trilhoPedido;
    else if (!corte && Math.abs(trilhoPedido - trilho) > 2.5) { corte = 1e-3; mostrarPalco(); }
    aplicarParadas(trilhoCam);
    // na seção de engenharia o carro some para dar lugar ao motor
    if (engenharia) {
      const r = engenharia.getBoundingClientRect();
      const entra = Math.min(1, Math.max(0, (altura * 0.7 - r.top) / (altura * 0.4)));
      const sai = Math.min(1, Math.max(0, (r.bottom - altura * 0.3) / (altura * 0.4)));
      opacidadeSecao = 1 - Math.min(entra, sai);
      mostrarPalco();
    }
  }

  // Trechos em que a câmera se afasta no meio do caminho (metros): saindo do
  // câmbio para a suspensão, ela contorna a porta do passageiro ainda aberta
  const ARCOS = { "cambio_entrar>suspensao": 0.8 };
  // Calcula a câmera, a luz e os pesos de cada seção num ponto do trilho
  function aplicarParadas(u) {
    const i = Math.min(Math.floor(u), secoes.length - 1);
    const t = Math.min(1, u - i);
    // a seção "monte o seu" tem três paradas; vale a da última escolha
    const sa = secoes[i], sb = secoes[Math.min(i + 1, secoes.length - 1)];
    const nomeA = sa.dataset.cena === "monte" ? focoMonte : sa.dataset.cena;
    const nomeB = sb.dataset.cena === "monte" ? focoMonte : sb.dataset.cena;
    pesoMonte = sa === sb ? +(sa.dataset.cena === "monte")
      : (sa.dataset.cena === "monte" ? 1 - t : 0) + (sb.dataset.cena === "monte" ? t : 0);
    if (pesoMonte < 0.05 && focoMonte !== "monte") { focoMonte = "monte"; clearTimeout(voltaFoco); }
    // as linhas de vento só aparecem na parada da aerodinâmica
    pesoAero = sa === sb ? +(sa.dataset.cena === "aero")
      : (sa.dataset.cena === "aero" ? 1 - t : 0) + (sb.dataset.cena === "aero" ? t : 0);
    pesoTopo = sa === sb ? +(sa.dataset.cena === "topo")
      : (sa.dataset.cena === "topo" ? 1 - t : 0) + (sb.dataset.cena === "topo" ? t : 0);
    pesoPista = sa === sb ? +(sa.dataset.cena === "pista")
      : (sa.dataset.cena === "pista" ? 1 - t : 0) + (sb.dataset.cena === "pista" ? t : 0);
    // o "Ao volante" tem várias paradas (cockpit_porta, cockpit_giros...)
    const noCarro = (s) => s.dataset.cena.startsWith("cockpit");
    pesoCockpit = sa === sb ? +noCarro(sa) : (noCarro(sa) ? 1 - t : 0) + (noCarro(sb) ? t : 0);
    // a cena do conta-giros também (cambio_volante, cambio_marchas, cambio_giros)
    const noGiro = (s) => ["cambio_volante", "cambio_marchas", "cambio_giros"].includes(s.dataset.cena);
    pesoMarchas = sa === sb ? +noGiro(sa) : (noGiro(sa) ? 1 - t : 0) + (noGiro(sb) ? t : 0);
    const a = CENAS[nomeA];
    const b = CENAS[nomeB];
    const mix = (x, y) => x + (y - x) * t;
    pedido.dir.set(...a.dir).normalize().lerp(new Vector3(...b.dir).normalize(), t).normalize();
    const longe = (c) => c.dist * (estreito ? c.cel ?? 1.8 : 1);
    pedido.dist = mix(longe(a), longe(b)) + (ARCOS[nomeA + ">" + nomeB] || 0) * 4 * t * (1 - t);
    pedido.alvo.set(...a.alvo).lerp(new Vector3(...b.alvo), t);
    pedido.lado = estreito ? 0 : mix(a.lado, b.lado);
    pedido.portas = mix(a.portas, b.portas);
    pedido.carona = mix(a.carona ?? a.portas, b.carona ?? b.portas);
    pedido.capo = mix(a.capo, b.capo);
    pedido.local = mix(a.local || 0, b.local || 0);
    pedido.subir = mix(a.subir ?? 0.16, b.subir ?? 0.16);
    const lente = (c) => (estreito ? c.fovCel ?? c.fov ?? 30 : c.fov ?? 30);
    pedido.fov = mix(lente(a), lente(b));
    pedido.foco = mix(a.foco || 0, b.foco || 0);
    const la = LUZES[nomeA];
    const lb = LUZES[nomeB];
    luzPedida.chave.set(...la.chave).normalize().lerp(new Vector3(...lb.chave).normalize(), t).normalize();
    luzPedida.forca = mix(la.forca, lb.forca);
    luzPedida.cor.set(la.cor).lerp(new Color(lb.cor), t);
    luzPedida.contra = mix(la.contra, lb.contra);
    luzPedida.estudio = mix(la.estudio, lb.estudio);
    luzPedida.expo = mix(la.expo, lb.expo);
    luzPedida.leds = mix(la.leds, lb.leds);
    pedido.cabine = mix(la.cabine || 0, lb.cabine || 0);
  }

  let mixer = null, raiz = null, piso = 0;
  const acoes = {};
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const pronto = (gltf) => {
    raiz = gltf.scene;
    cena.add(raiz);
    raiz.traverse((o) => {
      if (!o.isMesh) return;
      // o centro do volante tem um escudo que lembra o brasão da marca:
      // ele some e um disco liso cobre o relevo (o estudo não usa emblemas)
      if (/airbag_sw/i.test(o.name)) { o.visible = false; return; }
      const nome = o.material?.name || "";
      // verniz mais forte: a luminária de hexágonos aparece desenhada na pintura
      if (nome === "Pintura" && o.material.isMeshPhysicalMaterial) o.material.clearcoat = 0.6;
      // vidro deixa a luz entrar na cabine; o resto faz e recebe sombra
      o.castShadow = !/Vidro|Lente/.test(nome);
      if (o.castShadow) o.layers.enable(CAMADA_SOMBRA);
      o.receiveShadow = true;
      if (/LED_Branco|Lanterna/.test(nome)) {
        if (!emissivos.includes(o.material)) emissivos.push(o.material);
        lampadas.push(o);
      }
    });
    // chão na altura dos pneus
    const caixa = new Box3().setFromObject(raiz);
    piso = caixa.min.y;
    garagem.grupo.position.y = caixa.min.y;
    acenderLuzes(caixa);
    // o modelo Weissach (16/12) já traz o brasão no nariz e no volante
    const weissach = !!raiz.getObjectByName("Modelo_Weissach");
    if (!weissach) cobrirEscudo();
    cockpit = detalharCockpit(raiz, { celular });
    escurecerForroDoPainel();
    alavanca = prepararAlavanca(raiz);
    cambio = prepararCambio(raiz);
    freada = prepararFreada(raiz);
    furarDiscos(raiz, { celular, renderer });
    asa = prepararAsa(raiz);
    if (!weissach) porBrasao(raiz, { renderer }); // brasão na ponta do capô (preso ao pivô do capô)
    cores = prepararCores(raiz, caixa);
    clarearLetreiroAsa(raiz);
    carbono = prepararCarbono(raiz, { renderer });
    // o carro já abre com a combinação marcada no "Monte o seu" (verde, rodas pretas, pinças vermelhas)
    const monte = document.getElementById("monte-form");
    for (const parte of ["pintura", "rodas", "pincas"]) {
      const marcado = monte?.querySelector(`input[name="${parte}"]:checked`);
      if (marcado) cores.escolher(parte, marcado.value, true);
    }
    carbono.ligar(!!monte?.querySelector('input[name="weissach"]')?.checked);
    vento = criarVento();
    raiz.add(vento.grupo); // gira junto com o carro
    raiz.add(cabine);
    mixer = new AnimationMixer(raiz);
    for (const clipe of gltf.animations) {
      if (clipe.name === "Giro_360") continue; // o giro é feito aqui, somado à rolagem
      const a = mixer.clipAction(clipe);
      a.play();
      a.paused = true;
      acoes[clipe.name] = a;
    }
    ligarBotoes();
    prepararPecas();
    if (abertura.ativa) {
      if (window.scrollY > window.innerHeight * 0.5) soltarCortina(true);
      else { abertura.t = 0; relogio.getDelta(); cortina?.classList.add("abertura--carregou"); }
    }
    lugar.classList.add("carro-3d--pronto");
    document.documentElement.classList.add("tem-3d");
    aviso.textContent = ""; // sem dica na tela: o espaço da linha continua, para o botão não subir no carro
    enquadrar();
    // galpão em volta da vaga (garagem.js): chega depois do carro, para não
    // atrasar a abertura, e acende aos poucos
    let galpao = lugar.dataset.galpao;
    if (window.GALPAO_GLB_B64) {
      try { galpao = Uint8Array.from(atob(window.GALPAO_GLB_B64), (c) => c.charCodeAt(0)).buffer; } catch (e) { galpao = null; }
    }
    if (galpao) garagem.carregarGalpao(loader, galpao, { lugar: estudio, pronto: pedirQuadro });
  };
  if (window.MODELO_GLB_B64) {
    try {
      const bin = Uint8Array.from(atob(window.MODELO_GLB_B64), (c) => c.charCodeAt(0));
      loader.parse(bin.buffer, "", pronto, falhar);
    } catch (e) { falhar(); }
  } else {
    // modelo Weissach completo (820 mil triângulos) no computador e no tablet;
    // no celular, a versão leve (490 mil e texturas menores), para não pesar na memória e na bateria
    const leve = window.matchMedia("(max-width: 859px) and (pointer: coarse)").matches;
    loader.load(leve ? lugar.dataset.modelo : lugar.dataset.modeloCompleto || lugar.dataset.modelo, pronto, undefined, falhar);
  }

  // Monte o seu ------------------------------------------------------------
  let cores = null;
  let carbono = null;        // pacote Weissach (carbono.js)
  let focoMonte = "monte";   // qual parada da seção está valendo
  let pesoMonte = 0;          // 0 a 1: quanto a câmera está na seção
  // Aerodinâmica: linhas de vento
  let vento = null;
  let pesoAero = 0, pesoAeroAtual = 0;
  // Ao volante: telas, conta-giros e cronômetro do interior (cockpit.js)
  let cockpit = null;
  let pesoCockpit = 0;
  // Câmbio do "Peça por peça": a alavanca engata as marchas com a rolagem (alavanca.js)
  let alavanca = null;
  let cambioPedido = 0, cambioAtual = 0;
  // ...e depois o conta-giros: marchas de 1 a 7 com a borboleta (cambio.js)
  let cambio = null;
  let pesoMarchas = 0, marchasPedido = 0, marchasAtual = 0;
  // Forro de baixo do painel: o modelo só tem a face que olha para o chão. Quem
  // entra pela porta do passageiro vê o avesso dela, e a luz da garagem o deixava
  // branco. O avesso fica quase preto, como o vão que ele é.
  function escurecerForroDoPainel() {
    const forro = raiz.getObjectByName("INT_LEATHER_BLACK_1002_102_m") || raiz.getObjectByName("INT_LEATHER_BLACK_1.002_102_m");
    if (!forro) return;
    const escuro = forro.material.clone();
    escuro.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", "if (!gl_FrontFacing) outgoingLight *= 0.04;\n#include <opaque_fragment>");
    };
    escuro.customProgramCacheKey = () => "forro-do-painel";
    forro.material = escuro;
  }
  // Freio do "Peça por peça": roda que gira e para (freada.js)
  let freada = null;
  let freioPedido = 0, freioAtual = 0;
  let pesoTopo = 1;
  // Asa traseira: a aba abre e fecha pelo botão da seção "pista"; ao sair da
  // seção, ela fecha e o botão volta a "Abrir asa"
  let asa = null;
  let asaPedida = 0;
  let pesoPista = 0;
  // o cronômetro e a hora da tela andam de segundo em segundo enquanto a câmera está dentro
  setInterval(() => { if (cockpit && pesoCockpit > 0.05 && !document.hidden) pedirQuadro(); }, 1000);
  let giroMonte = 0;          // o giro de showroom, somado ao giro do botão
  let voltaFoco = null;
  const FOCOS = { pintura: "monte_pintura", rodas: "monte_rodas", pincas: "monte_pincas", weissach: "monte_weissach" };
  window.addEventListener("configurar", (e) => {
    const { parte, valor } = e.detail || {};
    if (parte === "weissach") { if (carbono) carbono.ligar(valor); }
    else if (cores) cores.escolher(parte, valor, calmo.matches);
    focoMonte = FOCOS[parte] || "monte";
    // depois de um tempo sem escolher nada, volta a girar
    clearTimeout(voltaFoco);
    voltaFoco = setTimeout(() => { focoMonte = "monte"; lerRolagem(); pedirQuadro(); }, 8000);
    relogio.getDelta();
    lerRolagem();
    pedirQuadro();
  });

  // Foto: um quadro de 1600 x 1000, de três quartos pela frente, com o fundo
  // do estúdio e a legenda. A tela volta ao normal no mesmo instante.
  window.addEventListener("tirar-foto", (e) => {
    if (!raiz) return;
    const W = 1600, H = 1000;
    const razao = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.fov = 30; // a foto usa sempre a lente normal
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const giro = atual.giro + giroMonte;
    const d = new Vector3(-0.8, 0.17, 0.58).normalize().applyAxisAngle(EIXO_Y, giro);
    camera.position.copy(d).multiplyScalar(8.2).add(new Vector3(0, 0.58, 0));
    camera.lookAt(0, 0.58, 0);
    camera.updateMatrixWorld();
    const h = Math.hypot(d.x, d.z) || 1;
    const p = new Vector3(-d.x / h * RAIO, piso, -d.z / h * RAIO).project(camera);
    const horizonte = ((1 - p.y) / 2) * H;
    const luzX = ((p.x + 1) / 2) * W + W * 0.1;
    renderer.shadowMap.needsUpdate = true;
    if (teste.ambiente) reflexo.desenhar(renderer, cena, camera, piso);
    garagem.animar(camera.position, piso, 1, true);
    renderer.render(cena, camera);
    garagem.desenharGalpao(camera);
    const promessa = comporFoto(renderer.domElement, horizonte, luzX, e.detail?.legenda || "", garagem.telaGalpao());
    renderer.setPixelRatio(razao);
    sombraAntes = "";
    enquadrar();
    desenhar();
    promessa.then((blob) => {
      if (blob) window.dispatchEvent(new CustomEvent("foto-pronta", { detail: { url: URL.createObjectURL(blob) } }));
    });
  });

  const relogio = new Clock();
  let quadro = null, focoAntes = "";
  function pedirQuadro() {
    if (!quadro) quadro = requestAnimationFrame(desenhar);
  }
  const chegar = (de, para, k) => de + (para - de) * k;
  // meio do vão de cada porta, no espaço do carro
  const VAOS = { Porta_Esquerda_Abrir: new Vector3(0.95, 0.9, 0), Porta_Direita_Abrir: new Vector3(-0.95, 0.9, 0) };

  function desenhar() {
    quadro = null;
    const dt = Math.min(relogio.getDelta(), 0.1);
    let k = calmo.matches ? 1 : 1 - Math.exp(-dt * 5);
    let mexendo = false;
    let trocou = false;        // a câmera acabou de trocar de lugar no escuro
    if (corte) {
      // espera a imagem apagar e a página parar de correr; só então troca
      mexendo = true;
      corte += dt;
      if (corte > APAGA && Math.abs(trilhoPedido - rolagemAntes) < 3 * dt) {
        trilho = trilhoCam = trilhoPedido;
        corte = 0;
        trocou = true;
        k = 1;
        aplicarParadas(trilhoCam);
        mostrarPalco();
      }
    } else if (trilho !== null && trilhoCam !== trilhoPedido) {
      // o trilho anda atrás da rolagem; as paradas saem do ponto em que ele está
      if (calmo.matches) trilho = trilhoCam = trilhoPedido;
      trilho += (trilhoPedido - trilho) * (1 - Math.exp(-dt * 8));
      trilhoCam += (trilho - trilhoCam) * k;
      if (Math.abs(trilhoPedido - trilhoCam) < 1e-4) trilho = trilhoCam = trilhoPedido;
      aplicarParadas(trilhoCam);
      mexendo = true;
    }
    rolagemAntes = trilhoPedido;

    // O trilho já vem amortecido: a câmera fica exatamente em cima dele. Só o
    // "Monte o seu" ainda desliza, porque lá ela também muda de lugar por escolha
    // (rodas, pinças...), sem rolagem; a folga some aos poucos na saída da seção.
    const kc = trocou || calmo.matches || pesoMonte <= 0 ? 1 : 1 - Math.exp(-dt * 5 / pesoMonte);
    atual.dir.lerp(pedido.dir, kc).normalize();
    atual.alvo.lerp(pedido.alvo, kc);
    atual.dist = chegar(atual.dist, pedido.dist, kc);
    atual.lado = chegar(atual.lado, pedido.lado, kc);
    atual.local = chegar(atual.local, pedido.local, kc);
    atual.subir = chegar(atual.subir, pedido.subir, kc);
    atual.fov = chegar(atual.fov, pedido.fov, kc);
    atual.foco = chegar(atual.foco, pedido.foco, kc);
    if (Math.abs(camera.fov - atual.fov) > 1e-3) { camera.fov = atual.fov; camera.updateProjectionMatrix(); }
    // abertura: multiplicadores de luz (0 = apagado) e a câmera chegando
    let mFarol = 1, mFacho = 1, mContra = 1, mLuz = 1;
    if (abertura.ativa) {
      mFarol = mFacho = mContra = mLuz = 0;
      if (abertura.t >= 0) {
        mexendo = true;
        const t = (abertura.t += dt * abertura.vel);
        const s = (a) => MathUtils.smoothstep(t, a[0], a[1]);
        // com "reduzir movimento": os faróis acendem sem piscar e a câmera não anda
        mFarol = calmo.matches ? MathUtils.smoothstep(t, ABRE.farois, ABRE.farois + 0.8) : piscar(t);
        mFacho = s(ABRE.facho);
        mContra = s(ABRE.contra);
        mLuz = s(ABRE.luz);
        const c = calmo.matches ? 1 : MathUtils.smootherstep(t, 0.4, ABRE.fim);
        atual.dir.copy(DIR_ABRE).lerp(pedido.dir, c).normalize();
        atual.dist = pedido.dist * (0.7 + 0.3 * c);
        atual.alvo.copy(pedido.alvo);
        atual.lado = pedido.lado;
        atual.subir = pedido.subir;
        atual.local = pedido.local;
        const agora = performance.now();
        if (t > ABRE.clarear && !abertura.clara) { abertura.clara = agora; cortina?.classList.add("abertura--clara"); }
        // o texto só volta depois que a cortina sumiu (o carro desce para baixo do texto)
        if (t > ABRE.texto && abertura.clara && agora - abertura.clara > abertura.dur && !abertura.ui) {
          abertura.ui = true;
          html.classList.remove("abrindo");
          html.classList.add("abriu");
          setTimeout(() => html.classList.remove("abriu"), 2600);
        }
        if (t > ABRE.fim && abertura.ui) {
          abertura.ativa = false;
          mFarol = mFacho = mContra = mLuz = 1;
          setTimeout(() => cortina?.remove(), 200);
        }
      }
    }
    if (atual.dir.distanceTo(pedido.dir) > 1e-3 || Math.abs(atual.dist - pedido.dist) > 1e-3 ||
        Math.abs(atual.lado - pedido.lado) > 1e-3 || Math.abs(atual.local - pedido.local) > 1e-3 ||
        Math.abs(atual.subir - pedido.subir) > 1e-3 || Math.abs(atual.fov - pedido.fov) > 1e-3 ||
        Math.abs(atual.foco - pedido.foco) > 1e-3) mexendo = true;

    if (!arrasto && Math.abs(velGiro) > 0.02) {
      atual.giro += velGiro * dt;
      velGiro *= Math.exp(-dt * 2.2);
      mexendo = true;
    } else if (!arrasto) velGiro = 0;
    // Monte o seu: gira devagar enquanto ninguém escolhe; ao escolher, para na
    // volta inteira mais próxima, de frente para a câmera
    if (pesoMonte > 0.6 && focoMonte === "monte" && !calmo.matches) {
      giroMonte += dt * 0.22;
      mexendo = true;
    } else {
      const volta = Math.round(giroMonte / (Math.PI * 2)) * Math.PI * 2;
      if (Math.abs(giroMonte - volta) > 1e-3) {
        giroMonte = chegar(giroMonte, volta, calmo.matches ? 1 : 1 - Math.exp(-dt * 2.5));
        mexendo = true;
      } else giroMonte = volta;
    }
    const giroTotal = atual.giro + giroMonte;
    if (raiz) raiz.rotation.y = giroTotal;
    // nas cenas de peça a câmera acompanha o giro do carro (no máximo meia volta)
    const giroCurto = Math.atan2(Math.sin(giroTotal), Math.cos(giroTotal));
    dirCam.copy(atual.dir).applyAxisAngle(EIXO_Y, giroCurto * atual.local);
    alvoCam.copy(atual.alvo).applyAxisAngle(EIXO_Y, giroCurto * atual.local);

    // Luz: tudo desliza junto com a câmera, sem saltos.
    luzAtual.chave.lerp(luzPedida.chave, k).normalize();
    luzAtual.cor.lerp(luzPedida.cor, k);
    for (const c of ["forca", "contra", "estudio", "expo", "leds"]) {
      luzAtual[c] = chegar(luzAtual[c], luzPedida[c], k);
      if (Math.abs(luzAtual[c] - luzPedida[c]) > 1e-3) mexendo = true;
    }
    luz.position.copy(luzAtual.chave).multiplyScalar(12);
    luz.intensity = luzAtual.forca * mLuz;
    luz.color.copy(luzAtual.cor);
    // contraluz sempre atrás do carro em relação à câmera, um pouco acima
    recorte.position.set(-dirCam.x * 10, 4, -dirCam.z * 10);
    recorte.intensity = luzAtual.contra * mContra;
    cena.environmentIntensity = 1.5 * mLuz;
    for (const l of reserva) l.intensity = l.userData.forca * mLuz;
    if (facho) facho.material.opacity = 0.2 * mFacho;
    // os softboxes refletidos andam com a cena e com o giro do carro
    cena.environmentRotation.y = luzAtual.estudio - giroTotal * 0.5;
    if (cores) {
      raiz.updateMatrixWorld();
      if (cores.animar(dt, raiz)) mexendo = true;
    }
    renderer.toneMappingExposure = luzAtual.expo;
    if (vento) {
      pesoAeroAtual = calmo.matches ? pesoAero : chegar(pesoAeroAtual, pesoAero, 1 - Math.exp(-dt * 2.2));
      if (Math.abs(pesoAeroAtual - pesoAero) < 1e-3) pesoAeroAtual = pesoAero;
      else mexendo = true;
      const porPixel = (2 * atual.dist * Math.tan(MathUtils.degToRad(camera.fov / 2))) / altura;
      if (vento.animar(dt, pesoAeroAtual, porPixel, calmo.matches)) mexendo = true;
    }
    // faróis e lanternas: mais fortes nas cenas escuras e quando o motor sobe de giro
    // faróis sempre acesos; as lanternas ficam como no modelo e só brilham mais
    // quando o pedal sobe o giro
    for (const m of emissivos) {
      m.emissiveIntensity = (m.name === "LED_Branco" ? BRILHO.LED_Branco * luzAtual.leds : 1.2 * (1 + giroMotor * 3)) * mFarol;
    }
    // halos: mais fortes quando a câmera olha a luz de frente, somem de costas
    if (raiz && halos.length) {
      const olho = raiz.worldToLocal(camera.position.clone());
      for (const h of halos) {
        const v = olho.clone().sub(h.sprite.position).normalize();
        const t = MathUtils.smoothstep(v.z * h.lado, -0.15, 0.6);
        h.sprite.material.opacity = h.forca * t * mFarol * (1 - 0.45 * (1 - mLuz));
        // abertura: brilho de lente e risco, que somem quando o estúdio acende
        const escuro = 1 - mLuz;
        h.brilho.material.opacity = 0.9 * t * mFarol * escuro;
        h.risco.material.opacity = 0.7 * t * mFarol * escuro;
      }
    }
    // conta-giros do câmbio: a rolagem anda e as marchas vão atrás, um pouco
    // suavizadas; o ponteiro do painel segue a cena enquanto ela está na tela
    let giroPonteiro = giroMotor;
    if (cambio) {
      if (marchasAtual !== marchasPedido) {
        marchasAtual += (marchasPedido - marchasAtual) * (1 - Math.exp(-dt * 7));
        if (Math.abs(marchasPedido - marchasAtual) < 1e-4) marchasAtual = marchasPedido;
        mexendo = true;
      }
      const c = cambio.animar(dt, marchasAtual, pesoMarchas, calmo.matches);
      if (c.mexendo) mexendo = true;
      if (pesoMarchas > 0.02) giroPonteiro = giroMotor + (c.giro - giroMotor) * Math.min(1, pesoMarchas);
    }
    if (cockpit && cockpit.animar(dt, giroPonteiro, pesoCockpit > 0.05 || pesoMarchas > 0.05)) mexendo = true;
    // alavanca: a rolagem anda e a alavanca vai atrás, um pouco suavizada
    if (alavanca) {
      if (cambioAtual !== cambioPedido) {
        cambioAtual += (cambioPedido - cambioAtual) * (1 - Math.exp(-dt * 7));
        if (Math.abs(cambioPedido - cambioAtual) < 1e-4) cambioAtual = cambioPedido;
        mexendo = true;
      }
      alavanca.animar(cambioAtual);
    }
    // freio: a roda segue a rolagem, também um pouco suavizada
    if (freada) {
      if (freioAtual !== freioPedido) {
        freioAtual += (freioPedido - freioAtual) * (1 - Math.exp(-dt * 7));
        if (Math.abs(freioPedido - freioAtual) < 1e-4) freioAtual = freioPedido;
        mexendo = true;
      }
      freada.animar(freioAtual);
    }
    if (asaPedida && pesoPista < 0.02) {
      asaPedida = 0;
      if (botaoAsa) marcarBotao(botaoAsa, false);
    }
    if (asa && asa.animar(dt, asaPedida, calmo.matches)) mexendo = true;
    cabine.intensity = Math.max(aberturas.Porta_Esquerda_Abrir || 0, aberturas.Porta_Direita_Abrir || 0, pedido.cabine) * 1.6;

    if (mixer) {
      const kp = calmo.matches ? 1 : 1 - Math.exp(-dt * 4);
      // onde a câmera vai estar neste quadro, em relação ao carro
      const olho = raiz.worldToLocal(dirCam.clone().multiplyScalar(atual.dist).add(alvoCam));
      for (const nome in acoes) {
        // a porta do passageiro (direita, lado -x) pode ficar fechada enquanto a do motorista abre
        const daRolagem = nome === "Capo_Abrir" ? pedido.capo : nome === "Porta_Direita_Abrir" ? pedido.carona : pedido.portas;
        const meta = Math.max(botoes[nome], daRolagem);
        aberturas[nome] = chegar(aberturas[nome], meta, kp);
        // numa rolagem rápida a câmera chegaria ao vão antes de a porta abrir:
        // perto do vão, a porta que a cena pede já está aberta
        const vao = VAOS[nome];
        if (vao && daRolagem > 0.02) {
          aberturas[nome] = Math.max(aberturas[nome], 1 - MathUtils.smoothstep(olho.distanceTo(vao), 1, 1.8));
        }
        if (Math.abs(aberturas[nome] - meta) > 1e-3) mexendo = true;
        const a = acoes[nome];
        a.time = aberturas[nome] * a.getClip().duration;
      }
      mixer.update(0);
    }

    camera.position.copy(dirCam).multiplyScalar(atual.dist).add(alvoCam);
    camera.lookAt(alvoCam);
    garagem.grupo.rotation.y = giroTotal; // a vaga gira junto com o carro
    if (garagem.animar(camera.position, piso, mLuz, calmo.matches)) mexendo = true;
    garagem.piso.animar(giroTotal, mLuz * luzAtual.forca / 3.2, !!raiz && teste.ambiente);
    // desloca a imagem para o carro ficar do lado oposto ao texto
    const subir = estreito ? altura * atual.subir : 0; // no celular o carro fica na metade de cima
    if (Math.abs(atual.lado) > 1e-3 || subir) {
      camera.setViewOffset(largura, altura, -atual.lado * largura * 0.22, subir, largura, altura);
    } else {
      camera.clearViewOffset();
    }
    // closes do "Ao volante": a vinheta fecha em volta do que a câmera mostra
    // (o centro da imagem já deslocado para o lado do texto ou para cima)
    const focoAgora = atual.foco < 0.01 ? "0" : [atual.foco.toFixed(2),
      (50 + atual.lado * 22).toFixed(1) + "%", (50 - (estreito ? atual.subir : 0) * 100).toFixed(1) + "%"].join(" ");
    if (focoAgora !== focoAntes) {
      focoAntes = focoAgora;
      const [f, x, y] = focoAgora.split(" ");
      palco.style.setProperty("--foco", f);
      if (x) { palco.style.setProperty("--foco-x", x); palco.style.setProperty("--foco-y", y); }
    }
    // a sombra da luz do teto só muda quando algo abre ou fecha: o giro do carro
    // leva a sombra junto
    const formaAgora = [...Object.values(aberturas), asa ? asa.aberta : 0].map((v) => v.toFixed(3)).join();
    if (raiz && formaAgora !== formaAntes) {
      raiz.updateMatrixWorld();
      garagem.piso.refazerSombra(renderer, cena, giroTotal, piso);
      formaAntes = formaAgora;
    }
    // (!!raiz: refaz também quando o carro chega; sem isso o topo abria sem sombra)
    const sombraAgora = [giroTotal, luzAtual.chave.x, luzAtual.chave.y, luzAtual.chave.z].map((v) => v.toFixed(3)).join()
      + formaAgora + !!raiz;
    if (sombraAgora !== sombraAntes) { renderer.shadowMap.needsUpdate = true; sombraAntes = sombraAgora; }
    marcarHorizonte();
    posicionarAcao();
    if (raiz && teste.ambiente) reflexo.desenhar(renderer, cena, camera, piso);
    renderer.render(cena, camera);
    garagem.desenharGalpao(camera);
    if (mexendo) pedirQuadro();
  }

  // Onde o chão encontra a parede do estúdio, na tela. O fundo do estúdio é
  // redondo em volta do carro (raio RAIO): o ponto do chão bem atrás do carro,
  // na direção do olhar, marca o horizonte. A luz da parede fica um pouco à
  // direita do carro, como num softbox no alto à direita.
  const RAIO = 10;
  const pontoFundo = new Vector3();
  let horizonteAntes = "";
  function marcarHorizonte() {
    camera.updateMatrixWorld();
    const h = Math.hypot(dirCam.x, dirCam.z) || 1;
    pontoFundo.set(-dirCam.x / h * RAIO, piso, -dirCam.z / h * RAIO).project(camera);
    const y = ((1 - pontoFundo.y) / 2) * altura;
    const x = ((pontoFundo.x + 1) / 2) * largura + largura * (estreito ? 0.12 : 0.1);
    const agora = `${y.toFixed(0)}px ${x.toFixed(0)}px`;
    if (agora === horizonteAntes) return;
    horizonteAntes = agora;
    estudio.style.setProperty("--horizonte", `${y.toFixed(0)}px`);
    estudio.style.setProperty("--luz-x", `${x.toFixed(0)}px`);
  }

  window.addEventListener("scroll", () => { lerRolagem(); pedirQuadro(); }, { passive: true });
  window.addEventListener("rpm", (e) => { giroMotor = e.detail; pedirQuadro(); });
  window.addEventListener("resize", enquadrar);
  calmo.addEventListener?.("change", pedirQuadro);
  enquadrar();

  // o botão de ícone (girar) troca só o rótulo falado; os outros trocam o texto
  function marcarBotao(botao, ligado) {
    botao.setAttribute("aria-pressed", String(ligado));
    const rotulo = ligado ? botao.dataset.rotuloAtivo : botao.dataset.rotulo;
    botao.textContent = rotulo;
  }

  // Portas e capô pelo próprio carro --------------------------------------
  // Cada peça ganha uma caixa invisível presa ao seu pivô (abre junto com ela).
  // No topo da página, o mouse em cima da peça mostra um botão "Abrir"/"Fechar"
  // ali mesmo; um clique na peça também abre. No celular, o toque mostra o botão.
  const PECAS = {
    Porta_Esquerda_Abrir: { nome: "porta esquerda", fora: new Vector3(1, 0, 0) },
    Porta_Direita_Abrir: { nome: "porta direita", fora: new Vector3(-1, 0, 0) },
    Capo_Abrir: { nome: "capô", fora: new Vector3(0, 1, 0.25).normalize() },
  };
  const alvosPeca = [];
  // Vale enquanto a câmera ainda está mais no topo do que na seção seguinte.
  // No tablet o topo é mais baixo que a tela: um pouco de rolagem já tira a
  // câmera do ponto exato, então o limite não pode ser apertado.
  const NO_TOPO = 0.5;
  const raio = new Raycaster();
  raio.layers.set(5);
  const ponto = new Vector2();
  const acao = document.createElement("button");
  acao.type = "button";
  acao.className = "peca-acao";
  acao.tabIndex = -1; // pelo teclado, valem os botões escondidos do topo
  document.body.appendChild(acao);
  let pecaMostrada = null, sumir = null, sobreAcao = false;

  let alvoCarro = null;
  function prepararPecas() {
    raiz.updateMatrixWorld(true);
    // uma caixa invisível do carro inteiro: onde o arrasto pega o carro
    {
      const caixa = new Box3().setFromObject(raiz);
      const tamanho = caixa.getSize(new Vector3());
      alvoCarro = new Mesh(new BoxGeometry(tamanho.x, tamanho.y, tamanho.z), new MeshBasicMaterial({ visible: false }));
      alvoCarro.layers.set(5);
      alvoCarro.position.copy(raiz.worldToLocal(caixa.getCenter(new Vector3())));
      raiz.add(alvoCarro);
      raiz.updateMatrixWorld(true);
    }
    for (const nome in PECAS) {
      const clipe = acoes[nome]?.getClip();
      if (!clipe || !clipe.tracks.length) continue;
      const pivo = raiz.getObjectByName(PropertyBinding.parseTrackName(clipe.tracks[0].name).nodeName);
      if (!pivo) continue;
      const caixa = new Box3().setFromObject(pivo);
      if (caixa.isEmpty()) continue;
      const tamanho = caixa.getSize(new Vector3());
      const centro = raiz.worldToLocal(caixa.getCenter(new Vector3()));
      const alvo = new Mesh(new BoxGeometry(tamanho.x, tamanho.y, tamanho.z), new MeshBasicMaterial({ visible: false }));
      alvo.layers.set(5);
      alvo.position.copy(centro);
      raiz.add(alvo);
      raiz.updateMatrixWorld(true);
      pivo.attach(alvo); // daqui em diante, abre e fecha junto com a peça
      alvosPeca.push({ animacao: nome, alvo, centro, ...PECAS[nome] });
    }
  }
  function mirar(x, y) {
    ponto.set((x / largura) * 2 - 1, -(y / altura) * 2 + 1);
    camera.updateMatrixWorld();
    raio.setFromCamera(ponto, camera);
  }
  function carroNoPonto(x, y) {
    if (!raiz || !alvoCarro || abertura.ativa || pesoTopo < NO_TOPO) return false;
    mirar(x, y);
    return raio.intersectObject(alvoCarro, false).length > 0;
  }
  function pecaNoPonto(x, y) {
    if (!raiz || !alvosPeca.length || abertura.ativa || pesoTopo < NO_TOPO) return null;
    mirar(x, y);
    const olho = raiz.worldToLocal(camera.position.clone());
    for (const h of raio.intersectObjects(alvosPeca.map((p) => p.alvo), false)) {
      const p = alvosPeca.find((a) => a.alvo === h.object);
      // só vale a peça virada para a câmera (a porta do outro lado fica atrás do carro)
      if (olho.clone().sub(p.centro).dot(p.fora) > 0) return p;
    }
    return null;
  }
  function atualizarAcao() {
    if (!pecaMostrada) return;
    const aberta = botoes[pecaMostrada.animacao] === 1;
    acao.textContent = aberta ? "Fechar" : "Abrir";
    acao.setAttribute("aria-label", `${aberta ? "Fechar" : "Abrir"} ${pecaMostrada.nome}`);
  }
  function mostrarAcao(p) {
    clearTimeout(sumir);
    if (pecaMostrada !== p) {
      pecaMostrada = p;
      atualizarAcao();
      posicionarAcao();
      // direto de uma peça para outra: tira a classe para o botão subir de novo
      acao.classList.remove("visivel");
      void acao.offsetWidth;
    }
    acao.classList.add("visivel");
  }
  function esconderAcao(depois = 0) {
    clearTimeout(sumir);
    sumir = setTimeout(() => {
      if (sobreAcao) return;
      acao.classList.remove("visivel");
      pecaMostrada = null;
    }, depois);
  }
  const ancora = new Vector3();
  function posicionarAcao() {
    if (!pecaMostrada) return;
    if (pesoTopo < NO_TOPO) { esconderAcao(); return; }
    pecaMostrada.alvo.getWorldPosition(ancora).project(camera);
    const x = ((ancora.x + 1) / 2) * largura, y = ((1 - ancora.y) / 2) * altura;
    acao.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -50%)`;
  }
  function alternar(p) {
    const abrir = botoes[p.animacao] !== 1;
    botoes[p.animacao] = abrir ? 1 : 0;
    const espelho = document.querySelector(`[data-animacao="${p.animacao}"]`);
    if (espelho) marcarBotao(espelho, abrir);
    atualizarAcao();
    relogio.getDelta();
    pedirQuadro();
  }
  // o que está por cima do carro (textos, links, botões) continua funcionando normalmente
  const ocupado = (el) => el?.closest?.("a, button, input, select, textarea, label, summary, .topo");
  let toque = false, quadroPonteiro = null, ultimoPonto = null, arrastou = false;

  // Girar arrastando: pega o carro com o mouse ou o dedo e arrasta para os
  // lados. Ao soltar, ele continua um pouco no embalo. No toque, arrastar para
  // cima e para baixo continua rolando a página (touch-action: pan-y no CSS).
  const PASSO = () => 5.6 / Math.max(320, Math.min(largura, 1400)); // rad por pixel
  window.addEventListener("pointerdown", (e) => {
    arrastou = false;
    if (arrasto || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (ocupado(e.target) || !carroNoPonto(e.clientX, e.clientY)) return;
    if (e.pointerType === "mouse") e.preventDefault(); // não seleciona texto ao arrastar
    velGiro = 0;
    arrasto = { id: e.pointerId, x0: e.clientX, x: e.clientX, t: performance.now(), moveu: false };
  });
  window.addEventListener("pointermove", (e) => {
    if (!arrasto || e.pointerId !== arrasto.id) return;
    if (!arrasto.moveu) {
      if (Math.abs(e.clientX - arrasto.x0) < 6) return;
      arrasto.moveu = true;
      html.classList.add("arrastando-carro");
      esconderAcao();
    }
    const agora = performance.now();
    const passo = (e.clientX - arrasto.x) * PASSO();
    const dt = Math.max(1, agora - arrasto.t) / 1000;
    atual.giro += passo;
    velGiro = velGiro * 0.6 + (passo / dt) * 0.4;
    arrasto.x = e.clientX;
    arrasto.t = agora;
    relogio.getDelta();
    pedirQuadro();
  }, { passive: true });
  const soltar = (e, cancelado) => {
    if (!arrasto || e.pointerId !== arrasto.id) return;
    if (arrasto.moveu) {
      arrastou = !cancelado;
      // parado antes de soltar, ou com "reduzir movimento": sem embalo
      if (cancelado || calmo.matches || performance.now() - arrasto.t > 120) velGiro = 0;
      velGiro = Math.max(-6, Math.min(6, velGiro));
    }
    arrasto = null;
    html.classList.remove("arrastando-carro");
    relogio.getDelta();
    pedirQuadro();
  };
  window.addEventListener("pointerup", (e) => soltar(e, false), { passive: true });
  window.addEventListener("pointercancel", (e) => soltar(e, true), { passive: true });
  // pelo teclado: os botões escondidos giram 45° de cada vez
  document.querySelectorAll("[data-girar]").forEach((botao) => {
    botao.disabled = false;
    botao.addEventListener("click", () => {
      const lado = Number(botao.dataset.girar);
      if (calmo.matches) atual.giro += lado * Math.PI / 4;
      else velGiro = lado * (Math.PI / 4) * 2.2;
      relogio.getDelta();
      pedirQuadro();
    });
  });
  // Toque: o iPad (Safari e apps do iOS) não manda o "click" de um toque em
  // algo que não é botão nem link, então o toque na peça é lido no pointerup.
  let tapInicio = null, ultimoToque = 0;
  window.addEventListener("pointerdown", (e) => {
    toque = e.pointerType !== "mouse";
    tapInicio = toque && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : null;
  }, { passive: true });
  window.addEventListener("pointerup", (e) => {
    const ini = tapInicio;
    tapInicio = null;
    if (!ini || e.pointerId !== ini.id || e.pointerType === "mouse") return;
    if (Math.hypot(e.clientX - ini.x, e.clientY - ini.y) > 10 || performance.now() - ini.t > 600) return;
    ultimoToque = performance.now();
    if (ocupado(e.target)) return;
    const p = pecaNoPonto(e.clientX, e.clientY);
    if (!p) { esconderAcao(); return; }
    mostrarAcao(p);
    esconderAcao(5000); // o toque mostra o botão por alguns segundos
  }, { passive: true });
  window.addEventListener("pointercancel", () => { tapInicio = null; }, { passive: true });
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || arrasto) return;
    ultimoPonto = e;
    if (quadroPonteiro) return;
    quadroPonteiro = requestAnimationFrame(() => {
      quadroPonteiro = null;
      const ev = ultimoPonto;
      const livre = !ocupado(ev.target);
      const p = livre ? pecaNoPonto(ev.clientX, ev.clientY) : null;
      html.classList.toggle("sobre-peca", !!p);
      html.classList.toggle("sobre-carro", !p && livre && carroNoPonto(ev.clientX, ev.clientY));
      if (p) mostrarAcao(p);
      else if (pecaMostrada) esconderAcao(700);
    });
  }, { passive: true });
  window.addEventListener("click", (e) => {
    if (arrastou) { arrastou = false; return; } // foi um arrasto, não um clique
    if (toque || performance.now() - ultimoToque < 800) return; // o toque já foi lido no pointerup
    if (ocupado(e.target)) return;
    const p = pecaNoPonto(e.clientX, e.clientY);
    if (p) alternar(p); // no computador, clicar na peça já abre ou fecha
  });
  acao.addEventListener("click", () => {
    if (!pecaMostrada) return;
    alternar(pecaMostrada);
    if (toque) esconderAcao(4000); // no celular, o botão fica um pouco para dar tempo de fechar
  });
  acao.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { sobreAcao = true; clearTimeout(sumir); } });
  acao.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { sobreAcao = false; esconderAcao(700); } });

  function ligarBotoes() {
    if (botaoAsa && asa) {
      botaoAsa.hidden = false;
      botaoAsa.addEventListener("click", () => {
        asaPedida = asaPedida ? 0 : 1;
        marcarBotao(botaoAsa, asaPedida === 1);
        relogio.getDelta();
        pedirQuadro();
      });
    }
    controles.forEach((botao) => {
      const nome = botao.dataset.animacao;
      if (!acoes[nome]) { botao.disabled = true; return; }
      botao.disabled = false;
      botao.addEventListener("click", () => {
        const ligar = botao.getAttribute("aria-pressed") !== "true";
        botoes[nome] = ligar ? 1 : 0;
        marcarBotao(botao, ligar);
        atualizarAcao();
        relogio.getDelta();
        pedirQuadro();
      });
    });
  }
}

