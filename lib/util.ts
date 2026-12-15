// 헷갈리는 글자(0/O, 1/I/L)를 뺀 6자리 입장 코드
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export function makeCode(): string {
  const arr = new Uint32Array(6)
  crypto.getRandomValues(arr)
  return Array.from(arr, (n) => ALPHABET[n % ALPHABET.length]).join('')
}
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

export const EMOJIS = ['😊', '😂', '👍', '👏', '❤️', '😢', '🙏', '🤔', '😮', '🎉', '🍦', '🍓']

// 번호마다 아이스크림 맛(이모지 + 말풍선 색)이 정해져요
const FLAVORS = [
  { emoji: '🍓', bg: '#ffd3e4' }, // 딸기
  { emoji: '🍫', bg: '#ead2bd' }, // 초코
  { emoji: '🍃', bg: '#c9f3e0' }, // 민트
  { emoji: '🍦', bg: '#fff1bd' }, // 바닐라
  { emoji: '🫐', bg: '#d2dbff' }, // 블루베리
  { emoji: '🍊', bg: '#ffdcba' }, // 오렌지
  { emoji: '🍇', bg: '#e6d3ff' }, // 포도
  { emoji: '🍋', bg: '#f4f6b0' }, // 레몬
  { emoji: '🥝', bg: '#d8f2b6' }, // 키위
  { emoji: '🍑', bg: '#ffd9cf' }, // 복숭아
]
export function flavorOf(num: string) {
  const n = parseInt(num, 10)
  return Number.isNaN(n) ? { emoji: '🍨', bg: '#dff0ff' } : FLAVORS[(n - 1 + FLAVORS.length * 10) % FLAVORS.length]
}

export type Msg = { id: string; uid: string; num: string; name: string; text: string; ts: number; hidden?: boolean; img?: boolean }
