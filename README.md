<div align="center">

# 🌿 Creche dos Agentes

**Mission Control Multi-Agente Real & Imersivo para Antigravity IDE / VS Code**

[![Version](https://img.shields.io/badge/version-6.2.0-38bdf8?style=for-the-badge)](https://github.com/hfkyxg/creche-dos-agentes) [![License](https://img.shields.io/badge/license-MIT-34d399?style=for-the-badge)](LICENSE) [![IDE](https://img.shields.io/badge/Antigravity%20%2F%20VS%20Code-1.85%2B-a78bfa?style=for-the-badge)](#instala%C3%A7%C3%A3o) [![Transport](https://img.shields.io/badge/Engine-STDIN%20UTF--8-0ea5e9?style=for-the-badge)](#arquitetura) [![CLI](https://img.shields.io/badge/OpenCode-Free%20Models-f59e0b?style=for-the-badge)](#modelos-gratuitos-configurados)

</div>

---

## O que é a Creche dos Agentes?

A **Creche dos Agentes** é uma extensão nativa para **Antigravity IDE** e **VS Code** que transforma o seu workspace em um **Mission Control multi-agente 100% real** — sem dados simulados e sem precisar de assinaturas de API pagas.

Ela orquestra modelos gratuitos via CLI local (`opencode`), injeta `SKILL.md` reais sob demanda, audita alterações diretamente no disco e no Git (**Prova Real**) e integra visualmente toda a IDE em um único ambiente dinâmico.

---

## Principais Recursos (V6.2)

* **⚡ Motor STDIN UTF-8 (`core/cliRunner.js`):** envia prompts diretamente via `stdin` em UTF-8 (Windows-safe), eliminando falhas de parsing do `cmd.exe` com acentos, caracteres especiais ou prompts longos.
* **🔀 Auto-Router + Fallback Automático:** seleciona o agente ideal por complexidade (`simples`, `media`, `complexa`) e transfere a tarefa automaticamente para o próximo agente saudável caso ocorra qualquer erro.
* **🛡️ Prova Real no Disco e Git (`core/verifier.js`):** nunca confia apenas na resposta textual do modelo. Valida `git status --porcelain`, `git diff`, `node --check` em arquivos JS e existência/conteúdo de scripts `.bat`/`.cmd` antes de conceder o selo **`VERIFICADO`**.
* **🧩 Injeção Real de Skills (`core/skillLoader.js`):** lê e injeta o conteúdo de arquivos `SKILL.md` (`~/.gemini/config/skills` e `.agents/skills`), mantendo meta-skills isoladas para ativação manual via chips.
* **📊 Telemetria Real & Barras de Contexto (`% ctx`):** contadores de tokens (`~chars/4`), execuções e duração começam zerados e sobem ao vivo conforme os processos reais rodam.
* **↩️ Histórico Persistente de Instruções (`↑` / `↓`):** navegue pelas últimas 40 instruções no Mission Control e no Terminal, recupere com 1 clique no botão **`↩ Última`** e conte com restauração automática do prompt em caso de falha.
* **🩺 Preflight Real (`Testar Agentes`):** valida a saúde de cada agente com um ping real via `stdin`, exibindo o motivo exato se algum modelo ou CLI falhar.
* **✨ Imersão Total na IDE + Habitat Pixel Art:** sincroniza as cores da barra superior, Explorer, Activity Bar, painel lateral e barra de status com o Habitat, incluindo Sidebar nativa e detecção do arquivo aberto no editor.

---

## Modelos Gratuitos Configurados

Validados com suporte real a **tool calling** no `opencode`:

| Perfil | Agente | Modelo Padrão | Uso Ideal |
| :--- | :--- | :--- | :--- |
| **Simples** | **DeepSeek Flash** | `opencode/deepseek-v4.1-flash-free` | Execução rápida, ajustes cirúrgicos e scripts |
| **Média** | **Flint v1.1** | `opencode/flint-v1.1-free` | Implementação balanceada e múltiplos arquivos |
| **Complexa** | **Nemotron Super** | `opencode/nemotron-3.5-super-vl-free` | Arquitetura, planejamento e revisões profundas |

> Todos os agentes, tiers e comandos podem ser ativados, desativados ou editados a qualquer momento pelo modal **`⚙️ Agentes`**.

---

## Arquitetura

```text
creche-dos-bots-ext/
├── AGENTS.md               # Contrato fixo e regras arquiteturais do projeto
├── package.json            # Manifesto da extensão, comandos, atalhos e sidebar
├── extension.js            # Host VS Code/Antigravity, Webview, Imersão IDE e IPC
├── core/
│   ├── cliRunner.js        # Transporte STDIN UTF-8, PATH enriquecido e parser de erros
│   ├── orchestrator.js     # Modos Direto Verificado & Pipeline Multi-Etapas + Fallback
│   ├── skillLoader.js      # Leitura de frontmatter e injeção controlada de SKILL.md
│   └── verifier.js         # Prova Real (git status, git diff, node --check, .bat/.cmd)
└── media/
    ├── index.html          # Interface Mission Control + Habitat Pixel Art
    └── agentes-icon.svg    # Ícone nativo na Activity Bar
```

---

## Pré-requisitos

* **Node.js** 18+
* **Git** disponível no `PATH`
* **OpenCode CLI** instalado e configurado (`opencode models` listando os modelos gratuitos)
* **Antigravity IDE** ou **VS Code** (`^1.85.0`)

---

## Instalação e Build Local

```powershell
# 1. Clonar o repositório
git clone https://github.com/hfkyxg/creche-dos-agentes.git
cd creche-dos-agentes

# 2. Validar sintaxe de todos os módulos
node --check core/cliRunner.js
node --check core/skillLoader.js
node --check core/verifier.js
node --check core/orchestrator.js
node --check extension.js

# 3. Empacotar a extensão (.vsix)
npx -y @vscode/vsce package --allow-missing-repository

# 4. Instalar no Antigravity IDE (ou via Extensions -> Install from VSIX...)
antigravity-ide.cmd --install-extension creche-dos-bots-6.2.0.vsix
```

Após instalar, execute **`Ctrl+Shift+P` → `Developer: Reload Window`** e abra o painel clicando em **`🌿 Creche V6.2`** na barra inferior ou usando o atalho **`Ctrl+Shift+Alt+C`**.

---

## Licença

Distribuído sob a licença **MIT**. Veja [`LICENSE`](LICENSE) para mais detalhes.

---

<div align="center"> Desenvolvido por <a href="https://github.com/hfkyxg"><strong>@hfkyxg</strong></a> </div>