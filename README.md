# futbol-libre

Juego de fútbol 3D local para navegador, con la sensación de una retransmisión de PES 2010 y clubes completamente ficticios. El partido usa el motor físico real y el renderizador Three.js real.

## Cómo jugar

Elige clubes, ajusta la formación y entra al campo. `WASD` mueve al jugador; `J` pasa o presiona; `K` hace un pase filtrado; `I` centra o entra a ras; `L` tira o hace una entrada; `Q` cambia de jugador; `Shift` activa el sprint. `Esc` pausa.

## Desarrollo local

Requisitos: Node.js compatible con `pnpm@11.3.0`.

```bash
pnpm install
pnpm dev
```

Para comprobar el bundle de producción:

```bash
pnpm build
pnpm --filter @futbol/web preview --host 127.0.0.1 --port 4174
```

Abre `http://127.0.0.1:4174/`. Vercel usa el mismo build y publica `apps/web/dist` (configurado en [`vercel.json`](vercel.json)).

## Pruebas

```bash
pnpm -r test
pnpm typecheck
pnpm --filter @futbol/web smoke
```

El smoke de Playwright recorre los menús, monta Three.js, verifica saque de centro, avance del reloj, movimiento y posesión del balón, seguimiento de cámara, radar, marcador y ausencia de errores de consola. También guarda capturas en [`apps/web/screenshots/`](apps/web/screenshots/).

La medición del partido real a canvas completo en Chromium headless da **3.3 FPS** en este entorno. El límite es WebGL por software (sin GPU disponible), más 22 rigs de jugadores, sombras, interpolación y HUD; no representa el techo de un navegador con GPU. El bundle avisa además de un chunk Three.js de más de 500 kB.

## Arquitectura

- `packages/core`: contrato compartido, tipos, constantes y estado del partido.
- `packages/match`: simulación física y reglas reales, expuesta por `createMatchEngine`.
- `packages/render`: escena Three.js, cámara de retransmisión, HUD y radar, expuesta por `createRenderer`.
- `packages/game`: IA, mandos, tácticas y datos de equipos.
- `apps/web`: menús, configuración, bucle fijo de simulación e integración en `src/wire.ts`.

## Pendiente

- Medir y optimizar el renderizador en hardware GPU real; hoy la verificación automatizada usa WebGL por software.
- Dividir el chunk de Three.js con carga diferida si el tiempo de descarga pasa a ser prioritario.
