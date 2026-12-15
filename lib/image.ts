// 사진을 작게 줄여서 JPEG 데이터 주소로 바꿔요. (다시 그리면 위치정보 같은 숨은 정보도 지워져요)
const MAX_CHARS = 150_000 // 보안 규칙 한도(180,000)보다 여유 있게

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    const url = URL.createObjectURL(file)
    try {
      return await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error('사진을 열 수 없어요'))
        img.src = url
      })
    } finally { setTimeout(() => URL.revokeObjectURL(url), 5000) }
  }
}

export async function compressImage(file: Blob): Promise<string> {
  const bmp = await loadBitmap(file)
  const w0 = 'naturalWidth' in bmp ? bmp.naturalWidth : bmp.width
  const h0 = 'naturalHeight' in bmp ? bmp.naturalHeight : bmp.height
  if (!w0 || !h0) throw new Error('사진을 열 수 없어요')
  for (const side of [800, 640, 480, 360]) {
    const scale = Math.min(1, side / Math.max(w0, h0))
    const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale))
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bmp as CanvasImageSource, 0, 0, w, h)
    for (const q of [0.72, 0.58, 0.45]) {
      const url = c.toDataURL('image/jpeg', q)
      if (url.length <= MAX_CHARS) { if ('close' in bmp) bmp.close(); return url }
    }
  }
  if ('close' in bmp) bmp.close()
  throw new Error('사진이 너무 커요')
}

export { MAX_CHARS }
