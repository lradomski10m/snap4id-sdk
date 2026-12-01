// The site's navigation, in reading order: understand → decide → integrate → pay → polish → test → launch → look up.
// Every guide page is listed here explicitly (a page missing from it fails tests/site.test.mjs).
export const sidebar = (openAPISidebarGroups) => [
  {
    label: 'Overview',
    translations: { pl: 'Przegląd' },
    items: [
      { label: 'What is Snap4ID embedding?', translations: { pl: 'Czym jest osadzanie Snap4ID?' }, slug: 'index' },
      'try-it',
      'overview/glossary',
    ],
  },
  { label: 'Choose your setup', translations: { pl: 'Wybór konfiguracji' }, slug: 'choose-your-setup' },
  {
    label: 'How it works',
    translations: { pl: 'Jak to działa' },
    items: [
      'how-it-works/flow',
      'how-it-works/payments-and-trust',
      'how-it-works/receiving-files',
      'how-it-works/delivery-and-recovery',
      'how-it-works/privacy-and-consent',
    ],
  },
  {
    label: 'Integrate',
    translations: { pl: 'Integracja' },
    items: [
      {
        label: 'React Native component',
        translations: { pl: 'Komponent React Native' },
        items: ['integrate/react-native', 'integrate/react-native/own-store', 'integrate/react-native/details'],
      },
      {
        label: 'Any native app',
        translations: { pl: 'Dowolna aplikacja natywna' },
        items: ['integrate/native-app', 'integrate/native-app/ios', 'integrate/native-app/android'],
      },
    ],
  },
  {
    label: 'Set up payments',
    translations: { pl: 'Konfiguracja płatności' },
    items: [
      'set-up-payments/snap4id-checks',
      'set-up-payments/our-verifier-server',
      'set-up-payments/your-backend',
      'set-up-payments/webhooks',
    ],
  },
  {
    label: 'Customize',
    translations: { pl: 'Dostosowanie' },
    items: ['customize/theme', 'customize/texts', 'customize/done-screen'],
  },
  {
    label: 'Test',
    translations: { pl: 'Testy' },
    items: ['test/fake-store', 'test/app-store', 'test/google-play', 'test/your-backend'],
  },
  {
    label: 'Go live',
    translations: { pl: 'Uruchomienie' },
    items: ['go-live/onboarding', 'go-live/checklist', 'go-live/responsibilities'],
  },
  {
    label: 'Reference',
    translations: { pl: 'Dokumentacja techniczna' },
    items: [
      'reference/component-api',
      'reference/bridge-protocol',
      'reference/bridge-protocol/messages',
      ...openAPISidebarGroups,
      'reference/purchase-verifier',
      'reference/errors',
      'reference/agent-context',
    ],
  },
  {
    label: 'Troubleshooting & FAQ',
    translations: { pl: 'Rozwiązywanie problemów i FAQ' },
    items: ['help/troubleshooting', 'help/faq'],
  },
];
