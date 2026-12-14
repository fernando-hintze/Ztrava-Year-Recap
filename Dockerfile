# Ztrava Year Recap — imagen todo-en-uno (servidor + pipeline)
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    WRAPPED_SESSIONS=/data/sessions

WORKDIR /app

# dependencias del pipeline (reverse_geocoder -> numpy, scipy)
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY site ./site
COPY tools ./tools

# usuario sin privilegios + volumen de sesiones
RUN useradd --create-home --uid 10001 wrapped \
    && mkdir -p /data/sessions \
    && chown -R wrapped:wrapped /data /app
USER wrapped

VOLUME ["/data/sessions"]
EXPOSE 8099

CMD ["python", "-u", "site/server.py", "--host", "0.0.0.0", "--port", "8099"]
