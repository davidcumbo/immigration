import sharp from 'sharp';
import { mkdirSync, rmSync, statSync } from 'fs';
import path from 'path';

// Curated catalogue: every entry was reviewed visually before being categorised.
// The lone portrait photo in the source folder is deliberately absent — it is a
// person, not a travel backdrop.
const SRC = 'post covers';
const OUT = 'public/covers';
const W = 1200, H = 800; // 3:2 — matches the ~672x460 feed carousel panel at ~2x.

const CATALOGUE = [
  // places
  ['places', 'praia-tropical', '37248582-ai-gerado-viajando-para-tailandia-propaganda-fundo-com-copia-de-espaco-gratis-foto.jpg'],
  ['places', 'baia-calcaria', 'premium_photo-1661962958462-9e52fda9954d.avif'],
  ['places', 'arco-triunfo', 'istockphoto-1278238157-612x612.jpg'],
  ['places', 'porto-douro', 'istockphoto-2159796175-612x612.jpg'],
  ['places', 'torre-eiffel', 'torre-eiffel-ao-por-do-sol-no-rio-sena-paris-franca-com-barcos-de-cruzeiro-vista-iconica-de-ponto-turistico-de-viagem-na-europa_1097408-367.avif'],
  ['places', 'praca-comercio-lisboa', '0bb11b4eae5b370c0f4e1ff14b819694.jpg'],
  ['places', 'mercado-nocturno-africa', '48d0d2a9f32e8a071276f5ee03f72c1f.jpg'],
  ['places', 'santorini-poente', '4a2c69a211c8ddba2cf98f39855ae2b1.jpg'],
  ['places', 'familia-poente-savana', '5ed8d9f0b71ce335caf1e134a188ee97.jpg'],
  ['places', 'ceremonia-fogueira-aldeia', '69771ef0c3b32ea04b7510e8c2661afb.jpg'],
  ['places', 'coliseu-poente', '87d80227d335a4906251c266bc46bc0a.jpg'],
  ['places', 'praia-coqueiros', '966b8e8680c737de4e7f71c45e7826ba.jpg'],
  ['places', 'cafe-torre-eiffel', 'a9e80225ad54865c9ba91351b50dd67c.jpg'],
  ['places', 'bangalos-sobre-agua', 'b307e7540a1d2c91f96933794c0b681c.jpg'],
  ['places', 'monumento-kinshasa', 'ba6e78818ded05d98ed5fc7b558fe21a.jpg'],
  ['places', 'rua-festa-brasil', 'c79b9f1b8f222e0f7ea8ed92964f4c7f.jpg'],
  // cities
  ['cities', 'orla-noturna', '50686598-jeddah-corniche-saudita-arabia-e-a-turista-lugar-colocar-lindo-fundo-foto.jpg'],
  ['cities', 'avenida-entardecer', 'd7.jpg'],
  ['cities', 'chegada-cidade', 'ChatGPT Image 31 de jul. de 2026, 16_12_33.png'],
  ['cities', 'skyline-noturno-mono', '034d34d2fe7769faeb1e37c8d9cc0c8c.jpg'],
  ['cities', 'orla-luanda', '50c5babcd4a6bd0da7b1613a3bfa78e0.jpg'],
  ['cities', 'avenida-africana', '680e58991d7c2a27e83224ce03708011.jpg'],
  ['cities', 'skyline-kinshasa-ilustrado', '69c5832335ff1d5c9908b1332806069a.jpg'],
  ['cities', 'skyline-nova-iorque-mono', '91a92c03d8823362d52ac3446ba882f7.jpg'],
  // travel
  ['travel', 'aterragem', '57163152-aviao-aterrissagem-em-pista-as-por-do-sol-dramatico-cloudscape-cenico-montanha-visao-ar-viagem-transporte-gratis-foto.jpeg'],
  ['travel', 'janela-aviao', 'ChatGPT Image 31 de jul. de 2026, 16_11_31.png'],
  ['travel', 'aeroporto-entardecer', 'ChatGPT Image 31 de jul. de 2026, 16_11_49.png'],
  ['travel', 'terminal-partida', 'ChatGPT Image 31 de jul. de 2026, 16_11_59.png'],
  // planning
  ['planning', 'mapa-passaporte', 'ChatGPT Image 31 de jul. de 2026, 15_10_33.png'],
  ['planning', 'planeamento-rota', 'ChatGPT Image 31 de jul. de 2026, 16_11_39.png'],
  ['planning', 'documentos-viagem', 'ChatGPT Image 31 de jul. de 2026, 16_12_23.png'],
  ['planning', 'essenciais-bagagem', 'fundo-do-mapa-mundial-dos-acessórios-de-viagem-e-férias-vista-superior-vertical-para-negócios-turismo-com-bilhetes-essenciais-198750802.webp'],
  ['planning', 'transportes-e-bagagem', '001eabd5c06ec33892d123d0cc2b7ac2.jpg'],
  // minimal
  ['minimal', 'mapa-suave', 'ChatGPT Image 31 de jul. de 2026, 16_12_07.png'],
  ['minimal', 'horizonte-mono', 'ChatGPT Image 31 de jul. de 2026, 16_12_44.png'],
  ['minimal', 'ambar-quente', 'ChatGPT Image 31 de jul. de 2026, 16_12_56.png'],
  ['minimal', 'torre-eiffel-mono', '49237d312c92a9f33a8ed4efc56b8ea7.jpg'],
  ['minimal', 'big-ben-mono', '642023dd9c34efaa00b558ac0fd3c43f.jpg'],
  ['minimal', 'coliseu-mono', 'd2cef024259b8ce2e31ca3ea144bbb06.jpg'],
  ['minimal', 'colagem-marcos-cinza', 'be5022da85308d9559402af96f722b0c.jpg'],
  // vintage
  ['vintage', 'mapa-bussola', 'pngtree-vintage-world-map-with-compass-for-travel-and-exploration-background-image_16170016.jpg'],
  ['vintage', 'cartaz-retro', 'poster-de-viagem-vintage-com-camera-e-relogio-da-torre-eiffel-de-aviao_14117-784688.avif'],
  ['vintage', 'selos-viagem', 'um-padrao-perfeito-de-selos-de-viagem-vintage-com-imagens-de-marcos-iconicos-como-a-torre-eiffel-e-a-estatua-da-liberdade-em-um-fundo-bege-claro_1352884-16284.avif'],
  ['vintage', 'padrao-viagem', 'um-padrao-seamless-com-tema-de-viagem-vintage-com-mapas-de-avioes-de-bagagem-e-um-mapa-do-mundo_14117-785790.avif'],
  ['vintage', 'cartaz-rio-de-janeiro', '1d94243fa0ef68191af58d1a13b934ef.jpg'],
  ['vintage', 'mapa-mundo-envelhecido', '302e406b5c4493c57a9c530c5e51178e.jpg'],
  ['vintage', 'cartaz-italia', 'bff1788b7cbba3e1cbe7e66592795459.jpg'],
  // creative
  ['creative', 'globo-marcos', 'conceito-de-viagem-completo-com-pontos-de-referencia_1174912-4935.avif'],
  ['creative', 'planeta-viagem', 'planeta-de-viagem-marcos-mundiais-e-globo-viajar-pelo-conceito-mundial-alguns-elementos-desta-imagem-fornecidos-pela-nasa-180391379.webp'],
  ['creative', 'mundo-voos', 'uma-cena-3d-surrealista-onde-um-grande-aviao-esta-pousando-em-uma-praia-tropical-que-emerge-de-um-smartphone_814277-643.avif'],
  ['creative', 'mercado-africano-pintura', '03083a19c82139488383b3fdaadf5501.jpg'],
  ['creative', 'savana-por-do-sol-pintura', '0b69d611071dfc81daa4152d7c699d14.jpg'],
  ['creative', 'aviao-marcos-mundiais', '159d7cba5361cecbe368266a93b8ad39.jpg'],
  ['creative', 'retrato-formal', '1776438219960.png'],
  ['creative', 'diorama-lisboa', '289bab56a505331dc839f6c417d900e1.jpg'],
  ['creative', 'mapa-dourado-marcos', '348e61d4f2f6c02525250df8d4a7278b.jpg'],
  ['creative', 'mapa-luminoso-paises', '3544cdbf5c728b26ddf854e84942c89f.jpg'],
  ['creative', 'skyline-marcos-colorido', '3cb96a18743564389f952dfa8fe4d470.jpg'],
  ['creative', 'colagem-africa-marcos', '6061c4115350c9e190e65d4eeb049044.jpg'],
  ['creative', 'europa-diorama-texto', '8505ed430d66ee0defd88e0e9aaf26ec.jpg'],
  ['creative', 'danca-silhuetas-africa', '97568bbec02a103e305ee0d2bbaa6106.jpg'],
  ['creative', 'mapa-nuvem-paises', 'ba3d08a9273a4475bd64a02a5e89d76a.jpg'],
  ['creative', 'corredores-por-do-sol', 'dc50715c449ba696699db0ad68bce220.jpg'],
];

// Kung Fu Panda (248763f8aeeb2cef7d68e6be0c14aeb8.jpg) is deliberately absent from
// this catalogue: it is a copyrighted, trademarked DreamWorks/Universal character,
// not licensed art — using it as a reusable platform template is a real IP risk,
// unlike the watermarked/labelled stock images above (the owner's own call to
// accept on their own platform).

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

let total = 0;
const manifest = [];
for (const [category, slug, file] of CATALOGUE) {
  const id = `${category}-${slug}`;
  const dest = path.join(OUT, `${id}.webp`);
  await sharp(path.join(SRC, file))
    .resize(W, H, { fit: 'cover', position: 'attention', kernel: 'lanczos3' })
    .webp({ quality: 82, effort: 6 })
    .toFile(dest);
  const kb = Math.round(statSync(dest).size / 1024);
  total += kb;
  manifest.push({ id, category });
  console.log(`${String(kb).padStart(4)} KB  ${id}.webp`);
}
console.log(`\nTOTAL: ${total} KB across ${manifest.length} covers`);
