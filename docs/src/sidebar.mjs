// The site's navigation, in reading order: what it is and how it works (both forms) → mobile app → website → what both
// share → look up. A mobile app reader never has to open the website part, and the other way round.
// Every guide page is listed here explicitly (a page missing from it fails tests/site.test.mjs).
export const sidebar = (openAPISidebarGroups) => [
  {
    label: 'Overview',
    translations: { pl: 'Przegląd' },
    items: ['index', 'overview/app-or-website', 'try-it', 'overview/glossary'],
  },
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
    label: 'Mobile app',
    translations: { pl: 'Aplikacja mobilna' },
    items: [
      'choose-your-setup',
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
      {
        label: 'Store purchases',
        translations: { pl: 'Zakupy w sklepie' },
        items: [
          'set-up-payments/store-purchases',
          'set-up-payments/snap4id-checks',
          'set-up-payments/our-verifier-server',
          'set-up-payments/your-backend',
        ],
      },
      {
        label: 'Testing',
        translations: { pl: 'Testy' },
        items: ['test/fake-store', 'test/app-store', 'test/google-play', 'test/your-backend'],
      },
      'go-live/checklist',
    ],
  },
  {
    label: 'Website',
    translations: { pl: 'Serwis internetowy' },
    items: [
      'integrate/web',
      'integrate/web/ways-to-show',
      'integrate/web/payments',
      'integrate/web/your-backend',
      'integrate/web/security',
      'integrate/web/launch',
    ],
  },
  {
    label: 'For both',
    translations: { pl: 'Dla obu' },
    items: [
      'go-live/onboarding',
      {
        label: 'Look and texts',
        translations: { pl: 'Wygląd i teksty' },
        items: ['customize/theme', 'customize/texts', 'customize/done-screen'],
      },
      {
        label: 'Your backend',
        translations: { pl: 'Państwa backend' },
        items: ['backend', 'set-up-payments/webhooks'],
      },
      'go-live/responsibilities',
    ],
  },
  {
    label: 'Reference',
    translations: { pl: 'Dokumentacja techniczna' },
    items: [
      'reference/component-api',
      'reference/bridge-protocol',
      'reference/bridge-protocol/messages',
      'reference/purchase-verifier',
      'integrate/web/reference',
      ...openAPISidebarGroups,
      'reference/errors',
      'reference/agent-context',
    ],
  },
  {
    label: 'Help',
    translations: { pl: 'Pomoc' },
    items: ['help/troubleshooting', 'help/faq'],
  },
];
