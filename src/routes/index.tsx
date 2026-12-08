import { createFileRoute } from "@tanstack/react-router";
import { KodiApp } from "@/components/kodi/kodi-app";

export const Route = createFileRoute("/")({
  component: KodiApp,
});
