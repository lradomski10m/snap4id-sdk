import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { AppInfo } from '../core';

/** The device platform and the host app's version (from `expo-constants`; `0.0.0` when the app config has none). */
export function createAppInfo(): AppInfo {
  return {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    appVersion: Constants.expoConfig?.version ?? '0.0.0',
  };
}
