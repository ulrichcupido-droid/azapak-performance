# Melitta Hub ↔ Closed-Loop tool bridge

The Hub embeds the tool in an iframe with this URL:

`https://ulrichcupido-droid.github.io/azapak-performance/?embed=hub`

The tool only talks to a parent page opened from a local file (the Hub). Messages use `window.postMessage`.

## Tool → Hub

| type | payload |
|---|---|
| `ready` | sent when the tool has loaded |
| `state` | `{ state, scores: { exec, giver, month, quarter }, at }`, sent after every change |

The Hub stores the payload in `localStorage.ms_perf.clt` (per client). It shows the scores in:

- Performance Management → 🔁 Closed-loop
- Peer Review → 🔁 Closed-loop

## Hub → Tool

| type | payload |
|---|---|
| `employees` | `{ list: [{ name, empNo, dept, position, role, wa, email }] }`. Merged into People, matched on employee number or name. |
| `restore` | `{ state }`. Merges the Hub's last copy back into the tool, for example when the browser storage was cleared. |
| `ping` | asks the tool to send its `state` again |

All messages carry `src: 'ms-hub'` (Hub) or `src: 'azapak-clt'` (tool).
