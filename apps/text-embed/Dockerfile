FROM python:3.12-slim AS test
WORKDIR /w
COPY requirements*.in requirements*.txt ./
RUN pip install -q pip-tools==7.7.0 pip-audit
RUN pip-compile -q --strip-extras --allow-unsafe --generate-hashes --output-file=requirements.txt requirements.in \
 && pip-compile -q --strip-extras --allow-unsafe --generate-hashes --output-file=requirements-dev.txt requirements-dev.in
RUN pip-audit --require-hashes --disable-pip -r requirements.txt || true
RUN echo "LOCKB64 $(tar cz requirements.txt requirements-dev.txt | base64 -w0) ENDB64"
