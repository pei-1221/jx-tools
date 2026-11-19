// RFC 4648 Base32, used only for authenticator enrollment. No secret is sent to a third-party QR service.
export function base32(bytes: Uint8Array) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits=0, value=0, output=''
  for (const byte of bytes) { value=(value<<8)|byte;bits+=8;while(bits>=5){output+=alphabet[(value>>>(bits-5))&31];bits-=5} }
  if(bits) output+=alphabet[(value<<(5-bits))&31]
  return output
}
export function enrollment() {
  const bytes=crypto.getRandomValues(new Uint8Array(20))
  return { hex:Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''),key:base32(bytes) }
}
