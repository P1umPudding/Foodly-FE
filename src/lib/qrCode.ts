// The QR code of an address, made on the device (#875). The library loads with the first code.

// In modules (the squares of a code); what the standard asks for around it.
const QUIET_ZONE = 4

// `size`: modules per side with the quiet zone. `path`: the dark ones, for an SVG of that size.
export async function qrCode(text: string): Promise<{ size: number; path: string }> {
  const { encode } = await import('uqr')
  const { size, data } = encode(text, { ecc: 'M', boostEcc: true, border: QUIET_ZONE })
  const path = data.map((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('')
  return { size, path }
}
