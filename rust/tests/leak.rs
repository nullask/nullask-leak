use nullask_leak::{report, scan, verdict};
use serde_json::{json, Value};

fn vectors() -> Vec<Value> {
    serde_json::from_str(include_str!("../../vectors.json")).unwrap()
}

#[test]
fn the_result_is_the_same_in_each_language() {
    for v in vectors() {
        let r = report(v["text"].as_str().unwrap());
        let finds: Vec<Value> = r.finds.iter().map(|f| json!([f.kind, f.value])).collect();
        assert_eq!(json!([r.score, r.rpc, finds]), json!([v["score"], v["rpc"], v["finds"]]), "{}", v["name"]);
    }
}

#[test]
fn each_piece_points_to_its_place_in_the_text() {
    for v in vectors() {
        let text = v["text"].as_str().unwrap();
        for s in scan(text) {
            assert_eq!(&text[s.start..s.end], s.value);
        }
    }
}

#[test]
fn the_verdict() {
    assert_eq!(verdict(90), "A provider can read the full trade.");
    assert_eq!(verdict(0), "A provider sees no trade.");
}
