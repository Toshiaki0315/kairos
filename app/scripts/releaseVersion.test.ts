import { describe, expect, it } from 'vitest';
import { releaseVersion } from './release-version.mjs';

describe('releaseVersion', () => {
  it('accepts a tag that matches the app version', () => {
    expect(releaseVersion('v0.2.0', '0.2.0')).toEqual({ version: '0.2.0', prerelease: false });
  });

  it('marks a version with a pre-release part as a pre-release', () => {
    expect(releaseVersion('v0.3.0-rc.1', '0.3.0-rc.1')).toEqual({ version: '0.3.0-rc.1', prerelease: true });
  });

  it('rejects a tag that differs from the app version', () => {
    expect(() => releaseVersion('v0.3.0', '0.2.0')).toThrow(
      'Tag v0.3.0 does not match app/package.json version 0.2.0',
    );
  });

  it('rejects a tag that is not v followed by a version', () => {
    expect(() => releaseVersion('0.2.0', '0.2.0')).toThrow('Tag 0.2.0 is not v<major>.<minor>.<patch>');
    expect(() => releaseVersion('v0.2', '0.2')).toThrow('is not v<major>.<minor>.<patch>');
  });
});
