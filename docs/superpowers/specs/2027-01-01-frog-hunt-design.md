# Frog Hunt: a multiplayer game in Blood

Approved on 2027-01-01 in the conversation: free for all.

## Intent
A 2D multiplayer game made of its own pieces in Blood, each one in its own project so that others can use it.

## Projects
| Project | What it does |
|---|---|
| `redraw` (exists) | Draws. It isn't modified |
| `red-sync` | Rooms, players, reconnection and sending the state. It knows nothing about frogs: each game plugs in its rules |
| `red-frog` | Rules, drawings, page and the server program |
| `red-https` | Serves static files over HTTPS |

## The game
- A pond seen from above, 2 to 8 players, free for all. Rooms with a 4-letter code.
- Keyboard or finger to move. The net takes 1 s to recharge.
- Frogs jump and flee. Green: 1 point. Golden, faster: 3.
- 90 s. The most points wins. 10 s to come back after a cut.

## Synchronization
- The server decides everything. The browser sends keys, never positions or points.
- The browser predicts its own movement with the same rules, and corrects it with each state.

## red-https
- `red-https --root public --cert cert.pem --key key.pem --port 8443`. By default it only listens to this computer.
- Files in memory, HTML, CSS and JS compressed beforehand, ETag and 304, one thread per core. Changing a file needs a restart.
- Only TLS 1.3, GET and HEAD. No hidden files or symbolic links. Limits of size, time and connections.
- HSTS, `nosniff` and CSP. The CSP can change to allow the game and its connection.
- Limits: HTTP/1.1 and IPv4.

## Approaches
- **Encryption: AWS-LC (chosen)**, audited. Blood's own TLS isn't.
- **A server with the rules inside (chosen).** One that only forwards messages is simpler, but has to trust every player.
- **Its own loop in `red-sync` (chosen).** Blood's HTTP server answers 501 to an encrypted WebSocket.

## Decisions of the builder
- A single thread for all the rooms. 30 steps and 15 states per second.
- Integer positions, so that browser and server compute the same.
- The match server refuses pages from another host unless they are allowed.
