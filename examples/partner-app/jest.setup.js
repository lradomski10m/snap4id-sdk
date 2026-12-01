/* The component package's entry exports its WebView flows; react-native-webview has no native module under Jest. */
jest.mock('react-native-webview', () => {
  const { View } = jest.requireActual('react-native');
  return { WebView: View };
});
