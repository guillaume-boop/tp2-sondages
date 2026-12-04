# TP2 - Sondages en direct

Dépôt : https://github.com/guillaume-boop/tp2-sondages

## Lancement

```bash
docker compose up --build -d
```

- participant : http://localhost:3000
- animateur : http://localhost:3000/moderator.html
- token animateur de test : `moderator-test-token` (variable `MODERATOR_TOKEN`, voir `server/.env.example`)

## Événements socket.io

`results` = `{ poll, voteCountPerChoice: [{ choice, voteCount }] }`

| Événement | Sens | Données |
|---|---|---|
| connexion `/` | client -> serveur | `auth: { pseudo }`, refus via `connect_error` |
| `room:join` | client -> serveur | `room`, ack `{ ok, room }` ou `{ ok: false, error }` |
| `room:participants` | serveur -> salle | liste des pseudos |
| `poll:opened` | serveur -> salle / arrivant | `results` |
| `poll:vote` | client -> serveur | `{ pollId, choice }`, ack `{ ok }` ou `{ ok: false, error }` |
| `poll:results` | serveur -> salle + animateur | `results` |
| `poll:closed` | serveur -> salle | `results` (finaux) |
| connexion `/moderator` | animateur -> serveur | `auth: { token }`, refus via `connect_error` |
| `poll:open` | animateur -> serveur | `{ room, question, choices }`, ack `{ ok, poll }` ou `{ ok: false, error }` |
| `poll:close` | animateur -> serveur | `room`, ack `{ ok }` ou `{ ok: false, error }` |

## Exigences

- fait : F1 à F10
+ aucun bonus
