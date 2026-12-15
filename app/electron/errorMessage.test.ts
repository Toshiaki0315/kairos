import { describe, expect, it } from 'vitest';
import { errorMessage } from './errorMessage';

describe('errorMessage', () => {
  it('gives the message of an Error', () => {
    expect(errorMessage(new Error('docker: not found'))).toBe('docker: not found');
  });

  it('gives what is not an Error as text', () => {
    expect(errorMessage('timed out')).toBe('timed out');
    expect(errorMessage(137)).toBe('137');
    expect(errorMessage(undefined)).toBe('undefined');
  });
});
