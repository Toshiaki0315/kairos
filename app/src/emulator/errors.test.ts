import { describe, expect, it } from 'vitest';
import { ServiceConnectionLostError } from '../ros/types';
import { errorMessage } from './errors';

describe('errorMessage', () => {
  it('gives the message of an error, and anything else as text', () => {
    expect(errorMessage(new Error('no room'))).toBe('no room');
    expect(errorMessage('no room')).toBe('no room');
  });

  it('says in Japanese that the connection ended before a service answered', () => {
    expect(errorMessage(new ServiceConnectionLostError('/world/reset'))).toBe(
      '接続が切れました。/world/reset の結果は受け取れません。',
    );
  });
});
