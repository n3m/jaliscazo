import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Share_Tech_Mono } from "next/font/google";
import Script from "next/script";
import { headers } from "next/headers";
import { ThemeProvider } from "@/components/theme-context";
import "./globals.css";
import "leaflet/dist/leaflet.css";

const barlowCondensed = Barlow_Condensed({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

const shareTechMono = Share_Tech_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "Jaliscazo — Reportes en tiempo real",
  description:
    "Mapa colaborativo de reportes de balaceras, bloqueos y situaciones de riesgo en Guadalajara y zona metropolitana. Información ciudadana en tiempo real.",
  openGraph: {
    title: "Jaliscazo — Reportes en tiempo real",
    description:
      "Mapa colaborativo de reportes de balaceras y bloqueos en Guadalajara.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Per-request CSP nonce set in src/proxy.ts. Reading it also makes the page
  // render per request, which nonces require.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="es" suppressHydrationWarning>
      <body
        className={`${barlowCondensed.variable} ${shareTechMono.variable} antialiased bg-[#f8f8f8] dark:bg-[#0a0a0a] text-zinc-900 dark:text-zinc-100 overflow-hidden`}
      >
        <ThemeProvider>
          {children}
        </ThemeProvider>
        {process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID && (
          <Script
            src={process.env.NEXT_PUBLIC_UMAMI_URL}
            data-website-id={process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID}
            strategy="afterInteractive"
            nonce={nonce}
          />
        )}
      </body>
    </html>
  );
}
