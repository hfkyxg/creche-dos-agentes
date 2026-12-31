# AGENTS.md — Creche dos Agentes (Antigravity / VS Code Extension)

Este arquivo define a arquitetura, as regras invioláveis e o fluxo oficial de desenvolvimento, validação e empacotamento da extensão **Creche dos Agentes**. Todo agente (Antigravity, OpenCode ou CLI local) que atuar neste repositório deve seguir estas diretrizes estritamente.

---

## 1. Propósito da Aplicação

A **Creche dos Agentes** é uma extensão nativa para **Antigravity IDE / VS Code** que atua como um **Mission Control multi-agente real** no workspace aberto pelo usuário:

* Orquestra agentes gratuitos via CLI local (`opencode`) com **alternância automática (Auto-Router + Fallback)**.
* Injeta `SKILL.md` reais nos prompts quando selecionadas ou compatíveis.
* Audita entregas de forma objetiva no disco e no Git (**Prova Real**), sem confiar apenas no texto retornado pelo modelo.
* Integra visualmente toda a IDE (cores dos painéis, barra de status, sidebar nativa e sincronização com o editor ativo).

---

## 2. Arquitetura e Mapa de Arquivos

Diretório fonte da extensão: `C:\Users\Frank\creche-dos-bots-ext\`

```text
creche-dos-bots-ext/
├── AGENTS.md               # Este arquivo (contrato fixo do projeto)
├── README.md               # Documentação principal do repositório
├── package.json            # Manifesto da extensão, comandos, sidebar e versão
├── extension.js            # Host da extensão: Webview, Sidebar, Imersão IDE, IPC e Preflight Real
├── core/
│   ├── cliRunner.js        # Transporte STDIN UTF-8, enriquecimento de PATH (Windows) e extração de erros
│   ├── orchestrator.js     # Motor de execução (Direto Verificado + Pipeline Multi-Etapas + Fallback)
│   ├── skillLoader.js      # Leitura de frontmatter e injeção real de SKILL.md (global e .agents/skills)
│   └── verifier.js         # Prova Real no disco/Git (git status, git diff, node --check, .bat/.cmd, testes)
├── media/
│   ├── index.html          # Interface Mission Control + Habitat Pixel Art (arquivo único autocontido)
│   └── agentes-icon.svg    # Ícone da Activity Bar
├── docs/                   # Guias ativos e documentação complementar
├── scripts/                # Scripts auxiliares reutilizáveis (.ps1, .bat, .sh)
└── _archive/               # Arquivos exportados já aplicados, versões antigas e duplicatas (ignorado no Git)
```

---

## 3. Regras Invioláveis (Nunca Quebrar)

### 3.1. Execução Real e Zero Dados Simulados

* **Proibido** inventar tokens, tempos, diffs, etapas ou status fictícios.
* Todos os contadores (`% ctx`, tokens `~chars/4`, execuções, duração em segundos) devem nascer zerados e subir apenas com processos reais executados.
* Nenhuma execução pode receber selo `VERIFICADO` sem passar pelo `core/verifier.js`.

### 3.2. Transporte Obrigatório via `stdin` UTF-8 (Windows-Safe)

* **Nunca** passar prompts longos ou textos do usuário como argumento de linha de comando no `cmd.exe` (quebra com `< > | & % ^`, aspas e limite de caracteres).
* Toda chamada de agente deve passar por `core/cliRunner.js` (`runAgentViaStdin`), escrevendo o prompt diretamente no `stdin` em UTF-8 e garantindo `%APPDATA%\npm` no `PATH`.

### 3.3. Modelos Padrão Compatíveis com Tool Calling

* Agentes padrão ativos devem usar modelos gratuitos **com suporte real a tool calling** validados no `opencode`:
  * **Simples / Rápido:** `opencode run -m opencode/deepseek-v4.1-flash-free`
  * **Média / Implementação:** `opencode run -m opencode/flint-v1.1-free`
  * **Complexa / Arquitetura:** `opencode run -m opencode/nemotron-3.5-super-vl-free`
* **Não** definir `omniroute/auto` como padrão enquanto o combo não tiver alvos com *tool calling* habilitado.
* **Não** habilitar `gemini` CLI por padrão (login individual descontinuado pela Google sem `GEMINI_API_KEY`).

### 3.4. Interface (Mission Control & Habitat)

* **Terminologia:** usar sempre **Agentes** (nunca chamar de "bots" nos textos visíveis da UI).
* **Preservar os Pets em Pixel Art** (`getPetSVG`) e as **barras reais de utilização de contexto (`% ctx`)** nos cards laterais.
* **Abstração limpa (estilo Soneek):** nunca despejar `stdout` bruto na tela principal do Mission Control. Exibir eventos curtos na coluna *Atividade*, entregas resumidas em *Quem já entrou* e abrir o log completo apenas no **Modal/Drawer de Detalhe** ao clicar.
* **Histórico de instruções obrigatório:** manter navegação `↑` / `↓`, botão `↩ Última`, persistência em `globalState` + `localStorage` e restauração automática do prompt no campo de entrada caso todos os agentes falhem.

### 3.5. Skills

* Meta-skills (`delegate-omniroute`, `find-skills`, `skill-tracer`, `delegate-deepseek`) **não** devem ser auto-injetadas; só entram quando o usuário clicar explicitamente no chip correspondente.

### 3.6. Trava de Autoria Git (`hfkyxg`)

* **Proibido** executar `git commit` se `git config user.name` estiver vazio ou igual a valores genéricos (`Your Name`, `User`, `root`) **ou** se `git config user.email` estiver vazio ou igual a valores genéricos (`you@example.com`, `example@example.com`).
* Antes de qualquer commit autorizado pelo usuário, o agente **deve** rodar `git config --show-origin user.name` e `git config --show-origin user.email` e confirmar que o e-mail pertence à conta GitHub **`hfkyxg`** (ou `ID+hfkyxg@users.noreply.github.com`).
* Se detectar configuração genérica, o agente deve **abortar o commit** e avisar o usuário imediatamente para corrigir o `git config`.

### 3.7. Higiene e Organização Automática de Arquivos na Raiz

* **Raiz sempre limpa:** o diretório principal da aplicação (e a pasta de apoio `creche_bots`) deve conter na raiz **apenas** os arquivos oficiais ativos (`AGENTS.md`, `README.md`, `package.json`, `extension.js`, `LICENSE`, configs de build e as pastas estruturais `core/`, `media/`, `src/`, `test/`, `docs/`, `scripts/`).
* **Classificação obrigatória após uso/consumo:** sempre que um arquivo solto for enviado pelo usuário ou utilizado em uma tarefa (ex.: arquivos exportados com slugs longos como `agents-md-*.md`, `readme-md-*.md`, `correção-*.md`, `reestruturação-*.md`, `motor-*.md`, `.html` avulsos, `.ps1` ou `.vsix` antigos), o agente deve organizá-lo imediatamente após concluir a aplicação:
  1. **Guias e documentação útil permanente** (ex.: verificação de skills, guia de autoria Git, arquitetura) → mover para `docs/` com nome curto em `kebab-case`.
  2. **Scripts reutilizáveis** (`.ps1`, `.bat`, `.sh`) → mover para `scripts/`.
  3. **Arquivos exportados já aplicados nos arquivos oficiais, versões antigas (ex.: v5.x, v6.0, v6.1), duplicatas (`(1)`, `-2`) e `.vsix` obsoletos** → mover para `_archive/` (organizando por subpasta quando útil, ex.: `_archive/old-patches/`).
* **Nunca excluir definitivamente sem permissão:** em vez de deletar arquivos enviados pelo usuário, **sempre mova para `_archive/`** para preservar histórico e evitar perda acidental.
* **Proteção no Git:** garantir que `_archive/` e `*.vsix` estejam listados no `.gitignore` para que arquivos temporários ou arquivados nunca subam para o GitHub.

---

## 4. Fluxo Oficial de Validação, Empacotamento e Instalação

Sempre que qualquer arquivo JS ou HTML da extensão for alterado, execute **todos** os passos abaixo na ordem antes de concluir a tarefa:

```powershell
# 1. Validar sintaxe de todos os módulos JS (obrigatório: exit code 0 em todos)
node --check "C:\Users\Frank\creche-dos-bots-ext\core\cliRunner.js"
node --check "C:\Users\Frank\creche-dos-bots-ext\core\skillLoader.js"
node --check "C:\Users\Frank\creche-dos-bots-ext\core\verifier.js"
node --check "C:\Users\Frank\creche-dos-bots-ext\core\orchestrator.js"
node --check "C:\Users\Frank\creche-dos-bots-ext\extension.js"

# 2. Empacotar o .vsix
Set-Location "C:\Users\Frank\creche-dos-bots-ext"
npx -y @vscode/vsce package --allow-missing-repository

# 3. Instalar no Antigravity IDE (ajustar versão conforme package.json)
antigravity-ide.cmd --install-extension "C:\Users\Frank\creche-dos-bots-ext\creche-dos-bots-6.2.0.vsix"
```

Após instalar, o usuário deve executar `Ctrl+Shift+P` → **`Developer: Reload Window`** no Antigravity.

---

## 5. Teste de Sanidade Rápido (Smoke Test)

Para validar que o transporte `stdin` e o modelo executor estão saudáveis fora da UI:

```powershell
echo Responda apenas OK | opencode run -m opencode/deepseek-v4.1-flash-free
```

Resultado esperado: `OK` com `exit code 0`.

---

## 6. Regras de Edição para Agentes neste Repositório

1. Faça **edições cirúrgicas**; nunca reescreva `media/index.html` ou `extension.js` do zero sem necessidade explícita.
2. Nunca deixe arquivos truncados ou com sintaxe quebrada — valide com `node --check` antes de responder.
3. Não execute `git commit` nem `git push` sem solicitação explícita do usuário — e, quando autorizado, cumpra obrigatoriamente a **Regra 3.6 (Trava de Autoria Git)**.
4. Após consumir qualquer arquivo enviado na raiz, aplique a **Regra 3.7 (Higiene e Organização)** movendo-o para `docs/`, `scripts/` ou `_archive/`.
5. Ao finalizar qualquer entrega, informe objetivamente:
   * Quais arquivos foram alterados ou organizados.
   * O resultado real dos checks (`node --check`, testes ou build).
   * O caminho do `.vsix` gerado e se foi instalado.