# Nahualdi — respaldo

Equipo dunfunk. Este repositorio es la copia de la app por si el preview se borra.

Para recuperarla: copia `src/`, `public/` (mascotas y favicon), `migrations/`, `startup.sh` y `vercel.json` encima de un proyecto nuevo. Luego `npm install` y, si falta, `npm install qrcode`. Después `npm run dev`.

Las llaves de Pey y el secreto del webhook no van aquí. Se ponen al entrar, o en `PEY_WEBHOOK_SECRET` al publicar. La llave queda cifrada en la cookie. Cada cobro real se guarda ligado a esa llave: otro puesto no puede verlo ni marcarlo como pagado con otra referencia.
