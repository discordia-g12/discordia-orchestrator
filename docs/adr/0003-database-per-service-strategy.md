# ADR 0003: Una base de datos por servicio y persistencia políglota

- **Estado:** Aceptado
- **Fecha:** 06/09/2026

## Contexto
Los datos tienen perfiles distintos: relacionales y transaccionales (usuarios, servidores y roles, saldos y compras), documentos de alto volumen (mensajes con adjuntos, reacciones y menciones) y estado efímero (presencia, salas de voz, pub/sub entre réplicas). La consigna prohíbe compartir una base entre servicios y pide al menos una SQL y una NoSQL.

## Decisión
Database-per-service: cada servicio es el único dueño de su almacén, y ninguno accede a la base de otro. La interacción entre dominios es por API o por eventos de RabbitMQ.

| Motor | Servicios | Uso |
|---|---|---|
| PostgreSQL | Auth, Server-Roles, Payments, Notification (una base por servicio: `auth_db`, `server_roles_db`, `payments_db`, `notification_db`) | Integridad referencial, transacciones y outbox |
| MongoDB 7 | Chat | Mensajes como documentos autocontenidos, paginados por canal y fecha |
| Redis 7 | Chat, Voice (y el rate limiting de Kong) | Pub/sub entre réplicas de Chat, presencia y estado efímero de salas y llamadas |

En producción las cuatro bases de Postgres están en un RDS y el historial del chat en MongoDB Atlas (ver `ARQUITECTURA.md` del orquestador). Los eventos entre servicios se publican con Transactional Outbox (ADR 0004).

## Alternativas descartadas
- **Base compartida:** acopla los despliegues, es un punto único de falla e incumple la consigna.
- **Todo en PostgreSQL:** obliga a normalizar el historial en varias tablas con joins en lectura, o a guardar JSON opaco, y no cumple el requisito de una base NoSQL.
- **Cassandra / ScyllaDB para el chat:** su operación (nodos, particionado, tombstones) es desproporcionada para el alcance del TP.

## Consecuencias
- Cada base se escala y evoluciona por separado, y una falla queda aislada.
- No hay joins entre servicios: la información compartida es eventualmente consistente. Chat guarda solo el `authorId` del mensaje, no una copia del perfil.
- Hay más piezas que levantar en desarrollo; se resuelve con Docker Compose (`deploy/docker-compose.yml`).
