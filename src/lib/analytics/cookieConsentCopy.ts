/**
 * Words for the analytics consent banner and the Cookies settings switch.
 *
 * Kept here, not in the HIMMIH dictionaries, so Ads and Business can show the same
 * banner without importing the social locale chunks (shell isolation).
 */

export type CookieConsentCopy = {
  title: string;
  body: string;
  accept: string;
  reject: string;
  policy: string;
  settingsTitle: string;
  settingsDesc: string;
  on: string;
  off: string;
};

const en: CookieConsentCopy = {
  title: 'Analytics cookies',
  body: 'We use Google Analytics to count visits and see which pages are used. It loads only if you accept.',
  accept: 'Accept',
  reject: 'Reject',
  policy: 'Cookie Policy',
  settingsTitle: 'Analytics cookies',
  settingsDesc: 'Google Analytics counts visits after you accept. You can turn it off here at any time.',
  on: 'On',
  off: 'Off',
};

const COPY: Record<string, CookieConsentCopy> = {
  en,
  pt: {
    title: 'Cookies de análise',
    body: 'Usamos o Google Analytics para contar visitas e ver que páginas são usadas. Só carrega se aceitar.',
    accept: 'Aceitar',
    reject: 'Recusar',
    policy: 'Política de Cookies',
    settingsTitle: 'Cookies de análise',
    settingsDesc: 'O Google Analytics conta visitas depois de aceitar. Pode desligar aqui a qualquer momento.',
    on: 'Ligado',
    off: 'Desligado',
  },
  fr: {
    title: 'Cookies d’analyse',
    body: 'Nous utilisons Google Analytics pour compter les visites et voir quelles pages sont utilisées. Il ne se charge que si vous acceptez.',
    accept: 'Accepter',
    reject: 'Refuser',
    policy: 'Politique de cookies',
    settingsTitle: 'Cookies d’analyse',
    settingsDesc: 'Google Analytics compte les visites après votre accord. Vous pouvez le désactiver ici à tout moment.',
    on: 'Activé',
    off: 'Désactivé',
  },
  es: {
    title: 'Cookies de análisis',
    body: 'Usamos Google Analytics para contar visitas y ver qué páginas se usan. Solo se carga si acepta.',
    accept: 'Aceptar',
    reject: 'Rechazar',
    policy: 'Política de cookies',
    settingsTitle: 'Cookies de análisis',
    settingsDesc: 'Google Analytics cuenta las visitas después de aceptar. Puede desactivarlo aquí en cualquier momento.',
    on: 'Activado',
    off: 'Desactivado',
  },
  sw: {
    title: 'Vidakuzi vya takwimu',
    body: 'Tunatumia Google Analytics kuhesabu ziara na kuona kurasa zinazotumiwa. Hupakia tu ukikubali.',
    accept: 'Kubali',
    reject: 'Kataa',
    policy: 'Sera ya Vidakuzi',
    settingsTitle: 'Vidakuzi vya takwimu',
    settingsDesc: 'Google Analytics huhesabu ziara baada ya kukubali. Unaweza kuzima hapa wakati wowote.',
    on: 'Imewashwa',
    off: 'Imezimwa',
  },
  ln: {
    title: 'Ba cookies ya botangi',
    body: 'Tosalelaka Google Analytics mpo na kotanga botali mpe komona ba pages oyo basaleli. Ekoti kaka soki ondimi.',
    accept: 'Ndima',
    reject: 'Boyana',
    policy: 'Politiki ya cookies',
    settingsTitle: 'Ba cookies ya botangi',
    settingsDesc: 'Google Analytics etangaka botali nsima ya kondima. Okoki koboma yango awa ntango nyonso.',
    on: 'Efungwami',
    off: 'Ekangami',
  },
  ibinda: {
    title: 'Cookies ya kutanga',
    body: 'Tusadilaka Google Analytics mu kutanga mavimpi ye kutala ba pages zina basadilaka. Yina kota kaka kana ngeye kundima.',
    accept: 'Ndima',
    reject: 'Manga',
    policy: 'Política ya Cookies',
    settingsTitle: 'Cookies ya kutanga',
    settingsDesc: 'Google Analytics itangaka mavimpi na nima ya kundima. Lenda kuzima awa ntangu yonso.',
    on: 'Yaulaka',
    off: 'Yazimaka',
  },
  umb: {
    title: 'Ovikuki vyokutanga',
    body: 'Tulongisa Google Analytics okutanga okuenda ndeti loku tala ovisoko vina vi longisiwa. Ci tuala lika nge wa tambula.',
    accept: 'Tambula',
    reject: 'Likala',
    policy: 'Cookie Ocipango',
    settingsTitle: 'Ovikuki vyokutanga',
    settingsDesc: 'Google Analytics yi tanga okuenda ndeti noke yokutambula. Opondola oku yi pata apa eteke liosi.',
    on: 'Yapama',
    off: 'Yapata',
  },
  kg: {
    title: 'Ba cookies ya kutanga',
    body: 'Tusalaka Google Analytics sambu na kutanga bantu ke kwisa mpi kutala ba pages yina basalaka. Yau ke kota kaka kana nge me ndima.',
    accept: 'Ndima',
    reject: 'Manga',
    policy: 'Politiki ya cookies',
    settingsTitle: 'Ba cookies ya kutanga',
    settingsDesc: 'Google Analytics ke tangaka bantu nima ya kundima. Nge lenda kanga yo awa ntangu nyonso.',
    on: 'Ya funguka',
    off: 'Ya kanga',
  },
  ha: {
    title: 'Kukis na ƙidaya',
    body: 'Muna amfani da Google Analytics don ƙirga ziyara da ganin shafukan da ake amfani da su. Yana lodawa ne kawai idan ka yarda.',
    accept: 'Yarda',
    reject: 'Ƙi',
    policy: 'Manufar Kuki',
    settingsTitle: 'Kukis na ƙidaya',
    settingsDesc: 'Google Analytics na ƙirga ziyara bayan ka yarda. Za ka iya kashe shi a nan a kowane lokaci.',
    on: 'Kunna',
    off: 'Kashe',
  },
  zu: {
    title: 'Amakhukhi ezibalo',
    body: 'Sisebenzisa i-Google Analytics ukubala ukuvakashelwa nokubona amakhasi asetshenziswayo. Ilayisha kuphela uma uvuma.',
    accept: 'Vuma',
    reject: 'Yenqaba',
    policy: 'Inqubomgomo Yekhukhi',
    settingsTitle: 'Amakhukhi ezibalo',
    settingsDesc: 'I-Google Analytics ibala ukuvakashelwa ngemva kokuthi uvume. Ungayicisha lapha noma nini.',
    on: 'Ivuliwe',
    off: 'Ivaliwe',
  },
  am: {
    title: 'የትንታኔ ኩኪዎች',
    body: 'ጉብኝቶችን ለመቁጠር እና የትኞቹ ገጾች እንደሚጠቀሙ ለማየት ጉግል አናሊቲክስን እንጠቀማለን። ከተቀበሉ ብቻ ይጫናል።',
    accept: 'ተቀበል',
    reject: 'አትቀበል',
    policy: 'የኩኪ ፖሊሲ',
    settingsTitle: 'የትንታኔ ኩኪዎች',
    settingsDesc: 'ጉግል አናሊቲክስ ከተቀበሉ በኋላ ጉብኝቶችን ይቆጥራል። በማንኛውም ጊዜ እዚህ ማጥፋት ይችላሉ።',
    on: 'በርቷል',
    off: 'ጠፍቷል',
  },
  ar: {
    title: 'ملفات تعريف الارتباط للتحليل',
    body: 'نستخدم Google Analytics لعد الزيارات ومعرفة الصفحات المستخدمة. لا يُحمَّل إلا إذا وافقت.',
    accept: 'موافق',
    reject: 'رفض',
    policy: 'سياسة ملفات تعريف الارتباط',
    settingsTitle: 'ملفات تعريف الارتباط للتحليل',
    settingsDesc: 'يعد Google Analytics الزيارات بعد موافقتك. يمكنك إيقافه هنا في أي وقت.',
    on: 'مفعّل',
    off: 'متوقف',
  },
  fon: {
    title: 'Cookies analytics tɔn',
    body: 'Mí zán Google Analytics nú ɖò xwe mítɔn kpó xá wěxámɛ e è nɔ zán é. É nɔ́ wá kpowun nú a yí gbe.',
    accept: 'Yí gbe',
    reject: 'Gbɛ́',
    policy: 'Sɛ́n cookies tɔn',
    settingsTitle: 'Cookies analytics tɔn',
    settingsDesc: 'Google Analytics nɔ́ xa xwe mítɔn nú a yí gbe. A sixú sú i fí hwenu ɖebǔ.',
    on: 'É ɖò',
    off: 'É sú',
  },
  om: {
    title: 'Kuukii xiinxalaa',
    body: 'Daawwannaa lakkaaʼuuf fi fuulota fayyadaman arguuf Google Analytics fayyadamna. Yoo eeyyamte qofa feʼama.',
    accept: 'Eeyyami',
    reject: 'Did',
    policy: 'Imaammata Kuukii',
    settingsTitle: 'Kuukii xiinxalaa',
    settingsDesc: 'Google Analytics erga eeyyamtee booda daawwannaa lakkaaʼa. Yeroo barbaaddetti asitti dhaamsuu dandeessa.',
    on: 'Banaa',
    off: 'Cufaa',
  },
  so: {
    title: 'Kukiyada falanqaynta',
    body: 'Waxaan isticmaalnaa Google Analytics si aan u tirino booqashooyinka oo aan u aragno bogagga la isticmaalo. Waxay soo dhacdaa oo kaliya haddii aad ogolaato.',
    accept: 'Ogolow',
    reject: 'Diid',
    policy: 'Siyaasadda Kukiga',
    settingsTitle: 'Kukiyada falanqaynta',
    settingsDesc: 'Google Analytics wuxuu tiriyaa booqashooyinka ka dib markaad ogolaato. Halkan waad ka demi kartaa wakhti kasta.',
    on: 'Shidan',
    off: 'Damsan',
  },
  wo: {
    title: 'Cookies yu analyse',
    body: 'Danuy jëfandikoo Google Analytics ngir lim ay nemmeeku ak gis xët yi ñuy jëfandikoo. Dafay yeb ku nga nangu rekk.',
    accept: 'Nangu',
    reject: 'Bañ',
    policy: 'Politigu cookies',
    settingsTitle: 'Cookies yu analyse',
    settingsDesc: 'Google Analytics dafay lim ay nemmeeku ginnaaw ngay nangu. Mën nga ko fay fii saa su nekk.',
    on: 'Tàkk',
    off: 'Fey',
  },
  ff: {
    title: 'Cookies ƴeewndo',
    body: 'Min kuutoroo Google Analytics ngam limde naatgol e yiygol hellooje kuutorteeɗe. Ɗum loowoto tan so a jaɓii.',
    accept: 'Jaɓ',
    reject: 'Sal',
    policy: 'Laawol cookies',
    settingsTitle: 'Cookies ƴeewndo',
    settingsDesc: 'Google Analytics limata naatgol caggal nde a jaɓi. A waawi ɗaannude ɗum ɗoo waktu kala.',
    on: 'Huɓɓii',
    off: 'Ɗaanaama',
  },
  zgh: {
    title: 'ⵉⴽⵓⴽⵉⵢⵏ ⵏ ⵓⵙⵍⴹⵏ',
    body: 'Nseqdac Google Analytics iwakkn ad nḥseb tirza d ad nẓer tiferrawin yettwasqedcen. Ur ittali ara alamma tqebleḍ.',
    accept: 'Qbel',
    reject: 'Agi',
    policy: 'Tasertit n ikukiyen',
    settingsTitle: 'ⵉⴽⵓⴽⵉⵢⵏ ⵏ ⵓⵙⵍⴹⵏ',
    settingsDesc: 'Google Analytics iḥseb tirza deffir n uqbal-ik. Tzemreḍ ad t-sensed dagi melmi tebɣiḍ.',
    on: 'Irmed',
    off: 'Iqqen',
  },
};

/** Copy for a UI language id; unknown ids fall back to English. */
export function cookieConsentCopy(language: string | null | undefined): CookieConsentCopy {
  if (language && COPY[language]) return COPY[language];
  return en;
}

/** Language stored by HIMMIH, Ads and Business (`language` in localStorage). */
export function storedUiLanguage(): string {
  try {
    return window.localStorage.getItem('language') || 'en';
  } catch {
    return 'en';
  }
}
