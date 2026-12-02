# Dyad

Dyad is a local, open-source AI app builder. It's fast, private, and fully under your control — like Lovable, v0, or Bolt, but running right on your machine.

[![Image](https://github.com/user-attachments/assets/f6c83dfc-6ffd-4d32-93dd-4b9c46d17790)](https://dyad.sh/)

More info at: [https://dyad.sh/](https://dyad.sh/)

## 🚀 Features

- ⚡️ **Local**: Fast, private and no lock-in.
- 🛠 **Model selection**: Select a local model or a configured cloud connection in Dyad’s Nimi Model settings.
- 🖥️ **Cross-platform**: Easy to run on Mac or Windows.

## 📦 Download

No sign-up required. Just download and go.

### [👉 Download for your platform](https://www.dyad.sh/#download)

## 🤝 Community

Join our growing community of AI app builders on **Reddit**: [r/dyadbuilders](https://www.reddit.com/r/dyadbuilders/) - share your projects and get help from the community!

## 🛠️ Contributing

**Dyad** is open-source (see License info below).

If you're interested in contributing to dyad, please read our [contributing](./CONTRIBUTING.md) doc.

## License

- All the code in this repo outside of `src/pro` is open-source and licensed under Apache 2.0 - see [LICENSE](./LICENSE).
- All the code in this repo within `src/pro` is fair-source and licensed under [Functional Source License 1.1 Apache 2.0](https://fsl.software/) - see [LICENSE](./src/pro/LICENSE).

## Nimi adaptation

The `nimi` branch starts from Dyad 1.25.0-beta.1 at `fc5d8c1fde58c411c5b143f0af8130f9e9479ea9`. It also includes the upstream v1.24.0 stable release at `8d53e02914cdcff53d55b0e0413becb4aaa48645`. That release promoted the version metadata on the stable branch; this fork retains its newer 1.25.0-beta.1 base and Nimi App version. The app keeps its Electron workspace, SQLite database, project files, and Git history. The Nimi build targets macOS arm64 and Windows x64. Run `pnpm dev` under Nimi Home for the supervised desktop workspace. Use `pnpm dev:web` for the HTTPS companion. Configure model connections in Home and select them in Dyad’s Model settings. Original notices and the separate license for `src/pro` apply.


For local prerelease testing, pack SDK, Kit (including the native package for your OS), the Vercel AI adapter and App Tools from a matching Nimi checkout. Follow the local package workflow in the [App Tools guide](https://github.com/nimiplatform/nimi/blob/main/app-tools/README.md). Use these tarballs in a development checkout. Public release builds require all pinned packages to be available from npm and a lockfile generated from those published packages.

The hosted companion needs its own registered source and the primary PC's approval. In Home, grant the Web source the operations you want to use on the installed Dyad workspace. Reading a saved answer and creating a new planning chat are separate grants.
