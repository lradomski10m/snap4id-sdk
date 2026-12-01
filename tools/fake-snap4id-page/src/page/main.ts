import { waitForHost } from '@snap4id-sdk/embed-protocol/page';
import { startPage } from './controller';

// The host may inject its shim a moment after this script starts (react-native-webview on Android without
// document-start injection): wait for it (bounded) before `startPage` reads it once and decides "no host".
void waitForHost(window).then(() =>
  startPage({
    window,
    document,
    fetch: window.fetch.bind(window),
    pathname: window.location.pathname,
    search: window.location.search,
  }),
);
