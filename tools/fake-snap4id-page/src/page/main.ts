import { detectHost, waitForHost } from '@snap4id-sdk/embed-protocol/page';
import { startPage } from './controller';
import { startWebPage } from './web-controller';

const options = {
  window,
  document,
  fetch: window.fetch.bind(window),
  pathname: window.location.pathname,
  search: window.location.search,
};

// In an iframe without a host's shim the page is on a website. Otherwise the host may inject its shim a moment after
// this script starts (react-native-webview on Android without document-start injection): wait for it (bounded) before
// `startPage` reads it once and decides "no host".
if (detectHost(window) === 'web') startWebPage(options);
else void waitForHost(window).then(() => startPage(options));
