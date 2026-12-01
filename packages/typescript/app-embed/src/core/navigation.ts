/** What Android back does on the Snap4ID screen: step back inside the page while it can, else close. */
export const BackAction = { forward: 'forward', close: 'close' } as const;
export type BackAction = (typeof BackAction)[keyof typeof BackAction];

export function backAction(pageCanGoBack: boolean): BackAction {
  return pageCanGoBack ? BackAction.forward : BackAction.close;
}
