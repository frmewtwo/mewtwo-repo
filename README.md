<div align="center">

## With thanks to [@ajisth69](https://github.com/ajisth69)

**H-Pack (8-in-1) is a gift from Ajisth.** He built and generously shared this
single extension that folds eight adult anime sites into one Zangetsu source —
Oppai.stream, Hanimu.tv, Hentaimama, HStream.moe, HentaiOcean, Haho.moe,
HentaiBros and Hentaverse. It is a great pack: carefully merged results,
uncensored tagging, and per-site playback resolution under one roof.

Thank you, Ajisth, for the time, skill and kindness you put into it. We are
grateful to include your work here, with full credit.

<a href="https://raw.githubusercontent.com/frmewtwo/mewtwo-repo/main/index.json">
  <img src="https://img.shields.io/badge/Add%20to-Zangetsu-8B5CF6?style=for-the-badge&logo=github&logoColor=white" alt="Add this repository to Zangetsu" />
</a>
<img src="https://img.shields.io/badge/Sources-31-8B5CF6?style=for-the-badge" alt="31 published sources" />

<sub>Paste the manifest URL into <b>Zangetsu → Settings → Sources → Add repo</b></sub>

</div>

---

# Mewtwo Repo

A collection of third-party JavaScript source integrations for
[Zangetsu](https://github.com/Spyou/Zangetsu). It publishes **31 sources** —
25 anime and 6 movie/TV — as plain provider scripts plus a manifest the app
reads. The repository is maintained by [frmewtwo](https://github.com/frmewtwo).

This repository contains source code only. It does not host, store, mirror or
distribute any media. See [Safety and legal notice](#safety-and-legal-notice)
before installing anything.

---

## Install

1. Copy this manifest URL:
   <https://raw.githubusercontent.com/frmewtwo/mewtwo-repo/main/index.json>
2. In Zangetsu open **Settings → Sources → Add repo**, paste the URL and confirm.
3. Install the sources you want from the repository list. Sources that need no
   setup are ready immediately; details are in the
   [installation guide](docs/INSTALLATION.md) and the
   [source catalogue](docs/EXTENSIONS.md).

The **H-Pack (8-in-1)** source is flagged `NSFW` and shows adult material. It is
off by default in the sense that you choose to install it; only enable it if it
is legal for you and you are of legal age.

---

## Sources at a glance

| | Count | Notes |
|:--|--:|:--|
| Anime sources | 25 | Including **H-Pack (8-in-1)**, the first source flagged NSFW |
| Movie and TV sources | 6 | Including the CineStream and Jellyfin integrations |
| **Total** | **31** | Exact versions and setup requirements live in the [source catalogue](docs/EXTENSIONS.md) |

Most sources are ready to use. A few need a URL, an add-on list or your own
server credentials — [SOURCE_CONFIGURATION.md](docs/SOURCE_CONFIGURATION.md)
explains each one.

---

## Safety and legal notice

> [!WARNING]
> **This repository does not host any media.**
>
> It contains only JavaScript source code. There are no video files, no streams,
> no torrents and no copyrighted material stored here — not in the repository,
> not in its releases, not on any server we control.
>
> Every stream is fetched at request time from a third-party service that is
> independently operated. We do not own, run, host, mirror or endorse any of
> those services, and we are not affiliated with any provider, studio, network
> or streaming platform.
>
> **We do not endorse or support piracy or copyright infringement in any form.**
> This project is provided for educational and interoperability purposes only.
> You are solely responsible for how you use it and for complying with the laws
> of your country. If streaming a particular title is illegal where you live,
> do not use this repository to do it.
>
> Everything is provided **as is**, without warranty of any kind. Sources may
> stop working at any time, without notice.
>
> If you are a rights holder and believe a source in this repository infringes
> your rights, open an issue and it will be removed promptly.

**Adult content.** H-Pack (8-in-1) is explicitly flagged `NSFW`: it searches
adult-only sites and can return uncensored releases. It is intended strictly
for adults, and only where such content is legal. It is not suitable for shared
or family profiles. No source here bypasses a site's age gate or region block.

**Your credentials stay yours.** No provider ships a real key, cookie or token.
Values such as a Jellyfin password, an AIOStreams manifest URL or a Stremio
add-on token are entered by you in the app and are sent only to the service they
belong to. Redact them from screenshots and logs, and rotate anything you
accidentally publish. Read [SECURITY.md](SECURITY.md) for the full policy and
for how to report a vulnerability privately.

**HTTPS only.** Provider code uses HTTPS and bounded timeouts; the test suite
fails a source containing a cleartext `http://` URL literal or a request to a
non-HTTPS endpoint. Stream URLs are resolved when playback starts and are never
cached, because they are short-lived and signer-bound.

---

## Credits and attribution

- **H-Pack (8-in-1)** — created and generously contributed by
  **[ajisth69](https://github.com/ajisth69)**. Thank you again for this great
  pack. The provider is shipped in `providers/hpack.js` at version `1.2.2` with
  this attribution preserved in the source catalogue and the changelog.
- **CineStream** — a derivative of the GPL-3.0 CineStream CloudStream extension;
  see [NOTICE-CINESTREAM.md](NOTICE-CINESTREAM.md) and
  [LICENSE-CINESTREAM.md](LICENSE-CINESTREAM.md).
- **Yuzono-derived providers** — Apache-2.0 attribution is preserved in
  [NOTICE-YUZONO-ANIME-EXTENSIONS.md](NOTICE-YUZONO-ANIME-EXTENSIONS.md).
- All other upstream projects, marks and icons are listed in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Logos are hotlinked from the
  sites they represent and are not redistributed here.

If you contributed a source and want your attribution added or corrected, open
an issue — credit matters, and we want to get it right.

---

## Licensing

The repository's own code, tests, scripts and documentation are **MIT**
([LICENSE](LICENSE)). Individual files keep the licence of the work they derive
from: the Yuzono-derived providers are **Apache-2.0**, and
`providers/cinestream.js` is **GPL-3.0**. No file is silently relicensed. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the per-file index.

---

## Documentation

- [Source catalogue](docs/EXTENSIONS.md) — every source, its version and setup level
- [Installation](docs/INSTALLATION.md) — adding the repo and installing sources
- [Getting started](docs/GETTING_STARTED.md) — from install to first playback
- [Source configuration](docs/SOURCE_CONFIGURATION.md) — credentials and optional settings
- [Development](docs/DEVELOPMENT.md) — the provider contract and the checks
- [FAQ](docs/FAQ.md) and [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Contributing](CONTRIBUTING.md) — how to add or fix a source

---

<sub>Built for [Zangetsu](https://github.com/Spyou/Zangetsu). No media is hosted here.</sub>
