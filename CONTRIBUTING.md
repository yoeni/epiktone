# Contributing

Thanks for looking. Epiktone is a one-person hobby project, so replies can take a few days.

## Report a bug

Open a [bug report](https://github.com/yoeni/epiktone/issues/new/choose). The most useful details are the version, your audio interface, driver type, sample rate, buffer size and, for the plugin, your DAW and its version. If a preset causes the problem, export it and attach the `.epiktone` file (zipped). Don't attach recordings you don't have the right to share.

Security problems: see [SECURITY.md](SECURITY.md), not a public issue.

## Ask or suggest

Use [Discussions](https://github.com/yoeni/epiktone/discussions) for questions and ideas. "It suggested the wrong tone for this" is welcome there too: say what you expected and what you got.

## Change the code

1. For anything larger than a small fix, open an issue or a discussion first, so you don't spend time on something that won't fit.
2. [Build the project](README.md#build), then read [AGENTS.md](AGENTS.md). It is written for people and coding tools alike, and links to a short guide for each area.
3. Keep a pull request to one topic. If you change behaviour, change its guide in `docs/agents/` and its test too.
4. Run the [checks for your change](docs/agents/checks.md#choosing-tests) and say in the pull request which ones you ran. Say also what you did not test, for example "no real interface".

A few rules matter most:

- No allocation, locks, files or logging on the audio thread.
- Old presets and DAW projects must keep opening and sounding the same.
- Interface texts exist in English and Turkish. If you can't write one of them, say so in the pull request.
- Use of AI tools is fine. You are responsible for understanding and testing what you send.

By contributing you agree that your work is released under the project's license, [AGPLv3 or later](LICENSE).
