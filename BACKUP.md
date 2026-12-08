# Nahualdi — respaldo

Equipo dunfunk. Este repositorio es la copia de la app por si el preview se borra.

Para recuperarla: abre un proyecto nuevo del app builder y copia `src/`, `public/` (mascotas), `migrations/`, `startup.sh` y `vercel.json` encima. Luego `npm install` y `npm run dev`.

Las llaves de Pey y el secreto del webhook no van aquí. Se ponen al entrar, o en `PEY_WEBHOOK_SECRET` al publicar. La llave queda cifrada en el servidor, atada a la sesión del navegador. Cada cobro y cada parte de la vaquita se guardan ligados a la caja de ese puesto: otro puesto no puede verlos ni marcarlos.
