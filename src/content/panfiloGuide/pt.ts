/**
 * Panfilo.ai guide — one language pack (lazy-loaded on the page).
 */
import type { PanfiloGuide } from './types';
import { sections } from './shared';

export const guide: PanfiloGuide = {
  kicker: 'HIMMIH TRIP',
  title: 'PANFILO.ai',
  heroTitle: 'O perfil do **Panfilo.ai** na HIMMIH TRIP.',
  intro: 'O **Panfilo.ai** é o assistente da **HIMMIH TRIP** para quem está a planear viajar, estudar, trabalhar ou viver noutro país. Ajuda a perceber o caso, a organizar o que falta e a preparar cada etapa. **Não decide** um visto e **não substitui** um advogado nem uma autoridade.',
  themeLabel: 'Tema',
  searchPlaceholder: 'Pesquisar no guia…',
  filterThemes: 'Temas do guia',
  filterAll: 'Todos os temas',
  emptySearch: 'Nenhum tema corresponde à pesquisa. Tenta outras palavras ou limpa o filtro.',
  sections: sections([
    {
      heading: 'O que é',
      quote: 'Uma conversa ligada ao teu plano — **nada muda** sem a tua confirmação.',
      paragraphs: [
        'É uma conversa sobre o teu caso, ligada ao que já está na plataforma: o teu **plano**, os teus **documentos**, as tarefas e os **serviços** que existem na **HIMMIH TRIP**.',
        'Nada é alterado, enviado ou marcado sem a tua confirmação. Quando a resposta precisa de uma pessoa, o **Panfilo.ai** pede **propostas** a especialistas verificados. O pagamento combina-se com o especialista. O **Panfilo.ai** não pede pagamentos, palavras-passe nem códigos.',
      ],
    },
    {
      heading: 'Que problemas resolve',
      quote: 'Serve quando o processo pára por falta de um **próximo passo** claro.',
      paragraphs: ['Serve para os momentos em que o processo pára por falta de um próximo passo claro.'],
      items: [
        'Não sabes por onde começar: contas a situação e ficas com um caminho, um **plano** e uma lista do que falta.',
        'Os **documentos** estão espalhados ou não sabes se um ficheiro serve: juntas o documento e recebes uma leitura — se está aceitável, o que corrigir e o que ainda falta.',
        'A entrevista preocupa-te: treinas uma simulação de visto, de fronteira ou de proteção, ou esclareces dúvidas antes do dia.',
        'O caso precisa de uma pessoa e não há um serviço à medida: o **Panfilo.ai** pede **propostas**. Tu decides se aceitas.',
        'Procuras emprego, alojamento, comunidades, eventos ou um especialista a partir do teu próprio caso, dentro da **HIMMIH TRIP**.',
      ],
    },
    {
      heading: 'Como se usa',
      quote: 'Começa por onde estás. Podes parar e continuar — o plano fica no **Painel de Viagem**.',
      paragraphs: ['Começa por onde estás. Podes parar e continuar mais tarde: o plano fica no **Painel de Viagem**.'],
      items: [
        'Conta a situação: origem, destino, estudos, trabalho, família ou prazos.',
        'Revê o **plano**, as tarefas e a lista de **documentos**.',
        'Junta os ficheiros que já tens e lê o que o **Panfilo.ai** diz de cada um.',
        'Treina a entrevista, ou pergunta o que ainda não está claro.',
        'Se fizer falta uma pessoa, pede que os especialistas respondam com uma **proposta**.',
      ],
    },
    {
      heading: 'Como o uso é contado',
      quote: 'A percentagem no ecrã é a parte da **margem** da sessão e da semana já usada.',
      paragraphs: [
        'Cada resposta usa uma parte da **margem da sessão** e da **margem da semana** do teu plano. A percentagem no ecrã é a parte dessa margem que já foi usada.',
        'Uma pergunta curta usa menos do que uma conversa longa, um documento ou uma preparação longa. O gasto acompanha o tamanho do que pediste e do que foi respondido.',
        'Antes da resposta, fica reservado o suficiente para ela. No fim fica só o que foi usado, e o resto volta à sessão e à semana. A percentagem desce para o valor real.',
        'A sessão dura algumas horas e depois recomeça. A semana recomeça no ciclo do plano. Quando a margem do plano acaba, passam a usar-se os **créditos** extra. Documentos e fotos têm uma margem semanal à parte.',
      ],
    },
    {
      heading: 'O que não faz',
      quote: 'Ajuda a preparar — **não decide** vistos nem fala em nome de uma autoridade.',
      paragraphs: [
        'Não aprova vistos, não fala em nome de um consulado e não é aconselhamento jurídico. Uma leitura de documento é uma ajuda para te preparares, não uma decisão de uma autoridade.',
        'Não pede que pagues dentro da conversa, nem palavras-passe, nem códigos. Uma marcação ou uma proposta só avança depois de confirmares.',
      ],
    },
  ], ['what', 'problems', 'how', 'usage', 'limits']),
  start: 'Abrir a minha jornada',
  credits: 'Ver a margem e os créditos',
};

export default guide;
