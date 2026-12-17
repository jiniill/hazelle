// Native conversions avoid a second binary string for every object, attachment and picture.
type Base64Array = Uint8Array & { toBase64?: () => string };
const arrays = Uint8Array as typeof Uint8Array & { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> };

export function toBase64(bytes: Uint8Array): string {
  const native = (bytes as Base64Array).toBase64;
  if (native) return native.call(bytes);
  // Chunked: one spread of a whole picture or PDF overflows the call stack.
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

// Preserve atob's validation and exception on malformed input on both paths.
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  if (arrays.fromBase64) {
    try { return arrays.fromBase64(text); }
    catch { /* atob decides on older encodings and gives the same error on every device. */ }
  }
  const decoded = atob(text);
  const bytes = new Uint8Array(decoded.length);
  for (let at = 0; at < decoded.length; at++) bytes[at] = decoded.charCodeAt(at);
  return bytes;
}
