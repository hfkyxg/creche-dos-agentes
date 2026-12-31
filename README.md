<div align="center">

# 🌿 Creche dos Agentes

**Mission Control Multi-Agente Real & Imersivo para Antigravity IDE / VS Code**

[![Version](https://img.shields.io/badge/version-7.0.0-38bdf8?style=for-the-badge)](https://github.com/hfkyxg/creche-dos-agentes/releases) [![License](https://img.shields.io/badge/license-MIT-34d399?style=for-the-badge)](LICENSE) [![Stars](https://img.shields.io/github/stars/hfkyxg/creche-dos-agentes?style=for-the-badge&color=f59e0b)](https://github.com/hfkyxg/creche-dos-agentes/stargazers) [![Last Commit](https://img.shields.io/github/last-commit/hfkyxg/creche-dos-agentes?style=for-the-badge&color=a78bfa)](https://github.com/hfkyxg/creche-dos-agentes/commits/main) [![OpenCode](https://img.shields.io/badge/OpenCode-Free%20Models-0ea5e9?style=for-the-badge)](#modelos-gratuitos-configurados)

*Orquestre modelos gratuitos (`opencode/*-free`, `omniroute/auto`) em `git worktrees` isolados, com ponte bidirecional para o Antigravity IDE, injeção automática de `SKILL.md` e Prova Real no Git.*

</div>

---

## O que é a Creche dos Agentes?

A **Creche dos Agentes** é uma extensão nativa para **Antigravity IDE** e **VS Code** que transforma o seu workspace em um **Mission Control multi-agente 100% real** — sem dados simulados e sem precisar de assinaturas de API pagas.

---

## Principais Recursos (V7.0.0)

* **🌉 Ponte Antigravity ↔ Creche (`.creche/mission.json`):** o Antigravity escreve o plano em `.creche/mission.json` e a aba **`📋 Missões`** carrega ao vivo para você editar **Papel** (`developer`, `qa`, `security`, `architect`, `docs`) e **Agente** de cada task.
* **🌿 Execução Paralela em `git worktree` Isolado (`core/missionBridge.js`):** cada task roda em seu próprio worktree (`.creche/worktrees/<id>`) sem interferir nas outras; ao concluir, você aprova com **`✓ Aplicar`** ou **`✕ Descartar`**.
* **⚡ Motor STDIN UTF-8 + Idle Timeout Dinâmico (`core/cliRunner.js`):** envia prompts via `stdin` em UTF-8 com timeout inteligente de `120s` por inatividade (reseta a cada chunk de saída).
* **🧩 Auto-Skills + Buscador `🔍 Skills` (`core/skillLoader.js`):** aplica automaticamente as skills do projeto (`.agents/skills`) e o baseline (`ponytail` + `token-optimizer`), além de detectar a stack e instalar novas skills com 1 clique.
* **🛡️ Prova Real no Disco e Git (`core/verifier.js`):** audita `git status --porcelain`, `git diff` e `node --check` antes de conceder o selo **`VERIFICADO`**.

---

## Arquitetura (V7.0.0)

```mermaid
flowchart LR
    AG[Antigravity IDE] <-->|.creche/mission.json| MB[missionBridge.js]
    MB -->|Worktree Isolado| WT1[Task 1 • Developer]
    MB -->|Worktree Isolado| WT2[Task 2 • QA]
    MB -->|Worktree Isolado| WT3[Task 3 • Security]
    WT1 & WT2 & WT3 -->|stdin UTF-8 + Auto-Skills| OC[OpenCode Free Models]
    OC --> VER[verifier.js • Prova Real]
    VER -->|Aprovar Merge| WS[Workspace Principal]
```

---

## Modelos Gratuitos Configurados

| Perfil | Agente | Modelo Padrão | Uso Ideal |
| :--- | :--- | :--- | :--- |
| **Simples** | **DeepSeek Flash** | `opencode/deepseek-v4.1-flash-free` | Execução rápida, ajustes cirúrgicos e scripts |
| **Média** | **Flint v1.1** | `opencode/flint-v1.1-free` | Implementação balanceada e múltiplos arquivos |
| **Complexa** | **Nemotron Super** | `opencode/nemotron-3.5-super-vl-free` | Arquitetura, planejamento e revisões profundas |

---

## Instalação Rápida

Baixe o `.vsix` mais recente na página de **[Releases](https://github.com/hfkyxg/creche-dos-agentes/releases)** ou compile localmente:

```powershell
git clone https://github.com/hfkyxg/creche-dos-agentes.git
cd creche-dos-agentes
npm test
npx -y @vscode/vsce package --allow-missing-repository
antigravity-ide.cmd --install-extension creche-dos-bots-7.0.0.vsix
```

Atalho: **`Ctrl+Shift+Alt+C`** (ou clique em **`🌿 Creche`** na barra inferior).

---

## Licença

Distribuído sob a licença **MIT**. Veja [`LICENSE`](LICENSE).

<div align="center"> Desenvolvido por <a href="https://github.com/hfkyxg"><strong>@hfkyxg</strong></a> </div>
