import type { Metadata } from "next";
// Fontlar npm paketinden (self-hosted) geliyor — `next/font/google` build
// sırasında fonts.googleapis.com'a bağlanıyordu; sunucu yük altındayken bu
// istek bozuk dönüp build'i 12 dk sonra "next/font ... reading '1'" ile düşürüyordu.
import "@fontsource-variable/manrope/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: "CoolWP Panel — Control Room",
  description: "Paylaşımlı OpenLiteSpeed üzerinde WordPress hosting yönetim paneli",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="tr" className="dark">
      <body className="font-[family-name:var(--font-sans)] antialiased">
        {children}
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
