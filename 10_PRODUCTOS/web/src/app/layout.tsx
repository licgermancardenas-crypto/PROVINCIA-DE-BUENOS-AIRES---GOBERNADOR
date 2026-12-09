import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Atlas PBA · Inteligencia electoral de la Provincia de Buenos Aires",
  description:
    "Mapa interactivo de resultados electorales de la Provincia de Buenos Aires 2005-2025 por sección, municipio y circuito electoral, con Censo 2022. ATLAS Analytics.",
};

export const viewport: Viewport = { themeColor: "#1D1631" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-AR" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="h-full">{children}</body>
    </html>
  );
}
