// Package leak finds what a request gives away before an AI agent sends it.
package leak

import (
	_ "embed"
	"encoding/json"
	"math/big"
	"regexp"
	"sort"
	"strings"
)

// Find is one thing that a request shows.
type Find struct {
	Kind  string `json:"kind"`
	Value string `json:"value"`
}

// Span is a find with its place in the text, in bytes.
type Span struct {
	Find
	Start int `json:"start"`
	End   int `json:"end"`
}

// Result is the result of Report. The score is 0 to 100.
type Result struct {
	Score int    `json:"score"`
	Finds []Find `json:"finds"`
	Spans []Span `json:"spans"`
	RPC   bool   `json:"rpc"`
}

// Kind is one type of find. Code is the name that nullask-mask uses. It is empty when the mask keeps the value.
type Kind struct {
	Name   string `json:"name"`
	Points int    `json:"points"`
	Code   string `json:"code"`
}

type token struct {
	Symbol, Address string
	Decimals        int
}

type call struct {
	Selector, Side                  string
	Words                           int
	Own                             bool
	Sell, Buy, Amount, Wallet, Path *int
}

//go:embed spec.json
var specJSON []byte

var spec struct {
	Kinds    map[string]Kind
	Pair     int
	Verdicts []struct {
		Min  int
		Text string
	}
	Rules []struct {
		Kind, Re   string
		Any, Mixed bool
		compiled   *regexp.Regexp
	}
	Tokens []token
	Calls  []call
}

// Kinds has the name, the points and the code of each type.
var Kinds map[string]Kind

func init() {
	if err := json.Unmarshal(specJSON, &spec); err != nil {
		panic(err) // the file is part of the package
	}
	for i := range spec.Rules {
		r := &spec.Rules[i]
		if r.Any {
			r.Re = "(?i)" + r.Re
		}
		r.compiled = regexp.MustCompile(r.Re)
	}
	Kinds = spec.Kinds
}

func tokenAt(address string) *token {
	for i := range spec.Tokens {
		if strings.EqualFold(spec.Tokens[i].Address, address) {
			return &spec.Tokens[i]
		}
	}
	return nil
}

const (
	digits = "0123456789"
	small  = "abcdefghijklmnopqrstuvwxyz"
)

// Scan gives each piece of the text that shows something, in order.
func Scan(text string) []Span {
	out := []Span{}
	for _, r := range spec.Rules {
	next:
		for _, m := range r.compiled.FindAllStringSubmatchIndex(text, -1) {
			start, end := m[0], m[1]
			for g := 2; g < len(m); g += 2 {
				if m[g] >= 0 {
					start, end = m[g], m[g+1]
					break
				}
			}
			value, kind := text[start:end], r.Kind
			if r.Mixed && !(strings.ContainsAny(value, digits) && strings.ContainsAny(value, small) && strings.ContainsAny(value, strings.ToUpper(small))) {
				continue
			}
			for _, s := range out {
				if start < s.End && end > s.Start {
					continue next
				}
			}
			if kind == "wallet" && tokenAt(value) != nil {
				kind = "token"
			}
			out = append(out, Span{Find{kind, value}, start, end})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Start < out[j].Start })
	return out
}

// amountText gives a base-unit number as text: 40000000000 with 6 decimals is "40,000".
func amountText(n *big.Int, decimals, places int) string {
	if decimals > places {
		cut := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(decimals-places)), nil)
		n = new(big.Int).Add(n, new(big.Int).Rsh(cut, 1))
		n.Quo(n, cut)
		decimals = places
	}
	s := n.String()
	if len(s) <= decimals {
		s = strings.Repeat("0", decimals+1-len(s)) + s
	}
	whole, part := s[:len(s)-decimals], strings.TrimRight(s[len(s)-decimals:], "0")
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	if part != "" {
		return whole + "." + part
	}
	return whole
}

// decode gives the trade in the data of a call, or nil for a call that the decoder does not know.
func decode(data, to string) []Find {
	if len(data) < 10 {
		return nil
	}
	var c *call
	for i := range spec.Calls {
		if strings.EqualFold(data[:10], "0x"+spec.Calls[i].Selector) {
			c = &spec.Calls[i]
		}
	}
	body := strings.ToLower(data[10:])
	if c == nil || len(body) < c.Words*64 || strings.Trim(body, "0123456789abcdef") != "" {
		return nil
	}
	word := func(i int) string {
		if i < 0 || i >= len(body)/64 {
			return ""
		}
		return body[i*64 : (i+1)*64]
	}
	number := func(i int) *big.Int {
		n, _ := new(big.Int).SetString("0"+word(i), 16)
		return n
	}
	place := func(n *big.Int) int { // a place that is too large is not in the data
		if !n.IsInt64() || n.Int64() > int64(len(body)) {
			return -1
		}
		return int(n.Int64())
	}
	address := func(i int) string {
		if w := word(i); w != "" {
			return "0x" + w[24:]
		}
		return ""
	}

	var sell, buy string
	switch {
	case c.Path != nil:
		at := place(new(big.Int).Rsh(number(*c.Path), 5))
		length := place(number(at))
		if at < 0 || length < 2 {
			return nil
		}
		sell, buy = address(at+1), address(at+length)
		if sell == "" || buy == "" {
			return nil
		}
	case c.Own:
		sell = to
	default:
		sell, buy = address(*c.Sell), address(*c.Buy)
	}

	name := func(a string) string {
		if t := tokenAt(a); t != nil {
			return t.Symbol
		}
		return a
	}
	out := []Find{{"side", c.Side}}
	if c.Amount != nil {
		n := number(*c.Amount)
		value := n.String()
		if t := tokenAt(sell); t != nil {
			value = amountText(n, t.Decimals, 6)
		}
		out = append(out, Find{"amount", value})
	}
	if sell != "" {
		out = append(out, Find{"token", name(sell)})
	}
	if buy != "" {
		out = append(out, Find{"token", name(buy)})
	}
	if c.Wallet != nil {
		out = append(out, Find{"wallet", address(*c.Wallet)})
	}
	return out
}

var hexNumber = regexp.MustCompile(`^0x[0-9a-fA-F]{1,64}$`)

func readCall(c map[string]any) []Find {
	out := []Find{}
	add := func(kind string, value any) {
		if s, ok := value.(string); ok && s != "" {
			out = append(out, Find{kind, s})
		}
	}
	var first any
	if params, _ := c["params"].([]any); len(params) > 0 {
		first = params[0]
	}
	switch c["method"] {
	case "eth_getBalance", "eth_getTransactionCount":
		add("side", "read balance")
		add("wallet", first)
	case "eth_sendRawTransaction":
		add("side", "signed transaction")
		add("plan", "the full trade, before it is on-chain")
	case "eth_call", "eth_estimateGas", "eth_sendTransaction":
		tx, ok := first.(map[string]any)
		if !ok {
			break
		}
		if s, _ := tx["value"].(string); hexNumber.MatchString(s) {
			if n, _ := new(big.Int).SetString(s[2:], 16); n.Sign() > 0 {
				add("amount", amountText(n, 18, 18))
				add("token", "ETH")
			}
		}
		input := tx["data"]
		if input == nil {
			input = tx["input"]
		}
		data, _ := input.(string)
		to, _ := tx["to"].(string)
		if data != "" && to != "" {
			trade := decode(data, to)
			if trade == nil {
				trade = []Find{{"plan", "a call to " + to}}
			}
			for _, f := range trade {
				add(f.Kind, f.Value)
			}
		}
		add("wallet", tx["from"])
	}
	return out
}

// RPCCalls gives the JSON-RPC calls in the text: one object, one batch, or one object on each line of a log.
func RPCCalls(text string) []map[string]any {
	parse := func(s string) []any {
		var x any
		if json.Unmarshal([]byte(s), &x) != nil {
			return nil
		}
		if list, ok := x.([]any); ok {
			return list
		}
		return []any{x}
	}
	items := parse(text)
	if items == nil {
		for _, line := range strings.Split(text, "\n") {
			items = append(items, parse(line)...)
		}
	}
	out := []map[string]any{}
	for _, x := range items {
		c, _ := x.(map[string]any)
		if _, ok := c["method"].(string); !ok {
			continue
		}
		if params, has := c["params"]; has {
			if _, ok := params.([]any); !ok {
				continue
			}
		}
		out = append(out, c)
	}
	return out
}

// Report gives what one request shows.
func Report(text string) Result {
	calls := RPCCalls(text)
	r := Result{Finds: []Find{}, Spans: []Span{}, RPC: len(calls) > 0}
	found := []Find{}
	if r.RPC {
		for _, c := range calls {
			found = append(found, readCall(c)...)
		}
	} else {
		r.Spans = Scan(text)
		for _, s := range r.Spans {
			found = append(found, s.Find)
		}
	}
	seen, kinds, tokens := map[string]bool{}, map[string]bool{}, 0
	for _, f := range found {
		id := f.Kind + strings.ToLower(f.Value)
		if seen[id] {
			continue
		}
		seen[id] = true
		r.Finds = append(r.Finds, f)
		if !kinds[f.Kind] {
			kinds[f.Kind] = true
			r.Score += Kinds[f.Kind].Points
		}
		if f.Kind == "token" {
			tokens++
		}
	}
	if tokens > 1 {
		r.Score += spec.Pair
	}
	r.Score = min(100, r.Score)
	return r
}

// Verdict gives one sentence about the score.
func Verdict(score int) string {
	for _, v := range spec.Verdicts {
		if score >= v.Min {
			return v.Text
		}
	}
	return spec.Verdicts[len(spec.Verdicts)-1].Text
}
