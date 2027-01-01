---
name: red-https
description: Úsala cuando un proyecto necesite servir una carpeta de archivos estáticos (HTML, CSS, JavaScript, WebAssembly) por HTTPS con red-https, en este ordenador o detrás de un proxy; cuando un programa en Blood use red_https como biblioteca; o cuando red-https no arranque, el navegador no confíe en su certificado o su política de seguridad de contenido bloquee una página.
---

# red-https

Archivos estáticos por HTTPS: todo en memoria, solo TLS 1.3, cabeceras estrictas. Es un programa de línea de comandos y también una biblioteca de Blood. Comprobado en Linux x86-64 con Blood 0.0.29.

## Compilar y arrancar

Necesita Blood 0.0.29, `clang`, y `curl` con acceso a la red la primera vez (descarga AWS-LC). OpenSSL 3 solo hace falta para el certificado local. El repositorio es privado, así que git necesita acceso a él.

```bash
git clone https://github.com/DenilsonLab/red-https.git && cd red-https
blood build red_https_cli.main --release -o out/red-https
scripts/dev-cert.sh out/cert
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem
```

El binario no necesita el repositorio ni Blood: ejecútalo desde cualquier proyecto con su propio `--root`.

| Opción | Por defecto | |
|---|---|---|
| `--root CARPETA` | obligatoria | Se lee una vez al arrancar. Reinicia después de cualquier cambio |
| `--cert ARCHIVO`, `--key ARCHIVO` | obligatorias | PEM. El certificado puede ser una cadena |
| `--port PUERTO` | 8443 | |
| `--csp POLÍTICA` | solo el propio sitio | Sustituye la política entera, no añade a ella |
| `--threads N` | 0, uno por núcleo | 64 como mucho |
| `--public` | no | Escucha en todas las interfaces IPv4 y envía HSTS por un año. Sin ella, solo `127.0.0.1` |

HSTS vale para el dominio en todos los puertos, y los navegadores lo recuerdan: no uses `--public` para trabajar en `localhost`.

## Certificado local

`scripts/dev-cert.sh CARPETA` escribe `cert.pem`, `key.pem` y `ca.pem`, para `localhost` y `127.0.0.1`, válidos 90 días. Cada ejecución crea una autoridad nueva, así que hay que volver a confiar en el nuevo `ca.pem`. Deja la carpeta fuera de `--root` y de git.

No desactives la verificación. Pásale la autoridad al cliente: `--cacert out/cert/ca.pem` en curl, `NODE_EXTRA_CA_CERTS=out/cert/ca.pem` en Node. Para Chromium en Linux, `certutil -d sql:$HOME/.pki/nssdb -A -t C,, -n "red-https local" -i out/cert/ca.pem`; eso cambia el sistema del usuario, así que pregunta antes.

## Política de seguridad de contenido

Por defecto una página no puede usar scripts ni estilos incrustados, imágenes `data:`, WebAssembly, otros sitios ni un WebSocket en otro puerto. Primero pasa el código incrustado a archivos. Si la página necesita más, parte de esta, que conserva las protecciones que `default-src` no cubre, y añade solo lo que la consola del navegador diga que está bloqueado:

```bash
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem --csp "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' wss://localhost:9443; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
```

Ahí `script-src` permite WebAssembly, y `connect-src` un servidor WebSocket. Para imágenes `data:` añade `img-src 'self' data:`. La dirección del WebSocket debe ser `wss://`, y su certificado también tiene que ser de confianza. red-https no sirve WebSockets. Las demás cabeceras no se pueden cambiar: no hay `Cross-Origin-Embedder-Policy`, así que `crossOriginIsolated` es false y los hilos de WebAssembly no funcionan.

## Como biblioteca de Blood

Tres archivos de un proyecto `app`. Para actualizar, cambia `rev`: un hash completo de un commit de `main` (uno corto se rechaza, y no hay etiquetas). Primero `workspace.blood`, el único sitio para las concesiones:

```blood
Workspace {
    members: ["app"]
    grants: [
        Grant { via: ["red_https", "http"], source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Grant { via: ["red_https", "http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["red_https", "http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
```

`app/package.blood`:

```blood
Package {
    name: "app"
    entry: "app.main"
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]
    deps: [
        Dep {
            name: "red_https"
            source: .Git { url: "https://github.com/DenilsonLab/red-https.git", rev: "2f90bcb140fe53829f6d0a25c7e9663b8a878e8a", path: "red_https" }
            caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
        }
        Dep { name: "tls", source: .Blood, caps: [.Fs] }
        Dep { name: "tls.awslc", source: .Blood, caps: [.Fs, .Random], allow_ffi: true }
    ]
}
```

`app/main.blood` (solo `main` puede proveer `tls.awslc.Sys`):

```blood
namespace app

priv struct Stop { why: str }

fn main() -> u8 needs { std.sys.Clock, std.sys.Fs, std.sys.Net, std.sys.Poll, std.sys.Random, std.sys.Signals, std.sys.Stdio } {
    try {
        let site = red_https.Site.load("public") catch { u => fail Stop { why: u.why() } }
        // A file made by the program, next to those of the folder.
        site.add("/version.json", std.bytes.of_str("{\"version\": 1}")) catch { u => fail Stop { why: u.why() } }
        let cert = std.sys.Fs.read("cert/cert.pem") catch { _ => fail Stop { why: "can't read cert/cert.pem" } }
        let key = std.sys.Fs.read("cert/key.pem") catch { _ => fail Stop { why: "can't read cert/key.pem" } }
        provide { tls.awslc.Sys, tls.awslc.Live, std.tasks.PoolTasks } {
            red_https.serve(site, red_https.Config { cert: move cert, key: move key, threads: 4 }) catch { _ => fail Stop { why: "can't serve: check the port, the certificate and the key" } }
        }
        0
    } catch {
        Stop { why } => { std.sys.Stdio.eprintln("app: $why"); 1 },
    }
}
```

```bash
(cd app && blood pkg lock)   # inside the member folder; commit package.lock
blood check
blood build app.main --release -o app.bin
```

`Site.load` y `Site.new` también aceptan `csp` y `strict` (HSTS). `Config` tiene además `port` (8443), `public`, `threads` (aquí 1, no uno por núcleo) y `connections` (4096). `serve` falla con `Failed.Port`, `Failed.Certificate` o `Failed.Network`, y no vuelve hasta recibir SIGTERM o SIGINT, que gestiona ella misma; entonces termina las respuestas en camino.

## Comprobar que funciona

La línea `red-https: N files…` sale antes de abrir el puerto, así que no demuestra que el servidor esté listo. Pide una página:

```bash
curl -sSI --retry 5 --retry-connrefused --cacert out/cert/ca.pem https://localhost:8443/
```

Espera un `200` y la cabecera `Content-Security-Policy`. Después abre la página en un navegador y lee su consola: curl no ve lo que bloquea la política.

## Errores

| Mensaje o síntoma | Causa |
|---|---|
| `can't listen on port N: is it in use?` | Lo tiene otro proceso, o es un puerto menor que 1024 y faltan privilegios |
| `the certificate or the key isn't valid, or they don't go together` | Archivos de dos ejecuciones distintas, o que no son PEM |
| `PATH holds a private key` | Un archivo de `--root` contiene `PRIVATE KEY-----`, aunque sea un ejemplo en un texto |
| `PATH is larger than 16 MiB`, `the folder has no files to serve` | No arranca. Los archivos ocultos y los enlaces no cuentan como archivos |
| `dev-cert.sh: openssl failed` | El motivo está en las líneas de encima. Necesita OpenSSL 3 |
| `could not start clang`, `failed to download native archive` | Compilar necesita `clang`, y `curl` con red |
| curl `Empty reply from server`, `alert protocol version` | `http://` en vez de `https://`; un cliente sin TLS 1.3 |
| 404 de un archivo que existe | Añadido después de arrancar, oculto (también `.well-known`), un enlace, u otras mayúsculas |
| Un archivo se descarga en vez de abrirse | Su extensión no está en `kind_of`, en `red_https/site.blood`: va como `application/octet-stream` |
| `needs blood pkg lock`, `exceeds package 'app' own caps ceiling` | Vuelve a bloquear dentro de la carpeta del miembro; los `caps` de `app` deben incluir todos los del `Dep` |
| `needs std.os.Libc` en `red_https.main` | Un `rev` anterior a que el programa tuviera su propio paquete. Usa el de arriba, o `blood check app/` |

## Límites

- Solo `GET` y `HEAD`, HTTP/1.1 e IPv4. Sin rangos de bytes, así que no se puede saltar dentro de un vídeo. Sin redirección desde `http://`.
- No recurre a `index.html`: una ruta desconocida es un 404, con `/404.html` si el sitio la tiene. Las rutas de una aplicación de una sola página necesitan `#`, o un archivo cada una.
- Sin subidas, sin API, sin listados de carpetas. 16 MiB por archivo, 32 niveles de carpetas, 4.096 conexiones. Nada limita las conexiones de un visitante: eso va en el proxy o en el cortafuegos, y la guía tiene los dos.
- Un `GET` de más de 64 KiB, ya comprimido, va por partes: `Transfer-Encoding: chunked`, sin `Content-Length`, y la conexión se cierra al terminar. `HEAD` sí dice el tamaño. El navegador no enseña cuánto falta de una descarga.
- Blood y su capa de TLS no están auditados. En un sitio público pon un proxy delante: mira [la guía](https://github.com/DenilsonLab/red-https/blob/main/docs/GUIDE.es.md#5-ponlo-en-internet).
