import { expect, it, vi } from 'vitest';
import { fromBase64, toBase64 } from './base64';

it('round trips a view over a large binary file, with whitespace and omitted padding', () => {
  const source = Uint8Array.from({ length: 170_003 }, (_, index) => index % 256);
  const view = source.subarray(7, 170_000);
  const text = toBase64(view);
  expect(text).toBe(Buffer.from(view).toString('base64'));
  expect(fromBase64(' \n' + text.replace(/=+$/, '') + '\t')).toStrictEqual(view);
  expect(() => fromBase64('%%%')).toThrow(expect.objectContaining({ name: 'InvalidCharacterError' }));
});

it('uses the available byte conversions and keeps atob validation on a refused string', () => {
  const bytes = Uint8Array.of(0, 255);
  const encode = vi.fn(function (this: Uint8Array) {
    expect(this).toBe(bytes);
    return 'AP8=';
  });
  const decode = vi.fn().mockReturnValueOnce(bytes).mockImplementation(() => { throw new SyntaxError(); });
  Object.assign(bytes, { toBase64: encode });
  const original = Object.getOwnPropertyDescriptor(Uint8Array, 'fromBase64');
  try {
    Object.defineProperty(Uint8Array, 'fromBase64', { configurable: true, value: decode });
    expect(toBase64(bytes)).toBe('AP8=');
    expect(encode).toHaveBeenCalledOnce();
    expect(fromBase64('AP8=')).toBe(bytes);
    expect(fromBase64('AP8')).toEqual(Uint8Array.of(0, 255));
    expect(() => fromBase64('%%%')).toThrow(expect.objectContaining({ name: 'InvalidCharacterError' }));
  } finally {
    if (original) Object.defineProperty(Uint8Array, 'fromBase64', original);
    else Reflect.deleteProperty(Uint8Array, 'fromBase64');
  }
});
