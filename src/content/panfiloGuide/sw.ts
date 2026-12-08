/**
 * Panfilo.ai guide — one language pack (lazy-loaded on the page).
 */
import type { PanfiloGuide } from './types';
import { sections } from './shared';

export const guide: PanfiloGuide = {
  kicker: 'HIMMIH TRIP',
  title: 'PANFILO.ai',
  heroTitle: 'Wasifu wa **Panfilo.ai** kwenye HIMMIH TRIP.',
  intro: '**Panfilo.ai** ni msaidizi wa **HIMMIH TRIP** kwa anayepanga kusafiri, kusoma, kufanya kazi au kuishi nchi nyingine. Husaidia kuelewa kesi yako, kupanga kilichokosekana na kujiandaa kwa kila hatua. **Haamui** viza na **hachukui** nafasi ya mwanasheria wala mamlaka.',
  themeLabel: 'Mada',
  searchPlaceholder: 'Tafuta katika mwongozo…',
  filterThemes: 'Mada za mwongozo',
  filterAll: 'Mada zote',
  emptySearch: 'Hakuna mada inayolingana na utafutaji. Jaribu maneno mengine au futa kichujio.',
  sections: sections([
    {
      heading: 'Ni nini',
      quote: 'Mazungumzo yaliyounganishwa na mpango wako — **hakuna kinachobadilika** bila uthibitisho wako.',
      paragraphs: [
        'Ni mazungumzo kuhusu kesi yako, yaliyounganishwa na yaliyopo tayari: **mpango** wako, **hati** zako, kazi zako na **huduma** zilizopo **HIMMIH TRIP**.',
        'Hakuna kinachobadilishwa, kutumwa au kuwekwa nafasi bila uthibitisho wako. Jibu linapohitaji mtu, **Panfilo.ai** huomba **mapendekezo** kwa wataalamu waliothibitishwa. Malipo hupangwa na mtaalamu. **Panfilo.ai** haombi malipo, nenosiri wala msimbo.',
      ],
    },
    {
      heading: 'Matatizo yanayosaidia',
      quote: 'Inatumika pale mchakato unaposimama kwa sababu **hatua inayofuata** haijulikani.',
      paragraphs: ['Inatumika pale mchakato unaposimama kwa sababu hatua inayofuata haijulikani.'],
      items: [
        'Hujui pa kuanzia: unaeleza hali yako na unapata njia, **mpango** na orodha ya kilichokosekana.',
        '**Hati** zako zimetawanyika, au hujui kama faili inafaa: unaiongeza na unapata tathmini — kama inakubalika, cha kurekebisha na kilichobaki.',
        'Mahojiano yanakusumbua: unajizoeza viza, mpaka au ulinzi, au unauliza maswali kabla ya siku.',
        'Kesi inahitaji mtu na hakuna huduma inayofaa: **Panfilo.ai** huomba **mapendekezo**. Wewe unaamua kama unakubali.',
        'Unatafuta kazi, makazi, jumuiya, matukio au mtaalamu kutoka kesi yako, ndani ya **HIMMIH TRIP**.',
      ],
    },
    {
      heading: 'Jinsi ya kutumia',
      quote: 'Anza ulipo. Unaweza kusimama na kuendelea — mpango unabaki kwenye **Paneli ya Safari**.',
      paragraphs: ['Anza ulipo. Unaweza kusimama na kuendelea baadaye: mpango unabaki kwenye **Paneli ya Safari**.'],
      items: [
        'Eleza hali: asili, mwisho, masomo, kazi, familia au muda.',
        'Kagua **mpango**, kazi na orodha ya **hati**.',
        'Ongeza faili ulizonazo na usome **Panfilo.ai** anachosema kwa kila moja.',
        'Jizoeze mahojiano, au uliza kisicho wazi.',
        'Ikihitajika mtu, omba wataalamu wajibu kwa **pendekezo**.',
      ],
    },
    {
      heading: 'Jinsi matumizi yanavyohesabiwa',
      quote: 'Asilimia kwenye skrini ni sehemu ya **nafasi** ya kipindi na wiki ambayo tayari imetumika.',
      paragraphs: [
        'Kila jibu linatumia sehemu ya **nafasi ya kipindi** na ya **wiki** ya mpango wako. Asilimia kwenye skrini ni sehemu ya nafasi hiyo ambayo tayari imetumika.',
        'Swali fupi linatumia kidogo kuliko mazungumzo marefu, hati au maandalizi marefu. Matumizi hufuata ukubwa wa ulichoomba na wa lililojibiwa.',
        'Kabla ya jibu, kinachotosha huhifadhiwa. Mwishoni kinachotumika tu hubaki, na kilichobaki hurudi kwenye kipindi na wiki. Asilimia inarudi kwenye kiasi halisi.',
        'Kipindi hudumu masaa machache kisha huanza upya. Wiki huanza upya kwenye mzunguko wa mpango. Nafasi ya mpango ikiisha, **mikopo** ya ziada hutumika. Hati na picha zina nafasi yao ya kila wiki.',
      ],
    },
    {
      heading: 'Asichofanya',
      quote: 'Husaidia kujiandaa — **haamui** viza wala hazungumzi kwa niaba ya mamlaka.',
      paragraphs: [
        'Hatoi viza, hazungumzi kwa niaba ya ubalozi, na si ushauri wa kisheria. Usomaji wa hati unakusaidia kujiandaa. Si uamuzi wa mamlaka.',
        'Haombi malipo ndani ya mazungumzo, wala nenosiri, wala msimbo. Nafasi au pendekezo huendelea tu baada ya kuthibitisha.',
      ],
    },
  ], ['what', 'problems', 'how', 'usage', 'limits']),
  start: 'Fungua safari yangu',
  credits: 'Ona nafasi na mikopo',
};

export default guide;
