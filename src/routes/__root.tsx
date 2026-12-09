import { useEffect } from "react";
import { createRootRoute, HeadContent, Outlet, Scripts, useRouterState } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { AgeGate } from "@/components/age-gate";
import { Providers } from "@/components/providers";
import { NotFound } from "@/components/not-found";
import { Mark } from "@/components/mark";
import { splashFlagOn, splashLocked } from "@/lib/splash";
import { Toaster } from "sonner";
import appCss from "../styles.css?url";

const splashOn = splashFlagOn(import.meta.env.VITE_SPLASH as string | undefined);

export const Route = createRootRoute({
  notFoundComponent: NotFound,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: splashOn ? "Polysium" : "Polysium — The prediction market for Elysium" },
      ...(splashOn ? [{ name: "robots", content: "noindex" }] : []),
      { name: "description", content: "The prediction market for Elysium." },
      { name: "theme-color", content: "#0c0e13" },
      { property: "og:title", content: "Polysium" },
      { property: "og:description", content: "The prediction market for Elysium." },
      { property: "og:image", content: "https://polysium.app/og.png" },
      { property: "og:url", content: "https://polysium.app" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Polysium" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@0x_Polysium" },
      { name: "twitter:creator", content: "@0x_Polysium" },
      { name: "twitter:title", content: "Polysium" },
      { name: "twitter:description", content: "The prediction market for Elysium." },
      { name: "twitter:image", content: "https://polysium.app/og.png" },
    ],
    links: [
      { rel: "canonical", href: "https://polysium.app" },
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
  component: RootDocument,
});

function RootDocument() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const locked = splashLocked(import.meta.env.VITE_SPLASH as string | undefined, path);
  useEffect(() => {
    if (!locked) return;
    document.title = "Polysium";
  }, [locked, path]);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        {locked ? (
          <Splash />
        ) : (
          <>
            <Providers>
              <AuthProvider>
                <AgeGate>
                  <Outlet />
                </AgeGate>
              </AuthProvider>
            </Providers>
            <Toaster theme="dark" position="bottom-center" />
          </>
        )}
        <Scripts />
      </body>
    </html>
  );
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg" style={{ background: "#0c0e13" }}>
      <Mark className="w-[clamp(160px,22vw,240px)]" title="Polysium" />
    </div>
  );
}
