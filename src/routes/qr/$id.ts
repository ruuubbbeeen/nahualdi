import { createFileRoute } from "@tanstack/react-router";
import { readQrPng } from "@/lib/kodi/qr-share";

export const Route = createFileRoute("/qr/$id")({
  server: {
    handlers: {
      GET: async ({ params }: { params: { id: string } }) => {
        const bytes = readQrPng(params.id);
        if (!bytes) return new Response("Este QR ya no está. Pide que te lo manden otra vez.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return new Response(new Blob([copy]), { headers: { "content-type": "image/png", "cache-control": "public, max-age=600" } });
      },
    },
  },
});