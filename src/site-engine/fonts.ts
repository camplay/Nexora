import { Inter, Lora, Manrope, Merriweather, Montserrat, Oswald, Playfair_Display, Poppins } from "next/font/google";
import type { FontKey } from "./theme";

// Self-hosted by Next.js at build time. preload: false means a visitor only downloads the
// fonts their site actually uses.
const inter = Inter({ subsets: ["latin"], display: "swap", preload: false });
const manrope = Manrope({ subsets: ["latin"], display: "swap", preload: false });
const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap", preload: false });
const montserrat = Montserrat({ subsets: ["latin"], display: "swap", preload: false });
const oswald = Oswald({ subsets: ["latin"], display: "swap", preload: false });
const playfair = Playfair_Display({ subsets: ["latin"], display: "swap", preload: false });
const merriweather = Merriweather({ subsets: ["latin"], weight: ["400", "700"], display: "swap", preload: false });
const lora = Lora({ subsets: ["latin"], display: "swap", preload: false });

export const FONT_FAMILIES: Record<FontKey, string> = {
  inter: inter.style.fontFamily,
  manrope: manrope.style.fontFamily,
  poppins: poppins.style.fontFamily,
  montserrat: montserrat.style.fontFamily,
  oswald: oswald.style.fontFamily,
  playfair: playfair.style.fontFamily,
  merriweather: merriweather.style.fontFamily,
  lora: lora.style.fontFamily,
};
