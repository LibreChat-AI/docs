# User guide screenshots

Captures the screenshots for the end-user guides in `content/docs/user_guides/` from a running LibreChat, one command per guide:

```bash
pnpm guide-shots getting-started
pnpm guide-shots quick-start
pnpm guide-shots settings
pnpm guide-shots integrations
pnpm guide-shots tool-approval
pnpm guide-shots prompts
pnpm guide-shots memories
pnpm guide-shots chatting
pnpm guide-shots conversation-summary
pnpm guide-shots discord
pnpm guide-shots models
pnpm guide-shots model-providers
pnpm guide-shots files
pnpm guide-shots code-and-artifacts
pnpm guide-shots agents
pnpm guide-shots automations
pnpm guide-shots azure-ai-search
pnpm guide-shots banner
pnpm guide-shots image-gen
pnpm guide-shots adaptive-skills
pnpm guide-shots admin-panel
pnpm guide-shots agent-plugins
pnpm guide-shots projects
pnpm guide-shots pull-requests
pnpm guide-shots sharing-and-organizing
pnpm guide-shots skills
pnpm guide-shots slack-manual
pnpm guide-shots subagents
pnpm guide-shots token-usage
pnpm guide-shots mcp
pnpm guide-shots marketplace
pnpm guide-shots agent-marketplace
pnpm guide-shots agent-categories
pnpm guide-shots voice
pnpm guide-shots insights
pnpm guide-shots playground
pnpm guide-shots a2a-agents
```

Each step is saved twice, as `public/images/user_guides/<guide>/<step>-light.webp` and `<step>-dark.webp`, at 1280x800 and a 2x device scale. Auth screens are cropped to their centered card; app screens keep the full window. Pages show them with `<ThemeImage>`, which swaps the variant with the site theme.

To write a new guide, copy `TEMPLATE.mdx` into `content/docs/user_guides/`, add the page to `meta.json`, and run `pnpm sync:locale-meta`.

## What the run needs

The script drives a real LibreChat in Chromium. It creates a neutral demo account (**Alex Demo**, `alex@example.com`) and seeds a few generic conversations, so point it at a disposable instance, never one with real users.

1. **A LibreChat dev instance** on current `dev`, started the usual way (`lc` in a LibreChat worktree), with these server settings on top of the defaults:

   | Setting                                             | Value                    | Why                                                                  |
   | --------------------------------------------------- | ------------------------ | -------------------------------------------------------------------- |
   | `ALLOW_REGISTRATION`                                | `true`                   | The guide signs up through the UI                                    |
   | `ALLOW_EMAIL_LOGIN`                                 | `true`                   | Email and password sign-in                                           |
   | `ALLOW_SOCIAL_LOGIN`                                | `false`                  | Keeps sign-in shots free of provider buttons                         |
   | `EMAIL_HOST` / `EMAIL_PORT`                         | `127.0.0.1` / `2525`     | Sends verification and reset mail to the script's built-in mail sink |
   | `EMAIL_FROM`                                        | `noreply@example.com`    | Required for email to be enabled                                     |
   | `ENFORCE_TWO_FACTOR_AUTHENTICATION`                 | `true`                   | Shows the two-factor setup screens on first sign-in                  |
   | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_KEY` | `user_provided`          | Lists the providers in the model picker without real keys            |
   | `OPENAI_MODELS`                                     | `gpt-6-luna,gpt-6.2-sol` | Public model names only                                              |
   | `ANTHROPIC_MODELS`                                  | `claude-sonnet-5-6`      | Public model names only                                              |
   | `GOOGLE_MODELS`                                     | `gemini-3.8-flash`       | Public model names only                                              |

   No `librechat.yaml` is needed. Leave the account theme on its default (System): the script switches light and dark through the browser's color scheme.

2. **`mongosh`** on `PATH`, for `seed.js`.

3. **Chromium** from `pnpm exec playwright install chromium`, or an installed one passed as `GUIDE_BROWSER_PATH`.

   The `settings` guide needs a few more server settings, and does not need `ENFORCE_TWO_FACTOR_AUTHENTICATION` (it turns two-factor on from **Account** instead):

   | Setting                      | Value                        | Why                                  |
   | ---------------------------- | ---------------------------- | ------------------------------------ |
   | `ALLOW_PASSKEY_LOGIN`        | `true`                       | Shows **Passkeys** under **Account** |
   | `PASSKEY_ORIGINS`            | the LibreChat client origin  | Lets the browser register a passkey  |
   | `memory` in `librechat.yaml` | `disabled: false`, any agent | Shows the **Memories** tab           |

   A Chromium virtual authenticator answers the passkey prompt, so no security key is needed. The seed makes the demo account a regular user (the first account on a server is an admin), adds saved memories and two archived chats, and lets regular users create Agent API keys. Generated API keys are swapped for an `sk-demo` placeholder before each shot.

   The `integrations` guide keeps the demo account an admin and needs these `librechat.yaml` keys, with obvious placeholder values in the referenced environment variables (no real app is contacted):

   | Key                             | Value                                                                 | Shows                                    |
   | ------------------------------- | --------------------------------------------------------------------- | ---------------------------------------- |
   | `endpoints.agents.events`       | `enabled: true`, a `github` app, a `linear` app, all connection kinds | **GitHub**, **Linear** and **Webhooks**  |
   | `endpoints.agents.pullRequests` | `provider: gitlab` with an `oauth` client                             | **GitLab**                               |
   | `endpoints.agents.channels`     | `enabled: true`, `slackApp.enabled: true`, `discord.enabled: true`    | **Discord** and the agent's **Channels** |

   Slack workspaces (including the workspace status checks, routing table, channel picker, bot access, Edit app, and Add workspace views), personal Slack and Discord links, and an agent's Slack connection need a Slack app on a public HTTPS URL, so the browser answers those reads with demo data (using generic names such as `acme-demo` and `#general`, in the shapes LibreChat's own end-to-end tests use). Langfuse's connection test is answered the same way, since the demo keys are fake. GitHub sign-in (`integrations.github`) needs an OAuth App on github.com, so the integrations list is answered with demo GitHub accounts too, one of them backing an event connection; GitHub offers events only while GitLab's dialog is shot, as the server would with `provider: gitlab`, and pull requests after. `GUIDE_STEPS=github-window` targets the GitHub disconnect cleanup notice and the **Not in use on this server** dialog. Printed URLs are rewritten to `https://chat.example.com` and the webhook signing secret is swapped for a `whsec_demo` placeholder before each shot.

   The `tool-approval` shot (used on the [Agent Tools and Approvals](/docs/user_guides/agent_tools#approve-what-the-agent-does) page) needs an Agent that calls a tool and an approval hook that fails to load. It keeps the demo account an admin, creates a **Support agent** through the API, and sends one message. The server needs:

   | Setting                                 | Value                                                                          | Why                                                 |
   | --------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------- |
   | `mcpServers.helpdesk`                   | a stdio MCP server with one `update_ticket` tool                               | The tool the agent calls                            |
   | `endpoints.agents.toolApproval`         | `enabled: true`, `allow: ['mcp:helpdesk:*']`, one hook whose module is missing | Only the failed hook asks, so its reason shows      |
   | `OPENAI_REVERSE_PROXY`, `OPENAI_MODELS` | an OpenAI-compatible stub, `gpt-6-luna`                                        | Answers the first turn with an `update_ticket` call |

   `fixtures/tool-approval/` has all three: `librechat.yaml` (replace `${HELPDESK_MCP_SCRIPT}` with the absolute path of `mcp-helpdesk.mjs`, copied into the LibreChat checkout so it can import `@modelcontextprotocol/sdk`), `mcp-helpdesk.mjs`, and `mock-openai.mjs` (`MOCK_PORT=4999 node mock-openai.mjs`, then `OPENAI_REVERSE_PROXY=http://127.0.0.1:4999/v1`).

   The `prompts` target shoots the [Prompts](/docs/user_guides/prompts) guide and the Prompts feature page: the empty Prompts panel, the New prompt dialog with variables, category and command shortcut, the populated Prompts panel, the `/` menu in the composer, the variable fill-in dialog, a sent prompt and reply, Auto-send turned off, the Preview dialog, Edit prompt, Version history with Deploy, the Share dialog, the Delete prompt dialog, and the full-page prompt menu and Delete version confirmation (`GUIDE_STEPS=version-delete`). It uses the same server and model stand-in as the `chatting` guide and needs no search service. It enables prompt sharing for regular users while the demo account is still an admin, then switches the account to a regular user. Setting `GUIDE_STEPS=langfuse` shoots the read-only Langfuse prompt preview (`public/images/features/prompts/langfuse-prompt-preview-{light,dark}.webp`) against a built-in Langfuse stand-in on `GUIDE_LANGFUSE_PORT` (default `4016`), keeping the demo account an admin and requiring `LANGFUSE_PROMPT_SYNC_AVAILABLE=true`, `LANGFUSE_PUBLIC_KEY=pk-lf-demo`, `LANGFUSE_SECRET_KEY=sk-lf-demo`, and `LANGFUSE_BASE_URL=http://127.0.0.1:4016`.

   The `memories` target shoots the [Memories](/docs/user_guides/memories) guide and the User Memory feature page: the empty **Memories** tab in Settings, the **Memory** option in the composer's **+** menu, saving two memories in chat with the expanded action step and saved value, **Create memory**, the populated **Memories** tab with its **Usage** bar, **Edit memory**, **Delete memory**, and **Reference saved memories** switched off. It uses the same server and model stand-in as the `chatting` guide with a `memory` block in `librechat.yaml` (`disabled: false`, `tokenLimit: 2000`, `personalize: true`), switches the demo account to a regular user, and needs no search service.

Then run:

```bash
GUIDE_BASE_URL=<librechat-client-url> \
GUIDE_MONGO_URI=<mongo-uri-with-db-name> \
pnpm guide-shots getting-started
```

| Variable              | Default               | Purpose                                                         |
| --------------------- | --------------------- | --------------------------------------------------------------- |
| `GUIDE_BASE_URL`      | LibreChat's default   | The LibreChat client (the Vite port when running a dev server)  |
| `GUIDE_MONGO_URI`     | required              | The same database the server uses, including the database name  |
| `GUIDE_SMTP_PORT`     | `2525`                | Port of the built-in mail sink; match the server's `EMAIL_PORT` |
| `GUIDE_BROWSER_PATH`  | Playwright's Chromium | Path to another Chromium build                                  |
| `GUIDE_MODEL_PORT`    | `4010`                | Port of the built-in model stand-in (the `chatting` guide)      |
| `GUIDE_RAG_PORT`      | `4011`                | Port of the built-in RAG API stand-in (the `files` guide)       |
| `GUIDE_SPEECH_PORT`   | `4012`                | Port of the built-in speech stand-in (the `voice` guide)        |
| `GUIDE_MCP_PORT`      | `4013`                | Port of the demo MCP servers (the `mcp` guide)                  |
| `GUIDE_LANGFUSE_PORT` | `4016`                | Port of the Langfuse stand-in (`GUIDE_STEPS=langfuse prompts`)  |

Every run starts by deleting the demo account, so it can be repeated. Run it against a fresh server process when you can: sign-in, reset, and two-factor requests are rate limited, and the limits are kept in memory unless Redis is on.

## The `chatting` guide

`pnpm guide-shots chatting` shoots the [Chatting](/docs/user_guides/chatting), [Edit, Regenerate, and Branch Chats](/docs/user_guides/edit_and_branch), and [When an Answer Fails](/docs/user_guides/failed_answers) guides. It sends real messages, so it needs answers without a real API key. The script starts a small OpenAI-compatible stand-in on `GUIDE_MODEL_PORT` that streams scripted replies and conversation titles. Start the server for this guide with these settings instead of the email and two-factor ones above:

| Setting                                    | Value                              | Why                                                          |
| ------------------------------------------ | ---------------------------------- | ------------------------------------------------------------ |
| `ALLOW_REGISTRATION` / `ALLOW_EMAIL_LOGIN` | `true`                             | The guide signs up and signs in through the UI               |
| `ALLOW_SOCIAL_LOGIN`                       | `false`                            | No provider buttons                                          |
| `OPENAI_API_KEY`                           | any placeholder, such as `sk-demo` | The stand-in accepts any key                                 |
| `OPENAI_REVERSE_PROXY`                     | `http://127.0.0.1:4010/v1`         | Sends OpenAI requests to the stand-in                        |
| `OPENAI_MODELS`                            | `gpt-6-luna,gpt-6.2-sol`           | Public model names only; the guide chats with `gpt-6-luna`   |
| `SEARCH`, `MEILI_HOST`, `MEILI_MASTER_KEY` | `true`, a local Meilisearch        | Message search; without it the search step has no search box |

Set `interface.contextCost: true` in `librechat.yaml` so the context popover shows **Last response** and **Cost so far**. Leave email unset, so new accounts need no verification, and leave two-factor authentication optional. The Anthropic and Google settings above can stay as they are. The run also seeds one generic Slack-origin conversation (`#general` in `acme-demo`) directly in MongoDB to capture the sidebar Slack mark, header chip, and **Open in Slack** button. With built client assets (`client/dist/index.html`) served directly by the backend and `interface.updateNotice: true` (default), it also simulates a newer `x-app-revision` response header to capture the sidebar update line and the collapsed rail update popover (`GUIDE_STEPS=update-notice`).

## The `conversation-summary` target

`pnpm guide-shots conversation-summary` shoots the opened summary card of a compacted chat for [Usage and Context](/docs/features/usage#conversation-summary). The chat and its stored summary are seeded, so it sends no messages and needs no model stand-in or search service. Use the server settings of the `chatting` guide: sign-up open, email unset, two-factor authentication optional, and `OPENAI_API_KEY` set to any placeholder.

## The `models` guide

The `models` guide (`pnpm guide-shots models` and `pnpm guide-shots model-providers`) shoots the model picker, pinned models, a mid-chat model switch, the Parameters panel, the Thinking control, and presets. It uses the same server and model stand-in as the `chatting` guide, with `OPENAI_MODELS=gpt-6-luna,gpt-6.2-sol` so a model with a thinking control is in the list. Keep the Anthropic and Google keys `user_provided` so those endpoints show their **Set API key** gear. The run creates a **Writing Coach** agent and two presets through the app, and needs no search service.

## The `files` guide

`pnpm guide-shots files` shoots the attach menu, drag and drop, pasted text, attachment cards, a question about an image, the image viewer, the Session panel, the size limit notice, a file search upload, **Your files** in the attach menu, the File library with its Sort menu, row actions, Move to Trash dialog and Trash, and the **Edit area** viewer, desktop and phone editors, and **Original** / **New** comparison (`GUIDE_STEPS=edit-area` shoots only the area-edit screens). It uses the same server and model stand-in as the `chatting` guide, plus:

| Setting                                     | Value                       | Why                                                                         |
| ------------------------------------------- | --------------------------- | --------------------------------------------------------------------------- |
| `RAG_API_URL`                               | `http://127.0.0.1:4011`     | The script answers RAG API calls there, so **Upload for file search** works |
| `IMAGE_GEN_OAI_API_KEY`                     | any placeholder (`sk-demo`) | Enables `image_edit_oai` on the demo agent                                  |
| `IMAGE_GEN_OAI_BASEURL`                     | `http://127.0.0.1:4010/v1`  | Sends `/v1/images/edits` to the built-in stand-in                           |
| `fileConfig.endpoints.openAI.fileSizeLimit` | `5` in `librechat.yaml`     | A 5 MB limit, so a generated CSV triggers the size limit notice             |

Set `GUIDE_RAG_PORT` if 4011 is taken. The sample PDF, landscape image, coastal cove original and edited images, and oversized CSV are generated at run time, so no third-party file is involved, and no search service is needed.

## The `voice` guide

`pnpm guide-shots voice` shoots the microphone button, a recording, its transcription and the text it leaves, a blocked microphone, a silent recording, reading a reply aloud, and the Speech tab with either engine. It uses the same server and model stand-in as the `chatting` guide, needs no search service, and starts a small OpenAI-compatible speech stand-in on `GUIDE_SPEECH_PORT`. Add it to `librechat.yaml`, without a `speechTab`, so the run starts on the **Browser** engine:

```yaml
speech:
  stt:
    allowedAddresses: ['127.0.0.1:4012']
    openai:
      url: 'http://127.0.0.1:4012/v1/audio/transcriptions'
      apiKey: 'sk-demo'
      model: 'whisper-1'
  tts:
    allowedAddresses: ['127.0.0.1:4012']
    openai:
      url: 'http://127.0.0.1:4012/v1/audio/speech'
      apiKey: 'sk-demo'
      model: 'tts-1'
      voices: ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer']
```

It runs the full Chromium build, because the headless shell has no microphone; point `GUIDE_BROWSER_PATH` at a full build too. Chromium records a WAV file the script generates, once with sound and once silent, and permission is really denied before the blocked shot. A headless browser has no speech recognition service and no installed voices, so the **Browser** engine is shown only in Settings, with an empty **Voice** row.

## The `agents` guide

`pnpm guide-shots agents` shoots the Agent Builder (empty and filled in), Model parameters, the Tool library, the Web search keys dialog, an Action, File search files, an MCP server's tools and approval modes, Version history, the Share dialog, the agent list with a copy, the Delete agent dialog, the agent in the model picker, a new chat with the agent, and a tool approval before and after **Always allow**. It uses the same server and model stand-in as the `chatting` guide and the RAG API stand-in of the `files` guide (`RAG_API_URL=http://127.0.0.1:4011`), plus a `librechat.yaml` with one MCP server and tool approval:

```yaml
version: 1.3.19
interface:
  mcpServers:
    use: true
    create: true
mcpServers:
  travel:
    title: Travel Tools
    description: Save itineraries to your trip notes
    type: stdio
    command: node
    args:
      - /absolute/path/to/mcp-travel.mjs
endpoints:
  agents:
    toolApproval:
      enabled: true
      mode: default
      agentModes: true
      allowAlways: true
```

`fixtures/agents/mcp-travel.mjs` is the MCP server, with one `save_itinerary` tool; copy it into the LibreChat checkout so it can import `@modelcontextprotocol/sdk`. Leave the web search keys unset, so the builder asks for them. The run gives regular users permission to share agents through the roles API while the demo account is still the server's first (admin) account, then makes the account a regular user. The model stand-in answers the trip prompt with a `save_itinerary` call, and the agent's approval mode for the server is set to **Always ask** in the builder, so the call waits for review. It also seeds a conversation with a doubtful tool rating (`GUIDE_STEPS=tool-rating`) to shoot **1 to look at**, **Automatic check:**, **Look again**, and **It's fine**, runs a real reply against the zero-dependency stand-in MCP server `fixtures/agents/mcp-notes.mjs` (`fixtures/agents/librechat-tool-notes.yaml`, `GUIDE_STEPS=tool-notes`) to shoot **nothing found**, **empty result**, and **timed out** with the group header counts, captures single-question and multi-question `ask_user_question` cards (`GUIDE_STEPS=ask-user`), and captures the Agent Secrets screens into `public/images/features/agent_secrets/` (`fixtures/agents/librechat-secrets.yaml`, `GUIDE_STEPS=agent-secrets`).

## The `mcp` guide

`pnpm guide-shots mcp` shoots the [MCP Servers and Tools](/docs/user_guides/mcp) and [Add and Share Your Own MCP Server](/docs/user_guides/add_mcp_server) guides: servers in the composer menu, the **Show all** dialog and the side panel, a server's dialog (empty, with refused values, with a changed value and at the sign-in step), the OAuth sign-in result pages, the messages for a server that is down or refuses a key, tool calls with an approval, a sign-in inside a reply and a failed call, and adding, editing, sharing, deleting and disconnecting. It uses the same server and model stand-in as the `chatting` guide, without a search service, plus demo MCP servers:

1. Run `node scripts/guide-screenshots/fixtures/mcp/servers.mjs` and leave it running. It serves six small MCP servers with fixed answers, and a stand-in OAuth sign-in with its own consent page. No real service or account is involved.
2. Start LibreChat after it, with `fixtures/mcp/librechat.yaml` as its `librechat.yaml`. If you change `GUIDE_MCP_PORT`, change the port in that file too.

The guide takes servers down and ends sign-ins through the demo servers' `/control` address, so every state is one LibreChat really reached. A full run reconnects often enough that LibreChat's MCP circuit breaker can still be open for the failed call, whose line then shows that instead of the server's error: retake it on a freshly started server with `GUIDE_STEPS=trouble`. Two things differ on screen: links that would show this machine's address show an `example.com` host instead, and the sign-in result pages open on the client port, because a dev backend serves no client.

Set `GUIDE_STEPS` to one or more sections, such as `GUIDE_STEPS=chat,trouble`, to repeat them with the account of an earlier full run. The names are the keys of `SECTIONS` in `guides/mcp.ts`. `GUIDE_STEPS=questions` runs standalone with `fixtures/mcp/librechat-questions.yaml` (using the `2026-07-28` `/parcel/mcp` endpoint in `fixtures/mcp/servers.mjs`) to capture the form and link question cards (`tool-question-form` and `tool-question-link`).

## The `automations` target

`pnpm guide-shots automations` shoots the [Automations](/docs/user_guides/automations) guide, the [Event Triggers and Subscriptions](/docs/user_guides/event_triggers) guide, and the [Scheduled Chats](/docs/features/scheduled_chats) screens: creating, running, editing and deleting a schedule, a run's chat, the **Activity** page, a run that waits for an approval, one that went without an MCP server, a schedule that turned itself off, an event trigger on a webhook source with its **Tool access** and test dialogs, and **Background sign-in**. It uses the same server and model stand-in as the `chatting` guide, plus local stand-ins for everything else:

1. Run `node scripts/guide-screenshots/fixtures/mcp/servers.mjs`, as for the `mcp` target.
2. Run `node scripts/guide-screenshots/fixtures/automations/identity.mjs`, a local OpenID provider that signs in the demo person. Its header has the command that makes its certificate.
3. Start LibreChat after both, with `fixtures/automations/librechat.yaml` as its `librechat.yaml` and:
   - `USE_REDIS=true` and `USE_REDIS_STREAMS=true` with a Redis server, which a run that waits for an approval needs.
   - `ALLOW_SOCIAL_LOGIN=true`, `ALLOW_SOCIAL_REGISTRATION=true`, `OPENID_CLIENT_ID=librechat`, any `OPENID_CLIENT_SECRET` and `OPENID_SESSION_SECRET`, `OPENID_ISSUER=https://localhost:4014`, `OPENID_SCOPE="openid profile email offline_access"`, `OPENID_CALLBACK_URL=/oauth/openid/callback` and `OPENID_BUTTON_LABEL="Continue with Acme"`.
   - `NODE_EXTRA_CA_CERTS` pointing at that certificate.

The script plays the event source itself: it adds a webhook source and posts a signed delivery to it. `GUIDE_STEPS=events,activity` shoots only those sections (the sections before them still run, without shooting), `GUIDE_STEPS=event-needs-attention` shoots **Needs attention** with a webhook event trigger, and `GUIDE_SNAPSHOTS=1` saves the accessibility tree of each state in `screenshot-diagnostics/`. The `backgroundSignIn` section starts the demo account over, so it runs last.

## The `projects`, `sharing-and-organizing`, and `skills` targets

- `pnpm guide-shots code-and-artifacts` shoots the [Running Code and Artifacts](/docs/user_guides/code_and_artifacts) and [Connect Your Computer and Pull Requests](/docs/user_guides/connect_your_computer) guides and refreshes the [Code Interpreter](/docs/features/code_interpreter) and [Artifacts](/docs/features/artifacts) pages: the **Run code** and **Artifacts** switches, an attached CSV, the error after turning **Run code** off, code block buttons, **Wrap lines**, the Artifacts panel (preview, code, versions, shared chat, diagram export), Artifact Library markup and kept notes (`GUIDE_STEPS=markup`, needing `exhibits.enabled: true`, `exhibits.origin.url`, `exhibits.markup.enabled: true`, and `exhibits.markup.keep: true`), Artifact Library public links (`GUIDE_STEPS=public-links`, needing `exhibits.enabled: true`, `exhibits.origin.url`, `exhibits.live.enabled: true`, `exhibits.publicLinks` with `enabled: true`, `defaultDays: 30`, and `maxDays: 90`, `ALLOW_SHARED_LINKS=true`, and `interface.artifacts` sharing permissions; captures the **Public link** button on the artifact page and rewrites the local host to `https://chat.example.com/share/artifact/demo-pricing-page`), **Connect a computer** in Settings and the `/code/setup/:attemptId` approval page (`GUIDE_STEPS=connect-computer`, needing `stateful_code_sessions` in `endpoints.agents.capabilities`, with `/api/code-environments*` answered in the browser using demo payloads), and both tools on an agent. Uses the `chatting` server and model stand-in with `interface.runCode: true` and shared links on (`ALLOW_SHARED_LINKS=true`, `ALLOW_SHARED_LINKS_PUBLIC=true`). No code runs, so it needs no Code Interpreter service. The React preview loads the Sandpack bundler from the internet.
- `pnpm guide-shots insights` shoots the `/workspace/insights` dashboard, **What to fix**, **Compare usage**, and **Tool results** cards for [Admin Insights](/docs/features/insights). Keeps the demo account as an admin, creates demo agents, prompts, and skills through the API, and seeds multi-day conversations, messages, transactions, item usage, tool results, and tool error/rating counts directly in MongoDB. Needs `fixtures/insights/librechat.yaml` (`interface.usageStats: true`, `interface.sidebarPresentation: workspace`, `endpoints.agents.toolRating.enabled: true`, and configured `helpdesk` and `analytics` MCP servers) and no model stand-in.
- `pnpm guide-shots discord` shoots the Discord setup, channel binding, account linking, and Agent Builder **Channels** library screens into `public/images/features/agent_channels/` for [Agent Channels](/docs/features/agent_channels) and [Discord](/docs/features/agent_channels/discord). Needs `fixtures/discord/librechat.yaml` (`endpoints.agents.channels.enabled: true`, `slackApp.enabled: true`, `discord.enabled: true`) and placeholder `DISCORD_SERVICE_TOKEN` and `CHANNEL_SERVICE_TOKEN`. States that depend on Discord's API use mocked browser responses matching LibreChat's types with invented IDs. Needs no model stand-in.
- `pnpm guide-shots slack-manual` shoots the Agent Builder **Channels** library (`channel-library-slack`) and the three-step **Connect to Slack** manual setup wizard (`manual-setup-create`, `manual-setup-credentials`, `manual-setup-activate`) into `public/images/features/agent_channels/` for [Manual Connection](/docs/features/agent_channels/slack/manual_setup). Needs `endpoints.agents.channels.enabled: true` (without `slackApp.enabled`) and a placeholder `CHANNEL_SERVICE_TOKEN`. Runs completely against the real server without mocked API responses or a model stand-in. Setting `GUIDE_STEPS=manual-manage` shoots `manual-manage-connection` (answering `GET /api/agents/:id/channels` and its manifest with demo payloads matching `AgentChannel` and `SlackChannelManifest`), and `GUIDE_STEPS=choose-slack-bot` (with `slackApp.enabled: true`) shoots `choose-slack-bot-dialog` (answering `GET /api/channels/workspaces` and `GET /api/agents/:id/channels` with demo payloads).
- `pnpm guide-shots pull-requests` shoots `pr-header-ready` and `pr-sidebar-rows` into `public/images/pull-requests/` for [Connect Your Computer and Pull Requests](/docs/user_guides/connect_your_computer#track-a-chats-pull-request), [Conversation Pull Requests](/docs/features/pull_requests), and [Pull Requests configuration](/docs/configuration/pull_requests). Needs `endpoints.agents.pullRequests` enabled with a placeholder `GITHUB_PULL_REQUEST_TOKEN` and `allowedRepositories`; answers `GET /api/convos/:id/pull-request` and `POST /api/convos/pull-requests` with demo payloads matching `TConversationPullRequestResponse` and `TConversationPullRequestsResponse`.
- `pnpm guide-shots subagents` shoots `subagent-activity` into `public/images/features/subagents/` for [Subagents](/docs/features/subagents). Creates demo `Docs Writer` and `Research Assistant` agents through the API, seeds the parent conversation, and answers `GET /api/convos/:id/subagents` and `GET /api/convos/:id/subagents/:threadId` with demo payloads matching `ParentSubagentIndex` and `SubagentThreadView`.
- `GUIDE_STEPS=auth-screens pnpm guide-shots getting-started` shoots card-cropped `sign-in-providers` (`public/images/features/authentication/`) and `password-reset-request` (`public/images/features/password_reset/`) with social providers (`google`, `github`, `openid`), `ALLOW_PASSWORD_RESET=true`, and email configured.
- `GUIDE_STEPS=two-factor pnpm guide-shots settings` shoots the four 2FA setup dialogs (`account-2fa-setup-start`, `account-2fa-setup-qr`, `account-2fa-setup-verify`, `account-2fa-setup-backup`) and deletes the throwaway demo account immediately afterwards. `GUIDE_STEPS=delete-account-files pnpm guide-shots settings` seeds two locked files on a throwaway demo account, submits **Delete account** to trigger the file-naming alert without deleting the account, shoots `account-delete-files`, and resets the throwaway account afterwards.
- `pnpm guide-shots model-providers` shoots the Google `user_provided` **Set API key** dialog (`google-user-key`) and the AWS Bedrock **Region** dropdown (`bedrock-regions`) into `public/images/configuration/providers/` for [Google](/docs/configuration/pre_configured_ai/google) and [AWS Bedrock](/docs/configuration/pre_configured_ai/bedrock). Needs `GOOGLE_KEY=user_provided`, `BEDROCK_AWS_DEFAULT_REGION=us-east-1`, a placeholder `BEDROCK_AWS_BEARER_TOKEN`, and `endpoints.bedrock.availableRegions` in `librechat.yaml`.
- `GUIDE_STEPS=compare-models`, `GUIDE_STEPS=mcp-url-preselect`, `GUIDE_STEPS=search-results`, `GUIDE_STEPS=failed-answers-limit` (with `LIMIT_MESSAGE_USER=true MESSAGE_USER_MAX=1 MESSAGE_USER_WINDOW=5`), `GUIDE_STEPS=failed-answers-key` (with `OPENAI_API_KEY=user_provided`), `GUIDE_STEPS=failed-answers-files`, and `GUIDE_STEPS=plugin-hooks` (with `DEPLOYMENT_PLUGINS_DIR` pointed at `fixtures/chatting/plugins`, `DEPLOYMENT_PLUGIN_DATA_DIR`, and `DEPLOYMENT_PLUGIN_HOOKS=true`) on `pnpm guide-shots chatting`, `GUIDE_STEPS=content-filter` on `pnpm guide-shots sharing-and-organizing`, and `GUIDE_STEPS=microphone-blocked` on `pnpm guide-shots voice` target those individual screens cleanly.
- `pnpm guide-shots playground` shoots Playground mode and the inline **Add message** editor for [Conversation Playground](/docs/features/playground) and [Edit, Regenerate, and Branch Chats](/docs/user_guides/edit_and_branch#edit-a-chat-in-playground-mode). Uses seeded conversations and needs no model stand-in.
- `pnpm guide-shots a2a-agents` shoots **Runs on** in the Agent Builder for [Remote A2A Agents](/docs/features/a2a_agents). Needs `endpoints.agents.sdkRuntimes.travel` configured for the `USER` role in `librechat.yaml`; mocks `GET /api/agents/a2a/travel` in the browser so no external agent is contacted. `GUIDE_STEPS=a2a-serving pnpm guide-shots a2a-agents` shoots the Agent Builder **API access** dialog showing **A2A address** (`public/images/features/a2a_serving/a2a-api-access-{light,dark}.webp`), needing `endpoints.agents.remoteApi.background.enabled: true` and `endpoints.agents.remoteApi.a2a.enabled: true`.
- `GUIDE_STEPS=sign-ups-closed pnpm guide-shots getting-started` shoots the **Sign-ups are closed** screen at `/register` when `ALLOW_REGISTRATION=false`.
- `pnpm guide-shots quick-start` shoots the **Set API key for OpenAI** dialog (`GUIDE_STEPS=set-api-key`, with `OPENAI_API_KEY=user_provided`) and a custom endpoint with fetched models in the model picker (`GUIDE_STEPS=custom-endpoint`, with `fixtures/quick-start/librechat.yaml`) into `public/images/quick_start/`.
- `pnpm guide-shots banner` seeds a demo announcement banner and shoots it above a conversation for [Banner](/docs/configuration/banner).
- `pnpm guide-shots token-usage` shoots **Settings > Account > Billing** and the zero-balance refusal notice for [Token Usage](/docs/configuration/token_usage). Needs `balance` enabled in `librechat.yaml` (`enabled: true`, `autoRefillEnabled: true`, `refillIntervalValue: 30`, `refillIntervalUnit: 'days'`) and the built-in model stand-in (`GUIDE_MODEL_PORT`).
- `pnpm guide-shots image-gen` shoots an agent chat with a generated demo poster for [Image Generation & Editing](/docs/features/image_gen), using the built-in stand-in for both chat completions and `/v1/images/generations` (`IMAGE_GEN_OAI_API_KEY=sk-demo`, `IMAGE_GEN_OAI_BASEURL=http://127.0.0.1:4010/v1`).
- `pnpm guide-shots adaptive-skills` shoots the **Self-improve** setting, queued **Suggestions** diff, and **History** on the skill page for [Adaptive Skills](/docs/features/adaptive_skills). Needs `fixtures/adaptive-skills/librechat.yaml` (`endpoints.agents.skills.learning.enabled: true`, `maxMode: automatic`).
- `pnpm guide-shots agent-plugins` shoots a read-only skill bundled in `fixtures/agent-plugins/plugin/` for [Agent Plugins](/docs/features/agent_plugins). Needs `DEPLOYMENT_PLUGINS_DIR` pointed at that directory.
- `pnpm guide-shots admin-panel` shoots the **Access**, **Configuration**, and **Agent categories** (Base and role profile, `GUIDE_STEPS=agent-categories`) screens of the standalone [Admin Panel](/docs/features/admin_panel). Needs the Admin Panel running at `GUIDE_ADMIN_URL` (default `http://127.0.0.1:4025`) pointed at the LibreChat backend.
- `pnpm guide-shots projects` shoots the [Projects](/docs/features/projects) and [Sharing and Organizing](/docs/user_guides/sharing_and_organizing) project screens: the **New project** dialog, the full `/workspace/projects` page, a selected project open in the **Projects** side panel beside a chat (with **Instructions** and **Files**), the file removal confirmation dialog, the **Share** project dialog with people and groups, and the full `/workspace/projects/<id>` workspace with **Shared chats**. Point `RAG_API_URL` at `http://127.0.0.1:4011` (the built-in RAG stand-in), with email unset. The share dialog needs `share: true` and `shareChats: true` under `interface.projects` and `users`, `groups` and `roles` under `interface.peoplePicker` in `librechat.yaml`, because a running server does not see permissions the seed changes.
- `pnpm guide-shots sharing-and-organizing` shoots the [Sharing and Organizing](/docs/user_guides/sharing_and_organizing) guide and refreshes the [Shareable Links](/docs/features/shareable_links) and [Sidebar and Navigation](/docs/features/navigation) screens: the **Chat options** menu with a pinned chat in the sidebar, the **Filter and sort chats** menu with its **Filter** submenu open, the **Add bookmarks** header menu, the **Bookmarks** side panel, archived chats in the sidebar, the **Share link to chat** dialog, the **Manage access** dialog, the **Share chat** dialog with **Share with project**, the **Shared chats** table in **Settings > Data controls**, and the read-only shared link view. Uses the `chatting` server and model stand-in with `ALLOW_SHARED_LINKS=true`, `ALLOW_SHARED_LINKS_PUBLIC=true`, and `SHARED_LINKS_SNAPSHOT_FILES=true`. Any localhost share URL is rewritten to `https://chat.example.com/share/demo-launch-plan` before shooting.
- `pnpm guide-shots skills` shoots the [Skills](/docs/user_guides/skills) guide and refreshes the skills screens on the [Skills](/docs/features/skills) feature page, the [Agent Tools and Approvals](/docs/user_guides/agent_tools#add-skills) guide and the [Composer](/docs/features/composer) page: the empty and filled **Skills** panel, the **New skill**, **Import skill** and **Install from GitHub** dialogs, the `$` and **+** menus, chats where a skill is picked or chosen by the model, a skill's files, the edit, share and delete dialogs, the skill picker in the Agent Builder, the full-page editor, and a skill someone else shared, with **Allow in agents that selected it** (the seed hands one of the demo account's skills to the demo teammate). Uses the `chatting` server and model stand-in (`GUIDE_MODEL_PORT`), with default `interface.skills.githubImport` (`true`). The share dialog needs `share: true` and `public: true` under `interface.skills` and `users`, `groups` and `roles` under `interface.peoplePicker` in `librechat.yaml`, because a running server does not see permissions the seed changes. The GitHub response that lists several skills is mocked in the browser, so nothing is downloaded during capture. Resetting the demo account also deletes its skills.
- `pnpm guide-shots marketplace` shoots the [Marketplace](/docs/user_guides/marketplace) guide and refreshes the [Marketplace](/docs/features/marketplace#agent-marketplace) page: the empty page, browsing, filters, a listing, installing, updating and uninstalling, disabled install and delete-copy states when a role lacks create permission (`GUIDE_STEPS=rights`), a report, the publish dialog, the author's listings, the Review queue with its dot, reports, a takedown, the empty queue and a listing that was approved but not shared with all users. It creates three demo accounts and all listings through the API. Set `marketplace.enabled: true` and `interface.marketplace` with `use: true` and `publish: true` in `librechat.yaml`, with registration enabled and email unset. It sends no messages, so it needs no model stand-in. It gives the `USER` role permission to share prompts, skills and agents, so use a throwaway database.
- `pnpm guide-shots agent-marketplace` shoots the default Agent Marketplace for the [Marketplace](/docs/features/marketplace#agent-marketplace) page. Uses the same server with `marketplace.enabled: false`.
- `pnpm guide-shots agent-categories` shoots that page again with its categories changed, for the same section. Start LibreChat with `fixtures/agent-categories/librechat.yaml` as its `librechat.yaml`, with registration enabled and email unset. It needs no model stand-in.

## Reviewing a refresh

Look at every image before committing, in both themes. Check that nothing private slipped in: only the demo name and `example.com` addresses, generic conversation titles, public model names, and no hostnames, ports, or paths. The TanStack Query devtools button that a dev build renders is hidden automatically.

The QR code, setup key, and backup codes in the two-factor shots belong to the throwaway demo account and change every run.

## When a run fails

The script writes `screenshot-diagnostics/<guide>-failure.png`, the page HTML, and every email the sink received. Most failures are a renamed button or heading after a UI change: update the selector in `guides/<guide>.ts`. The flow uses visible text and roles where it can, so the selectors read like the steps in the guide.

## Adding a guide

1. Add `guides/<guide>.ts` exporting a function that receives `{ page, baseURL, mongoURI, mail, shoot }`. Call `shoot('<step>')` for a full window, or `shoot('<step>', { clip })` to crop to an element.
2. Register it in `GUIDES` in `capture.ts`.
3. Run `pnpm guide-shots <guide>` and reference the images from the page.
