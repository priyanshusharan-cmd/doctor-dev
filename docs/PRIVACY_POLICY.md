# Doctor Dev privacy policy

_Last updated: 24 December 2026_

This policy covers Doctor Dev, a scanner that checks the health of code repositories, on the web, in the terminal and in GitHub Actions. It says what is collected, why, where it goes and how to delete it.

[Terms and conditions](TERMS_AND_CONDITIONS.md) · [User manual](USER_MANUAL.md) · [Back to the README](../README.md)

## At a glance

|  |  |
|---|---|
| **Account** | None |
| **Tracking and ads** | None |
| **On your computer** | Your code stays there |
| **On the website** | Scan results are visible to other visitors |

## Contents

1. [Who this covers](#1-who-this-covers)
2. [What is handled, and why](#2-what-is-handled-and-why)
3. [Services that receive data](#3-services-that-receive-data)
4. [Cookies and tracking](#4-cookies-and-tracking)
5. [Secrets](#5-secrets)
6. [How to delete your data](#6-how-to-delete-your-data)
7. [Your rights](#7-your-rights)
8. [Security](#8-security)
9. [Children](#9-children)
10. [If you run your own copy](#10-if-you-run-your-own-copy)
11. [Changes to this policy](#11-changes-to-this-policy)
12. [Contact](#12-contact)

---

## 1. Who this covers

Doctor Dev is made by Priyanshu Sharan. It is a free, open-source project, not a company. “You” means anyone who uses it.

## 2. What is handled, and why

| What | Why | Where, and for how long |
|---|---|---|
| Address or path of the repository | To scan it | The server’s memory, until it restarts |
| A temporary copy of a public repository | To read its files | The server’s disk, deleted after the scan |
| Results of the scan | To show you the report | The server’s memory, until it restarts |
| The same two things when you run Doctor Dev on your own computer | To show your history and trend | Your computer’s `.doctor-dev/` folder: the last 50 scans, until you delete them |
| Names of authors in Git history | To calculate the bus factor | Hashed while reading, then dropped |

Nothing else is collected on purpose. Data is never sold, and never used for advertising.

## 3. Services that receive data

| Service | What it does and receives | Its policy |
|---|---|---|
| Render | Runs the scans of the online version. Render receives your IP address and request details. | [Read it](https://render.com/privacy) |
| GitHub | Hosts the dashboard on GitHub Pages, and receives your IP address when you open it. Also receives the request to clone the repository. | [Read it](https://docs.github.com/site-policy/privacy-policies/github-privacy-statement) |
| osv.dev, only if you turn it on | Receives package names and versions, not your code | [Read it](https://policies.google.com/privacy) |

These companies follow their own policies and may process data in other countries. Doctor Dev doesn’t control how long they keep their logs.

## 4. Cookies and tracking

There are no advertising cookies, no analytics and no trackers.

## 5. Secrets

If Doctor Dev finds a password or key, it reports the file and the name, never the value. Reports can still reveal weaknesses in a project. Think before you publish one.

## 6. How to delete your data

- Results disappear when the server restarts.
- On your own computer, stop the program, then delete the `.doctor-dev/` folder and the files you exported.

## 7. Your rights

Depending on where you live, you can ask to see, correct, receive or delete your personal data, to limit its use, or to complain to a data protection authority. In India these rights come from the Digital Personal Data Protection Act, 2023, and in the European Union from the GDPR. Where Doctor Dev holds no personal data about you, there may be nothing to hand over or delete.

## 8. Security

Reasonable care is taken, such as encrypted connections to the hosted version and as little stored data as possible. No system is perfectly safe. If you find a weakness, please report it privately before you tell others.

## 9. Children

Doctor Dev is not aimed at children, and doesn’t knowingly collect their personal data. Anyone under 18 should use it with a parent, guardian or teacher.

## 10. If you run your own copy

Doctor Dev is open source. Whoever runs a copy is responsible for the data in it. This policy describes the original version, not copies run or changed by others.

## 11. Changes to this policy

When Doctor Dev starts to handle data differently, this page changes and gets a new date. Earlier versions stay in the [history of this file](https://github.com/priyanshusharan-cmd/doctor-dev/commits/main/docs/PRIVACY_POLICY.md).

## 12. Contact

Open an issue at [github.com/priyanshusharan-cmd/doctor-dev/issues](https://github.com/priyanshusharan-cmd/doctor-dev/issues). Issues are public, so don’t include private information.
