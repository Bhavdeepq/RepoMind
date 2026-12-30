import "./globals.css";
import type { Metadata } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { Providers } from "./providers";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RepoMind · Codebase Intelligence",
  description:
    "Map any public GitHub repository in 3D, trace dependencies, and chat with your codebase.",
  openGraph: {
    title: "RepoMind · Codebase Intelligence",
    description:
      "Map any public GitHub repository in 3D, trace dependencies, and chat with your codebase.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "RepoMind · Codebase Intelligence",
    description:
      "Map any public GitHub repository in 3D, trace dependencies, and chat with your codebase.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${jetbrainsMono.variable}`}
    >
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
