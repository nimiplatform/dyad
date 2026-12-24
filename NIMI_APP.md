# Dyad

Build an app on your PC by describing it in a chat. Review the proposed design, approve it when you are ready, and try the result in the live preview. The chat shows which files changed. Your source stays in an ordinary Git project that you can open in your own editor.

## Start a project

1. Open Dyad from Nimi Home. Choose a chat model using the Nimi button at the edge of the window. You can use a local model on your PC or a cloud connection configured in Home.
2. Describe what you want to build, or choose **Import App** to work on an existing project. If asked to choose a model, review your saved prompt and click **Continue**. Answer planning questions before approving a blueprint.
3. Try the generated interface in **Preview**. Use **Code** to inspect it, then describe your next change in the same chat.

Theme drafts, conversation summaries, code exploration and tool reviews use the chat model. To draft a theme from screenshots, choose a model that accepts images. Use the same side button to select models for generating pictures, dictation and semantic code search.

Manage your subscription under **Settings → Dyad Pro**. Renewing a subscription leaves your chat model and draft unchanged. Agent usage still counts toward your Dyad plan. Signing in to a separate coding CLI does not change where Dyad sends requests. Semantic search sends the eligible project files to the configured embedding model. For web search, open Jev Search on your PC, configure its search service there, and grant Dyad access in Nimi Home. Search results return to the model selected in Dyad. Dyad Pro features retain their upstream subscription requirements. PDF input requires a Runtime and model that accept original PDF documents. A local text model can build an app without supporting PDF input.

## Projects and data

After a local update on macOS, the system may ask for access to Dyad’s existing Keychain item. The desktop window can stay blank while macOS waits for your decision.

The desktop profile holds your conversation database, project index, and settings. Source files, Git history, dependencies, and attachments live in the project folder, under `~/dyad-apps/` by default. Development registrations and installed copies have separate profiles. Opening the same project directory in two profiles shares the files. In imported conversations, Dyad can continue from the messages saved in the project. New replies use your Nimi model. Private state held by another CLI is unavailable. Back up both locations to keep your work and conversations.

The selected model can receive your prompt, selected project context, and attachments. Local tools can change files and run project commands. Review tool approval requests. Publishing or linking a repository uses the external service you select.

## Help and license

[Dyad documentation](https://www.dyad.sh/docs) · [Report a problem with the Nimi edition](https://github.com/nimiplatform/nimi/issues)

Dyad is by Will Chen, Dyad Tech, Inc., and the Dyad contributors. The base code carries the Apache-2.0 license. The code under `src/pro` carries separate FSL-1.1-ALv2 terms.
