// Freio no "Peça por peça" (pedido do Edinardo em 27/12: uma cena
// cinematográfica do freio, levando em conta a rolagem).
//
// A câmera chega perto da roda traseira direita. A rolagem é o pedal: rolando
// para baixo, a roda gira cada vez menos a cada passo até parar; rolando para
// cima, ela volta a girar. O disco fica sempre na cor dele: o efeito de disco
// em brasa saiu em 28/12, a pedido do Edinardo.
import { Group, MathUtils, Matrix4, Vector3 } from "three";

const VOLTAS = 5;            // quanto a roda gira do começo ao fim da cena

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
  let centro = null;
  for (const o of malhas) {
    if (o.material?.name !== "Disco") continue;
    const c = caixaNoCarro(o).getCenter(new Vector3());
    if (c.x < 0 && c.z < 0) { centro = c; break; }
  }
  if (!centro) return null;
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

  return {
    // p: 0 a 1, o quanto já rolou da cena
    animar(p) {
      const q = MathUtils.clamp(p, 0, 1);
      // a roda desacelera até parar: cada passo de rolagem gira menos que o anterior
      eixo.rotation.x = VOLTAS * Math.PI * 2 * (1 - (1 - q) * (1 - q));
    },
  };
}
