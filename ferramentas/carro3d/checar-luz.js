// Teste rápido da luz ao abrir o site.
// Num PC com Windows (21/12) o carro e o piso apareciam quase pretos em todas
// as cenas, enquanto em outros aparelhos ficavam iluminados. As duas peças da
// luz que dependem mais da placa de vídeo são o reflexo da garagem (um mapa
// de ambiente feito em meia precisão) e a sombra da luz principal. Aqui três
// esferas pequenas são desenhadas fora da tela e lidas de volta: só reflexo,
// só luz e luz com sombra. Se o reflexo ou a sombra não aparecem, o carro3d.js
// liga uma luz de reserva no lugar deles.
import {
  WebGLRenderTarget, Scene, PerspectiveCamera, Mesh, SphereGeometry, MeshStandardMaterial,
  DirectionalLight, Color,
} from "three";

export function checarLuz(renderer, ambiente) {
  const N = 16;
  const alvo = new WebGLRenderTarget(N, N);
  const camera = new PerspectiveCamera(30, 1, 0.1, 10);
  camera.position.set(0, 0, 3);
  camera.lookAt(0, 0, 0);
  const bola = new SphereGeometry(0.6, 24, 12);
  const materiais = [];
  const branco = (rugosidade) => {
    const m = new MeshStandardMaterial({ color: 0xffffff, roughness: rugosidade });
    materiais.push(m);
    return m;
  };
  const px = new Uint8Array(N * N * 4);

  // desenha a cena no quadrinho e devolve o ponto mais claro (0 a 255)
  function ler(cena) {
    renderer.setRenderTarget(alvo);
    renderer.clear();
    renderer.render(cena, camera);
    renderer.readRenderTargetPixels(alvo, 0, 0, N, N, px);
    let max = 0;
    for (let i = 0; i < px.length; i += 4) max = Math.max(max, (px[i] + px[i + 1] + px[i + 2]) / 3);
    return max;
  }
  function comLuz(sombra) {
    const cena = new Scene();
    const m = new Mesh(bola, branco(0.6));
    const l = new DirectionalLight(0xffffff, 2);
    l.position.set(1, 1.5, 3);
    if (sombra) {
      m.castShadow = m.receiveShadow = true;
      l.castShadow = true;
      l.shadow.mapSize.set(256, 256);
      Object.assign(l.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1, near: 0.5, far: 8 });
      l.shadow.bias = -0.0004;
      l.shadow.normalBias = 0.03;
    }
    cena.add(m, l);
    return { cena, luz: l };
  }

  const reflexo = new Scene();
  reflexo.environment = ambiente;
  reflexo.environmentIntensity = 1.5;
  reflexo.add(new Mesh(bola, branco(0.5)));
  const semSombra = comLuz(false), comSombra = comLuz(true);

  const fundo = new Color(), alfa = renderer.getClearAlpha();
  renderer.getClearColor(fundo);
  renderer.setClearColor(0x000000, 0);
  const auto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = true;
  let leituras = [0, 0, 0];
  try {
    leituras = [ler(reflexo), ler(semSombra.cena), ler(comSombra.cena)];
  } catch (e) {
    console.warn("checarLuz:", e);
  }
  renderer.shadowMap.autoUpdate = auto;
  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(null);
  renderer.setClearColor(fundo, alfa);
  comSombra.luz.shadow.dispose();
  alvo.dispose();
  bola.dispose();
  for (const m of materiais) m.dispose();

  const [r, l, s] = leituras;
  // sem a luz nenhuma aparecer, o teste não diz nada: deixa tudo como está
  const valeu = l > 40;
  return {
    ambiente: !valeu || r > 8,
    sombra: !valeu || s > l * 0.6,
    leituras: leituras.map(Math.round),
  };
}
