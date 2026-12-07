# ADR 0009: Arquitectura de los clientes web, backoffice y mobile

- **Estado:** Aceptado. Actualizado el 05/12/2026: Tailwind se descartó (CSS Modules y tokens, ADR-002 de la WebApp), el repo pasó a monorepo con `@discordia/core` (ADR-005) y mobile no usa React Navigation (no figura en el código)
- **Fecha:** 06/09/2026

## Contexto
Hay tres clientes: mobile, web y backoffice de staff. Tienen que compartir conceptos de diseño y lógica, manejar bien los estados de red (carga, error, reintento) y permitir que seis personas trabajen en paralelo.

## Decisión
- **Web y backoffice:** React 19, TypeScript y Vite.
- **Mobile:** React Native con Expo (TypeScript). No usa React Navigation: el código de la app no lo importa.
- **Estado:** TanStack Query para datos del servidor (reintentos, invalidación de caché, estados de carga y error) y Zustand para el estado de interfaz.
- **Un monorepo** (`Discordia-WebApp`, npm workspaces) con `apps/web`, `apps/backoffice`, `apps/mobile`, `packages/core` (`@discordia/core`: cliente de la API, hooks, sesión, tiempo real, voz) y `packages/tokens`. Lo que depende de la plataforma entra por adaptadores ([ADR-005](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-005-monorepo-y-core-compartido.md)).
- **Lenguaje visual propio:** tokens de diseño compartidos y componentes en CSS Modules en la web, con la misma API en React Native ([ADR-002](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-002-lenguaje-visual.md)).
- **Tiempo real:** un cliente único en `@discordia/core` sobre el caché de React Query ([ADR-006](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-006-cliente-de-tiempo-real.md)).

## Alternativas descartadas
- **Redux:** boilerplate innecesario; TanStack Query y Zustand cubren lo que hace falta.
- **Flutter para mobile:** exige aprender Dart, mientras que React Native comparte TypeScript y React con la web.
- **Tailwind CSS** (decisión original de este ADR): se reemplazó por el sistema de tokens y CSS Modules del ADR-002 de la WebApp.

## Consecuencias
- Un solo lenguaje y una sola versión de React en los tres clientes, con la lógica en `@discordia/core`.
- Las librerías nativas (por ejemplo WebRTC) obligan a usar un development build de Expo en mobile ([ADR-001 de la WebApp](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-001-voz-en-mobile.md)).
- Cada plataforma implementa su propio catálogo de componentes, con los mismos nombres y props.
