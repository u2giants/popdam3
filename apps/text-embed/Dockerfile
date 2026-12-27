# PopDAM SigLIP2 text-embed service (query-time only)
# CPU is sufficient: one short query → 768 floats.
FROM python:3.12-slim AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

# Exact versions with hashes. requirements.txt names the CPU-only torch index:
# it keeps the image small, and the VPS has no GPU.
COPY requirements.txt ./
RUN pip install --no-cache-dir --require-hashes -r requirements.txt

# Bake the model into the image so a restart never depends on Hugging Face.
ENV HF_HOME=/opt/hf
RUN python -c "from transformers import AutoModel, AutoProcessor; m='google/siglip2-base-patch16-naflex'; AutoProcessor.from_pretrained(m); AutoModel.from_pretrained(m)"
RUN python -c "from transformers import AutoModel, AutoTokenizer; m='Qwen/Qwen3-Embedding-0.6B'; r='97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3'; AutoTokenizer.from_pretrained(m, revision=r); AutoModel.from_pretrained(m, revision=r)"
ENV HF_HUB_OFFLINE=1

COPY main.py ./

# The service only reads the models and main.py, which stay root's (#2039).
RUN useradd --create-home --uid 10001 embed
USER embed

ENV PORT=8090
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s CMD curl -fsS http://127.0.0.1:8090/health || exit 1

# Two workers can serve queries concurrently. The single-query route uses SigLIP2;
# the batch route also uses Qwen3. Keep the shared-host
# default at two inference threads per worker.
ENV OMP_NUM_THREADS=2 MKL_NUM_THREADS=2
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8090", "--workers", "2"]

FROM runtime AS test
COPY requirements-dev.txt test_main.py ./
USER root
RUN pip install --no-cache-dir --require-hashes -r requirements-dev.txt
# As the user the service runs as, so a model that user cannot read fails the build.
USER embed
RUN test "$(id -u)" != 0 && PYTHONDONTWRITEBYTECODE=1 python -m pytest -q -p no:cacheprovider test_main.py && touch /tmp/tests-passed

FROM runtime
COPY --from=test /tmp/tests-passed /app/.tests-passed
# The commit this image was built from, returned by /health for the release check.
ARG GIT_SHA=unknown
ENV GIT_SHA=$GIT_SHA
