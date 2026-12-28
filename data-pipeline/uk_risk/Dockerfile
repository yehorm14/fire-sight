# The sealed machine the model is checked in. Built and run by run_checks.sh.
FROM python:3.13-slim
COPY requirements.txt /tmp/pipeline.txt
COPY uk_risk/requirements.txt /tmp/uk_risk.txt
RUN --mount=type=secret,id=ca if [ -f /run/secrets/ca ]; then export PIP_CERT=/run/secrets/ca; fi; \
    pip install --no-cache-dir -r /tmp/pipeline.txt -r /tmp/uk_risk.txt
COPY pipeline_io.py /app/
COPY uk_risk/*.py /app/uk_risk/
COPY uk_risk/snapshots /app/uk_risk/snapshots
RUN useradd --uid 10001 runner
USER runner
WORKDIR /app
ENTRYPOINT ["python", "-B", "-m", "uk_risk.checks"]
