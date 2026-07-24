import fs from 'fs';
const path = 'src/lib/LanguageContext.tsx';
let content = fs.readFileSync(path, 'utf8');
const lines = content.split('\n');
lines[1136] = "  pricingFlexibilityDesc: { en: 'Define specific prices for each service. The currency is configured individually for each item, allowing total flexibility for national and international fees.', pt: 'Defina preços específicos para cada serviço. A moeda é configurada individualmente para cada item, permitindo flexibilidade total para taxas nacionais e internacionais.', fr: 'Définissez des prix spécifiques pour chaque service. La devise est configurée individuellement pour chaque article, permettant une flexibilité totale pour les frais nationaux et internationaux.' },";
fs.writeFileSync(path, lines.join('\n'));
console.log('Fixed LanguageContext.tsx line 1137');

