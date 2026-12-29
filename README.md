# Faro — Finanzas personales

Tu copiloto financiero local, con estilo minimalista y amigable (inspiración Revolut): gastos, ingresos, transferencias, inversiones, **metas de ahorro** y **pagos domiciliados**, todo integrado en un plan mensual, con un **asesor por motor de reglas** (sin IA) y notificaciones. PWA instalable, **multidivisa** (MXN, USD y EUR como principales), datos 100 % en tu dispositivo (IndexedDB), sin cuentas ni servidores.

## Comandos

```bash
npm run dev       # desarrollo en http://localhost:5173
npm run build     # typecheck + build de producción en dist/
npm run preview   # sirve dist/ (con service worker y modo offline)
npm run deploy    # prepara un PR de publicación (ver «Publicar»)
```

## Cómo funciona

- **Todo movimiento entra en el plan**: los gastos descuentan del presupuesto de su categoría; las inversiones y las transferencias a cuentas de ahorro o metas suman a «Ahorro e inversión» del plan mensual.
- **Panel modular**: en Inicio → «Personalizar panel» se reordenan y ocultan los módulos (en escritorio, a dos columnas); el layout persiste en `settings.panelLayout`.
- **Metas de ahorro ("cajitas" al estilo Nu/Ualá)**: cuentas de tipo `ahorro` con `goal` (emoji, objetivo, fecha). El asesor calcula cuánto apartar al mes para llegar a la fecha.
- **Pagos domiciliados** (`src/lib/recurrents.ts`): mensuales/semanales/anuales. Al abrir la app se registran los vencidos (catch-up) con ids deterministas `rec@fecha` — inmunes a duplicados por doble ejecución o dos pestañas. El asesor simula el calendario de cargos e ingresos y avisa si el saldo va a quedar en negativo.
- **Multidivisa** (`src/lib/fx.ts`): cada cuenta y activo tiene su moneda; los totales, el plan y el asesor se expresan en la moneda base. Tipos de cambio **manuales** (editable en Ajustes; la app no llama a internet). Transferencias/aportaciones entre monedas guardan `amountTo` (lo que llega en destino).
- **El asesor** (`src/advisor/rules.ts`): 11 reglas deterministas — ritmo de gasto proyectado, presupuestos 80 %/100 %, regla 50/30/20, fondo de emergencia, tasa de ahorro, concentración de cartera, gastos inusuales, pagos recurrentes sin domiciliar, registro al día, ritmo de cada meta y saldo insuficiente para próximos cargos. Cada señal guarda su fórmula (`calc`) y se muestra en la app.
- **Navegación**: cada pantalla tiene su dirección (`#plan`, `#actividad`…), así que «atrás» vuelve a la anterior. Barra inferior en el celular y lateral desde 960 px.
- **Diálogos y avisos**: `Modal` usa `<dialog>` nativo (foco, Escape y gesto «atrás»); `src/lib/feedback.ts` muestra avisos breves (`showToast`, con «Deshacer») y confirmaciones (`askConfirm`).
- **Notificaciones**: campana in-app; notificaciones del sistema con permiso; revisión en segundo plano vía *Periodic Background Sync* (`public/sw.js`) con la PWA instalada.
- **Copia de seguridad**: Ajustes → Exportar/Importar (JSON con todo).
- Los importes se guardan en **céntimos** (enteros) para evitar errores de coma flotante.
- **Importes en formato mexicano**: `1,500` y `1,500.00` son mil quinientos; una coma que no puede ser de miles se lee como decimal (`12,50`).

## App publicada

**https://pipoguardians-commits.github.io/faro/** (GitHub Pages, rama `gh-pages`, que solo contiene la compilación). El código fuente está en `develop` y es público; tus datos financieros nunca salen de tu dispositivo, y las copias exportadas (`faro-copia-*.json`) no deben subirse al repositorio.

- **Instalar en el celular**: abre la URL en Chrome (Android) → menú ⋮ → «Instalar app» / «Añadir a pantalla de inicio». En iPhone y iPad: Compartir → «Agregar a Inicio» (en Safari puede estar en el menú «···»).
- **iPhone y iPad** (`src/lib/ios.ts`): conviene instalarla antes de apuntar nada. En una pestaña, iOS puede borrar los datos tras 7 días sin usar Faro, y la app instalada guarda los suyos aparte (se pasan con Exportar/Importar). Los avisos necesitan la app instalada e iOS 16.4, y llegan al abrirla.

## Publicar

Nadie escribe directamente en `gh-pages` ni usa `push --force`.

1. Integra los cambios en `develop` mediante un PR con la CI en verde. Sube `version` en `package.json` para verlo en Ajustes → Acerca.
2. Ejecuta `npm run deploy`. Compila `origin/develop` en una carpeta temporal limpia (los cambios locales no cuentan) y sube una rama `publicar/v…` que parte de `gh-pages`.
3. Abre el PR a `gh-pages` con el enlace que muestra. La CI recompila el commit indicado en `version.json`, comprueba que la publicación es idéntica y prueba la app en Chromium.
4. Al integrarlo, Pages publica en 1-2 minutos y la app instalada se actualiza al abrirla. `/faro/version.json` indica qué commit está publicado.

No abras un PR directo de `develop` a `gh-pages`: subiría la fuente en lugar de la app, y la CI lo rechaza.

**Revertir:** usa «Revert» en el PR de publicación e integra el PR que crea; `gh-pages` vuelve a los archivos anteriores. También puedes publicar un commit anterior de `develop` posterior a este sistema con `npm run deploy -- <SHA>`. Los datos guardados en el dispositivo no se tocan en ningún caso.

## Estructura

```
src/
  db.ts               esquema Dexie v2 (migración incluida), datos por defecto y demo
  types.ts            modelos (cuentas+metas, movimientos, activos, domiciliados, divisas…)
  advisor/rules.ts    el motor de reglas del asesor (11 reglas)
  lib/data.ts         lectura única de las tablas, compartida por todas las pantallas
  lib/feedback.ts     avisos breves y confirmaciones
  lib/fx.ts           divisas y tipos de cambio manuales
  lib/recurrents.ts   motor de pagos domiciliados (ocurrencias + catch-up idempotente)
  lib/finance.ts      agregados financieros (conscientes de divisa)
  notifications.ts    permisos, service worker, periodic sync
  components/         pantallas + módulos (Dashboard modular, Metas, Domiciliados…)
public/sw.js          caché offline + notificaciones en segundo plano; una versión nueva solo sustituye
                      a la guardada cuando están todos sus archivos
tests/                pruebas en Chromium (interfaz, sin conexión y estrés) y del despliegue
```
