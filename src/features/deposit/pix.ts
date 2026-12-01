/**
 * Builds a Pix "copia e cola" payload (BR Code, EMV® MPM format as specified
 * by the Banco Central do Brasil), including the CRC16 checksum. Pure
 * functions — the real payload will come from the payment provider; this is
 * what the mock uses so the QR code is structurally valid.
 */

function tlv(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

/** CRC16-CCITT (poly 0x1021, init 0xFFFF), as required by the BR Code spec. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Merchant name/city must be ASCII without accents in the payload. */
function sanitize(text: string, max: number): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .toUpperCase()
    .slice(0, max);
}

export type PixPayloadInput = {
  key: string;
  merchantName: string;
  merchantCity: string;
  /** BRL decimal string, e.g. "6000.00" */
  amount: string;
  /** Transaction id (letters/digits, ≤ 25 chars) */
  txid: string;
};

export function buildPixPayload({ key, merchantName, merchantCity, amount, txid }: PixPayloadInput) {
  const merchantAccount = tlv('00', 'br.gov.bcb.pix') + tlv('01', key);
  const body =
    tlv('00', '01') + // payload format indicator
    tlv('01', '12') + // point of initiation: single use
    tlv('26', merchantAccount) +
    tlv('52', '0000') + // merchant category code
    tlv('53', '986') + // currency: BRL
    tlv('54', amount) +
    tlv('58', 'BR') +
    tlv('59', sanitize(merchantName, 25)) +
    tlv('60', sanitize(merchantCity, 15)) +
    tlv('62', tlv('05', txid.replace(/[^A-Za-z0-9]/g, '').slice(0, 25)));

  const withCrcHeader = `${body}6304`;
  return `${withCrcHeader}${crc16(withCrcHeader)}`;
}
