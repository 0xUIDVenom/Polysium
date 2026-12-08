import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { Providers } from "@/components/providers";
import { NotFound } from "@/components/not-found";
import { Toaster } from "sonner";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
  notFoundComponent: NotFound,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Polysium — Outcome markets on Elysium" },
      { name: "theme-color", content: "#07080c" },
      { property: "og:title", content: "Polysium" },
      { property: "og:description", content: "Fully collateralized outcome markets on Elysium. Beta." },
      { property: "og:image", content: "/og.jpg" },
      {
        name: "description",
        content: "Fully collateralized outcome markets on Elysium. Beta on testnet. No leverage.",
      },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
      { rel: "stylesheet", href: appCss },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  component: () => (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <Providers>
          <AuthProvider>
            <Outlet />
          </AuthProvider>
        </Providers>
        <Toaster theme="dark" position="bottom-center" />
        <Scripts />
      </body>
    </html>
  ),
});
