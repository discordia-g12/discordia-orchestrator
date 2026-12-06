# Bitácora del proyecto

> Historias de la consigna con su estado y puntos, lo que se entregó en cada checkpoint y la evolución
> semanal del backlog. Se arma con los issues de los diez repos de `discordia-g12`, los PRs mergeados y los
> commits. Estado contra `develop` de cada repo. Última actualización: 06/12/2026.

## Cómo se lee

- **Historias:** se nombran con su número de la consigna, **[O#N]** obligatoria y **[Op#N]** optativa.
  Estado: ✅ hecha, 🟡 parcial (no cumple todos los criterios de aceptación) y ⬜ pendiente. Solo suman las ✅.
- **Checkpoint de una historia:** el primero cuya fecha es igual o posterior al merge del PR que la completó
  (en web, mobile y backend). Cuando no hay PR propio se usa el cierre del issue o la fecha del commit, y se
  aclara.
- **Fechas:** CP0 08/09/2026, CP1 29/09/2026, CP2 27/10/2026, CP3 17/11/2026, entrega final 08/12/2026.
- **Semanas:** de lunes a domingo. Issues creados (+) y cerrados (−) de los diez repos, y cuántos quedaban
  abiertos el domingo.

## 1. Resumen de puntos

| | Historias | Posibles | Completados | Parciales | Pendientes |
|---|---:|---:|---:|---:|---:|
| **Obligatorias** | 32 / 32 | 104 | **104** | 0 | 0 |
| **Optativas** | 47 / 49 | 229 | **222** | 5 (1 historia) | 2 (1 historia) |
| **Total** | 79 / 81 | 333 | **326** | 5 | 2 |

Mínimo de la cátedra para 6 integrantes: 104 puntos obligatorios + **112 optativos** = 216. Las obligatorias
están completas y las optativas completadas son **222** (110 por encima del mínimo, 96.9 % del pool de 229).
La optativa pendiente es [Op#34], y la parcial es
[Op#74] (falta el aviso de incidentes en mobile).

## 2. Gráficos de completitud

```mermaid
pie showData title Puntos de la consigna, 333 en total
    "Completados" : 326
    "Parciales" : 5
    "Pendientes" : 2
```

```mermaid
pie showData title Puntos optativos, 229 en total
    "Completados" : 222
    "Parciales" : 5
    "Pendientes" : 2
```

```mermaid
xychart-beta
    title "Puntos completados acumulados por checkpoint"
    x-axis ["CP0 08/09", "CP1 29/09", "CP2 27/10", "CP3 17/11", "Final 06/12"]
    y-axis "Puntos" 0 --> 340
    bar [0, 72, 122, 244, 326]
    line [0, 72, 122, 244, 326]
```

| Al cierre de | Obligatorias | Optativas | Total |
|---|---:|---:|---:|
| CP0 (08/09) | 0 | 0 | 0 |
| CP1 (29/09) | 65 | 7 | 72 |
| CP2 (27/10) | 92 | 30 | 122 |
| CP3 (17/11) | 104 | 140 | 244 |
| Hoy (06/12) | 104 | 222 | 326 |

## 3. Por checkpoint

### CP0: hasta el 08/09/2026

**Historias:** ninguna todavía. El hito fue de organización y arquitectura. Acumulado: **0**.

**Entregado:**
- La organización, un repo por servicio y el orquestador con submódulos. Se cargó el backlog entero (43
  issues el 06/09: las historias obligatorias, cada una en el repo del servicio que la resuelve, y las tareas
  de base).
- Estructura de directorios (orquestador #4), Docker Compose y Dockerfile en todos los servicios
  (orquestador #2, 08/09) y Alembic en Server-Roles (08/09).
- Arquitectura inicial y [ADR 0001 a 0009](adr/): microservicios,
  stack, una base por servicio, outbox, gateway, WebSockets, topología de voz, sagas, y clientes web, mobile
  y backoffice.

**Decisiones:** siete servicios con lenguajes distintos (Python y Node) y dos tipos de base (Postgres y
MongoDB). [ADR 0001](adr/0001-microservices-and-bounded-contexts.md),
[0002](adr/0002-backend-technology-stack.md),
[0003](adr/0003-database-per-service-strategy.md) y
[0004](adr/0004-asynchronous-communication-and-outbox-pattern.md).

### CP1: 09/09 – 29/09/2026

**Puntos que suman las historias de este tramo:** 72 (65 obligatorias y 7 optativas, 21 historias). Acumulado: **72**.

**Historias completadas**
- Obligatorias: [O#1] Registro de usuarios (3), [O#2] Login con email y contraseña (2), [O#3] Recupero de contraseña (3), [O#4] Edición de perfil (2), [O#5] Visualización de perfil propio (1), [O#6] Crear servidor (3), [O#7] Generar invitación (5), [O#8] Unirse a servidor vía invitación (3), [O#9] Abandonar servidor (2), [O#11] Crear canal (3), [O#12] Editar canal (2), [O#13] Eliminar canal (2), [O#15] Enviar mensaje en un canal (8), [O#16] Historial y reconexión (13), [O#21] Crear rol (3), [O#22] Editar permisos de un rol (5), [O#23] Asignar rol a un miembro (3), [O#24] Definir rol por defecto para nuevos miembros (2).
- Optativas: [Op#38] Estado personalizado (2), [Op#55] Eliminar rol (3), [Op#58] Ver miembros por rol (2).

**Entregado:**
- Docker, CI/CD y Alembic en cada servicio; prototipos de web y mobile en Figma (09/09) y su
  implementación en la WebApp (15/09). CI de Server-Roles con ruff, bandit (SAST) y umbral de cobertura.
- Integración con Auth0 y endpoint interno de permisos, que Chat usa para validar el envío de mensajes.
- Gateway (Kong): rutas, validación del token y rate limiting en el recupero de contraseña (26/09).
- Registro, login y recupero de contraseña en web y mobile; roles en web y mobile; abandonar servidor y
  unirse por invitación.
- LiveKit configurado en el orquestador y en Voice (27/09).
- Las bases relacionales pasan de contenedores a Amazon RDS (orquestador #12, 29/09).
- El historial de mensajes [O#16] cierra en el backend el 13/09; la paginación "cargar mensajes anteriores"
  de la WebApp llega recién el 27/10 (WebApp #43, CP2).

**Decisiones:** Auth0 como proveedor de identidad y validación del JWT en Kong, no en cada servicio
([ADR-001](https://github.com/discordia-g12/Auth-User-Service/blob/develop/docs/ADR-001-identidad-auth0.md)
de Auth y [ADR-001](https://github.com/discordia-g12/Gateway/blob/develop/docs/ADR-001-kong-db-less-y-auth0.md) de Gateway), permisos como bitmask
([ADR-001](https://github.com/discordia-g12/Server-Roles-Core-Service/blob/develop/docs/ADR-001-permisos-como-bitmask.md)
de Server-Roles).

### CP2: 30/09 – 27/10/2026

**Puntos que suman las historias de este tramo:** 50 (27 obligatorias y 23 optativas, 14 historias). Acumulado: **122**.

**Historias completadas**
- Obligatorias: [O#10] Transferir propiedad del servidor (3), [O#14] Organizar canales en categorías (3), [O#17] Unirse a canal de voz de servidor (11), [O#18] Salir de canal de voz (1), [O#19] Silenciar micrófono propio (1), [O#20] Ver participantes conectados (3), [O#25] Banear miembro del servidor (3), [O#26] Revocar baneo (2).
- Optativas: [Op#41] Reordenar canales (2), [Op#51] Indicador de quién está hablando (3), [Op#52] Silenciar a otro participante localmente (2), [Op#54] Video en llamada (8), [Op#59] Expulsar miembro del servidor (3), [Op#60] Silenciar temporalmente a un miembro (5).

**Entregado:**
- Voz de punta a punta en web y mobile con LiveKit (04 y 05/10): unirse, participantes, silenciar y quién
  habla. Voice suma webhooks de LiveKit, presencia por WebSocket y reintentos en `can-connect`. Cámara en
  llamadas el 26/10.
- **Arquitectura de tres nodos** (orquestador #15 y #17): edge, realtime e infra, con un compose por nodo,
  Terraform y observabilidad (Prometheus, Grafana, Node Exporter y cAdvisor, issue observabilidad #1).
  Kong con upstreams por nodo. Imágenes de cada servicio en GHCR.
- Chat con RabbitMQ (15/10), heartbeat del WebSocket y consumidor resiliente.
- Moderación en Server-Roles (15/10): banear, expulsar y silenciar con chequeo de jerarquía, y aviso en vivo
  a los afectados en la WebApp (#42).
- Imágenes en S3: avatares e íconos de servidor (WebApp #39).
- **Rediseño del frontend** (WebApp #35): web y mobile con la misma lógica (`@discordia/core`) y el mismo
  sistema de diseño. CI de la WebApp: typecheck, lint, tests y builds, con Node 22.
- **Despliegue continuo** (orquestador #22 a #24): proveedor OIDC de GitHub y rol `discordia-cd` en
  Terraform, `deploy/deploy-service.sh` con healthcheck y rollback, `deploy/deploy-config.sh`, workflow
  reutilizable `deploy.yml` y job `deploy` en el CI de los siete servicios. Primer deploy automático el 26/10
  (Payments) y releases a `main` de seis servicios el 27/10.
- El submódulo `.github` pasa a `org-docs/` y `main` se alinea con `develop`.

**Decisiones:** una sola VPC con un Security Group por nodo y todas las bases en el RDS (16/10); el deploy
automático va solo desde `main`, por SSM y OIDC, con el workflow reutilizable en el orquestador. Ver
[`docs/ARQUITECTURA.md`](https://github.com/discordia-g12/discordia-orchestrator/blob/develop/docs/ARQUITECTURA.md),
sección 11. La deuda técnica se lleva en `docs/DEUDA-TECNICA.md`. Lenguaje visual del rediseño
([ADR-002](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-002-lenguaje-visual.md) de WebApp) y
presencia de voz por WebSocket
([ADR-002](https://github.com/discordia-g12/Voice-Signaling-Session-Service/blob/develop/docs/ADR-002-presencia-de-voz-por-websocket.md) de Voice).

### CP3: 28/10 – 17/11/2026

**Puntos que suman las historias de este tramo:** 122 (12 obligatorias y 110 optativas, 29 historias). Acumulado: **244**.

**Historias completadas**
- Obligatorias: [O#27] Ver notificaciones no leídas (3), [O#28] Marcar notificaciones como leídas (1), [O#29] Suspender usuario a nivel plataforma (3), [O#30] Reactivar usuario suspendido (1), [O#31] Ver listado de usuarios con filtros (2), [O#32] Ver listado de servidores de la plataforma (2).
- Optativas: [Op#33] Login con proveedor federado (5), [Op#35] Autenticación de dos factores (2FA) (5), [Op#36] Visualización de perfil público (2), [Op#40] Eliminar servidor (5), [Op#42] Enviar mensaje directo (DM) (8), [Op#43] Bloquear y desbloquear usuarios (3), [Op#44] Editar mensaje (3), [Op#45] Eliminar mensaje (3), [Op#46] Menciones (5), [Op#47] Adjuntar archivos en mensajes (5), [Op#48] Reacciones con emoji (3), [Op#49] Buscar mensajes (5), [Op#50] Iniciar y recibir llamada de voz privada (13), [Op#53] Compartir pantalla (8), [Op#56] Reordenar jerarquía de roles (3), [Op#57] Sobrescribir permisos de un rol en un canal específico (5), [Op#61] Ver registro de auditoría de moderación (3), [Op#68] Eliminar servidor desde el backoffice (5), [Op#69] Suspender servidor completo (5), [Op#70] Ver métricas de actividad de un servidor (5), [Op#71] Ver métricas globales de la plataforma (5), [Op#72] Gráfico de crecimiento de miembros (3), [Op#73] Exportar métricas a CSV (3).

**Entregado:**
- **No leídos y menciones** (31/10): Chat guarda el estado de lectura
  ([ADR-002](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-002-estado-de-lectura.md)) y
  detecta menciones de usuario, de rol y `@everyone`
  ([ADR-003](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-003-menciones.md)).
- **Backoffice** como app aparte (`apps/backoffice`, WebApp #62) con su login de Auth0
  ([ADR-003](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-003-login-backoffice.md)
  de WebApp) y rol `staff` validado en Kong
  ([ADR-002](https://github.com/discordia-g12/Gateway/blob/develop/docs/ADR-002-rol-staff-backoffice.md) de
  Gateway). Usuarios (listado, suspensión y reactivación), servidores (listado, suspensión y eliminación),
  métricas globales, estado de la plataforma e incidentes.
- Auth: login con Google, 2FA con TOTP y perfil público. Mensajes directos y bloqueo
  ([ADR 0011](adr/0011-mensajes-directos.md)); adjuntos hasta 10 MB; editar, borrar y
  reaccionar ([ADR-004](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-004-reacciones-y-catalogo-de-emojis.md) de WebApp);
  búsqueda de mensajes; llamadas privadas y compartir pantalla.
- Server-Roles: configuración y eliminación del servidor, auditoría de moderación, métricas de miembros y de
  actividad, y permisos por canal. Exportación de métricas a CSV en Notification.
- Pub/sub del chat entre instancias por Redis (Chat #36), como pide el ADR 0006.
- Suite E2E con Playwright contra Auth0, Kong y Postgres en el CI de la WebApp (#59).
- Dependabot en los repos y timeouts en los jobs del CI para no agotar los minutos de Actions
  ([ADR 0016](adr/0016-minutos-de-actions-y-timeouts-del-ci.md), 15/11).
- Releases `develop → main` de todos los servicios el 15 y 16/11.

**Decisiones:**
- Métricas de crecimiento calculadas bajo demanda sobre una tabla append-only, sin cron jobs
  ([ADR-003 de Server-Roles](../Server-Roles-Core-Service/docs/ADR-003-metricas-de-crecimiento-de-miembros.md)).
- Cambios de configuración del servidor propagados por el inbox de Chat, sin polling
  ([ADR 0013](adr/0013-cambios-de-servidor-en-vivo.md)).
- Métricas globales consultadas en el momento a Chat y Server-Roles
  ([ADR 0014](adr/0014-metricas-globales-de-la-plataforma.md),
  [ADR-005](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-005-metricas-globales.md) de Notification).
- Llamadas privadas 1 a 1 en una sala de LiveKit separada, con la autorización delegada en Chat
  ([ADR 0015](adr/0015-llamadas-privadas.md)).
- Acceso administrativo por SSM, sin puertos de administración expuestos
  ([ADR 0010](adr/0010-acceso-administrativo-por-ssm.md), 03/11).
- Suspensión de usuarios
  ([ADR-002](https://github.com/discordia-g12/Auth-User-Service/blob/develop/docs/ADR-002-suspension-usuarios.md) de Auth) y de servidores
  ([ADR-002](https://github.com/discordia-g12/Server-Roles-Core-Service/blob/develop/docs/ADR-002-suspension-de-servidores.md) de Server-Roles).
- Estado de la plataforma e incidentes
  ([ADR-002](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-002-estado-de-la-plataforma.md) y
  [ADR-003](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-003-incidentes-y-migraciones.md) de Notification), auditoría
  ([ADR-004](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-004-auditoria-de-servidores.md)).

**Alcance:** el 02/11 se acordó cerrar las cuatro obligatorias que faltaban y 18 optativas; el 03/11 se
sumaron adjuntos [Op#47] y llamada privada [Op#50]. Quedó
parcial [Op#74] (sin aviso en mobile); está en el cierre de CP3 porque la web y el backoffice ya funcionaban,
pero no suma puntos.

### Entrega final: 18/11 – 06/12/2026 (hasta hoy)

**Puntos que suman las historias de este tramo:** 82 (0 obligatorias y 82 optativas, 15 historias). Acumulado: **326**.

**Historias completadas**
- Optativas: [Op#37] Estado de actividad (5), [Op#39] Administrar configuración del servidor (3), [Op#63] Filtro automático de palabras prohibidas (3), [Op#64] Silenciar notificaciones de un canal o servidor (3), [Op#65] Configurar preferencias de notificación (3), [Op#66] Notificaciones push (5), [Op#67] Centro de notificaciones con historial (5), [Op#75] Gestionar emojis personalizados del servidor (5), [Op#78] Comprar puntos (8), [Op#79] Usar puntos para boostear un servidor (13), [Op#80] Ver beneficios de servidor boosteado (3), [Op#62] Reportar mensaje o usuario (5), [Op#81] Ver expediente de investigación de usuario o servidor (5), [Op#76] Suscribirse a Plan Premium (13), [Op#77] Cancelar suscripción Premium (3).

**Entregado:**
- **Notificaciones** [Op#64 a #67]: Chat publica `chat.message.created` para DMs y mensajes de servidor,
  Notification arma la bandeja, las preferencias y el push (Expo en mobile, Web Push en la web)
  ([ADR 0017](adr/0017-notificaciones-in-app.md), 23/11). La cola de auditoría pasa a
  una con DLQ.
- **Monetización** [Op#78, #79, #80]: Payments deja de ser un esqueleto. Migraciones con Alembic (25/11),
  billetera, compra de puntos con saga y boosts, con publicador de outbox propio y consumidor de eventos en
  Server-Roles. Los niveles de boost se aplican en Server-Roles y en Chat (adjuntos de 25 MB). Pasarela
  simulada. Serie de ADR de
  [Payments](https://github.com/discordia-g12/Payments-Monetization-Service/tree/develop/docs) (ADR-001 a
  ADR-009).
- **Moderación y personalización del servidor:** filtro de palabras prohibidas [Op#63] y emojis
  personalizados [Op#75] con su gestión, uso en mensajes y en reacciones.
- **Presencia** [Op#37]: estado elegido y ausencia automática, en vivo.
- **Plan Premium** [Op#76, #77] (06/12): suscripción mensual o anual, cancelación que mantiene los beneficios
  hasta la fecha paga y renovación automática (si el cobro falla, Premium vence al fin del período). El alta y
  cada renovación son pagos de la saga unificada de Payments, que guarda un token de la tarjeta y no la tarjeta.
  Beneficios: adjuntos de 50 MB (Chat), emojis animados y de cualquier servidor del que sea miembro
  (Server-Roles, por los eventos `premium.activated` y `premium.renewed`) e insignia en el perfil (web y mobile).
- **Reportes y expedientes** [Op#62, #81] (06/12): los miembros reportan un mensaje o a otro miembro, los
  moderadores reciben el aviso y revisan la cola en los ajustes del servidor (web y mobile). El staff consulta
  desde el backoffice el expediente de un usuario o de un servidor, que junta cuenta, servidores, actividad,
  moderación y reportes, con acceso directo de un reporte al expediente de lo reportado. Un moderador reportado
  no ve ni revisa los reportes sobre él, y hay un tope de 10 reportes cada 10 minutos por persona y servidor.
- Fuera del catálogo de la consigna, y sin puntos: mensajes fijados
  ([ADR-005](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-005-mensajes-fijados.md)),
  hilos
  ([ADR-007](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-007-hilos.md)),
  mensaje de bienvenida a nuevos miembros, páginas de error, preferencias de la app (modo de mensajes,
  tamaño de letra, micrófono y parlantes) y compartir sonido con la pantalla.
- **Frontend:** refactor de UX (WebApp #107), web responsive (#119) y búsqueda también en DMs (#110).
- **Pruebas de carga y estrés** con k6 (3 y 4/12, orquestador #50): escenarios de API y de chat en tiempo
  real, contra local y producción, con cuellos de botella y acciones tomadas. Resultados en
  [`docs/PRUEBAS-DE-CARGA.md`](https://github.com/discordia-g12/discordia-orchestrator/blob/develop/docs/PRUEBAS-DE-CARGA.md).
  Salió de ahí el cache de acceso a canales en Chat
  ([ADR-008](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-008-cache-de-acceso-a-canales.md)).
- **Seguridad y deploy:** acceso a las imágenes de S3 restringido (orquestador #47, 25/11), token interno
  obligatorio en `POST /internal/inbox/events` (Chat #77), rol de CD limitado a dos documentos SSM, sin
  secretos por defecto en el compose y limpieza de imágenes viejas (22/11), rate limit solo en las
  escrituras de Payments (Gateway #36), Fastify 5 en Notification (#40). Se resuelven los PRs de Dependabot
  de todos los repos (orquestador #37, 03/12).
- Releases `develop → main` el 24/11, el 01/12 y el 04/12.

**Decisiones:** notificaciones in-app entre Chat y Notification ([ADR 0017](adr/0017-notificaciones-in-app.md));
presencia ([ADR-006](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-006-presencia.md) de Chat); compra de puntos como saga
([ADR-009](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-009-saga-de-compra-de-puntos.md)
de Payments, consistencia pedida por la consigna); expedientes armados en Notification con las fuentes de cada
servicio ([ADR-009](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-009-expedientes-de-investigacion.md));
Premium con `premium_until` en los eventos, para que cada servicio lo venza solo
([ADR-011](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-011-plan-premium.md)
de Payments); y reportes en Notification con aviso a los moderadores
([ADR-010](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-010-reportes.md)).

**Pendiente para el 08/12:**
- Optativa sin hacer: [Op#34] (PIN).
- [Op#74]: aviso de incidentes en mobile (issue observabilidad #12).
- Abiertos menores: pasarela con Mercado Pago (Payments #39; hoy es simulada, ADR-004 de Payments) y cambiar
  la contraseña desde ajustes (Auth-User #54).
- Resueltos el 06/12, falta cerrar sus issues: el tipo real de los archivos se valida por su firma (Chat PR #92 y
  WebApp PR #134, issue Chat #89), y el banner del perfil y los filtros del servidor se sacaron de la interfaz
  porque no están en la consigna (WebApp PR #135, issues Auth-User #55 y WebApp #130).
- Issues que quedaron abiertos aunque el trabajo está hecho: Server-Roles #18 (permisos por canal),
  orquestador #3 (CI/CD) y #13 y Server-Roles #62 (tres EC2).

## 4. Tabla completa de historias

Puntos y número según la consigna. CP es el checkpoint en el que se completó. Los PRs son de cada repo; los de `Gateway`, `Chat`, `Auth`, `Server-Roles`, `Notification`, `Voice` y `WebApp` se abrevian con el nombre del servicio.

### Obligatorias (104 / 104 pts)

| # | Tipo | Historia | Pts | Estado | CP | PRs y notas |
|-:|:-:|---|-:|:-:|:-:|---|
| 1 | O | Registro de usuarios | 3 | ✅ | CP1 | Auth0 + `Auth-User-Service`, WebApp #2, #4. E2E `auth.spec.ts` |
| 2 | O | Login con email y contraseña | 2 | ✅ | CP1 | Kong (`auth0_validator.lua`), login web y mobile |
| 3 | O | Recupero de contraseña | 3 | ✅ | CP1 | `Auth-User-Service` `/password-reset`, rate limiting en Kong, WebApp #20 |
| 4 | O | Edición de perfil | 2 | ✅ | CP1 | `PATCH /profile` y `/profile/avatar` (S3), WebApp #16, #39 |
| 5 | O | Visualización de perfil propio | 1 | ✅ | CP1 | `GET /users/me`, WebApp #15 |
| 6 | O | Crear servidor | 3 | ✅ | CP1 | `POST /servers`, ícono en S3. E2E `fullstack.spec.ts` |
| 7 | O | Generar invitación | 5 | ✅ | CP1 | `POST /servers/{id}/invites`, WebApp #19. E2E `invites.spec.ts` |
| 8 | O | Unirse a servidor vía invitación | 3 | ✅ | CP1 | Vista previa (Server-Roles #54) y `POST /invites/{code}/join`, WebApp #19 |
| 9 | O | Abandonar servidor | 2 | ✅ | CP1 | Server-Roles #6, WebApp #18 |
| 10 | O | Transferir propiedad del servidor | 3 | ✅ | CP2 | Server-Roles #66, WebApp #44 |
| 11 | O | Crear canal | 3 | ✅ | CP1 | `POST /servers/{id}/channels`. E2E `channels.spec.ts` |
| 12 | O | Editar canal | 2 | ✅ | CP1 | Server-Roles #33 |
| 13 | O | Eliminar canal | 2 | ✅ | CP1 | Server-Roles #30 |
| 14 | O | Organizar canales en categorías | 3 | ✅ | CP2 | `POST /servers/{id}/categories`. E2E `channels.spec.ts` |
| 15 | O | Enviar mensaje en un canal | 8 | ✅ | CP1 | Chat (WebSocket + MongoDB + RabbitMQ). E2E `chat.spec.ts`. Pub/sub entre instancias con Redis (Chat #36) |
| 16 | O | Historial y reconexión | 13 | ✅ | CP1 | `GET /channels/{id}/messages`, WebApp #29 y #43 (paginación) |
| 17 | O | Unirse a canal de voz de servidor | 11 | ✅ | CP2 | LiveKit + Voice (`/join-token`), WebApp #21, #26 |
| 18 | O | Salir de canal de voz | 1 | ✅ | CP2 | Voice `/leave` y webhooks de LiveKit (#18) |
| 19 | O | Silenciar micrófono propio | 1 | ✅ | CP2 | Web y mobile |
| 20 | O | Ver participantes conectados | 3 | ✅ | CP2 | Voice `/ws/voice`, WebApp #23, #27 |
| 21 | O | Crear rol | 3 | ✅ | CP1 | Server-Roles #12, WebApp #8, #9 |
| 22 | O | Editar permisos de un rol | 5 | ✅ | CP1 | Server-Roles #13, WebApp #10, #11, #12 |
| 23 | O | Asignar rol a un miembro | 3 | ✅ | CP1 | Server-Roles #14, WebApp #16 |
| 24 | O | Definir rol por defecto para nuevos miembros | 2 | ✅ | CP1 | Server-Roles #37; se asigna al unirse por invitación |
| 25 | O | Banear miembro del servidor | 3 | ✅ | CP2 | Server-Roles #10, WebApp #31, #42 |
| 26 | O | Revocar baneo | 2 | ✅ | CP2 | Server-Roles #20, WebApp #31 |
| 27 | O | Ver notificaciones no leídas | 3 | ✅ | CP3 | Chat #32 (`read_states`, ADR-002), Server-Roles #82, WebApp #60 |
| 28 | O | Marcar notificaciones como leídas | 1 | ✅ | CP3 | Ídem |
| 29 | O | Suspender usuario a nivel plataforma | 3 | ✅ | CP3 | Auth-User PR #44 (`ADR-002-suspension-usuarios`), Gateway PR #26, desconexión en Chat PR #45 y Voice PR #39, WebApp PR #76 (`users.suspend` en `ready`) |
| 30 | O | Reactivar usuario suspendido | 1 | ✅ | CP3 | Auth-User PR #44 (`DELETE /suspension`), Gateway PR #26, WebApp PR #76 (`users.reactivate` en `ready`) |
| 31 | O | Ver listado de usuarios con filtros | 2 | ✅ | CP3 | Auth-User PR #44, Gateway PR #26, WebApp PR #76 (`users.list` en `ready`) |
| 32 | O | Ver listado de servidores de la plataforma | 2 | ✅ | CP3 | Server-Roles PR #98 (`GET /api/v1/admin/servers`), Gateway PR #29, WebApp PR #84 (`servers.list` en `ready`) |

### Optativas (222 / 229 pts)

| # | Tipo | Historia | Pts | Estado | CP | PRs y notas |
|-:|:-:|---|-:|:-:|:-:|---|
| 33 | Op | Login con proveedor federado | 5 | ✅ | CP3 | Google en web y mobile, vinculación por email verificado. Auth #34, WebApp #66 |
| 34 | Op | Registro con PIN | 2 | ⬜ |  |  |
| 35 | Op | Autenticación de dos factores (2FA) | 5 | ✅ | CP3 | TOTP con QR y códigos de recuperación, en web y mobile. Auth #36, WebApp #69 |
| 36 | Op | Visualización de perfil público | 2 | ✅ | CP3 | `GET /users/{id}/profile` en Auth-User (PR #44), soporte en WebApp (web y mobile, issue Auth-User #43 cerrado) |
| 37 | Op | Estado de actividad | 5 | ✅ | Final | Chat PR #73 (estado elegido persistido) y #74 (cambios y ausencia automática por el inbox), WebApp PR #108 y #109 (web y mobile). Estados: Conectado, Ausente, No molestar e Invisible. [ADR-006](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-006-presencia.md) de Chat |
| 38 | Op | Estado personalizado | 2 | ✅ | CP1 | `custom_status` (64 caracteres) en Auth y edición en WebApp. Sin issue ni PR propio: el checkpoint se estima por los commits (Auth 10/09, WebApp 19-23/09) |
| 39 | Op | Administrar configuración del servidor | 3 | ✅ | Final | `PATCH /servers/{id}` en Server-Roles (PR #96), evento `SERVER_UPDATED` en Chat (PR #49) y web (WebApp PR #80). Mobile (nombre y descripción): Server-Roles #114, cerrado el 25/11. [ADR 0013](adr/0013-cambios-de-servidor-en-vivo.md) |
| 40 | Op | Eliminar servidor | 5 | ✅ | CP3 | `DELETE /servers/{id}` en Server-Roles (PR #94), cascada en Postgres y S3, evento en RabbitMQ para Chat (limpieza de canales y mensajes). Modal de confirmación en web y mobile con redirección (WebApp PR #78) |
| 41 | Op | Reordenar canales | 2 | ✅ | CP2 | `PUT /servers/{id}/channels/order` (Server-Roles #9, PR #40) |
| 42 | Op | Enviar mensaje directo (DM) | 8 | ✅ | CP3 | Chat (WebSockets, MongoDB, inbox en Redis, issue Chat #41 cerrado) y WebApp (web y mobile) |
| 43 | Op | Bloquear y desbloquear usuarios | 3 | ✅ | CP3 | Auth-User (`/blocks`), Chat y Server-Roles (issue Server-Roles #87 cerrado) |
| 44 | Op | Editar mensaje | 3 | ✅ | CP3 | Chat PR #46 (canales y DMs, sync al inbox) y WebApp PR #77 (web y mobile) |
| 45 | Op | Eliminar mensaje | 3 | ✅ | CP3 | Chat PR #46 (tombstone y chequeo de permisos, `can_manage_messages` en Server-Roles) y WebApp PR #77 (confirmación y tombstone en web y mobile) |
| 46 | Op | Menciones | 5 | ✅ | CP3 | Usuario, rol y `@everyone`; cuenta en no leídos. Chat #34 (ADR-003), Server-Roles #83, WebApp #61 |
| 47 | Op | Adjuntar archivos en mensajes | 5 | ✅ | CP3 | Subida multipart local/S3, ruta pública Kong, preview y renderizado de imágenes, audio, video y docs en web y mobile. Chat #39, Gateway #24, WebApp #70 |
| 48 | Op | Reacciones con emoji | 3 | ✅ | CP3 | Chat PR #46 (toggle, permisos y broadcast en tiempo real), `can_add_reactions` en Server-Roles y WebApp PR #77 (web y mobile, `ADR-004-reacciones-y-catalogo-de-emojis`) |
| 49 | Op | Buscar mensajes | 5 | ✅ | CP3 | Chat PR #65 y Server-Roles PR #106 (canales visibles), WebApp PR #92 (web y mobile). Búsqueda en DMs: Chat PR #75, WebApp PR #110. [ADR-004](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-004-busqueda-de-mensajes.md) de Chat |
| 50 | Op | Iniciar y recibir llamada de voz privada | 13 | ✅ | CP3 | Voice PR #44 (sala 1 a 1 en LiveKit, issue Voice #41), Chat (autorización y eventos del inbox) y WebApp PR #87 (audio y cámara). [ADR 0015](adr/0015-llamadas-privadas.md) y [ADR-004](https://github.com/discordia-g12/Voice-Signaling-Session-Service/blob/develop/docs/ADR-004-llamadas-privadas.md) de Voice |
| 51 | Op | Indicador de quién está hablando | 3 | ✅ | CP2 | Eventos de audio de LiveKit, WebApp #22 |
| 52 | Op | Silenciar a otro participante localmente | 2 | ✅ | CP2 | WebApp #24 (web) y #28 (mobile) |
| 53 | Op | Compartir pantalla | 8 | ✅ | CP3 | Voice PR #50 (también en llamadas privadas, issue Voice #43) y WebApp PR #95 (core, web y mobile). Compartir sonido: issue Voice #56 |
| 54 | Op | Video en llamada | 8 | ✅ | CP2 | Voice #17, WebApp #38 (web y mobile). Llamadas privadas (#50): el token de la llamada deja publicar la cámara y el panel de la llamada muestra el video (Voice PR #44, WebApp PR #87) |
| 55 | Op | Eliminar rol | 3 | ✅ | CP1 | Server-Roles PR #32, WebApp #8, #9 |
| 56 | Op | Reordenar jerarquía de roles | 3 | ✅ | CP3 | `PUT /servers/{id}/roles/order`, Server-Roles #85, WebApp #65 |
| 57 | Op | Sobrescribir permisos de un rol en un canal específico | 5 | ✅ | CP3 | Server-Roles PR #107 (`GET/PUT/DELETE .../permissions/roles`), Chat PR #66 (revalida el permiso de envío al cambiar un override) y WebApp PR #96 (web y mobile). El issue Server-Roles #18 sigue abierto en GitHub |
| 58 | Op | Ver miembros por rol | 2 | ✅ | CP1 | Server-Roles PR #39, WebApp #14 |
| 59 | Op | Expulsar miembro del servidor | 3 | ✅ | CP2 | Server-Roles `DELETE /members/{id}`, Voice #24, WebApp #42 |
| 60 | Op | Silenciar temporalmente a un miembro | 5 | ✅ | CP2 | Server-Roles `/mutes`, chequeo en Chat (#17, #19) y Voice, WebApp #42 |
| 61 | Op | Ver registro de auditoría de moderación | 3 | ✅ | CP3 | Server-Roles PR #97 (`VIEW_AUDIT_LOG` bit 23 y outbox enriquecido), Chat (`message.deleted_by_moderator`), Notification PR #26 (`ADR-004`), Gateway PR #28 y WebApp PR #82 (visor con filtro y diff en web y mobile) |
| 62 | Op | Reportar mensaje o usuario | 5 | ✅ | Final | Notification PR #52 (`POST/GET/PATCH /api/v1/servers/{id}/reports`, aviso `report` a los moderadores, un pendiente por persona y contenido; [ADR-010](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-010-reportes.md)), Server-Roles PR #127 (`/internal/servers/{id}/moderator-ids`), Chat PR #94 (`/internal/messages/{id}`), Gateway PR #39 (ruta `server-reports`) y WebApp PR #138 (reportar desde el mensaje y el perfil, y cola en los ajustes del servidor, en web y mobile) |
| 63 | Op | Filtro automático de palabras prohibidas | 3 | ✅ | Final | Server-Roles PR #117 (filtro por servidor, issue #115), Chat PR #83 y #85 (bloquea el mensaje) y WebApp PR #125 (administración en web y mobile) |
| 64 | Op | Silenciar notificaciones de un canal o servidor | 3 | ✅ | Final | Notification (issue #47), Chat y WebApp PR #115 y #121. Silencio por canal o servidor, aplicado antes de crear el aviso. [ADR-007](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-007-notificaciones-y-preferencias.md) de Notification |
| 65 | Op | Configurar preferencias de notificación | 3 | ✅ | Final | Notification PR #43 (issue #38; preferencias por motivo), WebApp PR #115 y #121 (preferencias en web, issue Notification #49). [ADR-007](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-007-notificaciones-y-preferencias.md) de Notification |
| 66 | Op | Notificaciones push | 5 | ✅ | Final | Notification PR #43 (issue #39): Expo Push en mobile y Web Push (VAPID) en la web, con interruptor general por usuario. [ADR-008](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-008-push.md) de Notification |
| 67 | Op | Centro de notificaciones con historial | 5 | ✅ | Final | Bandeja con historial en Notification (issue #48; Chat PR #79 publica `chat.message.created` y Server-Roles PR #112 resuelve destinatarios) y WebApp PR #115. [ADR 0017](adr/0017-notificaciones-in-app.md) |
| 68 | Op | Eliminar servidor desde el backoffice | 5 | ✅ | CP3 | Server-Roles PR #102, Chat PR #53, Voice PR #42, Gateway PR #31 y WebApp PR #86 (`servers.delete` en `ready` + cierre/redirección en vivo en web y mobile) |
| 69 | Op | Suspender servidor completo | 5 | ✅ | CP3 | Server-Roles PR #98 (`ADR-002-suspension-de-servidores`), Chat PR #51, Voice PR #40, Gateway PR #29 y WebApp PR #84 (`servers.suspend` en `ready` + bloqueo en web y mobile) |
| 70 | Op | Ver métricas de actividad de un servidor | 5 | ✅ | CP3 | `GET /api/v1/servers/:serverId/metrics` en Notification PR #28 (con `/internal/metrics/messages` en Chat PR #55 e `/internal/metrics/servers/{id}` en Server-Roles PR #103), Gateway PR #32, orquestador PR #36 y WebApp PR #89 (web y mobile) |
| 71 | Op | Ver métricas globales de la plataforma | 5 | ✅ | CP3 | `GET /api/v1/admin/metrics?from&to` (staff) en Notification (PR #27), que junta los conteos de Chat (PR #52) y de Server-Roles (PR #101); ruta `admin-metrics` en Kong (PR #30); pantalla en el backoffice (WebApp PR #85). [ADR 0014](adr/0014-metricas-globales-de-la-plataforma.md) |
| 72 | Op | Gráfico de crecimiento de miembros | 3 | ✅ | CP3 | Server-Roles: `ServerMemberEvent`, migración Alembic y endpoint `GET /servers/{id}/metrics/member-growth` con permisos de admin. Web y mobile: tarjetas de métricas, selector 7d/14d/30d, gráfico SVG y tooltip día a día (WebApp PR #79). [ADR 0012](../Server-Roles-Core-Service/docs/ADR-003-metricas-de-crecimiento-de-miembros.md) |
| 73 | Op | Exportar métricas a CSV | 3 | ✅ | CP3 | `GET` de exportación en Notification PR #37 (issue observabilidad #10) y WebApp PR #93 (web y mobile). [ADR-006](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-006-exportacion-metricas-csv.md) de Notification |
| 74 | Op | Estado de la plataforma e incidentes | 5 | 🟡 | CP3 | Web hecha: publicación, resolución y sugerencia automática desde `/readyz` en Notification (PR #25, ADR-003), Gateway PR #27, backoffice y banner/modal web (WebApp PR #81). **Falta el aviso en la app mobile** (issue observabilidad #12 abierto): el CA 1 pide que lo vean los usuarios autenticados en la aplicación |
| 75 | Op | Gestionar emojis personalizados del servidor | 5 | ✅ | Final | Server-Roles PR #118 y #121, y endpoint interno para validar emojis en reacciones (PR #119); Chat PR #86 y #87; WebApp PR #126, #127 y #128 (web y mobile). Issue Payments #25 cerrado el 02/12 |
| 76 | Op | Suscribirse a Plan Premium | 13 | ✅ | Final | Payments PR #41 (alta y renovación automática como pagos de la saga unificada, rechazo sin activar y vencimiento si falla la renovación; [ADR-011](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-011-plan-premium.md)), Server-Roles PR #126 (consume `premium.*` y aplica los emojis), Chat PR #93 (adjuntos de 50 MB y emojis) y WebApp PR #137 (suscripción, insignia y emojis Premium en web y mobile) |
| 77 | Op | Cancelar suscripción Premium | 3 | ✅ | Final | Payments PR #41 (`canceled`: no se renueva y los beneficios siguen hasta la fecha paga) y WebApp PR #137 |
| 78 | Op | Comprar puntos | 8 | ✅ | Final | Payments PR #31 (compra por saga, [ADR-009](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-009-saga-de-compra-de-puntos.md); billetera: [ADR-002](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-002-billetera-con-saldo-e-historial.md)) y WebApp PR #122. Pasarela simulada ([ADR-004](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-004-pasarela-de-pago-simulada.md)); Mercado Pago sigue abierto (Payments #39) |
| 79 | Op | Usar puntos para boostear un servidor | 13 | ✅ | Final | Payments PR #32 y #33 (boosts y publicador del outbox), Server-Roles PR #116 (aplica los niveles) y WebApp PR #122. [ADR-005](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-005-reglas-de-puntos-y-boosts.md) de Payments |
| 80 | Op | Ver beneficios de servidor boosteado | 3 | ✅ | Final | Payments PR #34 (lista los beneficios), Server-Roles PR #116, Chat PR #82 (adjuntos de 25 MB en servidores boosteados) y WebApp PR #122. [ADR-008](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-008-beneficios-aplicados-por-cada-servicio.md) de Payments |
| 81 | Op | Ver expediente de investigación de usuario o servidor | 5 | ✅ | Final | Notification PR #52 (`GET /api/v1/admin/cases/users/{id}` y `/servers/{id}`, solo staff; [ADR-009](https://github.com/discordia-g12/Notification-Audit-Metrics-Service/blob/develop/docs/ADR-009-expedientes-de-investigacion.md)), Auth-User PR #62, Server-Roles PR #127 y Chat PR #94 (internos), Gateway PR #39 (ruta `admin-cases`) y WebApp PR #138 (sección del backoffice, con suspender, reactivar y eliminar desde el expediente). Incluye los reportes de [Op#62] |

Notas sobre el checkpoint:
- [Op#38] está estimada por los commits, porque no tiene issue ni PR propio.
- [Op#39] cerró en el CP final: el backend y la web llegaron el 10/11 y el nombre y la descripción en mobile, el 25/11.
- [Op#59] y [Op#60]: el backend está del 15/10 y el aviso en la WebApp (#42) llegó el 27/10, el día del CP2.
- [O#16]: el backend cerró el 13/09; la paginación de la WebApp llegó el 27/10.

### Optativas por épica

| Épica | Hechas | Puntos hechos / disponibles |
|---|---:|---:|
| Usuarios | 2 / 3 | 10 / 12 |
| Perfil | 3 / 3 | 9 / 9 |
| Servidores | 2 / 2 | 8 / 8 |
| Canales | 1 / 1 | 2 / 2 |
| Mensajería | 8 / 8 | 35 / 35 |
| Canal de Voz | 5 / 5 | 34 / 34 |
| Roles y Permisos | 4 / 4 | 13 / 13 |
| Moderación | 5 / 5 | 19 / 19 |
| Notificaciones | 4 / 4 | 16 / 16 |
| Administración | 3 / 3 | 15 / 15 |
| Métricas | 4 / 5 | 16 / 21 |
| Monetización | 6 / 6 | 45 / 45 |

