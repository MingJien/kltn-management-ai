"""Local, bounded semantic ranking with a deterministic lexical fallback."""
from collections import OrderedDict
from functools import lru_cache
import logging
import os
import re
from threading import RLock

import numpy as np

from backend.ai.index import FastEmbedProvider
from backend.services.faculty_pool import normalize

log = logging.getLogger(__name__)
TOKEN = re.compile(r"[a-z0-9]+(?:[.+#-][a-z0-9+#]*)*")
STOP = set("cho cua cac nhung mot theo bang trong voi dung su va ve tim de tai khoa luan ung".split())
MAX_SEMANTIC_CANDIDATES = 160
# Bound retained memory. Only published or verified metadata is cached, never queries or report content.
_vectors = OrderedDict()
_lock = RLock()


def terms(value):
    return set(TOKEN.findall(normalize(value))) - STOP


def lexical(query_terms, text):
    return len(query_terms & terms(text)) / len(query_terms) if query_terms else 0.0


@lru_cache(maxsize=1)
def provider():
    if os.getenv("KLTN_NV7_EMBEDDING", "true").lower() == "false":
        return None
    try:
        return FastEmbedProvider(local_files_only=True)
    except Exception as exc:
        log.warning("NV7 model unavailable (%s); using lexical ranking", type(exc).__name__)
        return None


def semantic_scores(query, texts, *, cache=True):
    if not query.strip() or not texts:
        return [0.0] * len(texts)
    with _lock:
        model = provider()
        if model is None:
            return [0.0] * len(texts)
        try:
            values = {}
            for batch_start in range(0, len(texts), MAX_SEMANTIC_CANDIDATES):
                batch = texts[batch_start:batch_start + MAX_SEMANTIC_CANDIDATES]
                missing = list(dict.fromkeys(text for text in batch if text not in _vectors or not cache))
                if missing:
                    values.update(zip(missing, model.embed_texts([text[:1600] for text in missing]), strict=True))
                if cache:
                    for text in batch:
                        if text in _vectors:
                            values[text] = _vectors[text]
                        _vectors[text] = values[text]
                        _vectors.move_to_end(text)
                    while len(_vectors) > 1024:
                        _vectors.popitem(last=False)
            query_vector = np.asarray(model.embed_texts([query[:1600]])[0])
            matrix = np.asarray([values[text] for text in texts])
            norms = np.linalg.norm(matrix, axis=1) * np.linalg.norm(query_vector)
            return np.divide(matrix @ query_vector, norms, out=np.zeros(len(texts)), where=norms > 0).tolist()
        except (RuntimeError, ValueError, IndexError, OSError) as exc:
            log.warning("NV7 model inference unavailable (%s)", type(exc).__name__)
            return [0.0] * len(texts)


def reciprocal_ranks(*rankings):
    combined = {}
    for ranking in rankings:
        for rank, key in enumerate(ranking, 1):
            combined[key] = combined.get(key, 0.0) + 1 / (60 + rank)
    return combined


def nearest_passages(left, right):
    """Return the closest right-hand passage per left passage with one local model batch."""
    if not left or not right:
        return []
    with _lock:
        model = provider()
        if model is None:
            return []
        try:
            data = np.asarray(model.embed_texts(left + right))
            data /= np.maximum(np.linalg.norm(data, axis=1, keepdims=True), 1e-12)
            scores = data[:len(left)] @ data[len(left):].T
            return [(i, int(j), float(scores[i, j])) for i, j in enumerate(scores.argmax(axis=1))]
        except (RuntimeError, ValueError, IndexError, OSError) as exc:
            log.warning("NV7 passage inference unavailable (%s)", type(exc).__name__)
            return []
