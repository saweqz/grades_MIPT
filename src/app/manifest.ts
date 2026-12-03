import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Оценки МФТИ · Б05-621",
    short_name: "Оценки МФТИ",
    description:
      "Ведомости, баллы, процентили и рейтинг группы Б05-621 МФТИ с автообновлением каждые 5 минут.",
    start_url: "/",
    display: "standalone",
    background_color: "#F6F8FB",
    theme_color: "#1D4ED8",
    lang: "ru",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
