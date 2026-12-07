# Decisiones de arquitectura generales

ADRs que afectan a más de un servicio. Las de un solo servicio están en el `docs/` de su repo. Formato y
cuándo escribir uno: [`GUIA-DOCUMENTACION.md`](../GUIA-DOCUMENTACION.md).

| N.º | Título | Resumen |
|---|---|---|
| [0001](0001-microservices-and-bounded-contexts.md) | Microservicios por bounded context | Seis servicios autónomos partidos por dominio |
| [0002](0002-backend-technology-stack.md) | Stack backend políglota | Python (FastAPI) y Node.js (Fastify) |
| [0003](0003-database-per-service-strategy.md) | Una base por servicio | PostgreSQL, MongoDB y Redis, sin bases compartidas |
| [0004](0004-asynchronous-communication-and-outbox-pattern.md) | Eventos con RabbitMQ y Outbox | Comunicación asíncrona por eventos, sin perderlos |
| [0005](0005-api-gateway-selection.md) | Kong como API Gateway | Punto de entrada único: auth, CORS y rate limiting |
| [0006](0006-real-time-messaging-and-websockets.md) | Mensajería en tiempo real | WebSockets con Redis Pub/Sub entre réplicas |
| [0007](0007-webrtc-voice-channel-topology.md) | Voz con SFU y LiveKit | Topología SFU en lugar de malla P2P |
| [0008](0008-distributed-consistency-and-saga-pattern.md) | Consistencia en pagos | Saga local, idempotencia y eventos de boost |
| [0009](0009-frontend-and-mobile-architecture.md) | Clientes web, backoffice y mobile | React 19, Expo y monorepo con `@discordia/core` |
| [0010](0010-acceso-administrativo-por-ssm.md) | Acceso administrativo por SSM | Sin puertos de administración abiertos |
| [0011](0011-mensajes-directos.md) | Mensajes directos | Conversaciones, solicitudes, inbox y bloqueo |
| [0013](0013-cambios-de-servidor-en-vivo.md) | Cambios de servidor en vivo | Aviso por el inbox de Chat al editar un servidor |
| [0014](0014-metricas-globales-de-la-plataforma.md) | Métricas globales | Notification agrega conteos de Chat y Server-Roles |
| [0015](0015-llamadas-privadas.md) | Llamadas privadas 1 a 1 | Sala de LiveKit por llamada, autorización en Chat |
| [0016](0016-minutos-de-actions-y-timeouts-del-ci.md) | Minutos de Actions y timeouts | Límite de tiempo en los jobs del CI |
| [0017](0017-notificaciones-in-app.md) | Notificaciones in-app | Evento `chat.message.created` y bandeja en Notification |
| [0018](0018-pagos-con-mercado-pago.md) | Pagos con Mercado Pago | Checkout de MP, confirmación por webhook, consulta y conciliación |

La 0012 (crecimiento de miembros) se movió a [Server-Roles, ADR-003](../../Server-Roles-Core-Service/docs/ADR-003-metricas-de-crecimiento-de-miembros.md) porque solo involucra a ese servicio.
