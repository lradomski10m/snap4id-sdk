---
title: Kontekst dla agentów
description: Pliki, dzięki którym agent programistyczny (Claude Code, Codex, Antigravity, Cursor i inne) poprawnie integruje Snap4ID, oraz ich instalacja w każdym z agentów.
documents: [app-embed, partner-api, web-embed]
sourceHash: 'dd4cad4576f7'
---

Dokumentacja, pod adresem [sdk.snap4.id](https://sdk.snap4.id), jest publikowana w formach, które agent programistyczny może wczytać. Pliki dla agentów są po
angielsku; polska wersja dokumentacji jest pod `/pl/`.

| Plik | Zawartość |
| --- | --- |
| [`/llms.txt`](/llms.txt) | indeks wszystkich stron z najważniejszymi zasadami na początku |
| [`/llms-full.txt`](/llms-full.txt) | wszystkie strony w jednym pliku Markdown |
| [`/llms-small.txt`](/llms-small.txt) | to samo w skrócie |
| [`/agent-context/AGENTS.md`](/agent-context/AGENTS.md) | gotowe instrukcje do repozytorium |
| [`/agent-context/CLAUDE.md`](/agent-context/CLAUDE.md) | dla Claude Code: importuje `AGENTS.md` |
| `/agent-context/skills/<name>/SKILL.md` | umiejętności zadaniowe: [lokalne wypróbowanie przykładu i uruchomienie](/agent-context/skills/snap4id-try-example/SKILL.md), [dodanie do aplikacji mobilnej](/agent-context/skills/snap4id-integrate-embed/SKILL.md), [dodanie do serwisu internetowego](/agent-context/skills/snap4id-integrate-web/SKILL.md), [weryfikacja potwierdzeń w backendzie](/agent-context/skills/snap4id-verify-receipts-backend/SKILL.md), [diagnoza zawieszonego zakupu](/agent-context/skills/snap4id-debug-stuck-purchase/SKILL.md) |

Te same pliki tworzą folder `agent-context/` repozytorium SDK,
[github.com/lradomski10m/snap4id-sdk](https://github.com/lradomski10m/snap4id-sdk). Opisują wyłącznie publiczne SDK i
nie zawierają kluczy ani danych partnera. Należy je aktualizować razem z SDK.

## Instalacja umiejętności

Agent potrzebuje zasad (`AGENTS.md`) i umiejętności (`skills/<name>/`). Folder wystarczy pobrać raz, a następnie
uruchomić polecenia dla danego agenta w katalogu głównym projektu:

```sh
S4="$(mktemp -d)/snap4id-sdk"
git clone --depth 1 --filter=blob:none --sparse https://github.com/lradomski10m/snap4id-sdk.git "$S4"
git -C "$S4" sparse-checkout set agent-context
```

Codex, Antigravity i Cursor czytają umiejętności projektu z `.agents/skills/`, więc jedna kopia w tym folderze
wystarcza wszystkim trzem.

<!-- Dokumentacja dostawców, na której opierają się te kroki (sprawdzona 2026-11-30):
  Claude Code: https://code.claude.com/docs/en/skills, https://code.claude.com/docs/en/memory,
    https://code.claude.com/docs/en/plugins/install.md, https://code.claude.com/docs/en/plugins/marketplace-reference.md
  Codex: https://learn.chatgpt.com/docs/build-skills, https://learn.chatgpt.com/docs/agent-configuration/agents-md
    (wcześniej developers.openai.com/codex/skills i /codex/guides/agents-md)
  Antigravity: https://antigravity.google/docs/skills, https://antigravity.google/docs/rules
  Cursor: https://cursor.com/docs/skills i https://cursor.com/docs/rules (przekierowują na
    https://docs.grok.com/build/agents-window/skills i /rules) -->

### Claude Code

Umiejętności można zainstalować jako wtyczkę z repozytorium SDK (z `--scope project` w drugim poleceniu wtyczka
zostaje zapisana w `.claude/settings.json` projektu; każdy członek zespołu i tak uruchamia oba polecenia raz):

```sh
claude plugin marketplace add lradomski10m/snap4id-sdk
claude plugin install snap4id@snap4id-sdk
```

W sesji to samo robią `/plugin marketplace add lradomski10m/snap4id-sdk` i `/plugin install snap4id@snap4id-sdk`.
Umiejętności wtyczki mają przedrostek, na przykład `/snap4id:snap4id-integrate-embed`. Zamiast tego umiejętności można
skopiować do `.claude/skills/` (ten projekt) lub `~/.claude/skills/` (wszystkie projekty):

```sh
mkdir -p .claude/skills && cp -R "$S4/agent-context/skills/." .claude/skills/
```

Zasady nie są częścią wtyczki. Claude Code czyta `CLAUDE.md`, a `AGENTS.md` tylko wtedy, gdy `CLAUDE.md` nie ma, więc
należy skopiować plik i zaimportować go wierszem `@AGENTS.snap4id.md` we własnym `CLAUDE.md`:

```sh
cp "$S4/agent-context/AGENTS.md" AGENTS.snap4id.md
```

Sprawdzenie: `/skills` pokazuje pięć umiejętności (`/reload-skills` wczytuje świeżo skopiowaną).

### Codex

Codex czyta umiejętności z `.agents/skills/` w każdym folderze od katalogu roboczego do katalogu głównego repozytorium
oraz z `~/.agents/skills/` dla wszystkich projektów. Czyta `AGENTS.md`, ale nie ma importu, więc zasady należy
dopisać:

```sh
mkdir -p .agents/skills && cp -R "$S4/agent-context/skills/." .agents/skills/
cat "$S4/agent-context/AGENTS.md" >> AGENTS.md
```

Sprawdzenie: `/skills` je pokazuje; można też wpisać `$` i wybrać jedną. Jeśli którejś brakuje, należy uruchomić Codex
ponownie (czyta `AGENTS.md` raz na uruchomienie).

### Antigravity

Antigravity czyta umiejętności obszaru roboczego z `.agents/skills/`, globalne z `~/.gemini/config/skills/`, a
`AGENTS.md` w obszarze roboczym traktuje jako regułę:

```sh
mkdir -p .agents/skills && cp -R "$S4/agent-context/skills/." .agents/skills/
cat "$S4/agent-context/AGENTS.md" >> AGENTS.md
```

Sprawdzenie: menu Customizations w panelu agenta pokazuje umiejętności; `/snap4id-integrate-embed` uruchamia jedną z
nich.

### Cursor

Cursor czyta umiejętności z `.agents/skills/` lub `.cursor/skills/` (ten projekt) oraz z `~/.agents/skills/` lub
`~/.cursor/skills/` (wszystkie projekty); wczytuje też `.claude/skills/`, więc działają również umiejętności
skopiowane dla Claude Code. Czyta `AGENTS.md` w katalogu głównym projektu:

```sh
mkdir -p .agents/skills && cp -R "$S4/agent-context/skills/." .agents/skills/
cat "$S4/agent-context/AGENTS.md" >> AGENTS.md
```

Sprawdzenie: Customize → Skills pokazuje umiejętności; `/` w czacie Agent pozwala uruchomić jedną z nich.

### Inni agenci

Gdzie agent czyta instrukcje i umiejętności, należy sprawdzić w jego dokumentacji. Pliki można też pobrać z tej
dokumentacji:

```sh
mkdir -p .agents/skills
curl -fsSL https://<these docs>/agent-context/AGENTS.md -o AGENTS.snap4id.md
for s in snap4id-try-example snap4id-integrate-embed snap4id-integrate-web snap4id-verify-receipts-backend snap4id-debug-stuck-purchase; do
  mkdir -p ".agents/skills/$s" && curl -fsSL "https://<these docs>/agent-context/skills/$s/SKILL.md" -o ".agents/skills/$s/SKILL.md"
done
```

Następnie należy odwołać się do `AGENTS.snap4id.md` z własnego pliku instrukcji albo dopisać go do niego.
