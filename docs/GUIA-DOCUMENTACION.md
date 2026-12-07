# Guía de documentación

Cómo se documenta cada repo de `discordia-g12`. Vale para READMEs y ADRs.

## Reglas generales

- **Auto-contenida:** quien clona solo ese repo tiene que poder levantarlo y entenderlo. Lo que es de otro
  repo se enlaza con URL de GitHub, no se copia.
- **Sin inventar:** cada comando, variable, puerto o ruta tiene que existir en el código. Si algo no está
  hecho, se dice "pendiente", no se describe como si estuviera.
- **Corta:** frases directas, sin introducciones ni relleno. Tablas para variables, endpoints y
  comparaciones. Un README pasa de ~150 líneas solo si hay una razón.
- **Un tema, un lugar:** el README cubre qué es y cómo se levanta. El detalle de una función va en el
  README de su app o en `docs/`, y el porqué de una decisión, en un ADR.
- Español, sin documentos de trabajo versionados (TODOs, planes, notas de sesión).

## README

Secciones en este orden. Se omite la que no aplica; no se agregan otras sin necesidad.

```markdown
# <Nombre del repo>

Una o dos líneas: qué es y qué parte de Discordia cubre. Enlace a la arquitectura general
(`discordia-orchestrator/docs/ARQUITECTURA.md`).

## Stack
Lenguaje, framework, base de datos, mensajería. Una línea cada uno.

## Requisitos
Versiones (Node, Python, Docker) y qué otros servicios tienen que estar levantados.

## Correr en local
Comandos copiables, en orden, desde un clone limpio hasta la app respondiendo.
Cómo saber que anda (URL, health check).

## Configuración
Tabla: Variable | Default | Descripción. Solo las que existen en `.env.example` o en el código.

## Tests
Cómo correr tests, lint y typecheck.

## API
Servicios: dónde está el Swagger/OpenAPI (`/docs`, archivo) y una tabla corta de recursos.
Eventos que publica y consume (RabbitMQ).

## Deploy
CI y CD en dos o tres líneas, con enlace al workflow.

## Documentación
Lista de ADRs y otros docs del repo, con una línea cada uno.
```

## ADR

- Archivo `docs/ADR-NNN-titulo-en-kebab.md` (tres dígitos, numeración propia de cada repo). Las decisiones
  que cruzan servicios van en `discordia-orchestrator/docs/adr/`, numeradas `NNNN-titulo.md`.
- Solo decisiones de diseño que costaría revertir o que alguien podría discutir: modelo de datos,
  comunicación entre servicios, seguridad, tecnología. Una funcionalidad sin alternativa real no es un ADR.
- Hasta ~80 líneas. El detalle de implementación (endpoints, campos) va en el README o en el OpenAPI.

```markdown
# ADR-NNN: <Decisión en pocas palabras>

- **Estado:** Aceptado | Reemplazado por ADR-MMM | Deprecado
- **Fecha:** DD/MM/AAAA

## Contexto
El problema y las restricciones que obligan a decidir. Historia de la consigna si aplica.

## Decisión
Qué se decidió, en concreto.

## Alternativas descartadas
- **<Alternativa>:** por qué no.

## Consecuencias
- Positivas y negativas: qué se gana, qué cuesta, qué queda pendiente.
```
