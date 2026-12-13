import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Monitor RTO — Sysvencol, C.A.",
  description: "Monitoreo remoto en tiempo real de redes de taladros y sedes — Sysvencol",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="min-h-screen bg-[#fcfdfe] text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
