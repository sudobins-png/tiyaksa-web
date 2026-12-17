export const siteConfig = {
  name: 'ТиЯКСа.Ремонт',
  phone: '+7 (981) 891-66-02',
  phoneHref: 'tel:+79818916602',
  consultantPhone: '+7 (911) 783-33-15',
  consultantPhoneHref: 'tel:+79117833315',
  consultantLabel: 'Консультант по ремонту',
  email: 'remont@tiyaksa.ru',
  website: 'tiyaksa.ru',
  address: 'Санкт-Петербург, Малый просп. Васильевского острова, 22',
  addressNote: 'Бизнес-центр «Соверен», 5 этаж',
  workingHours: 'Пн–Пт: 10:00 – 20:00',
  copyright: 'ТиЯКСа.Ремонт © 2006–2026',
  copyrightNote: 'Все материалы сайта (включая дизайн) являются объектами авторского права. Представленная на сайте информация не является публичной офертой.',
  privacyText: 'Политика конфиденциальности',
} as const;

export const navItems = [
  { label: 'Работы',       href: '/#portfolio' },
  { label: 'Этапы',        href: '/#steps'     },
  { label: 'Цены',         href: '/price'      },
  { label: 'Вопросы',      href: '/#faq'       },
] as const;

// Footer "silo" link groups to the commercial SEO landing pages — every page
// they lead to needs to be reachable from site-wide navigation, not just
// from ads, so search engines don't treat them as orphaned/doorway pages.
export const footerLinkGroups = [
  // The site-wide footer keeps only the core page groups (~15 links). Service
  // pages (electrics, plumbing and the rest of wave 3) are linked from the
  // «Смотрите также» blocks — data/relatedPages.ts — and the menu, not here:
  // footer links are the weakest kind, and a 40-link footer reads as spam.
  {
    title: 'Ремонт',
    links: [
      // Not «Ремонт под ключ»: that query belongs to the homepage, and a
      // site-wide anchor pointing it at /price made the two compete.
      { label: 'Цены на ремонт',       href: '/price' },
      { label: 'Ремонт в новостройке', href: '/remont-novostroyki-spb' },
      { label: 'Ремонт вторички',      href: '/remont-vtorichki-spb' },
      { label: 'Удалённый ремонт',     href: '/udalenny-remont-kvartir-spb' },
    ],
  },
  {
    title: 'По типу ремонта',
    links: [
      { label: 'Косметический', href: '/remont-kosmeticheskiy-spb' },
      { label: 'Капитальный',   href: '/remont-kapitalnyy-spb' },
      { label: 'Дизайнерский',  href: '/remont-dizainerskiy-spb' },
    ],
  },
  {
    title: 'По комнатам',
    links: [
      { label: 'Студия',          href: '/remont-kvartiry-studii-spb' },
      { label: 'Однокомнатная',   href: '/remont-odnokomnatnoy-kvartiry-spb' },
      { label: 'Двухкомнатная',   href: '/remont-dvukhkomnatnoy-kvartiry-spb' },
      { label: 'Трёхкомнатная',   href: '/remont-trekhkomnatnoy-kvartiry-spb' },
    ],
  },
  {
    title: 'Помещения',
    links: [
      { label: 'Ванная комната', href: '/remont-vannoy-spb' },
      { label: 'Кухня',          href: '/remont-kukhni-spb' },
      { label: 'Комната',        href: '/remont-komnaty-spb' },
      { label: 'Офис',           href: '/remont-ofisa-spb' },
    ],
  },
] as const;

export const heroContent = {
  // Rendered as the page's <h1> (uppercased by CSS) — the search query the
  // homepage targets; `heading` below is the visual slogan, shown as a <p>.
  eyebrow:      'Ремонт квартир под ключ в Санкт-Петербурге',
  heading:      'Нормальный ремонт с первого раза',
  bullets: [
    'Страховка ремонта за наш счёт',
    'Смета прозрачная, фиксируется в договоре — цена не изменится',
    'Не больше 3–4 объектов на управляющего — ваша проблема решается сразу, а не в порядке очереди',
  ],
  ctaPrimary:   'Рассчитать стоимость',
  ctaSecondary: 'Бесплатный замер',
  heroImage:    '/hero-pic.jpg',
};

export const stats = [
  { value: '20 лет',   label: 'опыт нашей команды в области ремонта квартир'        },
  { value: '3 года',   label: 'гарантия на выполненную работу по договору'           },
  { value: '3 млн ₽', label: 'страхуем ваш ремонт за наш счет'                     },
  { value: '1 раз',    label: 'ежегодная бесплатная диагностика объекта по желанию' },
] as const;

export const portfolioItems = [
  {
    name: 'Дизайнерский ремонт в 3-к. кв', area: '124 м²', term: '190 дней', pricePerSqm: '20 800 ₽/м²',
    images: ['/pk-10.jpeg', '/pk-11.jpeg', '/pk-12.jpeg', '/pk-13.jpg', '/pk-14.jpg', '/pk-15.jpg'],
  },
  {
    // Объект №168 — те же фото, что и в CaseSection.tsx (public/case/*.jpg).
    name: 'Дизайнерский ремонт в 3-к. кв', area: '96 м²', term: '124 дня', pricePerSqm: '27 590 ₽/м²',
    images: ['/case/1.jpg', '/case/3.jpg', '/case/6.jpg', '/case/9.jpg', '/case/11.jpg', '/case/14.jpg', '/case/17.jpg'],
  },
  {
    name: 'Ремонт кухни',             area: '25 м²',  term: '52 дня',  pricePerSqm: '14 600 ₽/м²',
    images: ['/pk-2.jpg', '/pk-3.jpg', '/pk-1.jpg'],
  },
  {
    name: 'Офисные помещения',        area: '320 м²', term: '45 дней', pricePerSqm: '12 500 ₽/м²',
    images: ['/pk-5.jpg', '/pk-6.jpg', '/pk-7.jpg', '/pk-8.jpg', '/pk-9.jpg'],
  },
];

export type PortfolioItem = (typeof portfolioItems)[number];

export const steps = [
  {
    num: '01',
    title: 'Звонок и консультация',
    desc: 'Обсудим задачу, тип квартиры, бюджет и пожелания. Без обязательств.',
    highlight: false, tag: '',
  },
  {
    num: '02',
    title: 'Выезд на замер — бесплатно',
    desc: 'Специалист приедет в удобное время, зафиксирует объём работ и состояние квартиры.',
    highlight: false, tag: '',
  },
  {
    num: '03',
    title: 'Смета и договор',
    desc: 'Прозрачная смета по каждому помещению и виду работ. Цена фиксируется в договоре и не меняется. Подписание в нашем офисе на Васильевском острове.',
    highlight: false, tag: '',
  },
  {
    num: '04',
    title: 'Старт работ',
    desc: 'Специализированные бригады по профилям — не универсальные мастера на всё.',
    highlight: false, tag: '',
  },
  {
    num: '05',
    title: 'Еженедельный видеоотчёт с объекта',
    desc: 'Полная съёмка объекта каждую неделю. Скрытые работы фиксируются фото до закрытия. Видите ход работ без поездок на стройку.',
    highlight: true,
    tag: 'удаленный контроль',
  },
  {
    num: '06',
    title: 'Сдача и онлайн-приёмка',
    desc: 'Акт выполненных работ. Финальная приёмка — очно или онлайн.',
    highlight: false, tag: '',
  },
] as const;

export const whyUsFeatures = [
  {
    title: 'Нет конвейера',
    text:  'У каждого управляющего не больше 3–4 объектов одновременно. Ваша проблема решается в день обращения, а не когда дойдёт очередь.',
    icon:  'person',
  },
  {
    title: 'Фиксированная смета',
    text:  'Прописываем все циклы и объёмы работ до старта. Цена в договоре = цена на финише. Доплата возможна только по подписанному доп. соглашению.',
    icon:  'document',
  },
  {
    title: 'Видеоотчёт каждую неделю',
    text:  'Полная съёмка объекта. Скрытые работы фиксируются фото до закрытия. У вас всегда есть доказательства на весь гарантийный срок.',
    icon:  'video',
  },
  {
    title: 'Удалённый ремонт',
    text:  'Электронный договор с ЭЦП, онлайн-приёмка каждого этапа, чат с управляющим 24/7. Делаем ремонт в СПб для клиентов из любого города.',
    icon:  'remote',
  },
  {
    title: 'УК в Санкт-Петербурге',
    text:  'Юридически ответственное лицо. Договор, акты, счета — всё официально. Не перепродаём заказы субподрядчикам.',
    icon:  'checklist',
  },
  {
    title: 'Репутация, которую советуют',
    text:  '70% клиентов приходят по рекомендации знакомых — работаем так, чтобы нас советовали.',
    icon:  'recommend',
  },
] as const;

export const whyUsNotItems = [
  'НЕ даем невыполнимых обещаний',
  'НЕ занижаем смету, чтобы ускорить подписание договора',
  'НЕ перепродаём заказы менее квалифицированным бригадам',
  'НЕ меняем цену в процессе без вашего согласия',
] as const;

type Review = { name: string; date: string; photo?: string; text: string };

export const reviews: Review[] = [
  {
    name: 'Александр',
    date: '',
    photo: '/alexander.jpg',
    text: 'Работаю по графику, который вообще не оставляет времени на стройку, поэтому искал компанию, которая возьмет ремонт полностью на себя. В Тияксе понравилось сразу: подключили камеры на объекте, и я мог в любой момент открыть трансляцию и посмотреть, что происходит, даже если был в командировке. Прораб выходил на связь каждый день, присылал план работ на неделю. Из минусов: на этапе поставки один комплект дверей пришел со сколом на полотне, ждали замену около четырех дней. Но переделали за счет компании, без лишних разговоров. По итогу ремонт сдали в срок, все стыки и углы ровные, никаких претензий.',
  },
  {
    name: 'Игорь',
    date: '',
    photo: '/igor.jpg',
    text: 'Заказывал у Тияксы дизайн проект и ремонт под ключ, сразу предупредил, что вникать в детали не буду и не хочу. Дизайнеры собрали концепцию из нескольких референсов, которые я скинул, прораб вел объект по проекту без самодеятельности: каждое отклонение сразу согласовывали со мной в переписке. Приезжал на объект всего пару раз, в остальном хватало фото и коротких видео с этапов приемки. Сроки не поехали ни разу, отделка аккуратная, стиль ровно тот, что закладывали в проекте. Для тех, кто ценит свое время, это то, что нужно.',
  },
  {
    name: 'Наталья',
    date: '',
    photo: '/natalia.jpg',
    text: 'Ремонт делали маме (купила студию в СПб), сами мы живем в Самаре. Для нас было главным условием, чтобы все контролировалось без нашего постоянного участия. В Тияксе как раз это входит в сервис: установили онлайн камеры, доступ к которым был у меня круглосуточно, плюс прораб раз в два три дня присылал фотоотчет по каждому помещению. Смету и договор согласовали удаленно, дальше просто следили за прогрессом со стороны. Мама очень довольна результатом, а мне не пришлось брать отпуск и лететь контролировать работы.',
  },
];

export const managerInfo = {
  name:            'Лев',
  title:           'Личный управляющий проектом',
  badge:           'Ваш контакт от замера до ключей',
  text:            'Веду объект от первого звонка до ключей. Принимаю замер, согласовываю смету, контролирую бригаду, снимаю видеоотчёт и принимаю скрытые работы по акту. Со мной можно связаться напрямую — не через диспетчера.',
  photoPlaceholder: 'Фото управляющего',
} as const;

export const remoteContent = {
  eyebrow:  'Удаленный ремонт в Санкт-Петербурге',
  heading:  'Купили квартиру в Петербурге, но живете в другом городе?',
  subtext:  'Сделаем ремонт без вашего присутствия — с круглосуточным онлайн-наблюдением за объектом.',
  // Leads to /udalenny-remont-kvartir-spb (was an #cta anchor).
  cta:      'Как проходит удалённый ремонт',
  features: [
    { title: 'Видеоотчёт каждую неделю',  text: 'С объекта — прямо к вам. Видите всё без выездов.',    icon: 'video'     },
    { title: 'Онлайн-приёмка этапов',     text: 'Каждый этап принимаете дистанционно.',                icon: 'checklist' },
    { title: 'Чат с управляющим 24/7',    text: 'Ответ на любой вопрос — в переписке.',                icon: 'chat'      },
  ],
} as const;

