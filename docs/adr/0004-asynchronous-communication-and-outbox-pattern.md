# ADR 0004: Eventos asíncronos con RabbitMQ y Transactional Outbox

- **Estado:** Aceptado
- **Fecha:** 06/09/2026

## Contexto
Una acción de usuario suele afectar a varios servicios. Por ejemplo, banear a alguien tiene que cerrar sus sockets en Chat, sacarlo de Voz, auditarse y notificarse. Si el servicio que recibe el pedido llama a todos por HTTP en cadena:

- la latencia es la suma de todas las llamadas;
- todos tienen que estar disponibles en el mismo instante;
- si Notification o Auditoría se caen, el baneo falla.

## Decisión
1. **RabbitMQ como broker, con exchanges de tipo topic.** Cada servicio que publica tiene el suyo: `server.events` (Server-Roles y Chat), `user.events` (Auth) y `payments.events` (Payments). Las routing keys son de la forma `member.banned`, `role.updated`, `server.updated`, `user.suspended`, `server.boost_level_changed` o `chat.message.created`.
2. **Pub-sub entre servicios y work queue entre réplicas.** Cada servicio interesado tiene su propia cola durable (por ejemplo `chat_engine_events` o `notification_message_events`) enlazada a las routing keys que le importan. Las réplicas de un mismo servicio consumen de la misma cola.
3. **Transactional Outbox.** El servicio escribe el cambio y el evento en la misma transacción (tabla `outbox_events` en los servicios Postgres) y un worker publica con *publisher confirms* y marca como enviado. Chat, que usa Mongo, guarda el pendiente dentro del propio documento del mensaje y lo reintenta un relay ([ADR 0017](0017-notificaciones-in-app.md)).
4. **Consumidores idempotentes.** El broker entrega al menos una vez, así que cada evento lleva un `event_id` y el consumidor tiene que tolerar repetidos (por ejemplo, Notification deduplica por `(event_id, user_id)`).
5. **Errores.** Un evento que no se puede procesar va a una cola de mensajes muertos (`<cola>.dlq`) sin bloquear la principal. Hoy lo implementa Notification.
6. **Los eventos avisan, no transportan estado:** llevan ids, y los datos y permisos de cada uno salen de la API.
7. **HTTP síncrono solo cuando el cliente necesita el resultado para seguir,** por ejemplo el token de una sala de voz, o cuando la regla vive en otro servicio y tiene que regir en el acto (un bloqueo en un DM, [ADR 0011](0011-mensajes-directos.md)). El login no es uno de esos casos: lo resuelve Auth0 (ADR-001 del Gateway).

> Nota (11/2026): `chat.message.created` se implementó con el contrato del [ADR 0017](0017-notificaciones-in-app.md). Sale para cada mensaje de DM, de canal y cada respuesta de hilo.

## Alternativas descartadas
- **HTTP síncrono encadenado:** acoplamiento temporal, latencia acumulada y fallas en cascada.
- **Apache Kafka:** el streaming con retención larga no hace falta, y su operación (particiones, offsets, KRaft) es desproporcionada para este alcance.
- **Redis Pub/Sub como broker global:** la entrega es efímera y no hay colas durables: si el consumidor está caído, pierde el evento. Redis se usa solo para repartir mensajes de WebSocket entre réplicas de Chat.

## Consecuencias
- **Positivas:**
  - Si Notification o Auditoría se reinician, el flujo principal sigue funcionando.
  - Las colas absorben picos y escalar un consumidor es levantar otra réplica.
- **Negativas:**
  - Consistencia eventual entre el cambio y su efecto en los otros servicios.
  - Hay un broker más que operar (nodo infra) y las DLQs hay que revisarlas a mano desde el panel de RabbitMQ.
