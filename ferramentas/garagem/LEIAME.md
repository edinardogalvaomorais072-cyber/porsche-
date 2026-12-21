# Galpão em volta do carro

O carro fica num galpão 3D (pedido do Edinardo em 21/12/2026), sem tirar o piso de placas com a moldura vermelha, que continua sendo desenhado no código (`ferramentas/carro3d/garagem.js`).

Modelo: "nfs no limits garage", de amogusstrikesback2, CC BY 4.0, https://sketchfab.com/3d-models/nfs-no-limits-garage-ce33af5164ad426bb31db454377c118b. O crédito está no rodapé do site.

`preparar.py` tira a malha invisível de oclusão do jogo, apaga o logotipo pintado na porta de enrolar e desbota os cartazes com capas de jogos e carros de outras marcas. Depois as texturas viram WebP e a malha é comprimida:

```sh
python preparar.py nfs_no_limits_garage.glb /tmp/galpao/limpa.glb
python ../modelo-weissach/texturas_webp.py /tmp/galpao/limpa.glb /tmp/galpao/webp.glb 1024
npx gltfpack -i /tmp/galpao/webp.glb -o ../../site/modelo/garagem.glb -cc -kn -km -vpf
```

No site (`garagem.js`, `GALPAO`):

- o galpão chega depois do carro e acende aos poucos, junto com a luz da abertura;
- não recebe as luzes da cena: a luz é uma poça desenhada no material, forte na vaga e caindo para as paredes e o teto, para o carro continuar sendo o mais claro da imagem;
- do lado da câmera, um plano em pé corta paredes e móveis a partir de `GALPAO.corte` metros do centro da vaga (senão eles tapariam o carro nas cenas de longe); com a câmera no alto, um plano deitado tira o telhado;
- gira junto com o carro, como a vaga;
- é desenhado numa tela própria dentro do `.estudio` (atrás da página), e o carro na tela de cima: assim o letreiro "GT3 RS" do topo fica entre os dois, atrás do carro e na frente do galpão;
- `GALPAO.centro` e `GALPAO.giro` dizem onde a vaga fica dentro do galpão.
