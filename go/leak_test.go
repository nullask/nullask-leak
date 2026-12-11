package leak

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

type vector struct {
	Name, Text string
	RPC        bool
	Score      int
	Finds      [][2]string
}

func vectors(t *testing.T) (out []vector) {
	raw, err := os.ReadFile("../vectors.json")
	if err == nil {
		err = json.Unmarshal(raw, &out)
	}
	if err != nil || len(out) == 0 {
		t.Fatal("no vectors", err)
	}
	return out
}

func TestTheResultIsTheSameInEachLanguage(t *testing.T) {
	for _, v := range vectors(t) {
		r := Report(v.Text)
		finds := [][2]string{}
		for _, f := range r.Finds {
			finds = append(finds, [2]string{f.Kind, f.Value})
		}
		if r.Score != v.Score || r.RPC != v.RPC || !reflect.DeepEqual(finds, v.Finds) {
			t.Errorf("%s: got %d %v, want %d %v", v.Name, r.Score, finds, v.Score, v.Finds)
		}
	}
}

func TestEachPiecePointsToItsPlace(t *testing.T) {
	for _, v := range vectors(t) {
		for _, s := range Scan(v.Text) {
			if v.Text[s.Start:s.End] != s.Value {
				t.Errorf("%s: %+v", v.Name, s)
			}
		}
	}
}

func TestVerdict(t *testing.T) {
	if Verdict(90) != "A provider can read the full trade." || Verdict(0) != "A provider sees no trade." {
		t.Fail()
	}
}
