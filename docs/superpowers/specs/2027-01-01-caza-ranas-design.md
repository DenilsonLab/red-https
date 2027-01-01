# Caza de ranas: juego multijugador en Blood

Aprobado el 2027-01-01 en la conversación ("Todos contra todos").

## Intención
Un juego 2D multijugador hecho con piezas propias en Blood, cada una en su proyecto para usarla en otros.

## Proyectos
| Proyecto | Qué hace |
|---|---|
| `redraw` (ya existe) | Dibuja. No se modifica |
| `red-sync` | Salas, jugadores, reconexión y envío del estado. No sabe nada de ranas: cada juego le conecta sus reglas |
| `caza-ranas` | Reglas, dibujos, página y el programa servidor |
| `red-https` | Sirve archivos estáticos por HTTPS |

## El juego
- Estanque visto desde arriba, de 2 a 8 jugadores, todos contra todos. Salas con código de 4 letras.
- Teclado o dedo para moverse. La red tarda 1 s en recargarse.
- Las ranas saltan y huyen. Verde: 1 punto. Dorada, más rápida: 3.
- 90 s. Gana quien tenga más puntos. 10 s para volver tras un corte.

## Sincronización
- El servidor decide todo. El navegador manda teclas, nunca posiciones ni puntos.
- El movimiento propio se predice en el navegador con las mismas reglas y se corrige con cada estado.

## red-https
- `red-https --root public --cert cert.pem --key key.pem --port 8443`. Solo escucha en la propia máquina por defecto.
- Archivos en memoria, gzip previo de HTML, CSS y JS, ETag y 304, un hilo por núcleo. Cambiar un archivo exige reiniciar.
- Solo TLS 1.3, GET y HEAD. Sin archivos ocultos ni enlaces simbólicos. Límites de tamaño, tiempo y conexiones.
- HSTS, `nosniff` y CSP. La CSP se puede cambiar para permitir el juego y su conexión.
- Límites: HTTP/1.1 e IPv4.

## Enfoques
- **Cifrado: AWS-LC (elegido)**, auditado. El TLS propio de Blood no lo está.
- **Servidor con las reglas dentro (elegido).** Uno que solo reenvíe mensajes es más simple, pero obliga a confiar en cada jugador.
- **Bucle propio en `red-sync` (elegido).** El servidor HTTP de Blood responde 501 a un WebSocket cifrado.

## Decisiones del constructor
- Un solo hilo para todas las salas. 30 pasos por segundo y 15 estados por segundo.
- Posiciones con enteros, para que navegador y servidor calculen lo mismo.
- Si la página viene de otro dominio, el servidor de partidas la rechaza salvo que se permita.
