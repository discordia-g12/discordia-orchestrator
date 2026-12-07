# ADR 0017: Notificaciones in-app entre Chat y Notification

- **Estado:** Aceptado
- **Fecha:** 23/11/2026

## Contexto
La historia "Responder en un hilo" pide, en su CA5, avisarle a quien participa de un hilo cuando otro responde,
"según sus preferencias de notificación". Detrás viene una épica de notificaciones: silenciar un canal o un
servidor, elegir el nivel de aviso por canal o servidor, notificaciones push y un centro de notificaciones con
historial.

Hasta ahora no había notificaciones:

- Notification-Audit-Metrics-Service tenía auditoría, métricas y estado, pero ni bandeja ni preferencias. Kong
  ya le enrutaba `/api/v1/notifications` y respondía `404`.
- Chat solo publicaba `message.deleted_by_moderator`. El `chat.message.created` que planteaba el ADR 0004 para
  las menciones nunca se hizo.
- El tiempo real vive en Chat: cada cliente tiene abierto el socket `inbox:<usuario>` (ADR 0006 y ADR 0011).

Lo que hay que decidir es qué servicio sabe qué, cómo viaja el aviso y cómo se garantiza que no se pierda, de
forma que la épica sume casos sin cambiar el contrato.

## Decisión

1. **Chat decide quién participa de un hilo; Notification decide a quién avisar.** Chat saca al autor de la respuesta y, en un servidor, a quienes ya no son miembros (`/internal/servers/{id}/member-ids` de Server-Roles). Notification es dueño de las preferencias y de la bandeja, y Chat nunca las lee.
2. **Evento `chat.message.created`** en el exchange `server.events`. Sale por cada mensaje de DM, de canal de servidor (con o sin menciones, para el nivel `all`) y cada respuesta de hilo con alguien a quien avisar. El contrato es general, para que la épica lo reutilice sin versionarlo:

   ```
   event_id, event_type, server_id (null en un DM), channel_id, thread_id (o null), message_id, author_id,
   thread_participant_ids, mention_user_ids, mention_role_ids, mention_everyone, is_dm, preview (140),
   created_at, recipient_ids (opcional)
   ```

   `recipient_ids` solo viaja en un mensaje de DM (participantes menos el autor); un consumidor que no lo conoce lo ignora. En un canal de servidor Chat no nombra destinatarios: quién pidió `all` lo busca Notification en sus preferencias.
3. **No se pierde: outbox de Chat.** Lo pendiente se guarda en el propio documento del mensaje (`outbox`), en la misma escritura, que en Mongo es atómica. Se publica con *publisher confirms* y un relay reintenta con backoff y el mismo `event_id` ([ADR-007 de Chat](https://github.com/discordia-g12/Chat-Engine-Service/blob/develop/docs/ADR-007-hilos.md)). Es el mismo objetivo que el outbox de Server-Roles (ADR 0004), con la forma que permite Mongo.
4. **Notification absorbe los repetidos.** Cada aviso es único por `(event_id, user_id)`. Tiene una cola propia `notification_message_events`, separada de la de auditoría, con DLQ (`<cola>.dlq`) y `prefetch(10)`: un evento inválido o un error de base va a la DLQ, sin reencolar.
5. **Preferencias** por `server`, `channel` o `thread`. El nivel (`all`, `mentions`, `none`; `null` hereda) y el silencio (`muted`, `muted_until`) son campos distintos, así reactivar no pisa el nivel elegido. Se aplica la más específica (hilo, canal, servidor, default: `mentions` en un servidor, `all` en un DM). Un silencio vigente silencia todo lo de abajo.
6. **La bandeja en Postgres es la fuente de verdad.** Retención: 30 días las leídas, 90 el resto.
7. **Aviso en vivo.** Notification llama a `POST /internal/inbox/events` de Chat (mismo nodo) con `NOTIFICATION_CREATED`, en lotes de 10 usuarios. La ruta exige `X-Internal-Token` (`INTERNAL_API_TOKEN`, compartido entre Chat, Voice y Notification): antes la protegía solo la red y, al aceptar avisos, cualquiera que llegara al 3000 de realtime podía mostrarle una notificación falsa a cualquiera. El evento no lleva el id del aviso ni el usuario: el cliente vuelve a pedir la bandeja, que además refresca cada 60 s y al volver el foco.

## Alternativas descartadas
- **Todo en Chat (seguir el hilo, contador de no leídos de hilos):** las preferencias y la bandeja son de Notification (ADR 0001), y la épica pide push e historial: Chat crecería con algo que no es del chat.
- **Que Chat lea las preferencias y mande solo a quienes avisar:** Chat consultaría a Notification en cada mensaje, en el camino de escribir.
- **WebSocket propio en Notification:** duplica Redis, reconexión y una ruta más en Kong; el inbox de Chat ya está abierto en todos los clientes.
- **Mandar a todos los miembros en el evento:** no escala con servidores grandes ni con `@everyone`.
- **Publicar sin outbox:** una caída entre guardar y publicar, o RabbitMQ caído, pierde el aviso.
- **Un nivel `muted` en lugar de un campo aparte:** reactivar no sabría a qué nivel volver.

## Consecuencias
- Con Chat caído, los avisos se guardan igual y se ven al refrescar: Notification solo depende de Chat para el aviso en vivo.
- `INTERNAL_API_TOKEN` es un secreto más en el `nodes.env` de realtime. Mientras esté vacío, Chat no lo exige (modo de transición, ver `deploy/README.md` del orquestador): hay que cargarlo y después volverlo obligatorio.
- Las DLQs no se vacían solas: se revisan desde el panel de RabbitMQ.
- RabbitMQ recibe un `chat.message.created` por mensaje escrito (nodo infra, `t3.micro`). Hay que medirlo con carga real.
- Puntos de extensión sin cambiar el contrato: menciones, DMs y nivel `all` (Notification suma candidatos `mention` y `dm`; `@everyone` y menciones de rol exigen pedir los miembros a Server-Roles), silenciar y preferencias por canal (el modelo ya las cubre, falta la interfaz), push (un paso más en la entrega, con tokens de dispositivo) y centro de notificaciones (la misma bandeja).
