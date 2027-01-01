import '@fontsource-variable/inter'
import './workspace.css'

export const metadata = {
  title: 'StatLens Core — Descriptive statistics',
  description: 'Explore your data and create reproducible reports on your device.',
  icons: { icon: '/statlens.svg' },
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
