# 5K Verde

Módulo de evento comunitario 5K (Trip Dialed) — spec en `docs/5k-verde-spec.md`.

Recorrido actual: **Ciudad Real - Playa Park** (una vuelta, ~5,02 km por caminos de tierra), cargado en `data/course-config.json` como GeoJSON a partir del GPX `propuesta 1.gpx`. Evento cada sábado a las 9:00, cronometrado, con aviso de coches y perros permitidos.

## Estructura

- `server/` — rutas Express, schemas Zod, servicios (auth, sync, wallet, email, logs redactados), repositorios (`users.repo`, `events.repo`), modelos Mongoose, middleware.
- `web/js/simulate-event.js` — genera 8 corredores ficticios (`SIM01`–`SIM08`) para la simulación de evento completada del admin.
- `web/` — páginas HTML/CSS/JS del módulo (landing, resultados, recorrido, perfil, campo/admin). Se sirven directamente desde `server/server.js`, sin pipeline Vite.
- `data/` — datos estáticos (`course-config.json`, `ageGradeStandards.json`).

## Slugs técnicos

- Web: `/5k-verde`
- API: `/api/5k-verde`
- Base de datos MongoDB: `5k-verde` (separada de Trip Dialed; configurable con `FIVEK_VERDE_MONGO_DB`)
- Colecciones: `fivek_verde_users`, `fivek_verde_events`, `fivek_verde_audit_logs`, `fivek_verde_rate_limits` (opcional)
- Env: `FIVEK_VERDE_*` (ver spec §11)
- QR: `5KVERDE:<runnerId>` (SVG/PNG en `/me`; pase Apple Wallet `.pkpass` y enlace Google Wallet si hay credenciales configuradas)
- Cookie de sesión: `5kverde_session`

## Modo independiente

El módulo se puede servir sin Trip Dialed:

```bash
node 5k-verde/server/standalone.mjs
```

- Usa su propio `.env` y su propia conexión MongoDB (`5k-verde`).
- Los assets (Leaflet, logo, Wallet) viven dentro de `5k-verde/web/`.
- Incluye su propia ruta `/api/auth/csrf` para el cliente.
- Los logs son locales (`server/services/log.service.mjs`), sin importar Trip Dialed.
- `sendPasswordResetEmail` y `sendVolunteerEmail` siguen como funciones vacías en `standalone.mjs` hasta conectar un proveedor de correo.

## Pruebas

```bash
node --test 5k-verde/server/*.tests.mjs 5k-verde/server/routes/*.tests.mjs 5k-verde/server/services/*.tests.mjs 5k-verde/server/schemas/*.tests.mjs 5k-verde/server/middleware/*.tests.mjs 5k-verde/server/repositories/*.tests.mjs 5k-verde/web/js/*.tests.mjs
```

Migración de datos existentes a la base propia `5k-verde`:

```bash
node 5k-verde/scripts/migrate-to-own-db.mjs --mongo "$MONGO_URI" --source-db trip-planner --dry-run
node 5k-verde/scripts/migrate-to-own-db.mjs --mongo "$MONGO_URI" --source-db trip-planner
```

Runbook de despliegue y operación: `docs/runbooks/5k-verde.md`.
