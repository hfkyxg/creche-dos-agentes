<div align="center">

# 🌿 Creche dos Agentes

**Habitat Multi-Agente Imersivo para Antigravity IDE & VS Code**

[![Version](https://img.shields.io/badge/version-4.1.1-38bdf8?style=for-the-badge)](https://github.com/hfkyxg/creche-dos-agentes/releases)
[![License](https://img.shields.io/badge/license-MIT-34d399?style=for-the-badge)](./LICENSE)
[![IDE](https://img.shields.io/badge/Antigravity%20%2F%20VS%20Code-1.85+-a78bfa?style=for-the-badge)](https://antigravity.google)
[![OpenCode](https://img.shields.io/badge/OpenCode-CLI-4D6BFE?style=for-the-badge)](https://opencode.ai)
[![OmniRoute](https://img.shields.io/badge/OmniRoute-Auto--Combo-f472b6?style=for-the-badge)](http://localhost:20128)

*Orquestre múltiplos agentes de IA em Pixel Art diretamente dentro da sua IDE, com Auto-Router inteligente, seleção de modelos ao vivo, telemetria real de tokens, skills vinculadas e atmosfera dinâmica.*

</div>

---

## ✨ Visão Geral

A **Creche dos Agentes** transforma sua IDE em um centro de comando multi-agente:

- **⚡ Auto-Router + Rotação Intra-Provedor:** classifica cada tarefa (`simples`, `média`, `complexa`), rotaciona automaticamente entre modelos do mesmo provedor se um falhar e faz fallback entre agentes sem interromper o fluxo.
- **🎛️ Seletor de Modelo ao Vivo:** escolha `Modelo: Padrão do Agente` ou force qualquer modelo disponível no `opencode models` (`deepseek-v4.1-flash-free`, `nemotron-3.5-super-vl-free`, `omniroute/auto`, `openrouter/auto`, etc.) direto no Orquestrador.
- **📊 Telemetria Real de Tokens:**
  - Consulta modelos ativos no **OmniRoute** (`http://127.0.0.1:20128/v1/models`).
  - Consulta uso e créditos no **OpenRouter** (`GET /api/v1/key` via `OPENROUTER_API_KEY`).
  - Captura contagens exatas de tokens (`total_tokens`, `input_tokens`/`output_tokens`) do output dos CLIs.
- **🧩 Skills por Agente:** escaneia `~/.gemini/config/skills`, `~/.agents/skills`, `~/.claude/skills`, `.agents/skills` e `.claude/skills` do projeto e injeta automaticamente as skills vinculadas ao agente no prompt.
- **🎨 Imersão Total na IDE:** sincroniza a paleta da Title Bar, Activity Bar, Side Bar, Painel Direito e Status Bar com a cor do agente ativo.
- **📦 100% Offline:** CSS (Tailwind gerado) e áudio (Tone.js) são empacotados em `media/`; nenhum CDN é necessário para a interface funcionar.
- **🛡️ Segurança:** comandos sensíveis exigem aprovação explícita, o host valida caminhos/cores/modelos e a UI escapa dados dinâmicos (sem XSS).

---

## 🧭 Arquitetura

```mermaid
flowchart LR
    U[Você / IDE Antigravity] --> OR[Auto-Router + Seletor de Modelo]
    OR -->|Simples| DS[DeepSeek V4.1 Flash Free]
    OR -->|Média| OC[OpenCode + OmniRoute]
    OR -->|Complexa| NM[Nemotron 3.5 Super Free]
    OR -->|Opcional| ORT[OpenRouter / Claude / Codex]
    DS & OC & NM & ORT --> TEL[Telemetria Real de Tokens + Git Diff]
    TEL --> UI[Habitat Pixel Art + Sidebar + Status Bar]
```

---

## 🤖 Agentes & Especializações

| Agente | Tier | Modelo Padrão | Skills Vinculadas |
| :--- | :--- | :--- | :--- |
| **DeepSeek** | `simples` | `opencode/deepseek-v4.1-flash-free` | `ponytail` |
| **OpenCode** | `media` | `omniroute/auto` | `delegate-omniroute`, `lean-build` |
| **Gemini** | `complexa` | `opencode/nemotron-3.5-super-vl-free` | `investigate-first`, `safe-refactor` |
| **OpenRouter** | `media` | `openrouter/auto` | `delegate-omniroute` |
| **Claude Code** | `complexa` | `claude -p` | `ponytail-review` |
| **Codex** | `media` | `codex` | `testing-pyramid` |

---

## 🚀 Guias Interativos

<details>
<summary><strong>1. Instalação Rápida (VSIX ou Código-Fonte)</strong></summary>

```powershell
# Gerar CSS local e rodar testes
npm run build:css
npm test

# Empacotar a extensão
npx -y @vscode/vsce package --allow-missing-repository

# Instalar no Antigravity IDE
antigravity-ide --install-extension creche-dos-bots-4.1.1.vsix
```

</details>

<details>
<summary><strong>2. Como Usar o Seletor de Modelos e Auto-Router</strong></summary>

1. Abra o Habitat com **`Ctrl+Shift+Alt+C`** (ou clique em `🌿 Creche dos Agentes` na barra inferior).
2. No rodapé do **Orquestrador**, escolha:
   - **Agente:** `⚡ Auto-Router` (alterna automaticamente) ou um agente específico.
   - **Modelo:** `Modelo: Padrão do Agente` ou qualquer modelo listado no segundo dropdown.
3. Digite sua tarefa e pressione **Executar** — o streaming aparece ao vivo e o **Git Diff** atualiza automaticamente.

</details>

<details>
<summary><strong>3. Configurar Telemetria Real (OmniRoute + OpenRouter)</strong></summary>

- **OmniRoute:** rode `omniroute` no terminal (ou use o comando `Creche dos Agentes: Iniciar Gateway OmniRoute` no `Ctrl+Shift+P`). A extensão lê `http://127.0.0.1:20128/v1/models` automaticamente.
- **OpenRouter:** defina a variável de ambiente `OPENROUTER_API_KEY` para exibir uso e créditos reais no rodapé.

</details>

<details>
<summary><strong>4. Atalhos e Comandos</strong></summary>

| Atalho / Comando | Ação |
| :--- | :--- |
| `Ctrl+Shift+Alt+C` | Abrir Habitat & Auto-Router |
| `Creche dos Agentes: Alternar Imersão Total da IDE` | Liga/desliga a tematização dinâmica da IDE |
| `Creche dos Agentes: Iniciar Gateway OmniRoute` | Abre o gateway local na porta `20128` |

</details>

---

<div align="center">
Feito com 🌿 para acelerar fluxos multi-agente no Antigravity IDE.
</div>
