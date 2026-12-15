import './globals.css'
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' as const }
export const metadata = { title: '우리반 톡방', description: '예절을 지키며 온라인 대화하기' }
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="ko"><body>{children}</body></html>)
}
