# Dyad

Build an app on your PC by describing it in a chat. Review the proposed design, approve it when you are ready, and try the result in the live preview. The chat shows which files changed. Your source stays in an ordinary Git project that you can open in your own editor.

## Start a project

1. Open Dyad from Nimi Home. In **Model settings**, choose a text generation model and save the configuration. You can use the model selected on your PC or a cloud connection configured in Home.
2. Describe what you want to build, or use **Import App** to work on an existing project. If Dyad asks a planning question, answer it before approving the blueprint.
3. Try the generated interface in **Preview**. Use **Code** to inspect it, then describe your next change in the same chat.

Image creation, voice transcription, and semantic code search have separate model settings. Semantic search sends the eligible project files to the configured embedding model. For web search, open Jev Search on your PC, configure its search service there, and grant Dyad access in Nimi Home. Search results return to the model selected in Dyad. Dyad Pro features retain their upstream subscription requirements. PDF input requires a Runtime and model that accept original PDF documents. A local text model can build an app without supporting PDF input.

## Projects and data

After a local update on macOS, the system may ask for access to Dyad’s existing Keychain item. The desktop window can stay blank while macOS waits for your decision.

The desktop profile holds your conversation database, project index, and settings. Source files, Git history, dependencies, and attachments live in the project folder, under `~/dyad-apps/` by default. Development registrations and installed copies have separate profiles. Opening the same project directory in two profiles shares the files. In imported conversations, Dyad can continue from the messages saved in the project. New replies use your Nimi model. Private state held by another CLI is unavailable. Back up both locations to keep your work and conversations.

The selected model can receive your prompt, selected project context, and attachments. Local tools can change files and run project commands. Review tool approval requests. Publishing or linking a repository uses the external service you select.

The Web companion is being prepared for Nimi source admission. It supports browsing project names and recent chats on a connected PC, reading a saved reply with your permission, and sending a brief to the configured model to save a plan as a new desktop chat. The project name and brief are the model inputs for this action. An unsent brief stays in the same browser tab when you disconnect and reconnect to the same account, workspace, and project. Desktop editing, the terminal, and live preview are available in the desktop workspace.

## Help and license

[Dyad documentation](https://www.dyad.sh/docs) · [Report a problem with the Nimi edition](https://github.com/nimiplatform/dyad/issues)

Dyad is by Will Chen, Dyad Tech, Inc., and the Dyad contributors. The base code carries the Apache-2.0 license. The code under `src/pro` carries separate FSL-1.1-ALv2 terms.
