import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'LooCal — Public Toilets in Kiel',
  description: 'Find public toilets in Kiel using municipal and OpenStreetMap data with interactive OpenLayers mapping.',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>
}
