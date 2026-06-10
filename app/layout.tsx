import "./globals.css";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Providers } from "./providers";

const inter = Inter({ subsets: ["latin"], variable: "--app-font" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata = {
  title: "Publish to Filecoin + ENS",
  description: "Store a static site on Filecoin Onchain Cloud and serve it from your ENS name.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body>
        <Providers>
          <div className="wrap">{children}</div>
        </Providers>
      </body>
    </html>
  );
}
