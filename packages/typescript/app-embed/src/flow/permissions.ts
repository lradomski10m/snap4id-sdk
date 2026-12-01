/**
 * Camera, photo and file-chooser handling of the Snap4ID WebView. The page captures with `getUserMedia` or a
 * file input; both need the OS permission the config plugin declares and these WebView settings:
 *
 * - iOS: inline media playback (the camera preview), media capture granted to the page's own origin without a second
 *   in-page prompt (the OS camera prompt still shows, with `NSCameraUsageDescription`); the file input opens the
 *   system photo picker / camera (`NSPhotoLibraryUsageDescription`).
 * - Android: react-native-webview answers the page's camera request with the runtime `CAMERA` permission
 *   (`android.permission.CAMERA` from the config plugin) and opens the system file chooser for `<input type=file>`;
 *   access to the device's files from the page itself stays off.
 *
 * Exposed as one constant so `<Snap4IdFlow>` and `<Snap4IdResume>` cannot drift apart.
 */
export const WEBVIEW_MEDIA_PROPS = {
  allowsInlineMediaPlayback: true,
  mediaPlaybackRequiresUserAction: false,
  /** Granted for the page's own host only; any other host prompts (and cannot load anyway: origin policy). */
  mediaCapturePermissionGrantType: 'grantIfSameHostElsePrompt',
  allowsFullscreenVideo: false,
  /** The file chooser works without these; the page never reads `file://` URLs. */
  allowFileAccess: false,
  allowFileAccessFromFileURLs: false,
  allowUniversalAccessFromFileURLs: false,
} as const;
