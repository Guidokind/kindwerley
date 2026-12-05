# Ranking de Sky Pilot

`worker.mjs` es el Worker de Cloudflare que guarda y muestra el top 10 del juego (`/game/`). Usa una base D1 con el binding `DB` y la ruta `kindwerley.com/api/sky-pilot/scores`.

GitHub Pages **no** publica este Worker. Cada cambio en `worker.mjs` hay que copiarlo a Cloudflare a mano.

## Publicar una versión nueva

1. Entrar a Cloudflare → **Workers & Pages** → abrir el Worker que atiende `/api/sky-pilot/scores`.
2. Tocar **Edit code**.
3. Borrar todo el código que aparece y pegar el contenido completo de `worker.mjs`.
4. Tocar **Deploy**.
5. Verificar que en **Settings → Bindings** siga estando la base D1 con el nombre `DB`.

Las tablas nuevas se crean solas en la primera partida guardada. No se borra ningún puntaje existente.

## Protecciones

- Puntaje máximo 999.950 y siempre múltiplo de 50, como los puntos reales del juego.
- Hasta 5 partidas guardadas cada 10 minutos por conexión. No se guarda la IP: se guarda una clave irreversible que cambia cada día y se borra a las 24 h.
- Nombre de hasta 24 caracteres, sin caracteres invisibles ni de control.

No existe una protección perfecta contra trampas en un juego que corre en el navegador. Estas reglas frenan los abusos fáciles.

## Borrar una entrada del ranking

En Cloudflare → **Storage & Databases → D1** → abrir la base del Worker → **Console**, y ejecutar:

```sql
-- Ver el ranking completo con su identificador
SELECT run, name, score, datetime(created, 'unixepoch') AS fecha
FROM sky_pilot_scores ORDER BY score DESC LIMIT 50;

-- Borrar una entrada por nombre exacto (cambiar el nombre)
DELETE FROM sky_pilot_scores WHERE name = 'NOMBRE';
```
