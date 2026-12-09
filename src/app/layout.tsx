import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono, Nunito } from "next/font/google";
import { HideKeyboardOnTapOutside } from "@/components/hide-keyboard-on-tap-outside";
import { PwaProvider } from "@/components/pwa/pwa-provider";
import { SplashScreen } from "@/components/pwa/splash-screen";
import { ThemeSchedule } from "@/components/theme-schedule";
import { startupImages } from "@/lib/pwa-startup-images";
import { APP_DESCRIPTION, APP_NAME, APP_SHORT_NAME } from "@/lib/constants";
import "./globals.css";
import "./splash-mark.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  applicationName: APP_NAME,
  title: {
    default: APP_NAME,
    template: `%s · ${APP_SHORT_NAME}`,
  },
  description: APP_DESCRIPTION,
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: APP_SHORT_NAME,
    startupImage: startupImages,
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    apple: "/icons/apple-touch-icon.png",
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} ${nunito.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full bg-background font-sans text-foreground">
        <ThemeSchedule />
        <SplashScreen />
        <HideKeyboardOnTapOutside />
        <PwaProvider restrict={process.env.VERCEL_ENV === "production"}>{children}</PwaProvider>
      </body>
    </html>
  );
}
