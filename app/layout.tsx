import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/fira-code";
import "@fontsource-variable/noto-sans";
import "@fontsource-variable/roboto";
import "katex/dist/katex.min.css";
import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/layout/providers";
import { SwRegister } from "@/components/layout/sw-register";
import { APP_NAME } from "@/config/constants";
import { getAllSettingsForRender } from "@/lib/db/settings";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: APP_NAME,
    template: `%s · ${APP_NAME}`,
  },
  description: "Local-first web interface for Ollama.",
  manifest: "/manifest.json",
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: APP_NAME,
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await getAllSettingsForRender();

  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-color-palette={settings.colorPalette}
      data-ui-font={settings.uiFont}
      data-code-font={settings.codeFont}
      data-font-size={settings.fontSize}
    >
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <Providers>
          {children}
          <SwRegister />
        </Providers>
      </body>
    </html>
  );
}
