// Freio no "Peça por peça" (pedido do Edinardo em 27/12: uma cena
// cinematográfica do freio, levando em conta a rolagem).
//
// A câmera chega perto da roda traseira direita. A rolagem é o pedal: rolando
// para baixo, a roda gira cada vez menos a cada passo até parar, e o disco
// esquenta até brilhar laranja entre os raios da roda. A luz da garagem baixa
// um pouco no fim (nas paradas da câmera), para o brilho ser o destaque.
// Rolando para cima, a roda volta a girar e o disco esfria.
import { AdditiveBlending, Color, Group, MathUtils, Matrix4, Sprite, SpriteMaterial, Vector3 } from "three";
import { manchaSuave } from "./luz.js";

const VOLTAS = 5;            // quanto a roda gira do começo ao fim da cena
// cor do aço quente: vermelho escuro, vermelho, laranja
const QUENTE = [[0, 0x000000], [0.35, 0x5a0800], [0.65, 0xd42a04], [1, 0xff6a14]].map(([t, c]) => [t, new Color(c)]);
function corDoCalor(t, alvo) {
  for (let i = 1; i < QUENTE.length; i++) {
    if (t <= QUENTE[i][0]) {
      const [t0, c0] = QUENTE[i - 1], [t1, c1] = QUENTE[i];
      return alvo.copy(c0).lerp(c1, (t - t0) / (t1 - t0));
    }
  }
  return alvo.copy(QUENTE[QUENTE.length - 1][1]);
}

export function prepararFreada(raiz) {
  raiz.updateMatrixWorld(true);
  const paraCarro = new Matrix4().copy(raiz.matrixWorld).invert();
  const caixaNoCarro = (o) => {
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    return o.geometry.boundingBox.clone().applyMatrix4(new Matrix4().multiplyMatrices(paraCarro, o.matrixWorld));
  };
  const malhas = [];
  raiz.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position) malhas.push(o); });
  // o disco da roda traseira direita (lado -x, atrás = -z)
  let disco = null, centro = null;
  for (const o of malhas) {
    if (o.material?.name !== "Disco") continue;
    const c = caixaNoCarro(o).getCenter(new Vector3());
    if (c.x < 0 && c.z < 0) { disco = o; centro = c; break; }
  }
  if (!disco) return null;
  // tudo o que gira com a roda tem o centro no eixo dela; a pinça fica parada
  const giram = malhas.filter((o) => {
    if (o.material?.name === "Pinca") return false;
    const c = caixaNoCarro(o).getCenter(new Vector3());
    return Math.abs(c.y - centro.y) < 0.03 && Math.abs(c.z - centro.z) < 0.03 && Math.abs(c.x - centro.x) < 0.25;
  });
  const eixo = new Group();
  eixo.name = "Eixo_Roda_Traseira_Direita";
  eixo.position.set(centro.x, centro.y, centro.z);
  raiz.add(eixo);
  eixo.updateMatrixWorld(true);
  for (const o of giram) eixo.attach(o);

  // material próprio do disco, que brilha com o calor. A própria textura do
  // disco serve de mapa do brilho: a pista clara brilha, os furos e o centro,
  // mais escuros, quase não brilham.
  const quente = disco.material.clone();
  quente.name = "Disco_Quente";
  quente.emissive = new Color(0x000000);
  if (quente.map) quente.emissiveMap = quente.map;
  quente.emissiveIntensity = 3.2;
  disco.material = quente;

  // brilho que escapa entre os raios da roda (passa por trás dos raios, que o tapam)
  const raio = caixaNoCarro(disco).getSize(new Vector3()).y / 2;
  const halo = new Sprite(new SpriteMaterial({
    map: manchaSuave(), color: 0xff5a14, transparent: true, opacity: 0,
    depthWrite: false, blending: AdditiveBlending,
  }));
  halo.position.set(centro.x - 0.07, centro.y, centro.z);
  halo.scale.setScalar(raio * 3.2);
  halo.visible = false;
  raiz.add(halo);

  let calorVisto = 0;
  const cor = new Color();
  return {
    // p: 0 a 1, o quanto já rolou da cena; peso: o quanto a câmera está nela
    animar(dt, p, peso, calmo) {
      const q = MathUtils.clamp(p, 0, 1);
      // a roda desacelera até parar: cada passo de rolagem gira menos que o anterior
      eixo.rotation.x = VOLTAS * Math.PI * 2 * (1 - (1 - q) * (1 - q));
      // o disco esquenta ao longo da freada e continua quente com a roda parada
      const calor = Math.pow(MathUtils.smoothstep(q, 0.08, 0.92), 1.4) * MathUtils.clamp(peso, 0, 1);
      const k = calmo ? 1 : 1 - Math.exp(-dt * 6);
      calorVisto += (calor - calorVisto) * k;
      if (Math.abs(calor - calorVisto) < 1e-3) calorVisto = calor;
      quente.emissive.copy(corDoCalor(calorVisto, cor));
      halo.visible = calorVisto > 0.02;
      halo.material.opacity = 0.55 * calorVisto * calorVisto;
      return calorVisto !== calor;
    },
  };
}
