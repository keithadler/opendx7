// OpenDX7 — FM Synthesizer (MIT License)
// A patch as a link. The payload is the DX7's own 128-byte packed voice in
// base64url, so the whole sound travels in the address and no server is needed.
import { packVoice, unpackVoice } from './dx7-patch.js';

export function patchToHash(patch) {
  const b64 = btoa(String.fromCharCode(...packVoice(patch)));
  return '#v=' + b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function hashToPatch(hash) {
  const m = /^#v=([\w-]{171})$/.exec(hash);
  if (!m) return null;
  const raw = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
  return unpackVoice(Uint8Array.from(raw, (c) => c.charCodeAt(0)));
}
