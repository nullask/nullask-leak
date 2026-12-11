# nullask-leak

[![ci](https://github.com/nullask/nullask-leak/actions/workflows/ci.yml/badge.svg)](https://github.com/nullask/nullask-leak/actions/workflows/ci.yml)

Your agent asks for a price. The provider now knows its next trade.

nullask-leak reads one request and finds what it gives away. It reads a prompt, a trade plan or a JSON-RPC call. It gives a score from 0 to 100. It makes no network request.

## Try it

```sh
npx -y github:nullask/nullask-leak "Quote 40,000 USDC to HYPE on Elysium for 0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed."
```

```text
90 of 100. A provider can read the full trade.
  Action        Quote
  Size          40,000
  Token         USDC
  Token         HYPE
  Chain         Elysium
  Wallet        0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed
```

Pipe a log to test it. Add `--json` to get the data.

```sh
cat rpc.log | npx -y github:nullask/nullask-leak --json
```

## Use it in code

| Language | Install |
|---|---|
| JavaScript, TypeScript | `npm install github:nullask/nullask-leak` |
| Python | `pip install "nullask-leak @ git+https://github.com/nullask/nullask-leak@v0.10.0#subdirectory=python"` |
| Go | `go get github.com/nullask/nullask-leak/go@v0.10.0` |
| Rust | `cargo add nullask-leak --git https://github.com/nullask/nullask-leak --tag v0.10.0` |

JavaScript and TypeScript:

```js
import { report } from "nullask-leak";

const { score, finds } = report("Buy 12 ETH with USDC");
if (score >= 50) throw new Error("This request shows the trade.");
```

Python:

```python
from nullask_leak import report

r = report("Buy 12 ETH with USDC")
if r.score >= 50:
    raise SystemExit("This request shows the trade.")
```

Go:

```go
import leak "github.com/nullask/nullask-leak/go"

r := leak.Report("Buy 12 ETH with USDC")
if r.Score >= 50 {
	log.Fatal("This request shows the trade.")
}
```

Rust:

```rust
let r = nullask_leak::report("Buy 12 ETH with USDC");
assert!(r.score < 50, "This request shows the trade.");
```

All languages have the same functions and the same rules. They use the same test file, `vectors.json`.

| Function | Result |
|---|---|
| `report(text)` | `{ rpc, spans, finds, score }` |
| `scan(text)` | Each find with its place in the text |
| `rpcCalls(text)` | The JSON-RPC calls in the text |
| `verdict(score)` | One sentence about the score |

## The score

Each type adds its points one time. The maximum is 100.

| Type | Points |
|---|---|
| Secret | 100 |
| Wallet | 20 |
| Token | 20, and 10 more for a pair |
| Size | 20 |
| Action | 15 |
| Identity | 15 |
| Time or price | 10 |
| Plan | 10 |
| Chain | 5 |

We selected the points. They are not a measured probability.

## Limits

- The rules know English words and a fixed list of tokens.
- The decoder knows ten common calls. For another call, it shows the address of the contract.
- A low score does not prove that a request is safe. An IP address and the time of a request also show data.

## Nullask

Nullask makes privacy tools for AI agents. [Try them in the app](https://dapp.nullask.com) or [read the docs](https://docs.nullask.com).

| Repo | What it does |
|---|---|
| [nullask-leak](https://github.com/nullask/nullask-leak) | Finds what a request gives away |
| [nullask-mask](https://github.com/nullask/nullask-mask) | Replaces real names with code names |
| [nullask-decoys](https://github.com/nullask/nullask-decoys) | Hides one request in a group |
| [nullask-mirror](https://github.com/nullask/nullask-mirror) | Calculates a swap price on your device |
| [nullask-mcp](https://github.com/nullask/nullask-mcp) | Gives all the tools to an AI agent |

Apache-2.0
