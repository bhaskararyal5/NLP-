"""Tiny API for the emotion model.  Run:  python app.py"""
import pickle
import string
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

BASE = Path(__file__).resolve().parent
# frontend files can sit next to app.py or inside a "frontend" folder
FRONTEND = BASE / "frontend" if (BASE / "frontend").is_dir() else BASE

# ---- load the model saved from the notebook ----
with open(BASE / "model.pkl", "rb") as f:
    bundle = pickle.load(f)
vectorizer = bundle["vectorizer"]
model = bundle["model"]
labels = bundle["labels"]          # {0: "sadness", 1: "anger", ...}
stop_words = bundle["stop_words"]

PUNCT = str.maketrans("", "", string.punctuation)


def clean(text):
    """Same cleaning steps as the notebook."""
    text = text.lower().translate(PUNCT)
    text = "".join(c for c in text if not c.isdigit())
    text = "".join(c for c in text if c.isascii())
    return " ".join(w for w in text.split() if w not in stop_words)


vocab = vectorizer.vocabulary_
class_labels = [labels[int(c)] for c in model.classes_]


def explain(text, features):
    """For every word of the original text, how much it pushed toward each emotion."""
    pieces = [(raw, clean(raw)) for raw in text.split()]
    counts = {}
    for _, c in pieces:
        counts[c] = counts.get(c, 0) + 1
    row = features.tocsr()
    words = []
    for raw, c in pieces:
        if not c:
            words.append({"word": raw, "kind": "skipped"})        # stop word / symbols
        elif c not in vocab:
            words.append({"word": raw, "kind": "unknown"})        # never seen in training
        else:
            j, value, n = vocab[c], row[0, vocab[c]], counts[c]
            contrib = {lab: round(float(model.coef_[k, j] * value / n), 4)
                       for k, lab in enumerate(class_labels)}
            words.append({"word": raw, "kind": "word", "contrib": contrib})
    return words


app = Flask(__name__)


@app.after_request
def allow_browser(resp):           # lets index.html call the API from any origin
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
    return resp


@app.route("/")
def home():                        # open http://127.0.0.1:5000 to use the app
    return send_from_directory(FRONTEND, "index.html")


@app.route("/<name>")
def frontend_file(name):           # only the three frontend files are served
    if name in ("style.css", "script.js", "index.html"):
        return send_from_directory(FRONTEND, name)
    return "Not found", 404


@app.route("/predict", methods=["POST", "OPTIONS"])
def predict():
    if request.method == "OPTIONS":
        return "", 204
    text = ((request.get_json(silent=True) or {}).get("text") or "").strip()[:1000]
    if not text:
        return jsonify(error="Enter some text to analyze."), 400

    cleaned = clean(text)
    features = vectorizer.transform([cleaned])
    if features.nnz == 0:
        return jsonify(error="None of these words are in the model's vocabulary. "
                             "Try describing how you feel in more detail."), 422

    probs = model.predict_proba(features)[0]
    scores = sorted(
        ({"label": labels[int(c)], "score": float(p)} for c, p in zip(model.classes_, probs)),
        key=lambda s: -s["score"],
    )
    return jsonify(emotion=scores[0]["label"], confidence=scores[0]["score"],
                   uncertain=scores[0]["score"] < 0.40, scores=scores, cleaned=cleaned,
                   words=explain(text, features))


if __name__ == "__main__":
    app.run(debug=True)
