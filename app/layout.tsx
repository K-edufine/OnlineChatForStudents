import '@fontsource/poor-story/400.css'
import '@fontsource/nanum-gothic/700.css'
import '@fontsource/nanum-gothic/800.css'
import '@fontsource/black-han-sans/400.css'
import './globals.css'
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' as const }
export const metadata = { title: '배스킨라빈스 41 단체 대화방', description: '예절을 지키며 온라인 대화하기' }
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="ko"><body>{children}</body></html>)
}
