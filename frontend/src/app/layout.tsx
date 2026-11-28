import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Inter } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Jimamet — Medical Nutrition Platform",
  description:
    "Transformasikan kesehatan Anda dengan analisis nutrisi berbasis AI yang presisi. Pantau asupan makanan secara klinis dan profesional.",
  keywords: [
    "nutrisi",
    "medical nutrition",
    "AI food analysis",
    "diet tracking",
    "kesehatan",
    "jimamet",
  ],
  authors: [{ name: "Jimamet Team" }],
  openGraph: {
    title: "Jimamet — Medical Nutrition Platform",
    description:
      "Analisis nutrisi berbasis AI dengan presisi klinis.",
    type: "website",
    locale: "id_ID",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={`${plusJakarta.variable} ${inter.variable}`}>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
