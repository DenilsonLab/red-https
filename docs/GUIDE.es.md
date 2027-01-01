# Guía de red-https

[English](GUIDE.md) · **Español**

De una carpeta vacía a un sitio en internet. Los comandos se ejecutaron en Linux.

1. [Sirve tu propio sitio](#1-sirve-tu-propio-sitio)
2. [Confía en el certificado local](#2-confía-en-el-certificado-local)
3. [Permite lo que necesita tu página](#3-permite-lo-que-necesita-tu-página)
4. [Úsalo desde tu programa](#4-úsalo-desde-tu-programa)
5. [Ponlo en internet](#5-ponlo-en-internet)

## 1. Sirve tu propio sitio

Necesitas Blood 0.0.29, `clang`, `curl` y OpenSSL 3. Si no tienes Blood, esto lo instala en tu carpeta personal en Linux x86-64, después de comprobar la descarga:

```bash
mkdir -p ~/.local/blood ~/.local/bin && cd "$(mktemp -d)"
curl -fsSLO https://github.com/anomalyco/blood/releases/download/v0.0.29/blood-0.0.29-linux-x86_64.tar.gz
curl -fsSLO https://github.com/anomalyco/blood/releases/download/v0.0.29/SHA256SUMS.txt
sha256sum -c --ignore-missing SHA256SUMS.txt && tar xzf blood-0.0.29-linux-x86_64.tar.gz -C ~/.local/blood
ln -sf ~/.local/blood/blood ~/.local/bin/blood
```

Si no encuentra `blood --version`, añade `~/.local/bin` a tu `PATH`.

Ahora compila el servidor. La primera vez descarga AWS-LC, la biblioteca que cifra:

```bash
git clone https://github.com/DenilsonLab/red-https.git
cd red-https
blood build red_https_cli.main --release -o out/red-https
```

Haz un certificado para este ordenador y empieza con la página de ejemplo:

```bash
scripts/dev-cert.sh out/cert
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem
```

Abre <https://localhost:8443>. El navegador avisa sobre el certificado, que es el paso siguiente. Para el servidor con Ctrl+C.

Para servir tu sitio, cambia `--root` por su carpeta. Ten en cuenta que:

- Los archivos se leen al arrancar. Después de un cambio, reinicia.
- `/` es `index.html`, y `/docs/` es `docs/index.html`. Si hay un `404.html`, es la página de lo que no existe.
- Los archivos ocultos y los enlaces no se sirven.
- El certificado va fuera de esa carpeta. El servidor no arranca si encuentra una clave privada en ella.

## 2. Confía en el certificado local

`dev-cert.sh` crea una pequeña autoridad, firma con ella tu certificado y tira su clave. Si tu sistema confía en `out/cert/ca.pem`, el aviso desaparece.

| Dónde | Cómo |
|---|---|
| Debian, Ubuntu | `sudo cp out/cert/ca.pem /usr/local/share/ca-certificates/red-https-local.crt && sudo update-ca-certificates` |
| Chrome, Chromium en Linux | `certutil -d sql:$HOME/.pki/nssdb -A -t C,, -n "red-https local" -i out/cert/ca.pem` (paquete `libnss3-tools`) |
| macOS | `security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db out/cert/ca.pem` |
| Windows | `certutil -addstore -user Root out\cert\ca.pem` |
| Firefox | Ajustes, Certificados, Ver certificados, Autoridades, Importar |

Para esta guía solo se probaron las dos primeras. En Linux, Chrome no mira la lista del sistema, y por eso tiene su propia fila.

El certificado dura 90 días. Cuando vuelvas a ejecutar `dev-cert.sh` creará otra autoridad: quita la vieja y confía en la nueva.

Para comprobarlo sin navegador:

```bash
curl -sSI --cacert out/cert/ca.pem https://localhost:8443/
```

## 3. Permite lo que necesita tu página

Por defecto una página solo puede cargar archivos de su propio sitio. Los scripts y estilos incrustados, las imágenes `data:`, WebAssembly y otros servidores están bloqueados. Es la política de seguridad de contenido, y limita el daño si alguien consigue meter código en tu página.

Si algo no funciona, abre la consola del navegador. Dice qué se bloqueó y qué regla lo hizo. Mira primero si puedes evitar la excepción: pasa el código incrustado a un archivo `.js` o `.css`, y copia las fuentes y bibliotecas a tu carpeta.

Para lo demás, `--csp` recibe una política nueva entera. Esta es la original más WebAssembly y un servidor WebSocket:

```bash
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem --csp "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' wss://localhost:9443; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
```

| Para permitir | Escribe |
|---|---|
| WebAssembly | `script-src 'self' 'wasm-unsafe-eval'` |
| Un servidor WebSocket u otra API | `connect-src 'self' wss://example.com:9443 https://api.example.com` |
| Imágenes dentro de la página | `img-src 'self' data:` |
| Estilos incrustados | `style-src 'self' 'unsafe-inline'` |

Conserva las cuatro últimas reglas del ejemplo. No todas dependen de `default-src`, así que sin ellas pierdes protecciones, como la que impide que otros sitios metan el tuyo en un marco.

red-https solo sirve archivos. El servidor WebSocket es otro programa, y también necesita un certificado en el que confíe el navegador.

## 4. Úsalo desde tu programa

red-https también es una biblioteca de Blood: tu programa puede añadir archivos que haga él mismo. Necesitas acceso al repositorio, y un espacio de trabajo así:

```text
workspace.blood
app/package.blood
app/main.blood
public/index.html
cert/cert.pem, cert/key.pem
```

`workspace.blood` da permisos a las bibliotecas que usa red-https:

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

`app/package.blood` pide un commit exacto de `main`, con su hash completo:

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

`app/main.blood` sirve la carpeta y un archivo más:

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
            red_https.serve(site, red_https.Config { cert: move cert, key: move key, threads: 4 }) catch {
                red_https.Failed.Port => fail Stop { why: "the port is in use" },
                red_https.Failed.Certificate => fail Stop { why: "the certificate and the key don't go together" },
                red_https.Failed.Network => fail Stop { why: "the network failed" },
            }
        }
        0
    } catch {
        Stop { why } => { std.sys.Stdio.eprintln("app: $why"); 1 },
    }
}
```

Bloquea las dependencias desde la carpeta del paquete, y compila desde la raíz:

```bash
(cd app && blood pkg lock)
blood check
blood build app.main --release -o app.bin
./app.bin
```

Guarda `package.lock` en git. `serve` no vuelve hasta que el proceso recibe Ctrl+C o SIGTERM.

## 5. Ponlo en internet

Pon [Caddy](https://caddyserver.com) delante. Consigue y renueva el certificado de verdad, redirige desde `http://`, y añade HTTP/2, HTTP/3 e IPv6. red-https se queda detrás, accesible solo desde la misma máquina, así que **no uses `--public`**.

Necesitas un dominio que apunte a la máquina, los puertos 80 y 443 abiertos, y Caddy 2.10 o posterior.

Arranca red-https como en el primer paso, con tu sitio. Después dale a Caddy una copia de `ca.pem` que pueda leer, porque los archivos de `dev-cert.sh` solo los puedes leer tú:

```bash
sudo install -m 644 out/cert/ca.pem /etc/caddy/red-https-ca.pem
```

`/etc/caddy/Caddyfile`, con tu dominio:

```caddyfile
example.com {
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy https://localhost:8443 {
		transport http {
			tls_trust_pool file /etc/caddy/red-https-ca.pem
		}
	}
}
```

La línea `header` pide a los navegadores que usen siempre HTTPS con tu dominio, durante un año. No la pongas hasta que todo funcione.

```bash
caddy validate --config /etc/caddy/Caddyfile
sudo caddy reload --force --config /etc/caddy/Caddyfile
curl -sSI https://example.com/
```

Tres cosas que vigilar:

- **Los reinicios.** Ejecuta red-https como un servicio de tu sistema, para que vuelva a arrancar con la máquina. Para publicar cambios, reinícialo. Mientras tanto Caddy responde `502` un momento.
- **El certificado local dura 90 días**, también aquí, entre Caddy y red-https. Antes de eso, ejecuta `dev-cert.sh`, reinicia red-https, copia otra vez `ca.pem` y recarga Caddy con `--force`. Sin `--force` Caddy ve la misma configuración, se queda con la autoridad vieja y responde `502`.
- **Un solo ordenador puede ocupar todas las conexiones**, de Caddy o de red-https, sin decir nada. En Linux, el cortafuegos puede dar a cada dirección 64 como mucho. Guarda esto como `limits.nft`, y cárgalo con `sudo nft -f limits.nft`, también después de cada reinicio de la máquina:

```text
table inet web
delete table inet web
table inet web {
    set visitors { type ipv4_addr; size 65535; flags dynamic; }
    chain arrivals {
        type filter hook input priority filter; policy accept;
        tcp dport { 80, 443 } ct state new add @visitors { ip saddr ct count over 64 } reject with tcp reset
    }
}
```

Para usar nginx en vez de Caddy, y servicios de systemd que vuelven a arrancar solos, [red-frog](https://github.com/DenilsonLab/red-frog/tree/main/deploy) tiene archivos probados con red-https.

Si una página tuya usa un WebSocket, su dirección en `--csp` debe ser la pública, como `wss://example.com:9443`.
