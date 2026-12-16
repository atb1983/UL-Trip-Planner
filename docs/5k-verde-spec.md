# Especificación técnica y funcional: 5K Verde (`trip-dialed-app.onrender.com/5k-verde`)

## 1. Resumen

**5K Verde** es un módulo web (con cliente de campo opcional en Android/Capacitor) integrado en **Trip Dialed** (`https://trip-dialed-app.onrender.com/5k-verde`). Permite organizar, cronometrar, escanear, publicar y consultar resultados de un evento comunitario gratuito, semanal, de **5 km en zona verde** (recorrido de **una sola vuelta**).

### 1.1 Principios del producto

- **Inclusivo y abierto:** para cualquier ritmo (correr, trotar o caminar).
- **Inspirado en parkrun, pero independiente:** replica la experiencia comunitaria/estadística (perfiles, QR personal, hitos, *age grade*, mejor marca personal) dejando claro que es una iniciativa comunitaria independiente y **no está afiliada ni licenciada por parkrun**.
- **Resultados públicos y duraderos:** los resultados y el historial son públicos y permanentes. Los usuarios normales no pueden borrar registros históricos. Las correcciones de eventos publicados son solo de administrador, quedan auditadas y recalculan estadísticas.
- **Resiliencia en meta:** el cronometraje/escaneo funciona con mala cobertura; los datos se guardan primero en local y se sincronizan por lotes.

### 1.2 Objetivos técnicos

- **Integración limpia en Trip Dialed:** montado bajo `/5k-verde` (páginas) y `/api/5k-verde` (API REST), compartiendo el servidor Node.js/Express y MongoDB Atlas.
- **Datos aislados:** colecciones dedicadas (`fivek_verde_users`, `fivek_verde_events`, `fivek_verde_audit_logs`).
- **QR personal + fichas físicas:** cada corredor registrado tiene `runnerId` único, contraseña y QR descargable. En meta se reparten fichas de posición (`#1`, `#2`...) y se vincula el QR del corredor con la posición registrada.
- **Herramienta de campo unificada (web móvil / Capacitor Android):** cronómetro, vueltas/llegadas, escaneo QR, correcciones manuales, borrador local y subida por lotes.
- **Seguridad por defecto:** Turnstile, hash de contraseñas con `bcrypt`, tokens de recuperación hasheados, JWT en cookie `HttpOnly`, protección CSRF/origin en mutaciones con cookie, validación Zod, límites de tasa y auditoría.

## 2. Arquitectura y stack

| Capa | Tecnología | Notas |
|---|---|---|
| Runtime / backend | Node.js + Express (Trip Dialed) | Router dedicado en `/5k-verde` y `/api/5k-verde`. Rutas finas; la lógica va en servicios. |
| Base de datos | MongoDB Atlas + Mongoose | Colecciones aisladas: `fivek_verde_users`, `fivek_verde_events`, `fivek_verde_audit_logs`. |
| Cliente de campo / Android | Web responsive + Capacitor Android (opcional) | Mismo flujo; Capacitor añade cámara/háptica/almacenamiento nativo. Primero MVP web. |
| Auth de usuario | JWT en cookie `HttpOnly` + `bcryptjs` | Login con `runnerId` + contraseña. Token de reset aleatorio, hasheado en BD, TTL 1 h, un solo uso. |
| Acceso voluntario/admin | PIN de voluntario y PIN de admin separados | El PIN se canjea por token de sesión de campo de corta vida con alcance (`volunteer` o `admin`). Con límite de tasa y auditoría. |
| Anti-bot / abuso | Cloudflare Turnstile + rate limiting | Turnstile en registro, recuperación y voluntariado. Rate limit en auth/reset/PIN/sync/lookup. |
| QR | `qrcode` (generar) + `html5-qrcode` / plugin Capacitor (escanear) | El QR no es secreto: `5KVERDE:<runnerId>`. El servidor valida la existencia del corredor al sincronizar. |
| Email | Proveedor HTTP (Resend/Brevo) | Recuperación de contraseña y avisos de voluntariado. Sin secretos/tokens en logs. |
| Frontend | HTML5 + CSS3 + Vanilla JS (ESM donde aplique) | Mobile-first, tablas accesibles, búsqueda/orden. Ajustado a las reglas de build/source de Trip Dialed. |
| Hosting | Render (`trip-dialed-app.onrender.com`) | Despliegue junto a la app principal. |

## 3. Mapa de rutas

### 3.1 Páginas web (`/5k-verde`)

Las URLs siguen estilo parkrun (legibles y compartibles). También se admite despliegue bajo dominio/subdominio dedicado (ej. `southmanchester.example.com/results/2026-12-12/`) mediante configuración de base path/dominio.

1. **`/5k-verde` (Landing)** — concepto del evento, próxima convocatoria (fecha/hora/punto de encuentro/mapa), contadores globales y CTA.
2. **`/5k-verde/results/latest/`** — últimos resultados publicados.
3. **`/5k-verde/results/:yyyy-mm-dd/`** — resultados por fecha (ej. `/5k-verde/results/2026-12-12/`), estilo parkrun.
4. **`/5k-verde/results/`** (Historial de eventos) — tabla histórica de ediciones.
5. **`/5k-verde/events/:editionNumber`** — alias/canonical por edición (redirige o resuelve a la fecha).
6. **`/5k-verde/parkrunner/:runnerId/`** — perfil público e historial del corredor (ej. `/5k-verde/parkrunner/1002966/`).
7. **`/5k-verde/me`** — perfil protegido, descarga de QR, datos/privacidad, cambio de contraseña.
8. **`/5k-verde/login`** y **`/5k-verde/register`** — acceso y registro.
9. **`/5k-verde/forgot-password`** y **`/5k-verde/reset-password/:token`** — recuperación de contraseña.
10. **`/5k-verde/volunteer`** — roles y formulario de voluntariado.
11. **`/5k-verde/about`**, **`/5k-verde/privacy`**, **`/5k-verde/terms`**.
12. **`/5k-verde/cookies`** — política de cookies.
13. **`/5k-verde/contact`** — contacto.
14. **`/5k-verde/safeguarding`** — protección de menores y salvaguarda.
15. **`/5k-verde/course` (El recorrido / información del evento)** — página pública con información práctica del circuito y de seguridad (ver sección 3.3).
16. **`/5k-verde/admin`** — UI de campo/admin. **La página por sí sola no es seguridad**; toda acción sensible exige sesión de campo/admin validada por API.

### 3.2 UI de detalle de evento (tabla de finishers)

Controles:
- Búsqueda en vivo (`nombre`, `runnerId`, club).
- Orden: posición, *age grade*, tiempo, posición por género.
- Densidad: `Detallada` / `Compacta`.
- Ayuda (`?`) explicando *Age Grade*, hitos, PB y *First Timer*.

| Columna | Principal | Subdato (vista detallada) |
|---|---|---|
| `POSITION` | `1`, `2`, `3`... | — |
| `PARKRUNNER` | Nombre visible o `@runnerId` (enlace a perfil) | total de carreras + badge de hito |
| `GENDER` | `Male` / `Female` / `Other` / `—` | posición por género (`1/12`) |
| `AGE GROUP` | `SM20-24`, `VW45-49`, etc. | `% age grade` |
| `CLUB` | Club o vacío | — |
| `TIME` | `17:26` | `PB 17:01`, `New PB!` o `First Timer!` |

Hitos: `10`, `25`, `50`, `100`, `250`, `500`.

### 3.2.1 Tabla de historial de eventos (`/5k-verde/results/`)

| Columna | Contenido |
|---|---|
| `Event #` | Número de edición (ej. `769`) con enlace a `/5k-verde/events/:editionNumber` |
| `Date` | Fecha (formato local ES, ej. `12/12/2026`) |
| `Finishers` | Total de finishers |
| `Volunteers` | Total de voluntarios |
| `Male First Finisher` | Nombre visible + tiempo (`Joshua SELFRIDGE 17:26`) |
| `Female First Finisher` | Nombre visible + tiempo (`Ailsa PARRATT 19:32`) |

Notas:
- Orden por edición descendente (más reciente primero).
- Si no hay categoría/género o no hay dato, mostrar `—`.
- La fila puede enlazar también al primer finisher de cada género.

### 3.3 Página del recorrido (`/5k-verde/course`)

Vista pública estilo "course page" (similar a parkrun), con información clara y escaneable. El contenido es configurable por admin (futuro CMS/config) pero tiene una estructura fija.

Secciones:
- **El recorrido**
  - Distancia (`5 km`), formato (`1 vuelta` / varias vueltas), superficie/terreno.
  - Lugar/parque, calidad del firme, avisos por lluvia/barro/hojas/charcos.
  - Nota de convivencia: caminos compartidos, ceder el paso a otros usuarios.
  - Recomendación de movilidad sostenible (ir andando/bici/transporte público; compartir coche).
- **Seguridad del evento**
  - Evento gratuito organizado por voluntarios.
  - Niños menores de 11 acompañados (a distancia de brazo) por adulto responsable.
  - Cuidado con tráfico, aparcamientos, superficies irregulares, ciclistas, perros, fauna, mantenimiento, obstáculos.
  - Participar solo si se está en condiciones de completar 5 km.
  - Si alguien tiene un problema serio, detenerse y avisar/pedir ayuda.
  - Espectadores/niños/perros fuera de la trayectoria de corredores.
  - Norma de perros: 1 perro, correa corta no extensible, bajo control; prohibido arnés de cintura; no correr con perro y carrito a la vez.
  - Carritos de bebé permitidos con precaución y saliendo en posición adecuada al ritmo.
  - Aviso de garrapatas/enfermedad de Lyme en zonas de hierba/bosque (enlace informativo).
  - Enlace a voluntariado.
- **Age Grading**
  - Explicación breve de para qué sirve y enlace a página de soporte/explicación.
- **Mapa del recorrido**
  - **Vista de mapa OpenStreetMap + Leaflet** (reusar el stack de mapas existente en Trip Dialer) con el trazado del evento (polyline/GeoJSON) sobre el mapa.
  - Marcadores: salida, llegada y puntos clave opcionales (puentes, giros, avituallamiento).
  - Controles: zoom, encuadre al trazado, pantalla completa, “abrir en OpenStreetMap”.
  - Fuente del trazado: GeoJSON/GPX/KML o polyline codificada en la configuración del evento (validada por Zod).
  - Fallback: imagen/mapa estático + descripción textual si falla la carga del mapa.
  - Sin API key de Google; tiles/config según la política existente del proyecto.
- **Descripción del recorrido**
  - Pasos numerados/viñetas ("gira a la derecha...", "cruza el puente...", "segunda vuelta...").
  - Puntos de referencia claros (puertas, puentes, parque infantil, carretera).
- **Instalaciones**
  - Baños, agua, puntos de encuentro, guarda-bicis/zonas recomendadas.
- **Cómo llegar**
  - **Inicio:** punto exacto de salida/llegada.
  - **Transporte público:** líneas y parada recomendada.
  - **A pie/en bici:** accesos y aparcabicis.
  - **En coche:** código postal/plus code, aparcamiento recomendado, avisos de aparcamiento limitado y respeto a vecinos.
- **Café después de correr**
  - Lugar de café post-evento y nota de descuento/comunidad (opcional).
- **Últimos resultados**
  - Resumen de la última edición: fecha, edición `#N`, finishers, voluntarios, ganador/a y mejor tiempo.
  - Tabla corta (top 10 o resumen) con enlace a “ver resultados completos”.
- **Historial de eventos**
  - Tabla de ediciones anteriores con columnas:
    - `Event #` (edición, enlace a detalle)
    - `Date` (fecha)
    - `Finishers`
    - `Volunteers`
    - `Male First Finisher` (nombre + tiempo)
    - `Female First Finisher` (nombre + tiempo)
  - Enlace a `/5k-verde/results/` y a cada `/5k-verde/events/:editionNumber`.

### 3.4 Footer global (todas las páginas públicas)

Pie de página común en todas las páginas `/5k-verde/*`, con contenido configurable y adaptado a España.

**Bloque 1 — Patrocinadores / colaboradores**
- Tira de logos con enlaces (nombre, logo, URL, `alt`, orden).
- Texto opcional: “Colaboran” / “Patrocinadores”.
- Espacio reservado aunque no haya patrocinadores (evita saltos de layout).

**Bloque 2 — Enlaces legales y de contacto**
- `Contacto` (`/5k-verde/contact` o mailto configurable)
- `Privacidad` (`/5k-verde/privacy`) — RGPD/LOPDGDD
- `Cookies` (`/5k-verde/cookies`) — política de cookies + configuración
- `Términos y condiciones` (`/5k-verde/terms`)
- `Protección de menores y salvaguarda` (`/5k-verde/safeguarding`)

**Bloque 3 — Redes sociales**
- Iconos/enlaces a: Instagram, Facebook, X (Twitter), YouTube.
- Solo se muestran los configurados; abren en nueva pestaña con `rel="noopener noreferrer"`.

**Bloque 4 — Nota legal corta**
- `© {año} 5K Verde. Iniciativa comunitaria independiente, no afiliada a parkrun.`
- Localidad/provincia (España) opcional.

**Requisitos legales/UX (España):**
- Textos legales en español (claro y accesible).
- Política de privacidad conforme RGPD/LOPDGDD.
- Política de cookies y aviso/gestión de consentimiento cuando proceda (según cookies/trackers usados).
- Canal de contacto visible (email o formulario).
- Página de salvaguarda con protocolo de contacto ante incidencias con menores/personas vulnerables en eventos.

**Modelo de contenido (configurable):**
```js
{
  course: { distanceKm: 5, laps: 1, terrain: '', surface: '', notes: [] },
  safety: { bullets: [] },
  map: {
    imageUrl: '', alt: '', externalRouteUrl: '',
    osm: {
      enabled: true,
      center: { lat: 40.4168, lng: -3.7038 },
      zoom: 15,
      start: { lat: 0, lng: 0, label: 'Salida' },
      finish: { lat: 0, lng: 0, label: 'Meta' },
      track: { format: 'geojson', data: null } // geojson | gpx | encoded_polyline
    }
  },
  description: { steps: [] },
  facilities: { bullets: [] },
  gettingThere: { start: '', publicTransport: [], onFoot: [], byCar: [] },
  postRunCoffee: { name: '', text: '' },
  footer: {
    sponsors: [{ name: '', logoUrl: '', url: '', alt: '' }],
    contact: { email: '', formUrl: '' },
    social: { instagram: '', facebook: '', x: '', youtube: '' },
    legal: { locality: '', province: 'España' }
  }
}
```


## 4. Actores y casos de uso

### 4.1 Corredor / visitante

- **UC-01 Registro:** `runnerId` único (3–20 caracteres, `[a-zA-Z0-9_-]`), contraseña, aceptación de Términos/Privacidad y Turnstile. `check-id` puede sugerir alternativas, pero está limitado por tasa y no expone datos sensibles.
- **UC-02 Gestionar perfil:** nombre/apellidos opcionales, club, email, género, año de nacimiento, privacidad `showFullName`, cambio de contraseña. Sin borrado de participaciones históricas.
- **UC-03 QR personal:** `/5k-verde/me` muestra/descarga QR PNG con `5KVERDE:<runnerId>`.
- **UC-04 Recuperar contraseña:** solicitud por `runnerId` o email; respuesta genérica (“si existe una cuenta coincidente, se enviará un email”). Token de un solo uso, hasheado, TTL 1 h.
- **UC-05 Consultar resultados:** navegación pública evento/perfil, filtro y orden en vivo.
- **UC-06 Voluntariado:** formulario con Turnstile que envía notificación al administrador; tratamiento mínimo de datos.

### 4.2 Voluntario / administrador

- **UC-07 Acceso de campo:** introduce PIN de voluntario o admin; el servidor devuelve token de campo de corta vida (`scope=volunteer|admin`, expiración, `runnerId` operador opcional).
- **UC-08 Cronometrar + escanear + vincular:** inicia cronómetro; registra llegada por corredor; asigna ficha física; escanea QR y vincula `runnerId`; marca `Unknown` si aplica. El borrador se autoguarda tras cada acción.
- **UC-09 Corrección manual:** insertar/editar tiempo o posición antes de publicar/sincronizar; cambios quedan en borrador local.
- **UC-10 Sincronización por lotes:** sube borrador completo (`draftId`, `editionNumber`, filas). El servidor valida, deduplica por borrador/edición/posición y responde estado por fila.
- **UC-11 Publicar/recalcular:** calcula posición por género, categoría de edad, *age grade*, PB, *First Timer*, hitos y totales. Recalculo determinista.
- **UC-12 Corrección admin:** el admin corrige un evento publicado; se crea auditoría y se recalculan estadísticas afectadas desde esa edición en adelante.
- **UC-13 Exportar a WhatsApp:** genera resumen en texto plano en cliente para copiar/pegar.

## 5. Flujo de campo (offline-first)

1. **Abrir modo campo** (`/5k-verde/admin` o app Capacitor), autenticar con PIN y opcionalmente indicar `runnerId` del operador.
2. **Cargar caché local** de corredores (lista ligera) cuando haya conexión; conservar última caché para uso offline.
3. **Iniciar cronómetro** (o aplicar desfase manual).
4. **Capturar llegadas:** Lap crea `{ position, timeSeconds, tokenCode }`. Escanear QR vincula `runnerId`; si no hay QR/cuenta, `Unknown`.
5. **Persistir borrador continuamente** en local (`draft_5k_verde_v1`) / Capacitor Preferences. Incluye `draftId`, `editionNumber`, `date`, `locationName`, `volunteersCount`, `recordedByRunnerId`, `finishers[]`, `updatedAt`, `syncStatus`.
6. **Revisar y sincronizar:** al tener conexión, POST por lotes a `/api/5k-verde/field/events/sync`. Si falla, mantener borrador y permitir reintento.
7. **Idempotencia:** reenviar el mismo `draftId`/edición no duplica finishers; el servidor devuelve resultado canónico.

## 6. Modelo de datos (MongoDB / Mongoose)

### 6.1 `fivek_verde_users`

```js
{
  runnerId: String,            // requerido, único, trim, 3-20, /^[a-zA-Z0-9_-]+$/
  normalizedRunnerId: String,  // requerido, único, minúsculas
  passwordHash: String,        // requerido, bcrypt
  firstName: { type: String, default: '', trim: true, maxlength: 60 },
  lastName: { type: String, default: '', trim: true, maxlength: 60 },
  showFullName: { type: Boolean, default: true },
  email: { type: String, default: null, trim: true, lowercase: true, maxlength: 254 },
  club: { type: String, default: '', trim: true, maxlength: 80 },
  gender: { type: String, enum: ['Male', 'Female', 'Other', ''], default: '' },
  birthYear: { type: Number, min: 1900, max: 2100, default: null },
  totalRuns: { type: Number, default: 0 },
  pbSeconds: { type: Number, default: null },
  pbEventNumber: { type: Number, default: null },
  bestPosition: { type: Number, default: null },
  bestAgeGrade: { type: Number, default: null },
  resetPasswordTokenHash: { type: String, default: null }, // hash sha256, nunca token plano
  resetPasswordExpiresAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}
```

Notas: `email` es opcional. Si se usa para reset, la respuesta debe ser genérica (sin revelar existencia). Los DTO públicos nunca exponen `passwordHash`, hash/token de reset ni email (solo `/me` del propietario).

### 6.2 `fivek_verde_events`

```js
const finisherSchema = {
  position: Number,                 // requerido, entero >= 1, único dentro del evento
  tokenCode: { type: String, default: '' }, // p. ej. P0001
  isUnknown: { type: Boolean, default: false },
  user: { type: ObjectId, ref: 'FiveKVerdeUser', default: null },
  runnerIdSnapshot: { type: String, default: 'Unknown' },
  displayNameSnapshot: { type: String, default: 'Unknown' },
  genderSnapshot: { type: String, default: '' },
  genderPosition: { type: Number, default: null },
  genderTotal: { type: Number, default: null },
  ageGroupSnapshot: { type: String, default: '' },
  ageGrade: { type: Number, default: null },
  clubSnapshot: { type: String, default: '' },
  timeSeconds: { type: Number, required: true, min: 0 },
  paceSecondsPerKm: { type: Number, required: true, min: 0 },
  isPB: { type: Boolean, default: false },
  isFirstTimer: { type: Boolean, default: false },
  userCurrentPBSeconds: { type: Number, default: null },
  userTotalRunsAtEvent: { type: Number, default: 0 }
};

{
  editionNumber: { type: Number, required: true, unique: true, min: 1 },
  draftId: { type: String, default: null, index: true }, // clave de idempotencia
  date: { type: Date, required: true },
  timezone: { type: String, default: 'Europe/Madrid' },
  locationName: { type: String, default: '5K local' },
  distanceKm: { type: Number, default: 5.0 },
  volunteersCount: { type: Number, default: 1, min: 0 },
  recordedByRunnerId: { type: String, default: '' },
  notes: { type: String, default: '', maxlength: 1000 },
  finishers: [finisherSchema],
  status: { type: String, enum: ['published', 'corrected'], default: 'published' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}
```

Invariantes:
- `editionNumber` único.
- `position` única por evento.
- un `user` no nulo solo puede aparecer una vez por evento.
- reutilizar `draftId` para la misma edición devuelve resultado canónico (idempotente); payload conflictivo se rechaza.

### 6.3 `fivek_verde_audit_logs`

```js
{
  actorType: { type: String, enum: ['volunteer', 'admin', 'system'], required: true },
  actorRunnerId: { type: String, default: '' },
  action: { type: String, required: true }, // p. ej. event.sync, event.correct, pin.verify
  targetType: { type: String, default: '' },
  targetId: { type: String, default: '' },
  summary: { type: String, default: '' },
  metadata: { type: Object, default: {} }, // redactado, sin secretos/tokens/passwords
  createdAt: { type: Date, default: Date.now }
}
```

## 7. Diseño de API (`/api/5k-verde`)

Todas las peticiones se validan con Zod. Las mutaciones autenticadas por cookie requieren CSRF y validación Origin/Referer según las reglas de Trip Dialed. Las respuestas usan DTOs (nunca documentos DB en bruto).

### 7.1 Auth/perfil de usuario

| Método | Endpoint | Auth | Notas |
|---|---|---|---|
| GET | `/api/5k-verde/auth/check-id/:runnerId` | Pública + rate limit | Disponibilidad + sugerencias opcionales. Sin datos de cuenta. |
| POST | `/api/5k-verde/auth/register` | Pública + Turnstile + rate limit | Crea usuario y establece cookie JWT HttpOnly. |
| POST | `/api/5k-verde/auth/login` | Pública + rate limit | Respuesta genérica ante credenciales inválidas. |
| POST | `/api/5k-verde/auth/logout` | Cookie auth + CSRF | Limpia cookie. |
| POST | `/api/5k-verde/auth/forgot-password` | Pública + Turnstile + rate limit | Respuesta genérica; envía email solo si hay cuenta con email. |
| POST | `/api/5k-verde/auth/reset-password` | Pública + rate limit | Valida token hasheado + expiración; invalida al usar. |
| GET | `/api/5k-verde/me` | JWT usuario | Perfil propio + datos para QR. |
| PUT | `/api/5k-verde/me` | JWT usuario + CSRF | Actualiza perfil/privacidad. |
| PUT | `/api/5k-verde/me/password` | JWT usuario + CSRF | Verifica contraseña actual y guarda nuevo hash bcrypt. |

### 7.2 Datos públicos

| Método | Endpoint | Auth | Notas |
|---|---|---|---|
| GET | `/api/5k-verde/summary` | Pública | Contadores landing/próximo evento/record. |
| GET | `/api/5k-verde/course` | Pública | Config/contenido público del recorrido (secciones 3.3). |
| GET | `/api/5k-verde/results/latest` | Pública | Última edición publicada. |
| GET | `/api/5k-verde/results/:date` | Pública | Resultados por fecha (`YYYY-MM-DD`). |
| GET | `/api/5k-verde/results` | Pública | Listado histórico de ediciones. |
| GET | `/api/5k-verde/events/:editionNumber` | Pública | Alias por edición (compat). |
| GET | `/api/5k-verde/parkrunner/:runnerId` | Pública | Perfil/historial público únicamente. |
| POST | `/api/5k-verde/volunteer` | Pública + Turnstile + rate limit | Envía notificación al admin; valida/sanitiza entrada. |

### 7.3 Campo/admin

| Método | Endpoint | Auth | Notas |
|---|---|---|---|
| POST | `/api/5k-verde/volunteer-auth/verify` | PIN + rate limit | Devuelve token de campo con alcance y expiración. |
| GET | `/api/5k-verde/field/runners` | Token de campo | Caché ligera de corredores (`runnerId`, nombre visible). |
| POST | `/api/5k-verde/field/events/sync` | Token de campo + rate limit | Sincronización/publicación por lotes idempotente. |
| PUT | `/api/5k-verde/admin/events/:editionNumber` | Token admin (+ CSRF/origin según aplique) | Corrige evento; auditoría + recálculo. |

## 8. Reglas de cálculo

### 8.1 Categoría de edad

Calculada con `birthYear`, `gender` y fecha del evento (zona horaria por defecto `Europe/Madrid`):
- Junior: `JM10`, `JM11-14`, `JM15-17` / `JW...`
- Senior: `SM18-19`, `SM20-24`, `SM25-29`, `SM30-34` / `SW...`
- Veteranos: `VM35-39` en bandas de 5 años / `VW...`
- Si falta género o año: `ageGroup`/`ageGrade` quedan vacíos (`null`/`—`), sin bloquear el resultado.

### 8.2 Age grade

- Tabla estática: `src/5k-verde/data/ageGradeStandards.json` (documentar fuente/licencia en el repo).
- Fórmula: `ageGrade = (standardTimeSeconds / actualTimeSeconds) * 100` (2 decimales).
- Solo se calcula cuando hay género, edad y estándar disponible.

### 8.3 PB / First Timer / hitos

- **First Timer:** no hay evento completado previo.
- **New PB:** `timeSeconds` < `pbSeconds` anterior.
- **Hitos:** por total de carreras completadas (`10/25/50/100/250/500`).
- **Recalculo:** corregir un evento recalcula snapshots/estadísticas afectadas desde esa edición en adelante, en orden cronológico. La acción admin queda auditada.

## 9. Seguridad, privacidad y cumplimiento

- **Validación:** esquemas Zod para params/query/body; límites estrictos de longitud, tamaño de arrays, número de finishers y rangos de tiempo.
- **Auth:** contraseñas bcrypt, cookies JWT HttpOnly, tokens de campo de corta vida, PIN nunca en URL.
- **CSRF/origin:** obligatorio en mutaciones autenticadas por cookie.
- **Rate limiting:** login, registro, forgot/reset, check-id, verify PIN, voluntariado, sync.
- **Anti-enumeración:** respuestas genéricas en login/reset; `check-id` solo disponibilidad (con rate limit).
- **Secretos:** solo en env; nunca commitear/loguear/devolver secretos, tokens, enlaces de reset ni PINs.
- **XSS/salida segura:** escapar/renderizar como texto; no inyectar valores de usuario en HTML/atributos/handlers inline.
- **Privacidad:** el perfil público solo muestra campos consentidos; email nunca público. Privacidad/Términos explican resultados deportivos públicos, identificador QR, retención y corrección.
- **Auditoría:** correcciones admin y sincronizaciones registradas en `fivek_verde_audit_logs`.

## 10. Estructura sugerida de implementación (Trip Dialed)

> Ajustar a las convenciones reales del repo (source-of-truth, build pipeline, política de `public/` generado).

```text
server/
  fivek-verde/
    routes/            # rutas Express finas
    services/          # auth, sync, stats, recalculo, email
    repositories/      # consultas Mongoose
    schemas/           # Zod
    middleware/        # auth usuario, auth campo/admin, turnstile, rate limits
src/
  fivek-verde/           # source de páginas/JS cliente si entra en pipeline
public/
  fivek-verde/           # assets generados/estáticos según corresponda
```

## 11. Variables de entorno

```env
# 5K Verde
FIVEK_VERDE_JWT_SECRET=replace-with-long-random-secret
FIVEK_VERDE_FIELD_TOKEN_SECRET=replace-with-long-random-secret
FIVEK_VERDE_VOLUNTEER_PIN=replace-with-strong-pin
FIVEK_VERDE_ADMIN_PIN=replace-with-strong-pin
FIVEK_VERDE_ADMIN_EMAIL=admin@example.com

# Turnstile
TURNSTILE_SECRET_KEY=replace-with-turnstile-secret
TURNSTILE_SITE_KEY=replace-with-turnstile-site-key

# Email
EMAIL_PROVIDER=resend
EMAIL_API_KEY=replace-with-email-api-key
EMAIL_FROM="5K Verde <no-reply@example.com>"

# App
APP_BASE_URL=https://trip-dialed-app.onrender.com
```

## 12. Plan de rollout recomendado

1. **MVP web:** registro/login/perfil/QR, eventos/resultados/perfiles públicos, endpoint admin de sync/publicación, auditoría.
2. **MVP campo:** cronómetro web móvil + escaneo QR + borrador local + sync por lotes.
3. **Hardening:** rate limits, CSRF/origin, tests de recálculo, tests de idempotencia, monitorización de abuso.
4. **Fase 2:** empaquetado Capacitor Android, háptica/cámara pulida, exportación WhatsApp, herramientas de voluntariado.

## 13. Criterios de aceptación (mínimo)

- Un corredor puede registrarse, iniciar sesión, ver/descargar su QR y recuperar contraseña (si configuró email).
- Un voluntario puede capturar llegadas offline, escanear/vincular QR y sincronizar una vez.
- La sync es idempotente y rechaza duplicados/payloads conflictivos.
- La página pública del evento muestra posiciones, posiciones por género, categoría/*age grade*, PB/*First Timer* correctos.
- Existe una página pública del recorrido con mapa, descripción, seguridad y cómo llegar.
- La vista del recorrido muestra OpenStreetMap/Leaflet con el trazado del evento (o fallback estático si no hay mapa disponible).
- La página del recorrido incluye últimos resultados y acceso al historial de eventos.
- Todas las páginas públicas incluyen footer global con patrocinadores, enlaces legales/contacto (adaptados a España) y redes sociales.
- Una corrección admin recalcula estadísticas afectadas y deja registro de auditoría.
- No hay fugas de secretos/tokens/PII en logs ni en DTOs públicos.
- Todos los endpoints mutantes están validados, con rate limit y CSRF/origin cuando aplica.

## 14. PRs para completar el spec

Estado: `TODO` / `DOING` / `DONE`.

### PR-5KV-01 — Base de módulo y rutas (DONE parcial)
- [x] Carpeta `5k-verde/` (server/web/data) y spec en `docs/`.
- [x] Router API+pages montado en `server/server.js`.
- [x] Rutas estilo parkrun: `/results/`, `/results/latest/`, `/results/:date/`, `/parkrunner/:runnerId/`.
- [ ] Tests de integración de montaje/rutas.

### PR-5KV-02 — Modelos, esquemas y repositorios (DOING)
- [x] Modelos Mongoose base (`fivek_verde_users/events/audit_logs`).
- [x] Esquemas Zod iniciales (auth, sync).
- [x] DTOs públicos básicos en rutas.
- [ ] Índices finales y repositorios separados.
- [ ] Tests unitarios de schemas/repos.

### PR-5KV-03 — Auth de corredor (DOING)
- [x] Registro/login/logout con cookie JWT HttpOnly (HMAC signed token).
- [x] `check-id` con sugerencias básicas.
- [x] Perfil `/me` + cambio de contraseña.
- [x] Reset password (token hasheado, TTL 1h, un solo uso, respuesta genérica; envío email pendiente de cablear).
- [x] Turnstile verificación servidor (fail-closed en producción si no está configurado) + endpoint público de config (solo site key).
- [x] Rate limits básicos en auth/forgot/reset/check-id.
- [ ] Tests de auth/CSRF/rate limit.

### PR-5KV-04 — API pública y páginas de resultados (DOING)
- [x] `GET /api/5k-verde/summary`.
- [x] `GET /api/5k-verde/results`, `/results/latest`, `/results/:date`.
- [x] `GET /api/5k-verde/parkrunner/:runnerId`.
- [x] `GET /api/5k-verde/course`.
- [x] Frontend básico: landing, historial, detalle por fecha, perfil, curso.
- [ ] Búsqueda/orden/estado vacío fino y tests.

### PR-5KV-05 — Campo: auth PIN y sincronización idempotente (DOING)
- [x] Verify PIN voluntario/admin -> token de campo con scope/expiración.
- [x] `POST /field/events/sync` idempotente (`draftId`), validación y dedupe básica.
- [x] `GET /field/runners` lista ligera.
- [x] `PUT /admin/events/:editionNumber` (solo admin) + recálculo completo.
- [x] Rate limit básico en verify PIN.
- [ ] Tests de idempotencia/conflictos/permisos.

### PR-5KV-06 — Estadísticas y recálculo (DOING)
- [x] Age group / age grade (implementación inicial; tabla 5K embebida aproximada, reemplazar por tabla oficial licenciada antes de lanzamiento).
- [x] PB, First Timer, posiciones por género (en sync).
- [x] Actualización de agregados de usuario (totalRuns/PB/mejor posición/age grade).
- [x] Recalc completo determinista (`recalcAllStats`) tras edición admin.
- [x] Helper puro `recalcStatsFromEvents` con test golden (PB/first-timer/posiciones/género).
- [x] Milestones en API/perfil (siguiente hito / hito actual) + tests básicos.

### PR-5KV-07 — Página de recorrido, mapa y footer
- [ ] Config de course/footer (JSON/BD) validada por Zod.
- [ ] OpenStreetMap/Leaflet + polyline + marcadores + fallback.
- [ ] Footer global (patrocinadores, legal ES, redes).
- [x] Páginas legales/contacto/safeguarding con contenido base ES (revisar legalmente antes de producción).
- [ ] Tests de render/config.

### PR-5KV-08 — UI de campo offline (DOING)
- [x] Cronómetro/laps/local draft (`draft_5k_verde_v1`).
- [x] Escáner QR `5KVERDE:<runnerId>` (BarcodeDetector, fallback manual).
- [x] Export WhatsApp.
- [x] Sync manual con token de campo + CSRF.
- [x] Reintento automático al volver online (pendingSync en borrador local).
- [x] Service worker básico de shell estático (`/5k-verde/sw.js`).
- [x] Hook de Background Sync API (best-effort) + reintento online.
- [ ] Tests E2E/manual checklist.

### PR-5KV-09 — Email y formularios (DOING)
- [x] Hook de email para reset password (usa email-service del servidor).
- [x] Forgot/reset UI + tokens.
- [x] Endpoint voluntariado con Turnstile/rate limit (envío email configurable).
- [ ] Tests de no fuga de tokens/PII.

### PR-5KV-10 — Hardening y lanzamiento (DOING)
- [x] Rate limits básicos, CSRF/origin heredado de `/api`, validación Zod.
- [x] Tests unitarios de servicios/schemas (auth/field/stats/recalc/config/sync) + smoke test de router (validación/auth sin DB).
- [ ] Auditoría completa / logs redactados específicos 5K Verde.
- [ ] Docs de despliegue/env/operación.
- [ ] Smoke tests en Render.
