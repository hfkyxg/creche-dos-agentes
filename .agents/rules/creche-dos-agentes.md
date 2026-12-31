# Regras do Projeto: Creche dos Agentes (`creche-dos-bots-ext`)

- **Stack:** Extensão VS Code / Antigravity IDE em Node.js (`extension.js` + `core/*.js` + `media/index.html` com Tailwind).
- **Foco de Modelos:** Apenas modelos e roteadores gratuitos (`opencode/*-free`, `omniroute/auto`). Não reintroduzir `gemini-cli` pago/bloqueado.
- **Motor:** Toda execução de agente usa `stdin` UTF-8 (`core/cliRunner.js`) com `Idle Timeout` dinâmico e `E:\npm-global` no `PATH`.
- **Validação Obrigatória:** Após qualquer edição em JS, rodar `node --check` nos 5 arquivos (`core/cliRunner.js`, `core/skillLoader.js`, `core/verifier.js`, `core/orchestrator.js`, `extension.js`), empacotar com `npx -y @vscode/vsce package --allow-missing-repository` e instalar via `antigravity-ide.cmd --install-extension`.
- **Git:** Autor global `hfkyxg` (`147775567+hfkyxg@users.noreply.github.com`); `.vsix` antigos e `_archive/` fora do controle de versão.
