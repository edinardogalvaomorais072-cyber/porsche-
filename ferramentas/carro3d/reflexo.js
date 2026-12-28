// Reflexo do carro no piso. Uma câmera espelhada desenha o carro visto "de
// baixo do chão" numa textura pequena, com a profundidade junto. O material do
// piso (piso.js) lê as duas e faz o reflexo seguir o relevo das placas.
import {
  WebGLRenderTarget, DepthTexture, PerspectiveCamera, Matrix4, Vector3, Vector2, MathUtils,
  LinearMipmapLinearFilter,
} from "three";

export function criarReflexo({ larguraMax = 1024, escala = 0.5 } = {}) {
  // com mipmaps: o borrão lê níveis menores da textura, liso e barato. Em 8 bits
  // de propósito: um brilho estourado da pintura fica no branco e não vira uma
  // mancha colorida quando é borrado.
  const alvo = new WebGLRenderTarget(1, 1, {
    depthTexture: new DepthTexture(1, 1),
    generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
  });
  const virtual = new PerspectiveCamera();
  const matriz = new Matrix4();                       // do mundo para a textura
  const pertoLonge = { value: new Vector2(0.1, 60) };
  const texel = { value: new Vector2(1, 1) };
  const pixels = { value: 1 };                        // pixels por metro, a 1 m da câmera

  const pos = new Vector3(), alvoOlhar = new Vector3(), cima = new Vector3(), rot = new Matrix4();
  const tamanhoTela = new Vector2();
  // Folga no ângulo: a câmera principal desloca a imagem para os lados (texto)
  // e para cima (celular), e o reflexo precisa cobrir isso.
  const FOLGA = 1.45;

  // Desenha o reflexo no plano de altura y. Deve rodar antes de cada quadro da
  // câmera principal.
  function desenhar(renderer, cena, camera, y) {
    camera.updateMatrixWorld();
    pos.setFromMatrixPosition(camera.matrixWorld);
    if (pos.y <= y) return;
    rot.extractRotation(camera.matrixWorld);
    alvoOlhar.set(0, 0, -1).applyMatrix4(rot).add(pos);
    cima.set(0, 1, 0).applyMatrix4(rot);
    // espelha posição, ponto de mira e "para cima" no plano do chão
    virtual.position.set(pos.x, 2 * y - pos.y, pos.z);
    virtual.up.set(cima.x, -cima.y, cima.z);
    virtual.lookAt(alvoOlhar.x, 2 * y - alvoOlhar.y, alvoOlhar.z);
    virtual.fov = 2 * MathUtils.radToDeg(Math.atan(Math.tan(MathUtils.degToRad(camera.fov / 2)) * FOLGA));
    virtual.aspect = camera.aspect;
    virtual.near = camera.near;
    virtual.far = camera.far;
    virtual.updateProjectionMatrix();
    virtual.updateMatrixWorld();
    matriz.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(virtual.projectionMatrix).multiply(virtual.matrixWorldInverse);
    pertoLonge.value.set(camera.near, camera.far);

    // textura com parte da resolução da tela (já ajuda a borrar)
    renderer.getDrawingBufferSize(tamanhoTela);
    const w = Math.max(64, Math.min(larguraMax, Math.round(tamanhoTela.x * escala * FOLGA)));
    const h = Math.max(64, Math.round(w / camera.aspect));
    if (alvo.width !== w || alvo.height !== h) alvo.setSize(w, h);
    texel.value.set(1 / w, 1 / h);
    pixels.value = h / (2 * Math.tan(MathUtils.degToRad(virtual.fov / 2)));

    const antes = renderer.getRenderTarget();
    renderer.setRenderTarget(alvo);
    renderer.clear();
    renderer.render(cena, virtual);
    renderer.setRenderTarget(antes);
  }

  return { textura: alvo.texture, profundidade: alvo.depthTexture, matriz, pertoLonge, texel, pixels, desenhar };
}
