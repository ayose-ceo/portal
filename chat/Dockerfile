FROM python:3.13-slim

# curl para el instalador oficial de Claude Code; SDK de Anthropic para el modo con clave de API
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir "anthropic>=1,<2" \
    && useradd -m -u 10001 chat

USER chat
# Instalador oficial de Claude Code (binario nativo en ~/.local/bin/claude)
RUN curl -fsSL https://claude.ai/install.sh | bash \
    && /home/chat/.local/bin/claude --version

ENV PATH="/home/chat/.local/bin:${PATH}" \
    DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1

WORKDIR /app
COPY server.py .
EXPOSE 8000
CMD ["python", "-u", "server.py"]
