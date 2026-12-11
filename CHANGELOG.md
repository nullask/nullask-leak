# Changelog

## v0.11.0

- Add the Leak Score: how often an attacker guesses the next trade in a log.
- Read the trade inside a signed transaction.

## v0.10.1

- Fix: a token that touches a size was not found, for example "12ETH".

## v0.10.0

- Add the Python, Go and Rust SDKs. Each language gives the same result.
- Add TypeScript types.
- Remove viem. The JavaScript package has no dependencies.
- Fix: a call with capital letters in its selector was not decoded.
- Fix: a very large amount was not exact.

## v0.1.0

- Score a prompt, a trade plan or a JSON-RPC call from 0 to 100.
- Library and command line.
