# ADR 0001: Microservicios por bounded context

- **Estado:** Aceptado
- **Fecha:** 06/09/2026

## Contexto
Discordia cubre dominios distintos: identidad y usuarios, servidores y roles, mensajería en tiempo real, voz con WebRTC, monetización y moderación/auditoría para staff. El equipo es de 6 personas y la consigna exige servicios desacoplados, al menos dos lenguajes y una base de datos independiente por servicio, sin monolito.

## Decisión
Microservicios partidos por bounded context (DDD), en 6 servicios:

| Servicio | Responsabilidad |
|---|---|
| `Auth-User-Service` | Usuarios, perfiles, amistades y bloqueos |
| `Server-Roles-Core-Service` | Servidores, canales, roles, permisos y moderación de servidor |
| `Chat-Engine-Service` | Mensajes, DMs, hilos, presencia y WebSockets de chat |
| `Voice-Signaling-Session-Service` | Salas y llamadas de voz, token de LiveKit |
| `Payments-Monetization-Service` | Puntos, boosts y compras |
| `Notification-Audit-Metrics-Service` | Notificaciones, auditoría, métricas y estado de la plataforma |

Cada servicio es dueño de su base y se despliega por separado (su propio Dockerfile). Se comunican por HTTP (OpenAPI, a través del Gateway) y por eventos en RabbitMQ. Se suman el Gateway (Kong), la WebApp y la observabilidad, que no son bounded contexts de negocio.

## Alternativas descartadas
- **Monolito modular:** simplifica el despliegue, pero incumple la consigna y obliga a escalar juntos el WebSocket de chat y los servicios CRUD.
- **Nano-servicios (12 o más):** la sobrecarga operativa y de pruebas locales no es manejable para 6 personas.

## Consecuencias
- Cada integrante puede trabajar en un servicio sin pisar a los demás, y Chat y Voz escalan aparte de los transaccionales.
- Hay consistencia eventual y flujos distribuidos que resolver (ADR 0004 y 0008).
- La observabilidad y el despliegue local son más complejos: se resuelven con Docker Compose y con el stack de observabilidad.
