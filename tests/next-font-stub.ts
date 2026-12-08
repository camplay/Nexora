// Vitest stand-in for next/font/google: every font returns a plain family name.
const font = () => ({ className: "", style: { fontFamily: "sans-serif" }, variable: "" });
export const Inter = font, Manrope = font, Poppins = font, Montserrat = font, Oswald = font, Playfair_Display = font, Merriweather = font, Lora = font;
