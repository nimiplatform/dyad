# Dyad 1.25.7 for Nimi

- Build the macOS Keychain reader addon before tests and packaging, keep the GitHub DNS failure test deterministic behind proxy environments, and give hybrid integration tests a 30s timeout on Apple Silicon runners.

# Dyad 1.25.6 for Nimi

- Publish dual-platform desktop packages via `@nimiplatform/app-tools@0.18.4` and the updated Apple Silicon build workflow.

# Dyad 1.25.5 for Nimi

- The project editor checks the active Nimi session on startup and stops using the previous account’s connection when access ends.

# Dyad 1.25.4 for Nimi

- Select chat, code search, image and dictation models in Nimi Center. The editor keeps your prompt when switching models.
- Continue imported conversations with their saved messages. New replies use your selected Nimi model without resuming a separate CLI session.
- Start from a description or import an existing app. Review the plan and proposed file changes, then try them in the preview.
- Keep projects in ordinary Git repositories on your PC and open them in your own editor.

Only approve commands and file changes you understand. Cloud requests may include code, prompts, images or voice recordings.
