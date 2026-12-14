// 헷갈리는 글자(0/O, 1/I/L)를 뺀 6자리 입장 코드
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export function makeCode(): string {
  const arr = new Uint32Array(6)
  crypto.getRandomValues(arr)
  return Array.from(arr, (n) => ALPHABET[n % ALPHABET.length]).join('')
}
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

export const EMOJIS = ['😊', '😂', '👍', '👏', '❤️', '😢', '🙏', '🤔', '😮', '🎉']

export type Msg = { id: string; uid: string; num: string; name: string; text: string; ts: number; hidden?: boolean }
