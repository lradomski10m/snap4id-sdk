/** The script's own few texts, in Polish when the page says `<html lang="pl…">`, English otherwise. */
const en = {
  button: 'Take ID photo',
  title: 'ID photo',
  close: 'Close',
  retry: 'Try again',
  load_timeout: 'The photo tool didn’t load. Check your internet connection and try again.',
  unlock_not_configured: 'This site isn’t ready to take photo orders yet. Please contact the people who run it.',
  unsupported_protocol: 'This site needs an update before it can take photos. Please contact the people who run it.',
  browser_unsupported: 'Your browser is too old for this. Update it or use a different one.',
};

const pl: typeof en = {
  button: 'Zrób zdjęcie do dokumentu',
  title: 'Zdjęcie do dokumentu',
  close: 'Zamknij',
  retry: 'Spróbuj ponownie',
  load_timeout: 'Nie udało się wczytać narzędzia do zdjęć. Sprawdź połączenie z internetem i spróbuj ponownie.',
  unlock_not_configured:
    'Na tej stronie nie można jeszcze zamawiać zdjęć. Skontaktuj się z administratorem tej strony.',
  unsupported_protocol:
    'Ta strona wymaga aktualizacji, żeby można było zrobić zdjęcie. Skontaktuj się z jej administratorem.',
  browser_unsupported: 'Twoja przeglądarka jest zbyt stara. Zaktualizuj ją albo użyj innej.',
};

export const textsFor = (lang: string): typeof en => (/^pl([-_]|$)/i.test(lang) ? pl : en);
export const texts = (document: Document): typeof en => textsFor(document.documentElement.lang);
