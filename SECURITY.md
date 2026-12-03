# Security

## Supported versions

The latest minor version of the latest major version gets security fixes. When a new minor version comes out, the one
before it stops getting them.

## Reporting a vulnerability

Report it privately through GitHub: on the repository's **Security** tab, choose **Report a vulnerability**. Don't open
a public issue, a pull request or a discussion for it. If GitHub's private reporting isn't available to you, write to
[oss@kurvball.ca](mailto:oss@kurvball.ca).

Say:

- what an attacker can do, and what they need first;
- the steps to reproduce it, with the Cast version, Node version and operating system;
- the smallest role, config or input that shows it, if you have one.

Reproduce it yourself before you report it. An AI-generated report nobody has reproduced is closed (see
[AI_POLICY.md](AI_POLICY.md)).

## What to expect

1. The maintainer acknowledges the report within 3 business days, says whether it is taken as a vulnerability, and
   asks what's missing. With no answer after 6 business days, write to [oss@kurvball.ca](mailto:oss@kurvball.ca).
2. If it is one, the fix is made in private and released as a patch of the latest minor version.
3. The advisory is published with the release. It credits you, unless you'd rather it didn't.

Please keep it private until the advisory is published.

## Cast runs a project's code, and nothing else

Cast renders what an agent is told. It calls no model, opens no port, runs no tool and sends nothing over the network.
But `rolecast` imports a project's own code with Node:

- it imports `cast.config.ts`, and a config is a module that runs as it loads;
- it imports every role module the config names, and a role's functions run when Cast renders it.

So treat a project's `cast.config.ts` and its roles as code. Running `rolecast` in a project you don't trust is like
running its scripts.

## Out of scope

| Report                                                                                 | Why it is out of scope                                             |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| A config or role module that does harm when `rolecast` imports it                      | It is the project's own code, run as the project asked             |
| What a model does with a rendering: a prompt injection, an answer outside the contract | Cast renders and validates; the product that runs the agent acts   |
| A rendering that holds a secret the product put in an input                            | Cast renders what it is given; keep secrets out of what agents see |
| Vulnerabilities in Node, pnpm or a dependency with no path through Cast                | Report them to that project                                        |

A way to make `rolecast` run code, read files or reach the network when the project's config and roles don't ask for
it is in scope.
