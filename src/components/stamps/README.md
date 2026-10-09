# Carimbos de passaporte da HIMMIH

A pasta de carimbos da plataforma (pedido do dono, 2026-10-09): **sempre que for preciso um carimbo,
vem daqui**. Nada de desenhar carimbos noutro sítio — um carimbo novo acrescenta-se ao catálogo.

- `catalog.ts` — os 50 carimbos: código, país, forma, língua, cores e os textos de cada um.
- `PassportStamp.tsx` — desenha um carimbo em SVG ao tamanho real (letras nítidas, nunca uma imagem
  ampliada), com a data de hoje escrita como o país a escreve e o contorno do país por baixo da tinta.
- `outlines.ts` — os contornos dos países (Natural Earth, domínio público), gerado por
  `scripts/stamp-outlines.mjs` — não se edita à mão.
- `stamps.css` — tamanhos e tipos de letra.

## Como usar

```tsx
import { PassportStamp } from './stamps/PassportStamp';
import { findStamp } from './stamps/catalog';

<PassportStamp stamp={findStamp('AO')!} t={t} />      // pelo código
<PassportStamp stamp={findStamp('Angola')!} t={t} />  // ou pelo nome do país em português
```

O tamanho escolhe-se com `--se-h` (altura de um carimbo largo; 58px por omissão) e a inclinação com
`--tilt`. Dentro de um contentor de tamanho (`container-type: size`) um carimbo nunca sai dele.
`t` só é lido pelos dois carimbos de palavra (APROVADO, CARIMBOS DE VISTO), que seguem a língua de
quem lê.

## Regras

- Cada carimbo na **língua do seu país**; letras **brancas**; molduras, ícones e mapa na cor do
  carimbo (o dono autorizou todas as cores que um carimbo tem, vermelho e verde incluídos).
- Os **africanos** (🌍) são os da plataforma: onde aparecem com outros, são maiores e ficam por cima.
- O estilo segue a folha de referência do dono, mas cada carimbo é **desenhado aqui**: nenhum é
  copiado de uma imagem de banco de imagens (essas têm direitos de autor).
- Sem contorno de mapa onde a fronteira é disputada (Marrocos, Rússia, Ucrânia, Índia, Paquistão,
  China, Argentina, Venezuela).

## Catálogo

| Código | País | Forma | Língua | Cor |
| --- | --- | --- | --- | --- |
| AO | Angola 🌍 | hexágono largo | pt-AO | `#ff6159` |
| CD | RD Congo 🌍 | círculo com texto à volta | fr-CD | `#4fb3e9` |
| ZA | África do Sul 🌍 | quadrado duplo com avião | en-ZA | `#3fbf7a` |
| NA | Namíbia 🌍 | oval com aviões | en-NA | `#4f8fe0` |
| ET | Etiópia 🌍 | triângulo simples | am-ET | `#3fbf7a` |
| MZ | Moçambique 🌍 | quadrado com faixa da data | pt-MZ | `#ff8a4c` |
| SN | Senegal 🌍 | círculo | fr-SN | `#3fbf7a` |
| KE | Quénia 🌍 | tracejado | sw-KE | `#e0457f` |
| MA | Marrocos 🌍 | hexágono alto com emblema | ar-MA | `#ff6159` |
| NG | Nigéria 🌍 | retângulo de partida | en-NG | `#3fbf7a` |
| CV | Cabo Verde 🌍 | oval com aviões | pt-CV | `#4f8fe0` |
| GH | Gana 🌍 | quadrado arredondado | en-GH | `#c97b4f` |
| BF | Burkina Faso 🌍 | bilhete | fr-BF | `#ff6159` |
| ES | Espanha | hexágono largo | es-ES | `#4fb3d9` |
| GR | Grécia | triângulo com faixa | el-GR | `#4a9be0` |
| RU | Rússia | quadrado aberto | ru-RU | `#e0457f` |
| GB | Reino Unido | quadrado duplo com avião | en-GB | `#c97b4f` |
| DE | Alemanha | quadrado com faixa da data | de-DE | `#cfd2d6` |
| BE | Bélgica | círculo com texto à volta | fr-BE | `#f0508f` |
| RO | Roménia | tracejado | ro-RO | `#cfd2d6` + `#ff6159` |
| TR | Turquia | hexágono alto com emblema | tr-TR | `#ff6159` |
| IT | Itália | oval com aviões | it-IT | `#3fbf7a` |
| PT | Portugal | hexágono alto com avião | pt-PT | `#4f8fe0` |
| AT | Áustria | retângulo com riscas | de-AT | `#a66be0` |
| EU | União Europeia | círculo de estrelas | en | `#4f8fe8` |
| CH | Suíça | quadrado arredondado | de-CH | `#f06fa0` |
| FR | França | bilhete | fr-FR | `#d8507a` |
| NL | Países Baixos | círculo | nl-NL | `#ff8a4c` |
| PL | Polónia | retângulo de partida | pl-PL | `#ff6159` |
| UA | Ucrânia | triângulo simples | uk-UA | `#3fbf7a` + `#f06fa0` |
| SE | Suécia | oval com globos | sv-SE | `#a77be6` |
| AR | Argentina | triângulo simples | es-AR | `#3fbf7a` |
| PK | Paquistão | triângulo simples | en-PK | `#3fbf7a` |
| AU | Austrália | oval com aviões | en-AU | `#8f7be6` |
| BD | Bangladesh | retângulo com riscas | bn-BD | `#cfd2d6` |
| AE | Emirados Árabes Unidos | quadrado duplo com avião | ar-AE | `#4f9be0` |
| CL | Chile | oval com aviões | es-CL | `#6f8fe0` |
| PH | Filipinas | círculo | fil-PH | `#c97b4f` |
| IN | Índia | quadrado arredondado | hi-IN | `#ff7a45` |
| ID | Indonésia | hexágono alto com avião | id-ID | `#4f9be0` |
| US | Estados Unidos | quadrado duplo com avião | en-US | `#ff6159` + `#4f8fe0` |
| MX | México | hexágono largo | es-MX | `#4f8fe0` |
| CO | Colômbia | quadrado aberto | es-CO | `#a77be6` |
| PE | Peru | oval com aviões | es-PE | `#a66be0` |
| VE | Venezuela | retângulo de partida | es-VE | `#f0508f` |
| BR | Brasil | retângulo com riscas | pt-BR | `#ff8a4c` |
| CN | China | quadrado duplo com avião | zh-CN | `#ff6159` |
| CA | Canadá | círculo | en-CA | `#4fb3d9` |
| APPROVED | Aprovado | etiqueta de palavra | a de quem lê | `#4f8fe0` |
| VISA-STAMPS | Carimbos de visto | etiqueta de palavra dupla | a de quem lê | `#6f8fe0` |
