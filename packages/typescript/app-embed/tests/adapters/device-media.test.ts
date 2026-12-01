import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { DeviceMedia } from '../../src/adapters/device-media';
type AnyFn = (...args: any[]) => any;
const mockRequest = jest.fn<AnyFn>();
const mockCreate = jest.fn<AnyFn>();
const mockShare = jest.fn<AnyFn>();
const mockAvailable = jest.fn<AnyFn>();

jest.mock('expo-media-library', () => ({
  requestPermissionsAsync: (...a: unknown[]) => mockRequest(...a),
  Asset: { create: (...a: unknown[]) => mockCreate(...a) },
}));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: () => mockAvailable(),
  shareAsync: (...a: unknown[]) => mockShare(...a),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('DeviceMedia', () => {
  it('saves after an add-only permission grant', async () => {
    mockRequest.mockResolvedValue({ granted: true });
    await new DeviceMedia().saveToLibrary('file:///a.jpg', 'image/jpeg');
    expect(mockRequest).toHaveBeenCalledWith(true);
    expect(mockCreate).toHaveBeenCalledWith('file:///a.jpg');
  });

  it('throws a clear error when permission is denied', async () => {
    mockRequest.mockResolvedValue({ granted: false });
    await expect(new DeviceMedia().saveToLibrary('file:///a.jpg', 'image/jpeg')).rejects.toThrow(/denied/);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('shares with the mime type', async () => {
    mockAvailable.mockResolvedValue(true);
    await new DeviceMedia().share('file:///a.pdf', 'application/pdf');
    expect(mockShare).toHaveBeenCalledWith('file:///a.pdf', { mimeType: 'application/pdf' });
  });

  it('throws when sharing is unavailable', async () => {
    mockAvailable.mockResolvedValue(false);
    await expect(new DeviceMedia().share('f', 'm')).rejects.toThrow(/not available/);
  });
});
