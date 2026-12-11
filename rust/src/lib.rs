//! Find what a request gives away before an AI agent sends it.

use num_bigint::BigUint;
use regex::bytes::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

/// One thing that a request shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Find {
    pub kind: String,
    pub value: String,
}

/// A find with its place in the text, in bytes.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Span {
    pub kind: String,
    pub value: String,
    pub start: usize,
    pub end: usize,
}

/// What one request shows. The score is 0 to 100.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Report {
    pub score: u32,
    pub finds: Vec<Find>,
    pub spans: Vec<Span>,
    pub rpc: bool,
}

/// One type of find. `code` is the name that nullask-mask uses. It is `None` when the mask keeps the value.
#[derive(Clone, Debug, Deserialize)]
pub struct Kind {
    pub name: String,
    pub points: u32,
    pub code: Option<String>,
}

#[derive(Deserialize)]
struct Verdict {
    min: u32,
    text: String,
}

#[derive(Deserialize)]
struct Rule {
    kind: String,
    re: String,
    #[serde(default)]
    any: bool,
    #[serde(default)]
    mixed: bool,
}

#[derive(Deserialize)]
struct Token {
    symbol: String,
    address: String,
    decimals: usize,
}

#[derive(Deserialize)]
struct Call {
    selector: String,
    words: usize,
    side: String,
    #[serde(default)]
    own: bool,
    sell: Option<usize>,
    buy: Option<usize>,
    amount: Option<usize>,
    wallet: Option<usize>,
    path: Option<usize>,
}

#[derive(Deserialize)]
struct Spec {
    kinds: HashMap<String, Kind>,
    pair: u32,
    verdicts: Vec<Verdict>,
    rules: Vec<Rule>,
    tokens: Vec<Token>,
    calls: Vec<Call>,
}

fn spec() -> &'static Spec {
    static SPEC: OnceLock<Spec> = OnceLock::new();
    SPEC.get_or_init(|| serde_json::from_str(include_str!("spec.json")).expect("spec.json is part of the package"))
}

// The bytes engine with no Unicode: \w, \d and \b are ASCII, the same as in the other languages.
fn rules() -> &'static [(Regex, &'static Rule)] {
    static RULES: OnceLock<Vec<(Regex, &'static Rule)>> = OnceLock::new();
    RULES.get_or_init(|| {
        let build = |r: &Rule| RegexBuilder::new(&r.re).unicode(false).case_insensitive(r.any).build();
        spec().rules.iter().map(|r| (build(r).expect("each rule is valid"), r)).collect()
    })
}

/// The name, the points and the code of each type.
pub fn kinds() -> &'static HashMap<String, Kind> {
    &spec().kinds
}

fn token_at(address: &str) -> Option<&'static Token> {
    spec().tokens.iter().find(|t| t.address.eq_ignore_ascii_case(address))
}

/// Each piece of the text that shows something, in order.
pub fn scan(text: &str) -> Vec<Span> {
    let mut out: Vec<Span> = Vec::new();
    for (re, rule) in rules() {
        for m in re.captures_iter(text.as_bytes()) {
            let Some(found) = m.iter().skip(1).flatten().next().or_else(|| m.get(0)) else { continue };
            let (start, end) = (found.start(), found.end());
            let Some(value) = text.get(start..end) else { continue };
            let has = |f: fn(&u8) -> bool| value.as_bytes().iter().any(f);
            if rule.mixed && !(has(u8::is_ascii_digit) && has(u8::is_ascii_lowercase) && has(u8::is_ascii_uppercase)) {
                continue;
            }
            if out.iter().any(|s| start < s.end && end > s.start) {
                continue;
            }
            let kind = if rule.kind == "wallet" && token_at(value).is_some() { "token" } else { &rule.kind };
            out.push(Span { kind: kind.into(), value: value.into(), start, end });
        }
    }
    out.sort_by_key(|s| s.start);
    out
}

/// A base-unit number as text: 40000000000 with 6 decimals is "40,000".
fn amount_text(n: &BigUint, decimals: usize, places: usize) -> String {
    let (mut n, mut decimals) = (n.clone(), decimals);
    if decimals > places {
        let cut = BigUint::from(10u8).pow((decimals - places) as u32);
        n = (n + &cut / 2u8) / cut;
        decimals = places;
    }
    let digits = format!("{:0>width$}", n.to_string(), width = decimals + 1);
    let (whole, part) = digits.split_at(digits.len() - decimals);
    let part = part.trim_end_matches('0');
    let mut out = String::new();
    for (i, c) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    if !part.is_empty() {
        out.push('.');
        out.push_str(part);
    }
    out
}

/// The trade in the data of a call, or None for a call that the decoder does not know.
fn decode(data: &str, to: &str) -> Option<Vec<(&'static str, String)>> {
    let (head, body) = (data.get(..10)?, data.get(10..)?.to_ascii_lowercase());
    let selector = head.strip_prefix("0x").or_else(|| head.strip_prefix("0X"))?;
    let call = spec().calls.iter().find(|c| c.selector.eq_ignore_ascii_case(selector))?;
    if body.len() < call.words * 64 || !body.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let word = |i: usize| body.get(i.checked_mul(64)?..i.checked_add(1)?.checked_mul(64)?);
    let number = |i: usize| BigUint::parse_bytes(word(i)?.as_bytes(), 16);
    let place = |n: BigUint| usize::try_from(n).ok().filter(|n| *n <= body.len());
    let address = |i: usize| Some(format!("0x{}", &word(i)?[24..]));

    let (sell, buy) = if let Some(path) = call.path {
        let at = place(number(path)? >> 5)?;
        let length = place(number(at)?).filter(|n| *n >= 2)?;
        (address(at + 1)?, Some(address(at + length)?))
    } else if call.own {
        (to.to_string(), None)
    } else {
        (address(call.sell?)?, Some(address(call.buy?)?))
    };

    let name = |a: &str| token_at(a).map_or(a.to_string(), |t| t.symbol.clone());
    let mut out = vec![("side", call.side.clone())];
    if let Some(i) = call.amount {
        let n = number(i)?;
        out.push(("amount", token_at(&sell).map_or(n.to_string(), |t| amount_text(&n, t.decimals, 6))));
    }
    out.push(("token", name(&sell)));
    if let Some(buy) = buy {
        out.push(("token", name(&buy)));
    }
    if let Some(i) = call.wallet {
        out.push(("wallet", address(i)?));
    }
    Some(out)
}

fn read_call(call: &Value) -> Vec<Find> {
    fn add(out: &mut Vec<Find>, kind: &str, value: &str) {
        if !value.is_empty() {
            out.push(Find { kind: kind.into(), value: value.into() });
        }
    }
    let mut out = Vec::new();
    let tx = &call["params"][0];
    match call["method"].as_str().unwrap_or("") {
        "eth_getBalance" | "eth_getTransactionCount" => {
            add(&mut out, "side", "read balance");
            add(&mut out, "wallet", tx.as_str().unwrap_or(""));
        }
        "eth_sendRawTransaction" => {
            add(&mut out, "side", "signed transaction");
            add(&mut out, "plan", "the full trade, before it is on-chain");
        }
        "eth_call" | "eth_estimateGas" | "eth_sendTransaction" if tx.is_object() => {
            let value = tx["value"].as_str().and_then(|v| v.strip_prefix("0x")).filter(|v| (1..=64).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_hexdigit()));
            if let Some(n) = value.and_then(|v| BigUint::parse_bytes(v.as_bytes(), 16)).filter(|n| *n > BigUint::ZERO) {
                add(&mut out, "amount", &amount_text(&n, 18, 18));
                add(&mut out, "token", "ETH");
            }
            let input = if tx["data"].is_null() { &tx["input"] } else { &tx["data"] };
            let (data, to) = (input.as_str().unwrap_or(""), tx["to"].as_str().unwrap_or(""));
            if !data.is_empty() && !to.is_empty() {
                match decode(data, to) {
                    Some(trade) => trade.iter().for_each(|(kind, value)| add(&mut out, kind, value)),
                    None => add(&mut out, "plan", &format!("a call to {to}")),
                }
            }
            add(&mut out, "wallet", tx["from"].as_str().unwrap_or(""));
        }
        _ => {}
    }
    out
}

/// The JSON-RPC calls in the text: one object, one batch, or one object on each line of a log.
pub fn rpc_calls(text: &str) -> Vec<Value> {
    fn parse(s: &str) -> Vec<Value> {
        match serde_json::from_str(s) {
            Ok(Value::Array(list)) => list,
            Ok(one) => vec![one],
            Err(_) => Vec::new(),
        }
    }
    let mut items = parse(text);
    if items.is_empty() {
        items = text.lines().flat_map(parse).collect();
    }
    items.retain(|x| x.get("method").is_some_and(Value::is_string) && x.get("params").is_none_or(Value::is_array));
    items
}

/// What one request shows.
pub fn report(text: &str) -> Report {
    let calls = rpc_calls(text);
    let spans = if calls.is_empty() { scan(text) } else { Vec::new() };
    let mut finds: Vec<Find> = calls.iter().flat_map(read_call).collect();
    finds.extend(spans.iter().map(|s| Find { kind: s.kind.clone(), value: s.value.clone() }));
    let mut seen = HashSet::new();
    finds.retain(|f| seen.insert((f.kind.clone(), f.value.to_lowercase())));

    let types: HashSet<&str> = finds.iter().map(|f| f.kind.as_str()).collect();
    let mut score: u32 = types.iter().map(|k| spec().kinds[*k].points).sum();
    if finds.iter().filter(|f| f.kind == "token").count() > 1 {
        score += spec().pair;
    }
    Report { score: score.min(100), finds, spans, rpc: !calls.is_empty() }
}

/// One sentence about the score.
pub fn verdict(score: u32) -> &'static str {
    spec().verdicts.iter().find(|v| score >= v.min).map_or("", |v| &v.text)
}
