# 🌿 Creche dos Agentes (V3.1.0)

Extensão nativa para **Antigravity IDE / VS Code** com **Habitat Multi-Agente**, **Auto-Router inteligente**, **telemetria real de tokens** (OmniRoute, OpenRouter e CLIs), **vinculação de skills por agente** e **imersão total na IDE**.

## Recursos Principais
- **Auto-Router + Fallback Automático:** classifica tarefas (`simples`, `media`, `complexa`) e roteia para o melhor agente disponível (`DeepSeek`, `OpenCode + OmniRoute`, `Gemini`, `OpenRouter`, `Claude Code`, `Codex`).
- **Telemetria Real de Tokens:**
  - Consulta modelos ativos no **OmniRoute** (`http://127.0.0.1:20128/v1/models`).
  - Consulta uso e créditos no **OpenRouter** (`GET /api/v1/key` via `OPENROUTER_API_KEY`).
  - Captura contagens exatas de tokens (`total_tokens`, `input_tokens`/`output_tokens`) direto do output dos CLIs.
- **Skills por Agente:** escaneia `~/.gemini/config/skills`, `~/.agents/skills` e `.agents/skills` e injeta as skills ativas no prompt de cada agente.
- **Imersão Total na IDE:** sincroniza a paleta de cores da Title Bar, Activity Bar, Side Bar, Painel Direito e Status Bar com o agente ativo.

## Instalação Local
```powershell
npx -y @vscode/vsce package --allow-missing-repository
antigravity-ide --install-extension creche-dos-bots-3.1.0.vsix
```
Atalho: `Ctrl+Shift+Alt+C`
