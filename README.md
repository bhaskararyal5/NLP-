# Emotion Reader

A small web app that reads a sentence and predicts which emotion it expresses:
**joy, sadness, anger, fear, love or surprise**.

The model is a TF-IDF + Logistic Regression classifier trained in `nlp_model.ipynb` on 16,000
labeled sentences (about 86% accuracy on held-out data). A tiny Flask API serves the saved model,
and the frontend is plain HTML, CSS and JavaScript.

## Features

- Live predictions as you type
- Probability for every emotion, shown as a bar and a ranked list
- **Word-level explanation:** each word in your sentence is shaded by how strongly it pushed toward
  an emotion. Click any emotion to see which words point to it
- Animated background that changes mood with the detected emotion
- Recent history (kept in your browser) and a "Surprise me" button
- Works on desktop and mobile

## Project structure

```
.
├── app.py             Flask API + serves the frontend
├── model.pkl          Trained model (you create this from the notebook)
├── index.html         Page structure
├── style.css          Styling
├── script.js          Frontend logic (calls the API)
├── requirements.txt   Python dependencies
└── README.md
```

The three frontend files can sit next to `app.py` or inside a `frontend/` folder. Both work.

## 1. Create `model.pkl` from the notebook

Add this cell at the end of `nlp_model.ipynb` and run it:

```python
import pickle

id_to_emotion = {v: k for k, v in emotion_numbers.items()}   # {0: 'sadness', 1: 'anger', ...}

with open("model.pkl", "wb") as f:
    pickle.dump({
        "vectorizer": tfidf,
        "model": logistic_model,      # the TF-IDF + logistic regression model
        "labels": id_to_emotion,
        "stop_words": stop_words,
    }, f)
```

Place `model.pkl` next to `app.py`.

## 2. Run locally

```bash
pip install -r requirements.txt
python app.py
```

Open **http://127.0.0.1:5000**.

You can also open `index.html` directly in a browser while `app.py` is running. It will call the
API at `http://127.0.0.1:5000/predict`.

> `scikit-learn` is pinned to the version the model was saved with. Pickles can fail to load, or
> behave differently, across scikit-learn versions. If you retrain with another version, update
> `requirements.txt` to match.

## 3. Deploy on Render

1. Push this folder to a GitHub repository. **Include `model.pkl`.**
2. On [Render](https://render.com), create a new **Web Service** from the repository.
3. Use these settings:

   | Setting | Value |
   |---|---|
   | Runtime | Python 3 |
   | Build command | `pip install -r requirements.txt` |
   | Start command | `gunicorn app:app` |

4. Under **Environment**, add `PYTHON_VERSION` set to `3.12.8` (scikit-learn 1.7 needs Python 3.10+).
5. Deploy, then open the URL Render gives you. The frontend is served from the same address, so
   nothing else needs configuring.

Free-tier services sleep when idle, so the first request after a pause can take a while.

## API

### `POST /predict`

Request:

```json
{ "text": "I feel so angry and irritated about this" }
```

Response:

```json
{
  "emotion": "anger",
  "confidence": 0.99,
  "uncertain": false,
  "scores": [{ "label": "anger", "score": 0.99 }, "..."],
  "cleaned": "feel angry irritated",
  "words": [
    { "word": "angry", "kind": "word", "contrib": { "anger": 2.72, "joy": -0.4, "...": 0 } },
    { "word": "so", "kind": "skipped" }
  ]
}
```

- `uncertain` is `true` when the top emotion is below 40% confidence.
- `words[].kind` is `word` (known), `skipped` (stop word) or `unknown` (not in the vocabulary).
- `contrib` is how much that word pushed toward each emotion (positive) or away from it (negative).
- Errors return `{ "error": "..." }` with status 400 (empty text) or 422 (no known words).

## How it works

1. The text is cleaned exactly as in the notebook: lowercase, remove punctuation, numbers and
   non-ASCII characters, remove stop words. The `clean()` function in `app.py` must match the
   notebook, so update both if you change one.
2. The cleaned text is converted to TF-IDF features.
3. Logistic regression returns a probability for each emotion.
4. For the word explanation, each word's TF-IDF value is multiplied by its learned coefficient for
   each emotion.

## Limitations

- The dataset is imbalanced (lots of joy and sadness, little surprise and love), so rarer emotions
  are predicted less reliably. Training with `class_weight="balanced"` can help.
- The model was trained on short sentences. Long or complex text may be misread.
- It only understands English and treats words independently, so it can miss negation and sarcasm.
- The model is not a substitute for any real assessment of someone's emotional state.
