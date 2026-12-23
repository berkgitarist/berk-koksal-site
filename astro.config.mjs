// @ts-check
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import icon from "astro-icon";
import sitemap from "@astrojs/sitemap";
import reflectionVoiceAssets from "./src/integrations/reflection-voice-assets.mjs";
import reflectionPagefind from "./src/integrations/reflection-pagefind.mjs";

export default defineConfig({
  site: "https://berkkoksal.com",
  output: "static",
  trailingSlash: "always",

  vite: {
    plugins: [tailwindcss()],
  },

  integrations: [
    icon(),
    reflectionPagefind(),
    reflectionVoiceAssets(),
    sitemap({
      customPages: [
        "https://berkkoksal.com/llms.txt",
        "https://berkkoksal.com/ai/berk-koksal-master-context.md",
      ],
    }),
  ],
});