# ADR 0007: Voz con topología SFU y LiveKit

- **Estado:** Aceptado
- **Fecha:** 06/09/2026

## Contexto
La voz es la funcionalidad de mayor riesgo técnico. Tiene que permitir hablar en vivo en un canal de servidor o en una llamada privada, silenciarse, ver quién habla y compartir pantalla o video, en web y en mobile.

## Decisión
Una **SFU (Selective Forwarding Unit) con LiveKit**, desplegada como contenedor en el nodo realtime.

- **Topología:** la SFU recibe un stream por participante y lo redistribuye sin recodificar, así la subida de cada cliente no crece con la cantidad de participantes.
- **Señalización y permisos:** `Voice-Signaling-Session-Service` valida los permisos del usuario y firma un token de LiveKit (JWT con la sala y lo que puede publicar). El cliente se conecta directo a la SFU con ese token: `livekit-client` en la web y `@livekit/react-native` en mobile ([ADR-001 de la WebApp](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-001-voz-en-mobile.md)).
- **Quién habla y silencios:** salen de los eventos del SDK de LiveKit. Quién está en cada canal lo mantiene Voice en Redis a partir de los webhooks de LiveKit ([ADR-002 de Voice](https://github.com/discordia-g12/Voice-Signaling-Session-Service/blob/develop/docs/ADR-002-presencia-de-voz-por-websocket.md)).

## Alternativas descartadas
- **Malla P2P:** las conexiones crecen como N·(N−1)/2 y con más de 3 participantes en mobile se agotan CPU y batería.
- **MCU:** mezcla el audio en un solo stream, pero exige transcodificación pesada en el servidor, con mucha CPU y latencia.
- **Mediasoup autohospedado:** más control, pero hay que configurar a mano puertos UDP, STUN/TURN y los sockets nativos, con riesgo para los plazos.

## Consecuencias
- Baja el riesgo técnico y hay soporte para web y React Native.
- Es un componente de infraestructura más, con puertos de media propios (7881/tcp y 7882/udp, [ADR 0010](0010-acceso-administrativo-por-ssm.md)).
- En mobile la voz exige un development build de Expo: no anda en Expo Go.
