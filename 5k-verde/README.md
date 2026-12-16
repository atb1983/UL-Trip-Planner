# 5K Verde

Módulo de evento comunitario 5K (Trip Dialed) — spec en `docs/5k-verde-spec.md`.

## Estructura

- `server/` — rutas Express, schemas Zod, servicios, repositorios, modelos Mongoose, middleware.
- `web/` — páginas HTML/CSS/JS del módulo (landing, resultados, recorrido, perfil, campo/admin).
- `data/` — datos estáticos (p. ej. tabla age grade).

## Slugs técnicos

- Web: `/5k-verde`
- API: `/api/5k-verde`
- Colecciones: `fivek_verde_users`, `fivek_verde_events`, `fivek_verde_audit_logs`
- Env: `FIVEK_VERDE_*`
- QR: `5KVERDE:<runnerId>`
