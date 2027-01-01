# red-https

[English](README.md) · **Español**

Un servidor de archivos estáticos por HTTPS, escrito en [Blood](https://blood-lang.org). Le das una carpeta y un certificado, y sirve el HTML, CSS, JavaScript, imágenes y WebAssembly que haya en ella.

## Pruébalo

Necesitas Blood 0.0.29, `clang` y `curl`. OpenSSL solo hace falta para el certificado local.

```bash
blood build red_https_cli.main --release -o out/red-https
scripts/dev-cert.sh out/cert
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem
```

Abre <https://localhost:8443>. El navegador avisa sobre el certificado hasta que confíes en `out/cert/ca.pem` en tu sistema.

| Opción | Qué hace |
|---|---|
| `--root CARPETA` | La carpeta que sirve. Reinicia para que vea los cambios |
| `--cert ARCHIVO`, `--key ARCHIVO` | Cadena de certificados y clave privada, en PEM |
| `--port PUERTO` | 8443 si no dices otro |
| `--csp POLÍTICA` | Otra política de seguridad de contenido |
| `--threads N` | Uno por núcleo si no dices otra cosa |
| `--public` | Escucha a otros ordenadores, y pide a los navegadores que usen siempre HTTPS con este dominio |

La [guía](docs/GUIDE.es.md) va paso a paso: tu propio sitio, el certificado, lo que necesita tu página y ponerlo en internet. Para agentes de IA hay una [skill](skills/red-https/SKILL.es.md), y [AGENTS.md](AGENTS.md) (en inglés) para cambiar este repositorio.

## Qué hace

- **Rápido.** Lee los archivos una vez y comprime el texto una vez. Al navegador que ya tiene un archivo le responde `304`.
- **Solo lo que pongas.** Sirve los archivos que cargó al arrancar, así que ninguna ruta de una petición toca el disco. Se salta los archivos ocultos y los enlaces, y no arranca si en la carpeta hay una clave privada.
- **Solo TLS 1.3**, con AWS-LC. Solo `GET` y `HEAD`.
- **Estricto por defecto.** Las páginas solo cargan lo que sirve su propio sitio, sin nada incrustado. Para permitir WebAssembly y un servidor WebSocket, por ejemplo: `--csp "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' wss://example.com:9443; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"`. Sustituye la política entera, así que conserva las cuatro últimas reglas: la [guía](docs/GUIDE.es.md#3-permite-lo-que-necesita-tu-página) lo explica.
- **Límites.** 16 MiB por archivo, 16 KiB de cabeceras, 15 segundos para enviar una petición y 4.096 conexiones. Un archivo de más de 64 KiB va por partes, así que una descarga lenta no guarda una copia entera.

## Velocidad

En 4 núcleos, con 64 conexiones y el generador de carga en la misma máquina. nginx 1.24 con los mismos archivos, TLS 1.3 y los archivos ya comprimidos:

| | red-https | nginx |
|---|---|---|
| Un script de 11 KB, 4 KB comprimido, peticiones por segundo | 128.000 | 147.000 |
| Un archivo de 1 MB, peticiones por segundo | 1.650 | 3.900 |
| Conexiones nuevas por segundo | 3.400 | 3.000 |

Un archivo de más de 64 KiB cierra su conexión al terminar, así que el siguiente empieza con una nueva: esa es la diferencia con el archivo de 1 MB. Las conexiones nuevas se miden sin reanudar sesiones, algo que nginx sabe hacer y red-https no.

## Qué no hace

HTTP/2, IPv6, rangos de bytes (los necesita el vídeo) ni redirecciones desde `http://`. Tampoco limita las conexiones de cada visitante: la [guía](docs/GUIDE.es.md#5-ponlo-en-internet) dice cómo hacerlo.

AWS-LC está auditada, pero Blood y su capa de TLS son jóvenes y no lo están. El propio Blood aconseja poner Caddy o nginx delante en un sitio público.

## Úsalo desde tu programa

```blood
let site = red_https.Site.load("public")?
red_https.serve(site, red_https.Config { cert: move cert, key: move key, threads: 4 })?
```

[`main.blood`](red_https_cli/main.blood) es un ejemplo completo, y la [guía](docs/GUIDE.es.md#4-úsalo-desde-tu-programa) tiene lo que necesita otro proyecto para usarlo.

## Pruebas

```bash
blood test red_https/
```

```bash
tests/net.sh
```

La segunda hace conexiones reales: archivos enteros y comprimidos, peticiones rotas, ruido, clientes lentos, 500 a la vez y una parada durante una descarga. Necesita Node.

## Licencia

[MIT](LICENSE).
