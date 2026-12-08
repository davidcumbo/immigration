/**
 * Creator education — one language pack (lazy-loaded on the page).
 * Keep packs separate so a weak network only downloads the delivery language.
 */
import {
  SERVICE_CREATE_MIN_COMPANIONS,
  SPECIALIST_MIN_COMPANIONS,
} from '../../lib/specialistCompanions';
import type { CreatorEducationGuide } from './types';
import { buildSections } from './shared';

const COMPANIONS_SPECIALIST = SPECIALIST_MIN_COMPANIONS;
const COMPANIONS_SERVICES = SERVICE_CREATE_MIN_COMPANIONS;

export const guide: CreatorEducationGuide = {
  title: 'Elimu ya mtayarishaji',
  heroTitle: 'Elimu kwa WATAYARISHAJI WA HIMMIH TRIP.',
  seoDescription: 'Elimu ya watayarishaji wa HIMMIH TRIP: wenza, gumzo za jamii, miadi, huduma, ushiriki, mapendekezo ya makala, video za YouTube na sheria — mwongozo wazi kwa wataalamu.',
  intro: 'Mwongozo wa paneli ya mtaalamu: **wenza**, **miadi**, **huduma**, **ratiba**, **ushauri**, **ushiriki**, **mapendekezo ya makala**, **video za YouTube** na sheria. Umeandikwa kwa anayeanza — kusoma kwa uwazi, hatua halisi, bila maneno magumu yasiyo ya lazima.',
  themeLabel: 'Mada',
  searchPlaceholder: 'Tafuta katika elimu…',
  filterThemes: 'Mada za elimu',
  filterAll: 'Mada zote',
  emptySearch: 'Hakuna mada inayolingana na utafutaji. Jaribu maneno mengine au futa kichujio.',
  ctaPanfilo: 'Fungua ukurasa wa Panfilo.ai',
  ctaBusiness: 'Fungua HIMMIH Business',
  ctaAds: 'Fungua HIMMIH Ads',
  ctaServices: 'Nenda kwenye Huduma',
  ctaSchedule: 'Nenda kwenye Ratiba',
  sections: buildSections([
    {
      heading: 'Anzia wapi',
      quote: 'Kwanza **uaminifu** wa wasifu; kisha mdundo wa kuchapisha; mapato baadaye.',
      paragraphs: [
        'Paneli inaunganisha siku ya mtaalamu: kuchapisha, kujibu, kupokea **miadi** na kuona kinachofanya kazi.',
        'Huhitaji kujua yote siku ya kwanza. Chukulia kila mada kama somo fupi.',
        'Muhtasari ni ramani yako: wiki, uchambuzi, jamii, **huduma** na mapato.',
        'Ukurasa bado haujathibitishwa, tanguliza utambulisho wa kweli, picha wazi na maelezo ya **uaminifu**.',
      ],
      items: [
        'Hakikisha **ukurasa wa mtaalamu** ni hai.',
        'Kamilisha jina, picha na bango.',
        'Chapisha mara kwa mara na ujibu wazi.',
        'Weka dakika 15 kwa siku kwa **maoni** na maombi.',
        'Rudi kwenye mwongozo huu unapobadilisha hatua.',
      ],
    },
    {
      heading: 'Kupata **wenza** zaidi',
      quote: '**Wenza** hukua kwa **uaminifu** na mazungumzo halisi — si njia za mkato.',
      paragraphs: [
        `Katika **HIMMIH TRIP**, “**wenza**” ni wanaokuandamana. Unahitaji angalau ${COMPANIONS_SPECIALIST} kusajili **ukurasa wa mtaalamu**, na ${COMPANIONS_SERVICES} kuunda **huduma**.`,
        'Ukuaji endelevu unatokana na maudhui yenye manufaa, uwepo thabiti na majibu ya **maoni**.',
        'Shiriki kwa nguvu katika **gumzo za jamii** zinazolenga hadhira yako: jibu maswali, saidia na onyesha kazi yako kwa heshima. Hivyo unapata **uaminifu**, unaunda **usalama** na unaongeza **wenza** — na mtu yeyote anaweza kuomba **huduma** zako kwa urahisi.',
        'Anayehisi amesikilizwa hukufuata kwa urahisi zaidi.',
        'Shiriki ukurasa wa umma na kazi yako. Usiombe data nyeti kwa ajili ya kufuatilia.',
      ],
      items: [
        'Chagua **gumzo za jamii** za hadhira yako na uonekane kila siku kwa majibu yenye manufaa.',
        'Chapisha machapisho na **Shorts** zinazojibu maswali halisi.',
        'Jibu **maoni** ya wiki hii.',
        'Dumisha mdundo wa hadithi na machapisho.',
        'Eleza kwenye wasifu msaada unaotoa — na usichofanyi.',
        'Epuka mbinu bandia: nambari zilizopulizwa zinaharibu **uaminifu**.',
      ],
      alerts: [
        'Epuka kadri uwezavyo kutoa **hisia mbaya** au **kutokuaminiana**. Wanachama wanaweza **kuripoti** na hiyo inadhuru akaunti yako. Katika visa vibaya — **unyanyasaji**, matumizi mabaya ya **huduma** au **vitisho** — unaweza kutambulika na **kujibu kijinai**. **HIMMIH** ina udhibiti wa kila kitu. Njia bora ni kufanya kazi, kusaidia na kupata **mapato** — ndiyo muhimu.',
      ],
    },
    {
      heading: 'Kupata **miadi** zaidi',
      quote: '**Miadi** wazi (**huduma** + bei + muda) inapunguza kusita.',
      paragraphs: [
        '**Miadi** hutokea mwanachama anapochagua **huduma** yako na muda ulio wazi.',
        'Kadri kichwa, maelezo, muda, bei na upatikanaji vinavyoeleweka, ndivyo uhifadhi unavyokuwa rahisi.',
        '**Miadi** iliyoidhinishwa na kukamilika ni ishara yenye nguvu.',
        'Kuchelewa kujibu maombi kunapunguza uamuzi.',
      ],
      items: [
        'Unda **huduma** zinazoeleweka.',
        'Dumisha **ratiba** ya wiki.',
        'Jibu haraka kwenye **Ajenda**.',
        'Baada ya kikao, alika ukaguzi kwa heshima.',
        'Ukhitaji pause, sitisha **huduma** badala ya kuacha nafasi za uongo.',
      ],
    },
    {
      heading: 'Kutumia jukwaa kama mtayarishaji au mtaalamu',
      quote: 'Mtayarishaji anachapisha; mtaalamu anaongeza **huduma**, **ajenda** na uwajibikaji.',
      paragraphs: [
        'Kama mtayarishaji unachapisha kwenye feed, **Shorts** na hadithi. Kama mtaalamu unaongeza **huduma**, **ajenda**, **Fedha** na **Hali ya Panfilo.ai**.',
        'Paneli inafupisha wiki.',
        'Chukulia maudhui na **huduma** kama biashara moja.',
        'Dumisha bei za **uaminifu** na thabiti.',
      ],
      items: [
        'Uchambuzi: **maoni**, **ushiriki** na **wenza**.',
        'Maudhui: chapisho la hivi karibuni na mdundo.',
        'Jamii: **maoni** yasiyojibiwa wiki hii.',
        '**Huduma** na **Ajenda**: yaliyohifadhiwa na yanayosubiri.',
        '**Hali ya Panfilo.ai**: **ukurasa uliothibitishwa** pekee.',
      ],
    },
    {
      heading: '**Huduma** na **ratiba**',
      quote: 'Kalenda safi ina thamani kuliko **huduma** kumi zenye kuchanganya.',
      paragraphs: [
        '**Huduma** ndiyo mwanachama anayohifadhi.',
        '**Ratiba** ni kalenda moja ya wiki inayoshirikiwa na **huduma** zako zote.',
        `Unaweza kuunda **huduma** tu ukiwa na angalau ${COMPANIONS_SERVICES} **wenza**.`,
        'Weka muda, bei, sarafu na uthibitisho wa kiotomatiki au wa mkono.',
      ],
      items: [
        'Andika nini cha kuleta na kisichojumuishwa.',
        'Sitisha **huduma** kuzuia **miadi** mpya bila kuifuta.',
        'Usifute **huduma** yenye **miadi** ijayo.',
        'Kagua **ratiba** mwanzoni mwa kila wiki.',
        'Linganisha saa na muda na siku yako halisi.',
      ],
    },
    {
      heading: '**Ushauri** mtandaoni (gumzo na video **uso kwa uso**)',
      quote: 'Chumba cha video ni kwa **miadi** iliyoidhinishwa; makubaliano yako ya kitaalamu yanabakia yako.',
      paragraphs: [
        'Unaweza kusaidia kwa ujumbe na, inaporuhusiwa, kwa video ndani ya **HIMMIH TRIP**.',
        'Chumba cha video ni kwa **miadi** ya video iliyoidhinishwa.',
        'Malipo yanakubaliwa kati yako na mwanachama.',
        'Endelea kuwa mtaalamu: usiombe nywila wala misimbo ya benki nje ya mtiririko salama.',
      ],
      items: [
        'Eleza kinachojumuishwa.',
        'Jiunge tu **miadi** ikisha idhinishwa.',
        'Usipoweza kuhudhuria, juulishe mapema.',
        'Malizia kwa hatua zijazo kwa maandishi.',
        'Usishiriki data za mteja bila haja na idhini.',
      ],
      alerts: [
        'Katika ushauri na gumzo, epuka tabia yoyote inayoleta **kutokuaminiana**. **Ripoti** zinadhuru akaunti; **unyanyasaji**, matumizi mabaya ya **huduma** na **vitisho** vinaweza kuleta **madhara ya jinai** — **HIMMIH** ina udhibiti wa kila kitu. Zingatia kusaidia vizuri na kupata **mapato** kwa kazi ya kuaminika.',
      ],
    },
    {
      heading: '**Ushiriki** na umuhimu wa **maoni**',
      quote: '**Maoni** yaliyojibiwa yanaalika swali linalofuata — na mara nyingi **miadi**.',
      paragraphs: [
        '**Ushiriki** ni likes, **maoni**, kushiriki na kutazama. Si shindano la kiburi.',
        'Kujibu kunaongeza ufikiaji: watu hurudi kwa anayezungumza.',
        'Katika **gumzo za jamii** za hadhira yako, shiriki kwa nguvu na mara kwa mara: saidia bila shinikizo, eleza wazi na onyesha kuwa unaaminika. Uwepo huo unaunda **usalama**, **wenza** zaidi na maombi ya **huduma** ya asili.',
        'Tanguliza **maoni** yasiyojibiwa wiki hii.',
        'Unaweza kualika kwenye **ushauri** sahihi bila shinikizo.',
      ],
      items: [
        'Weka muda wa kila siku kwa **maoni** na **gumzo za jamii** za hadhira yako.',
        'Usitumie **maoni** wala gumzo kwa matusi, spam wala data za wengine.',
        'Swali likiwa gumu, elekeza kwenye **huduma** sahihi.',
        'Shukuru **maoni** yenye manufaa.',
        'Pima ubora: mazungumzo yanayokuwa **miadi** yana thamani zaidi.',
      ],
      alerts: [
        'Hisia mbaya na kutokuaminiana vinaharibu kazi yako. Viepuke kadri uwezavyo: **ripoti** zinadhuru akaunti; **unyanyasaji**, matumizi mabaya ya **huduma** na **vitisho** vinaweza kuleta **dhima ya jinai** — **HIMMIH** ina udhibiti wa kila kitu. Fanya kazi, saidia na pata **mapato**: ndiyo muhimu.',
      ],
    },
    {
      heading: 'Kukua haraka kwa **makala zilizopendekezwa**',
      quote: 'Kila **Ndiyo** kwenye makala yako inafungua wasifu, post na Shorts kwa wenza na unaowaambatana wa aliyekupendekeza.',
      paragraphs: [
        'Kwenye makala zako, jukwaa linauliza juu na chini: **“Je, unapendekeza maudhui haya?”** kwa **Ndiyo** au **Hapana**.',
        'Kadri wasomaji wanasema **Ndiyo**, ndivyo **wenza** na **unaowaambatana** wa watu hao wanaona makala, post, Shorts na wasifu wako kwenye feed zao — ndivyo unavyopanda juu kwa watu wengi, kwa njia ya asili.',
        '**Tathmini** za wateja kwenye ukurasa wako **zinazuia** msukumo huo: hata ukiwa na **Ndiyo** nyingi, wastani dhaifu unapunguza ufikiaji. Tunza huduma na tathmini kama unavyotunza machapisho.',
        'Andika makala zenye manufaa na uaminifu; swali la pendekezo tayari lipo kwa msomaji. Usitengeneze njia za mkato wala kuomba kura nje ya sheria.',
      ],
      items: [
        'Chapisha makala wazi kuhusu unachosaidia kweli.',
        'Jibu maoni ya makala — mazungumzo huleta usomaji zaidi na **Ndiyo** zaidi.',
        'Dumisha **tathmini** thabiti za wateja: zinalinda au kupunguza mapendekezo.',
        'Unganisha makala na post, Shorts na **video za YouTube**: msukumo wa kijamii unasambaza maudhui yako yote.',
        'Soma mwongozo huu na angalia paneli baada ya kila makala yenye nguvu.',
      ],
    },
    {
      heading: 'Chapisha **video za YouTube** na kukua kwenye majukwaa mawili',
      quote: 'Kuunganisha kituo chako na feed ni **tofauti** ya **HIMMIH TRIP**: unaongeza **mitazamo** kwenye **YouTube** huku ukikua hapa. Hutaipata modeli hii mahali pengine pa kijamii.',
      paragraphs: [
        'Kwenye **HIMMIH TRIP** hupaki faili la video: unachapisha **kiungo** cha video ya **YouTube** ambayo tayari iko kwenye kituo chako. Wanachama wanaitazama kwenye feed; maudhui yanaendelea kupatikana kwenye **YouTube**. Hivyo unakua kwenye **majukwaa mawili** kwa juhudi moja ya ubunifu.',
        'Jinsi ya kuchapisha: fungua **Unda chapisho**. Kwenye kihariri, chagua aina ya **Video**. Bandika kiungo kutoka kitufe cha **Shiriki** kwenye **YouTube** na thibitisha muhtasari. Andika **kichwa** (lazima) na, ukitaka, maelezo. Jaza **hashtags** na **sentensi ya mwelekeo** — zote ni lazima, ili Paths ionyeshe video kwa anayetafuta mada hiyo. Chagua vikundi ikiwa inafaa, kisha gusa **Chapisha**. Baada ya kuchapishwa, chapisho la video **haliwezi kuhaririwa**.',
        'Maudhui yenye manufaa na yaliyotayarishwa vizuri huleta **mitazamo mingi ya YouTube kutoka HIMMIH TRIP**: kila uchezaji na kila mazungumzo kwenye feed hutuma umakini kwenye kituo chako. Tunza kichwa, uwazi na manufaa — **uaminifu** na **mapato** hupanda hapa na nje. **HIMMIH TRIP** ndiyo sehemu bora ya kukua kwa **ubunifu** wako.',
      ],
      items: [
        'Kwenye kihariri, chagua **Video** na bandika tu viungo halali vya **YouTube**; muhtasari unathibitisha kiungo ni sahihi.',
        'Jaza **kichwa**, **hashtags** na **sentensi ya mwelekeo** kabla ya **Chapisha** — bila hivyo jukwaa halikubali video.',
        'Patanisha kichwa na kile video kwenye kituo inachotoa kweli: **uaminifu** unavuka majukwaa yote mawili.',
        'Jibu **maoni** kwenye feed: mazungumzo kwenye **HIMMIH TRIP** yanawaimarisha wanaokufuata pia kwenye **YouTube**.',
        'Chukulia kila video kama maudhui thabiti: ubora thabiti huongeza **mitazamo** ya **YouTube** yanayotoka hapa.',
        'Changanya video na post, Shorts na makala; angalia paneli baada ya kila chapisho.',
      ],
    },
    {
      heading: 'Sheria ili usipigwe **marufuku** au **kuzuiliwa**',
      quote: 'Ahidi tu kile jukwaa na maadili yako yanayokuruhusu kutimiza.',
      paragraphs: [
        'Jukwaa linawalinda wanachama na wataalamu. Ukiukaji mkubwa unaweza kuzuia ukurasa au kupiga **marufuku** akaunti.',
        'Usiahidi visa, usijifanye mamlaka, usiombe malipo ya siri ndani ya gumzo.',
        'Dumisha ukurasa na maudhui ya kweli.',
        'Shughulikia data za wateja kwa uangalifu.',
      ],
      items: [
        'Usichapishe maudhui haramu, chuki, spam wala nyenzo za ngono zinazohusisha watoto.',
        'Usipite vizuizi, ripoti wala maamuzi ya usimamizi.',
        'Ukurasa ukizimwa, soma ujumbe wa timu na rekebisha.',
        'Andika makubaliano muhimu kwa uwazi.',
        'Ukiwa na shaka, chagua chaguo lenye uwazi zaidi.',
      ],
      alerts: [
        'Epuka daima **hisia mbaya** na **kutokuaminiana**: wanachama wanaweza **kuripoti** na kudhuru akaunti yako. Katika visa vibaya — **unyanyasaji**, matumizi mabaya ya **huduma**, **vitisho** — unaweza kutambulika kwa urahisi na **kujibu kijinai**. **HIMMIH** ina udhibiti wa kila kitu. Bora zaidi ni kufanya kazi, kusaidia na kupata **mapato** — ndiyo muhimu.',
      ],
    },
    {
      heading: 'Kuandaa mchakato wa mteja na **Panfilo.ai**',
      quote: 'Wewe unaongoza binadamu; **Panfilo.ai** inasaidia mwanachama kuandaa mchakato sambamba.',
      paragraphs: [
        'Kama mtaalamu unaongoza mteja; mwanachama anaweza kuandaa mchakato wake na **Panfilo.ai**.',
        '**Hali ya Panfilo.ai** inaruhusu **Panfilo.ai** kukuomba **mapendekezo**.',
        'Inahitaji **ukurasa uliothibitishwa**; wewe unaamua kama unapokea maombi.',
        'Jibu kwa pendekezo wazi: uwanja, muda na bei. Usiombe nywila wala malipo ndani ya gumzo la **Panfilo.ai**.',
      ],
      items: [
        'Fungua ukurasa wa **Panfilo.ai** kuona mwanachama anajua nini.',
        'Dumisha **mapendekezo** ya **uaminifu**.',
        'Malipo yanakubaliwa kama **miadi** nyingine.',
        'Wakiomba marekebisho, jibu kwa uwazi.',
        'Tumia **Hali ya Panfilo.ai** tu unapoweza kutimiza.',
      ],
    },
    {
      heading: '**HIMMIH Business**',
      quote: 'Mashirika, timu na Vipaji vinaishi kwenye Business — kwa kuingia kwake.',
      paragraphs: [
        '**HIMMIH Business** ni nafasi ya mashirika: mipango, timu, Vipaji, **Panfilo.ai** kwa biashara na duka.',
        'Ukiwakilisha shirika, unaweza kufungua Business kutoka hapa.',
        'Kuingia kunatumia ufikiaji maalum.',
        'Mipango na ruhusa huamua timu inaweza kufanya nini.',
      ],
      items: [
        'Tumia kitufe tu kama wewe ndiye mawasiliano sahihi.',
        'Usichanganye ukurasa wako wa mtaalamu na akaunti ya shirika.',
        'Soma sera za ndani kabla ya kuchapisha kazi.',
        '**Panfilo.ai** kwa biashara inatumia posho ya shirika.',
      ],
    },
    {
      heading: 'HIMMIH Ads',
      quote: 'Matangazo yanaongeza ufikiaji; sera zinaamua kinachoruhusiwa kutangazwa.',
      paragraphs: [
        '**HIMMIH Ads** ni kidhibiti matangazo kinachofuata sera za **HIMMIH TRIP**.',
        'Kuna sheria kali zaidi kwa mada nyeti.',
        'Ili kufikia watu zaidi, fungua Ads kwa kitufe hapa chini.',
        'Tangazo zuri linaimarisha maudhui ya **uaminifu**; halibadilishi **uaminifu** wala **maoni**.',
      ],
      items: [
        'Anza kwa lengo wazi.',
        'Linganisha creative na unachotoa kweli.',
        'Fuatilia matokeo na sitisha kisichosaidia.',
        'Usitumie matangazo kwa ahadi zilizokatazwa.',
      ],
    },
  ]),
};

export default guide;
