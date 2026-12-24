// Публични настройки на сайта. Данните за изпращане на поща се задават само в .env.
globalThis.STUDIO = {
  // Само публични данни. Административните имейли остават в .env.
  provider: {
    name: '', registeredAddress: '', email: '', registration: '', vat: '', supervision: '',
    // Опиши реалните срокове, доставчици и евентуални трансфери извън ЕИП.
    correspondence: '', services: '', transfers: '', privacyContact: ''
  },
  // Имена на снимки с проверени права за публикуване, например ['01.jpg'].
  publishedPhotos: [],
  calEvent: 'https://cal.com/akortsalov/45min',
  aboutPhotos: ['assets/photos/angel-portrait.jpg'],
  address: '',
  phone: '',
  price: 10, // евро за едно подстригване
  minutes: 60,
  daysAhead: 60,
  // Първият ден е понеделник. Двойките са начален и краен час, null е почивен ден.
  hours: [[10, 19], [10, 19], [10, 19], [10, 19], [10, 19], [10, 16], null],
  closedDates: [], // например ['2027-01-01']
  blockedSlots: [], // например ['2027-01-04 11:00']
  photos: [
    { src: 'assets/photos/01.jpg', title: 'Рисунка с машинка', alt: 'Преливка с геометрични линии и звезда', position: '73%', coverZoom: 1.12, focus: '92%' },
    { src: 'assets/photos/07.jpg', title: 'Преливка около ухото', alt: 'Къса прическа с плавен преход около ухото', position: '53%', zoom: 1.2, focus: '90%' },
    { src: 'assets/photos/05.jpg', title: 'Прав бретон', alt: 'Прав бретон с обем и ниска преливка', position: '39%', coverZoom: 1.1, focus: '3%' },
    { src: 'assets/photos/08.jpg', title: 'Къса преливка', alt: 'Късо подстригване с изчистен контур', position: '59%', zoom: 1.06 },
    { src: 'assets/photos/02.jpg', title: 'Къс бретон', alt: 'Къс бретон и плавно преливащи страни', position: '32%', zoom: 1.16 },
    { src: 'assets/photos/06.jpg', title: 'Контур и линии', alt: 'Къса коса с преплетени линии и звезди', position: '82%' },
    { src: 'assets/photos/04.jpg', title: 'Преливка на тила', alt: 'Преливка на тила, поглед отзад', position: '48%', coverZoom: 1.21, focus: '1%' },
    { src: 'assets/photos/03.jpg', title: 'Удължен тил', alt: 'Плавен преход с по-дълга коса на тила', position: '44%', coverZoom: 1.1, focus: '97%' }
  ]
};
